import type { Response } from "express";
import prisma from "../db/client.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import ApiError from "../utils/ApiError.js";
import { asyncHandlers } from "../utils/asyncHandler.js";
import type { newReq } from "../schema/types.js";

// GET /api/v1/device/:id/traffic?range=4h|24h|7d&port=all|<longPortName>
// Per-port RX/TX history from the existing Telemetry / InterfaceStat tables (read-only).
// Counters are cumulative, so a rate is the delta between two consecutive samples of the SAME port
// divided by the elapsed time. An interval that cannot be computed reliably (counter reset, missing
// or invalid counter, port absent from a sample, outage gap) is SKIPPED: it is never plotted as 0.
// Ports are never summed together (traffic between two ports of one switch would count twice).

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

export const TRAFFIC_RANGES = {
  "4h": 4 * HOUR_MS,
  "24h": 24 * HOUR_MS,
  "7d": 7 * 24 * HOUR_MS,
} as const;
export type TrafficRange = keyof typeof TRAFFIC_RANGES;
const RANGE_KEYS = Object.keys(TRAFFIC_RANGES);

// Bounds. Newest MAX_SNAPSHOTS telemetry rows are considered; if more than the per-mode limit
// remain they are thinned to evenly spaced snapshots (rates stay correct, just averaged over a
// longer step). InterfaceStat rows are capped as well.
export const MAX_SNAPSHOTS = 30_000;
export const SNAPSHOT_LIMIT_ALL = 2_000;
export const SNAPSHOT_LIMIT_ONE = 8_000;
export const MAX_INTERFACE_ROWS = 200_000;
const GAP_FACTOR = 3; // an interval longer than 3x the median sampling interval is an outage
const TARGET_POINTS = 120;
const NICE_BUCKETS_MS = [1, 2, 5, 10, 15, 30, 60, 120, 180, 360].map((m) => m * MINUTE_MS);

// Long interface names as stored in telemetry, e.g. gigabitEthernet0/7, tenGigabitEthernet0/9.
const PORT_RE = /^[A-Za-z][A-Za-z0-9]{1,30}\d+(?:\/\d+){0,3}$/;

// Same device scoping as Performance / monitor / device controllers.
const verifyDeviceAccess = async (req: newReq, deviceId: string) => {
  if (!req.user) throw new ApiError(401, "unauthorized request");
  const device = await prisma.device.findFirst({
    where: { OR: [{ id: deviceId }, { serialNumber: deviceId }] },
  });
  if (!device) throw new ApiError(404, "Device not found");

  const { role, orgs, id } = req.user;
  if (role === "SUPERADMIN") return device;
  if (role === "ADMIN") {
    if (!orgs?.id || device.organizationId !== orgs.id)
      throw new ApiError(403, "Access denied: device not in your organization");
    return device;
  }
  if (role === "USER") {
    if (!id || device.assignedToId !== id) throw new ApiError(403, "Access denied: device not assigned to you");
    return device;
  }
  throw new ApiError(403, "Access denied");
};

// ── pure calculation (exported for tests) ────────────────────────────────────

export interface RawStat {
  port: string;
  status: string;
  rxBytes: string;
  txBytes: string;
  rxPackets: string;
  txPackets: string;
}
export interface Snapshot {
  createdAt: Date;
  stats: RawStat[];
}

// Counters are non-negative integers stored as text. Anything else is invalid (null).
export const parseCounter = (raw: unknown): bigint | null => {
  if (typeof raw !== "string" || !/^\d{1,30}$/.test(raw)) return null;
  return BigInt(raw);
};

type Delta = { value: bigint } | "invalid" | "reset";
const counterDelta = (prev: unknown, curr: unknown): Delta => {
  const a = parseCounter(prev);
  const b = parseCounter(curr);
  if (a === null || b === null) return "invalid";
  if (b < a) return "reset"; // counter went backwards: reboot / clear counters
  return { value: b - a }; // BigInt subtraction; only the delta is converted to a number later
};

export const median = (values: number[]): number | null => {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
};

// Smallest "nice" bucket that gives <= ~TARGET_POINTS points and is not shorter than the sampling interval.
export const chooseBucketMs = (rangeMs: number, medianIntervalMs: number | null): number => {
  const want = Math.max(rangeMs / TARGET_POINTS, medianIntervalMs ?? 0);
  return NICE_BUCKETS_MS.find((b) => b >= want) ?? NICE_BUCKETS_MS[NICE_BUCKETS_MS.length - 1]!;
};

export const thinSnapshots = <T>(items: T[], limit: number): { used: T[]; stride: number } => {
  if (items.length <= limit) return { used: items, stride: 1 };
  const stride = Math.ceil(items.length / limit);
  const used: T[] = [];
  // Walk back from the newest so the latest sample is always kept.
  for (let i = items.length - 1; i >= 0; i -= stride) used.push(items[i]!);
  return { used: used.reverse(), stride };
};

type Metric = "rxMbps" | "txMbps" | "rxPps" | "txPps";
const METRICS: Metric[] = ["rxMbps", "txMbps", "rxPps", "txPps"];
interface IntervalPoint { t: number; dt: number; rxMbps: number | null; txMbps: number | null; rxPps: number | null; txPps: number | null }

// Units: *Intervals under "gap"/"badTime" count the time interval between two snapshots ONCE (however
// many ports the device has); the "...PortIntervals" counters count one port in one interval.
export interface SkipCounts {
  gapIntervals: number; // outage: snapshot interval longer than 3x the median
  badTimeIntervals: number; // non-increasing timestamps
  resetPortIntervals: number; // a counter went backwards for this port
  invalidPortIntervals: number; // an unparseable counter for this port
  missingPortIntervals: number; // the port was absent from the previous snapshot
}

const round = (n: number, digits: number) => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};

// Median spacing in seconds of consecutive timestamps (ignoring non-increasing pairs), and how many
// intervals it is based on. Used for the ORIGINAL stored snapshots and for the thinned ones.
export const intervalStats = (times: Date[]): { medianSeconds: number | null; intervals: number } => {
  const gaps: number[] = [];
  for (let i = 1; i < times.length; i++) {
    const d = (times[i]!.getTime() - times[i - 1]!.getTime()) / 1000;
    if (d > 0) gaps.push(d);
  }
  return { medianSeconds: median(gaps), intervals: gaps.length };
};

export const buildTraffic = (snapshots: Snapshot[], rangeMs: number) => {
  const medianSec = intervalStats(snapshots.map((s) => s.createdAt)).medianSeconds;
  const gapLimitSec = medianSec === null ? 0 : medianSec * GAP_FACTOR;
  const skipped: SkipCounts = { gapIntervals: 0, badTimeIntervals: 0, resetPortIntervals: 0, invalidPortIntervals: 0, missingPortIntervals: 0 };

  const byPort = new Map<string, IntervalPoint[]>();

  for (let i = 1; i < snapshots.length; i++) {
    const prev = snapshots[i - 1]!;
    const curr = snapshots[i]!;
    const dt = (curr.createdAt.getTime() - prev.createdAt.getTime()) / 1000;
    const prevByPort = new Map(prev.stats.map((s) => [s.port, s]));
    if (dt <= 0) {
      skipped.badTimeIntervals++;
      continue;
    }
    if (dt > gapLimitSec) {
      skipped.gapIntervals++;
      continue;
    }
    for (const c of curr.stats) {
      const p = prevByPort.get(c.port);
      if (!p) {
        skipped.missingPortIntervals++;
        continue;
      }
      const deltas = {
        rxBytes: counterDelta(p.rxBytes, c.rxBytes),
        txBytes: counterDelta(p.txBytes, c.txBytes),
        rxPackets: counterDelta(p.rxPackets, c.rxPackets),
        txPackets: counterDelta(p.txPackets, c.txPackets),
      };
      // One bad counter makes the whole interval unreliable (a reset zeroes them all): skip it.
      const all = Object.values(deltas);
      if (all.includes("reset")) {
        skipped.resetPortIntervals++;
        continue;
      }
      if (all.includes("invalid")) {
        skipped.invalidPortIntervals++;
        continue;
      }
      const mbps = (d: Delta) => (typeof d === "object" ? (Number(d.value) * 8) / dt / 1_000_000 : null);
      const pps = (d: Delta) => (typeof d === "object" ? Number(d.value) / dt : null);
      const point: IntervalPoint = {
        t: curr.createdAt.getTime(),
        dt,
        rxMbps: mbps(deltas.rxBytes),
        txMbps: mbps(deltas.txBytes),
        rxPps: pps(deltas.rxPackets),
        txPps: pps(deltas.txPackets),
      };
      const list = byPort.get(c.port) ?? [];
      list.push(point);
      byPort.set(c.port, list);
    }
  }

  // Buckets: a regular grid from the first to the last interval; a bucket without a valid value is null.
  const bucketMs = chooseBucketMs(rangeMs, medianSec === null ? null : medianSec * 1000);
  // Plain loop (not Math.min(...array)): spreading 100,000+ values throws RangeError on large switches.
  let minT = Infinity;
  let maxT = -Infinity;
  for (const points of byPort.values()) {
    for (const p of points) {
      if (p.t < minT) minT = p.t;
      if (p.t > maxT) maxT = p.t;
    }
  }
  const hasPoints = minT <= maxT;
  const first = hasPoints ? Math.floor(minT / bucketMs) * bucketMs : 0;
  const last = hasPoints ? Math.floor(maxT / bucketMs) * bucketMs : -1;
  const bucketCount = hasPoints ? (last - first) / bucketMs + 1 : 0;
  const buckets = Array.from({ length: bucketCount }, (_, i) => new Date(first + i * bucketMs).toISOString());

  const series = [...byPort.entries()].map(([port, points]) => {
    const acc: Record<Metric, { sum: number; n: number }[]> = {
      rxMbps: Array.from({ length: bucketCount }, () => ({ sum: 0, n: 0 })),
      txMbps: Array.from({ length: bucketCount }, () => ({ sum: 0, n: 0 })),
      rxPps: Array.from({ length: bucketCount }, () => ({ sum: 0, n: 0 })),
      txPps: Array.from({ length: bucketCount }, () => ({ sum: 0, n: 0 })),
    };
    for (const p of points) {
      const idx = Math.floor((Math.floor(p.t / bucketMs) * bucketMs - first) / bucketMs);
      for (const m of METRICS) {
        const v = p[m];
        if (v !== null) {
          acc[m][idx]!.sum += v;
          acc[m][idx]!.n += 1;
        }
      }
    }
    const col = (m: Metric, digits: number) => acc[m].map((a) => (a.n ? round(a.sum / a.n, digits) : null));
    return { port, rxMbps: col("rxMbps", 3), txMbps: col("txMbps", 3), rxPps: col("rxPps", 2), txPps: col("txPps", 2) };
  });

  // Average (time-weighted) and peak come from the raw valid intervals, not from the buckets.
  const stats = new Map<string, { avg: Record<Metric, number | null>; peak: Record<Metric, { value: number; at: string } | null>; intervals: number }>();
  for (const [port, points] of byPort) {
    const avg = {} as Record<Metric, number | null>;
    const peak = {} as Record<Metric, { value: number; at: string } | null>;
    for (const m of METRICS) {
      let weighted = 0;
      let seconds = 0;
      let best: { value: number; at: number } | null = null;
      for (const p of points) {
        const v = p[m];
        if (v === null) continue;
        weighted += v * p.dt;
        seconds += p.dt;
        if (!best || v > best.value) best = { value: v, at: p.t };
      }
      avg[m] = seconds > 0 ? round(weighted / seconds, 3) : null;
      peak[m] = best ? { value: round(best.value, 3), at: new Date(best.at).toISOString() } : null;
    }
    stats.set(port, { avg, peak, intervals: points.length });
  }

  return {
    usedIntervalSeconds: medianSec === null ? null : round(medianSec, 1), // spacing of the snapshots actually used
    bucketSeconds: bucketMs / 1000,
    skipped,
    buckets,
    series,
    stats,
  };
};

// Snapshot limit for a read, lowered when the device reports many interfaces so that
// snapshots x interfaces stays under MAX_INTERFACE_ROWS (25 % headroom for ports that came and went).
export const snapshotLimitFor = (mode: "all" | "one", portCount: number): number => {
  if (mode === "one") return SNAPSHOT_LIMIT_ONE;
  if (portCount <= 0) return SNAPSHOT_LIMIT_ALL;
  return Math.max(100, Math.min(SNAPSHOT_LIMIT_ALL, Math.floor(MAX_INTERFACE_ROWS / Math.ceil(portCount * 1.25))));
};

export const STAT_CHUNK = 500;
export type StatRow = RawStat & { telemetryId: string };

// Reads interface rows for the given snapshot ids (oldest -> newest) in chunks, NEWEST first, and keeps
// only chunks that fit completely under `capRows`. A snapshot is therefore never half-read, and the
// retained snapshots are always one contiguous, most-recent block; the rest is reported as dropped.
export const collectStats = async (
  ids: string[],
  capRows: number,
  chunkSize: number,
  fetchChunk: (chunkIds: string[], take: number) => Promise<StatRow[]>,
) => {
  const byTelemetry = new Map<string, RawStat[]>();
  const complete = new Set<string>();
  let rows = 0;
  for (let end = ids.length; end > 0; end -= chunkSize) {
    const remaining = capRows - rows;
    if (remaining <= 0) break;
    const chunk = ids.slice(Math.max(0, end - chunkSize), end);
    const got = await fetchChunk(chunk, remaining + 1); // +1 only to detect "does not fit"
    if (got.length > remaining) break;
    rows += got.length;
    for (const r of got) {
      const list = byTelemetry.get(r.telemetryId) ?? [];
      list.push(r);
      byTelemetry.set(r.telemetryId, list);
    }
    for (const id of chunk) complete.add(id);
  }
  return { byTelemetry, complete, rows };
};

// Natural port order: gigabitEthernet0/2 before gigabitEthernet0/10.
const portCompare = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true });

export const getTraffic = asyncHandlers(async (req: newReq, res: Response) => {
  const deviceId = req.params.id;
  if (!deviceId) throw new ApiError(400, "Missing route parameter: id");

  const rangeParam = req.query.range === undefined ? "24h" : req.query.range;
  if (typeof rangeParam !== "string" || !RANGE_KEYS.includes(rangeParam))
    throw new ApiError(400, `Invalid range: use ${RANGE_KEYS.join(", ")}`);
  const range = rangeParam as TrafficRange;

  const portParam = req.query.port === undefined ? "all" : req.query.port;
  if (typeof portParam !== "string" || (portParam !== "all" && !PORT_RE.test(portParam)))
    throw new ApiError(400, "Invalid port: use all or a port name such as gigabitEthernet0/7");

  const device = await verifyDeviceAccess(req, deviceId);

  const to = new Date();
  const from = new Date(to.getTime() - TRAFFIC_RANGES[range]);

  // Ports the device reports now (for the selector and the table), independent of the window.
  const latest = await prisma.telemetry.findFirst({
    where: { deviceId: device.id },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true, interfaceStats: { select: { port: true, status: true, rxBytes: true, txBytes: true, rxPackets: true, txPackets: true } } },
  });
  const latestByPort = new Map((latest?.interfaceStats ?? []).map((s) => [s.port, s]));
  const availablePorts = [...latestByPort.keys()].sort(portCompare);

  // 1) cheap id + time list of the window, newest MAX_SNAPSHOTS
  const windowRows = await prisma.telemetry.findMany({
    where: { deviceId: device.id, createdAt: { gte: from, lte: to } },
    select: { id: true, createdAt: true },
    orderBy: { createdAt: "desc" },
    take: MAX_SNAPSHOTS,
  });
  windowRows.reverse();
  const windowCapped = windowRows.length >= MAX_SNAPSHOTS;

  // 2) thin if needed, then read only the needed interface rows in complete-snapshot chunks
  const storedInterval = intervalStats(windowRows.map((r) => r.createdAt)); // BEFORE thinning
  const { used: thinned, stride } = thinSnapshots(windowRows, snapshotLimitFor(portParam === "all" ? "all" : "one", latestByPort.size));
  const { byTelemetry, complete } = thinned.length
    ? await collectStats(
        thinned.map((u) => u.id),
        MAX_INTERFACE_ROWS,
        STAT_CHUNK,
        (chunkIds, take) =>
          prisma.interfaceStat.findMany({
            where: { telemetryId: { in: chunkIds }, ...(portParam === "all" ? {} : { port: portParam }) },
            select: { telemetryId: true, port: true, status: true, rxBytes: true, txBytes: true, rxPackets: true, txPackets: true },
            orderBy: [{ telemetryId: "asc" }, { port: "asc" }],
            take,
          }),
      )
    : { byTelemetry: new Map<string, RawStat[]>(), complete: new Set<string>() };
  const used = thinned.filter((u) => complete.has(u.id));
  const dropped = thinned.length - used.length;

  const snapshots: Snapshot[] = used.map((u) => ({ createdAt: u.createdAt, stats: byTelemetry.get(u.id) ?? [] }));
  const result = buildTraffic(snapshots, TRAFFIC_RANGES[range]);

  const portSet = new Set<string>([...(portParam === "all" ? availablePorts : latestByPort.has(portParam) ? [portParam] : []), ...result.stats.keys()]);
  const ports = [...portSet].sort(portCompare).map((port) => {
    const cur = latestByPort.get(port);
    const st = result.stats.get(port);
    return {
      port,
      status: cur?.status ?? null,
      counters: cur ? { rxBytes: cur.rxBytes, txBytes: cur.txBytes, rxPackets: cur.rxPackets, txPackets: cur.txPackets } : null,
      validIntervals: st?.intervals ?? 0,
      avg: st?.avg ?? null,
      peak: st?.peak ?? null,
    };
  });

  // Summary cards: the busiest single port (never a sum of ports).
  const pick = (kind: "avg" | "peak", m: "rxMbps" | "txMbps") => {
    let best: { value: number; port: string; at: string | null } | null = null;
    for (const p of ports) {
      const v = kind === "avg" ? p.avg?.[m] ?? null : p.peak?.[m]?.value ?? null;
      if (v !== null && (!best || v > best.value)) best = { value: v, port: p.port, at: kind === "peak" ? p.peak?.[m]?.at ?? null : null };
    }
    return best;
  };

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        device: { id: device.id, name: device.name },
        range,
        port: portParam,
        portFound: portParam === "all" || latestByPort.has(portParam) || byTelemetry.size > 0,
        from: from.toISOString(),
        to: to.toISOString(),
        // Spacing of the ORIGINAL stored snapshots in the window (null = fewer than 2 stored samples).
        sampleIntervalSeconds: storedInterval.medianSeconds === null ? null : Math.round(storedInterval.medianSeconds * 10) / 10,
        sampleIntervalSamples: storedInterval.intervals, // how many intervals that median is based on
        usedIntervalSeconds: result.usedIntervalSeconds, // spacing after thinning / dropping
        bucketSeconds: result.bucketSeconds,
        snapshots: { inWindow: windowRows.length, used: used.length, stride, dropped },
        coveredFrom: used[0]?.createdAt.toISOString() ?? null,
        // true = part of the requested period is missing (older samples not read, or newest-first read stopped)
        truncated: windowCapped || dropped > 0,
        thinned: stride > 1,
        skipped: result.skipped,
        availablePorts,
        buckets: result.buckets,
        series: result.series,
        ports,
        summary: {
          avgRxMbps: pick("avg", "rxMbps"),
          peakRxMbps: pick("peak", "rxMbps"),
          avgTxMbps: pick("avg", "txMbps"),
          peakTxMbps: pick("peak", "txMbps"),
        },
      },
      "Traffic history fetched",
    ),
  );
});
