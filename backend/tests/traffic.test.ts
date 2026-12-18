// Run: npx tsx --test tests/traffic.test.ts   (from backend/)
// Prisma is stubbed: no database, MQTT or switch is used.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import prisma from "../src/db/client.ts";
import {
  getTraffic, buildTraffic, chooseBucketMs, thinSnapshots, parseCounter, median,
  MAX_SNAPSHOTS, MAX_INTERFACE_ROWS, SNAPSHOT_LIMIT_ALL, SNAPSHOT_LIMIT_ONE, intervalStats, snapshotLimitFor, collectStats,
  type Snapshot, type RawStat, type StatRow,
} from "../src/controllers/trafficController.ts";

const db = prisma as any;

// ── stub data ─────────────────────────────────────────────────────────────────
const devices = [
  { id: "dA1", serialNumber: "SA1", name: "A1", organizationId: "orgA", assignedToId: "uA" },
  { id: "dA2", serialNumber: "SA2", name: "A2", organizationId: "orgA", assignedToId: null },
  { id: "dB1", serialNumber: "SB1", name: "B1", organizationId: "orgB", assignedToId: "uB" },
];
const P7 = "gigabitEthernet0/7";
const P8 = "gigabitEthernet0/8";
const T0 = Date.UTC(2026, 0, 1, 12, 0, 0);

let telemetry: { id: string; createdAt: Date }[] = [];
let stats: any[] = []; // each has telemetryId
let latestPorts: any[] = [];
const q = { telemetryFirst: [] as any[], telemetryMany: [] as any[], statMany: [] as any[] };

db.device.findFirst = async (a: any) => {
  const ids: string[] = a.where.OR.map((o: any) => o.id ?? o.serialNumber);
  return devices.find((d) => ids.includes(d.id) || ids.includes(d.serialNumber)) ?? null;
};
db.telemetry.findFirst = async (a: any) => {
  q.telemetryFirst.push(a);
  return latestPorts.length ? { createdAt: new Date(), interfaceStats: latestPorts } : null;
};
db.telemetry.findMany = async (a: any) => {
  q.telemetryMany.push(a);
  return [...telemetry].reverse(); // newest first, like orderBy desc
};
db.interfaceStat.findMany = async (a: any) => {
  q.statMany.push(a);
  const ids = new Set<string>(a.where.telemetryId.in);
  return stats.filter((s) => ids.has(s.telemetryId) && (a.where.port === undefined || s.port === a.where.port)).slice(0, a.take);
};

const stat = (port: string, rx: string | bigint, tx: string | bigint, rp: string | bigint = "0", tp: string | bigint = "0", status = "up"): RawStat => ({
  port, status, rxBytes: String(rx), txBytes: String(tx), rxPackets: String(rp), txPackets: String(tp),
});
const snap = (sec: number, ...s: RawStat[]): Snapshot => ({ createdAt: new Date(T0 + sec * 1000), stats: s });

// 20 snapshots, 30 s apart, p7 = 3.75 MB/30 s = 1 Mbps rx, 0.5 Mbps tx; p8 busier (2x).
const seed = () => {
  telemetry = [];
  stats = [];
  const now = Date.now();
  for (let i = 0; i < 20; i++) {
    const id = `t${i}`;
    telemetry.push({ id, createdAt: new Date(now - (20 - i) * 30_000) });
    stats.push({ telemetryId: id, ...stat(P7, i * 3_750_000, i * 1_875_000, i * 100, i * 50) });
    stats.push({ telemetryId: id, ...stat(P8, i * 7_500_000, i * 3_750_000, i * 200, i * 100) });
  }
  latestPorts = [stat(P7, 1, 1), stat(P8, 1, 1, "1", "1", "down")];
};
const originalStatMany = db.interfaceStat.findMany;
beforeEach(() => {
  db.interfaceStat.findMany = originalStatMany; // tests below may replace the stub
  q.telemetryFirst.length = q.telemetryMany.length = q.statMany.length = 0;
  seed();
});

const SUPER = { id: "uS", role: "SUPERADMIN", orgs: null };
const ADMIN_A = { id: "uAd", role: "ADMIN", orgs: { id: "orgA" } };
const USER_A = { id: "uA", role: "USER", orgs: { id: "orgA" } };

const call = (user: unknown, id: string, query: any = {}) =>
  new Promise<{ out?: any; err?: any }>((resolve) => {
    const res = { status: () => ({ json: (out: any) => resolve({ out }) }) };
    (getTraffic as any)({ user, params: { id }, query }, res, (err: any) => resolve({ err }));
  });
const queries = () => q.telemetryFirst.length + q.telemetryMany.length + q.statMany.length;

// ── access control ────────────────────────────────────────────────────────────
test("SUPERADMIN reads any device; ADMIN own organisation; USER assigned device", async () => {
  assert.equal((await call(SUPER, "dB1")).err, undefined);
  assert.equal((await call(ADMIN_A, "dA2")).err, undefined);
  assert.equal((await call(ADMIN_A, "SA1")).err, undefined);
  assert.equal((await call(USER_A, "dA1")).err, undefined);
});
test("ADMIN and USER are refused outside their scope", async () => {
  assert.equal((await call(ADMIN_A, "dB1")).err.statusCode, 403);
  assert.equal((await call(USER_A, "dA2")).err.statusCode, 403);
  assert.equal((await call(USER_A, "dB1")).err.statusCode, 403);
});
test("unknown role, ADMIN without organisation, anonymous and unknown device fail closed", async () => {
  assert.equal((await call({ id: "x", role: "AUDITOR", orgs: { id: "orgA" } }, "dA1")).err.statusCode, 403);
  assert.equal((await call({ id: "x", role: "ADMIN", orgs: null }, "dA1")).err.statusCode, 403);
  assert.equal((await call({ id: "x", role: "ADMIN", orgs: { id: "" } }, "dA1")).err.statusCode, 403);
  assert.equal((await call(undefined, "dA1")).err.statusCode, 401);
  assert.equal((await call(SUPER, "nope")).err.statusCode, 404);
});
test("no telemetry query runs when access is denied", async () => {
  await call(ADMIN_A, "dB1");
  await call(USER_A, "dA2");
  await call({ id: "x", role: "AUDITOR", orgs: { id: "orgA" } }, "dA1");
  await call({ id: "x", role: "ADMIN", orgs: null }, "dA1");
  assert.equal(queries(), 0);
});

// ── validation ────────────────────────────────────────────────────────────────
test("range defaults to 24h; 4h, 24h and 7d accepted", async () => {
  assert.equal((await call(SUPER, "dA1")).out.data.range, "24h");
  for (const r of ["4h", "24h", "7d"]) assert.equal((await call(SUPER, "dA1", { range: r })).out.data.range, r);
});
test("invalid ranges and ports are rejected before any query", async () => {
  for (const range of ["30d", "1h", "", "7D", ["7d"], "custom"]) assert.equal((await call(SUPER, "dA1", { range })).err?.statusCode, 400, JSON.stringify(range));
  for (const port of ["", "../etc/passwd", "gigabitEthernet0/7;DROP TABLE", "Gi0/7 ", "0/7", "gigabitEthernet", ["all"], "a".repeat(80)])
    assert.equal((await call(SUPER, "dA1", { port })).err?.statusCode, 400, JSON.stringify(port));
  assert.equal(queries(), 0);
});
test("valid long port names are accepted", async () => {
  for (const port of ["all", P7, "tenGigabitEthernet0/9", "gigabitEthernet1/0/24"]) assert.equal((await call(SUPER, "dA1", { port })).err, undefined, port);
});

// ── bounded query ─────────────────────────────────────────────────────────────
test("queries are bounded: window <= 7 days, row caps, only needed columns", async () => {
  await call(SUPER, "dA1", { range: "7d", port: P7 });
  const w = q.telemetryMany[0];
  assert.equal(w.where.createdAt.lte.getTime() - w.where.createdAt.gte.getTime(), 7 * 24 * 3600 * 1000);
  assert.equal(w.take, MAX_SNAPSHOTS);
  assert.deepEqual(Object.keys(w.select).sort(), ["createdAt", "id"]);
  const s = q.statMany[0];
  assert.equal(s.take, MAX_INTERFACE_ROWS + 1); // remaining cap + 1 (only to detect "does not fit")
  assert.deepEqual(s.orderBy, [{ telemetryId: "asc" }, { port: "asc" }]); // deterministic order
  assert.equal(s.where.port, P7);
  assert.ok(Array.isArray(s.where.telemetryId.in));
  assert.equal(s.select.macAddress, undefined);
});
test("a very long history is thinned to evenly spaced snapshots (newest kept)", () => {
  const items = Array.from({ length: 5000 }, (_, i) => i);
  const { used, stride } = thinSnapshots(items, SNAPSHOT_LIMIT_ALL);
  assert.ok(used.length <= SNAPSHOT_LIMIT_ALL);
  assert.equal(stride, 3);
  assert.equal(used[used.length - 1], 4999);
  assert.deepEqual(thinSnapshots([1, 2, 3], 10), { used: [1, 2, 3], stride: 1 });
});
test("truncated is reported when the 30,000-snapshot window cap is hit; not otherwise", async () => {
  telemetry = Array.from({ length: MAX_SNAPSHOTS }, (_, i) => ({ id: `x${i}`, createdAt: new Date(T0 + i * 1000) }));
  stats = [];
  const r = await call(SUPER, "dA1", { port: P7 });
  assert.equal(r.out.data.truncated, true);
  assert.equal(r.out.data.thinned, true);
  seed();
  const ok = (await call(SUPER, "dA1")).out.data;
  assert.equal(ok.truncated, false);
  assert.equal(ok.snapshots.dropped, 0);
});

// ── controller behaviour ─────────────────────────────────────────────────────
test("All ports keeps each port separate and never sums them", async () => {
  const d = (await call(SUPER, "dA1")).out.data;
  assert.deepEqual(d.series.map((s: any) => s.port).sort(), [P7, P8]);
  const p7 = d.ports.find((p: any) => p.port === P7);
  const p8 = d.ports.find((p: any) => p.port === P8);
  assert.equal(p7.avg.rxMbps, 1);
  assert.equal(p8.avg.rxMbps, 2); // not 3
  assert.equal(p7.avg.txMbps, 0.5);
  assert.deepEqual(d.availablePorts, [P7, P8]);
});
test("summary cards use the busiest single port with its name", async () => {
  const s = (await call(SUPER, "dA1")).out.data.summary;
  assert.equal(s.avgRxMbps.value, 2);
  assert.equal(s.avgRxMbps.port, P8);
  assert.equal(s.peakTxMbps.value, 1);
  assert.ok(s.peakRxMbps.at);
});
test("a selected port returns only that port", async () => {
  const d = (await call(SUPER, "dA1", { port: P7 })).out.data;
  assert.deepEqual(d.series.map((s: any) => s.port), [P7]);
  assert.deepEqual(d.ports.map((p: any) => p.port), [P7]);
  assert.equal(d.portFound, true);
});
test("a port that is not in history is reported as not found", async () => {
  const d = (await call(SUPER, "dA1", { port: "gigabitEthernet0/99" })).out.data;
  assert.equal(d.portFound, false);
  assert.deepEqual(d.series, []);
  assert.deepEqual(d.ports, []);
});
test("a device with no telemetry gives an honest empty result", async () => {
  telemetry = [];
  stats = [];
  latestPorts = [];
  const d = (await call(SUPER, "dA1")).out.data;
  assert.deepEqual([d.buckets, d.series, d.ports, d.availablePorts], [[], [], [], []]);
  assert.equal(d.sampleIntervalSeconds, null);
  assert.deepEqual(d.summary, { avgRxMbps: null, peakRxMbps: null, avgTxMbps: null, peakTxMbps: null });
  assert.equal(d.truncated, false);
});

// ── calculations ──────────────────────────────────────────────────────────────
test("Mbps and packets per second from cumulative counters", () => {
  const r = buildTraffic([snap(0, stat(P7, 0, 0, 0, 0)), snap(30, stat(P7, 3_750_000, 1_875_000, 300, 150))], 4 * 3600_000);
  const s = r.series[0]!;
  assert.equal(r.stats.get(P7)!.avg.rxMbps, 1);
  assert.equal(r.stats.get(P7)!.avg.txMbps, 0.5);
  assert.equal(r.stats.get(P7)!.avg.rxPps, 10);
  assert.equal(r.stats.get(P7)!.avg.txPps, 5);
  assert.equal(s.rxMbps.filter((v) => v !== null).length, 1);
});
test("counters beyond 2^53 are subtracted as BigInt, not as lossy numbers", () => {
  // 2^62+1 and +1000: Number() would round both to multiples of 1024 and give 0 or 1024.
  const a = 4611686018427387905n;
  const r = buildTraffic([snap(0, stat(P7, 0, 0, a, a)), snap(10, stat(P7, 0, 0, a + 1000n, a + 1000n))], 3600_000);
  assert.equal(r.stats.get(P7)!.avg.rxPps, 100);
  assert.equal(r.stats.get(P7)!.avg.txPps, 100);
  assert.equal(parseCounter("18446744073709551615"), 18446744073709551615n);
});
test("a counter reset skips the interval (never 0) and the next interval is valid again", () => {
  const r = buildTraffic(
    [snap(0, stat(P7, 1_000_000_000, 0)), snap(30, stat(P7, 1_003_750_000, 0)), snap(60, stat(P7, 500, 0)), snap(90, stat(P7, 3_750_500, 0))],
    3600_000,
  );
  assert.equal(r.skipped.resetPortIntervals, 1);
  assert.equal(r.stats.get(P7)!.intervals, 2);
  assert.equal(r.stats.get(P7)!.avg.rxMbps, 1);
  const all = r.series[0]!.rxMbps.filter((v): v is number => v !== null);
  assert.ok(all.every((v) => v > 0));
});
test("missing, invalid and negative counter values skip the interval", () => {
  const bad = ["abc", "", "-5", "1.5", "1e3", "NaN", " 7"];
  for (const b of bad) {
    const r = buildTraffic([snap(0, stat(P7, 0, 0)), snap(30, stat(P7, b, 0))], 3600_000);
    assert.equal(r.skipped.invalidPortIntervals, 1, b);
    assert.equal(r.series.length, 0, b);
  }
  const nulls = buildTraffic([snap(0, stat(P7, 0, 0)), snap(30, { port: P7, status: "up", rxBytes: null, txBytes: undefined, rxPackets: "1", txPackets: "1" } as any)], 3600_000);
  assert.equal(nulls.skipped.invalidPortIntervals, 1);
});
test("a port missing from a sample is skipped, not zero", () => {
  const r = buildTraffic(
    [snap(0, stat(P7, 0, 0), stat(P8, 0, 0)), snap(30, stat(P7, 3_750_000, 0)), snap(60, stat(P7, 7_500_000, 0), stat(P8, 9_000_000, 0)), snap(90, stat(P7, 11_250_000, 0), stat(P8, 12_750_000, 0))],
    3600_000,
  );
  // P8: absent at 30 s (interval 0->30 has no current value), absent in previous at 60 s (missingPort), valid 60->90
  assert.equal(r.skipped.missingPortIntervals, 1);
  assert.equal(r.stats.get(P8)!.intervals, 1);
  assert.equal(r.stats.get(P8)!.avg.rxMbps, 1);
  assert.equal(r.stats.get(P7)!.intervals, 3);
});
test("an outage gap (> 3x the median interval) is skipped, producing a chart gap", () => {
  const s = [snap(0, stat(P7, 0, 0)), snap(30, stat(P7, 3_750_000, 0)), snap(60, stat(P7, 7_500_000, 0)), snap(90, stat(P7, 11_250_000, 0)), snap(1090, stat(P7, 900_000_000, 0)), snap(1120, stat(P7, 903_750_000, 0))];
  const r = buildTraffic(s, 4 * 3600_000);
  assert.equal(r.usedIntervalSeconds, 30);
  assert.equal(r.skipped.gapIntervals, 1);
  assert.equal(r.stats.get(P7)!.intervals, 4);
  assert.equal(r.stats.get(P7)!.peak.rxMbps!.value, 1); // the 1000 s jump is not a spike
  assert.ok(r.series[0]!.rxMbps.includes(null), "gap shows as null buckets");
});
test("non-increasing timestamps are skipped", () => {
  const r = buildTraffic([snap(0, stat(P7, 0, 0)), snap(0, stat(P7, 100, 0)), snap(30, stat(P7, 3_750_100, 0))], 3600_000);
  assert.equal(r.skipped.badTimeIntervals, 1);
});
test("sampling interval is the median of the stored timestamps", () => {
  assert.equal(median([30, 30, 31, 30, 600]), 30);
  assert.equal(median([]), null);
  const r = buildTraffic([snap(0, stat(P7, 0, 0)), snap(30, stat(P7, 1, 0)), snap(61, stat(P7, 2, 0)), snap(91, stat(P7, 3, 0))], 3600_000);
  assert.equal(r.usedIntervalSeconds, 30); // intervals 30, 31, 30
});
test("bucket size adapts to the range and the real sampling interval", () => {
  const m = 60_000;
  assert.equal(chooseBucketMs(4 * 3600_000, 30_000), 2 * m);
  assert.equal(chooseBucketMs(24 * 3600_000, 30_000), 15 * m);
  assert.equal(chooseBucketMs(7 * 24 * 3600_000, 30_000), 120 * m);
  assert.equal(chooseBucketMs(4 * 3600_000, 3600_000), 60 * m); // hourly telemetry
  assert.equal(chooseBucketMs(4 * 3600_000, null), 2 * m);
});
test("average and peak come from raw intervals, not from bucket averages", () => {
  // three intervals inside one 2-minute bucket: 1, 1 and 4 Mbps over 30 s each; one more at 8 Mbps over 10 s.
  const mb = (mbps: number, sec: number) => BigInt(Math.round((mbps * 1_000_000 * sec) / 8));
  let c = 0n;
  const snaps = [snap(0, stat(P7, c, 0))];
  let t = 0;
  for (const [mbps, sec] of [[1, 30], [1, 30], [4, 30], [8, 10]] as const) {
    c += mb(mbps, sec);
    t += sec;
    snaps.push(snap(t, stat(P7, c, 0)));
  }
  const r = buildTraffic(snaps, 4 * 3600_000);
  const st = r.stats.get(P7)!;
  assert.equal(st.peak.rxMbps!.value, 8);
  // time-weighted: (1*30+1*30+4*30+8*10)/100 = 2.6
  assert.equal(st.avg.rxMbps, 2.6);
  const bucketed = r.series[0]!.rxMbps.filter((v): v is number => v !== null);
  assert.ok(Math.max(...bucketed) < 8, "bucket average hides the real peak");
});

// ── review fixes ──────────────────────────────────────────────────────────────

test("B1: 160 ports x 1,200 intervals (192,000 points) no longer crashes", () => {
  const ports = Array.from({ length: 160 }, (_, i) => `gigabitEthernet0/${i + 1}`);
  const snaps: Snapshot[] = Array.from({ length: 1201 }, (_, n) => snap(n * 30, ...ports.map((p) => stat(p, n * 3_750_000, n * 1_875_000, n * 100, n * 50))));
  const r = buildTraffic(snaps, 24 * 3600_000);
  assert.equal(r.series.length, 160);
  assert.equal(r.stats.get(ports[0]!)!.intervals, 1200);
  assert.equal(r.stats.get(ports[159]!)!.avg.rxMbps, 1);
  assert.ok(r.buckets.length > 0 && r.buckets.length < 400);
});

test("B2: one outage on many ports counts as ONE gap; missing-port counts stay per port", () => {
  const ports = Array.from({ length: 12 }, (_, i) => `gigabitEthernet0/${i + 1}`);
  const at = (sec: number, n: number) => snap(sec, ...ports.map((p) => stat(p, n * 3_750_000, 0)));
  const r = buildTraffic([at(0, 0), at(30, 1), at(60, 2), at(90, 3), at(2000, 70), at(2030, 71)], 4 * 3600_000);
  assert.equal(r.skipped.gapIntervals, 1);
  assert.equal(r.skipped.missingPortIntervals, 0);
  assert.equal(r.skipped.resetPortIntervals, 0);
  const missing = buildTraffic([snap(0, stat(P7, 0, 0), stat(P8, 0, 0)), snap(30, stat(P7, 3_750_000, 0), stat(P8, 3_750_000, 0)), snap(60, stat(P7, 7_500_000, 0), stat(P8, 7_500_000, 0), stat("gigabitEthernet0/9", 5, 0))], 3600_000);
  assert.equal(missing.skipped.missingPortIntervals, 1);
  assert.equal(missing.skipped.gapIntervals, 0);
});

test("B3: the reported sampling interval comes from the original stored snapshots, not the thinned ones", async () => {
  const now = Date.now();
  telemetry = Array.from({ length: 5000 }, (_, i) => ({ id: `y${i}`, createdAt: new Date(now - (5000 - i) * 30_000) }));
  stats = telemetry.map((t, i) => ({ telemetryId: t.id, ...stat(P7, i * 1000, i * 500, i, i) }));
  latestPorts = [stat(P7, 1, 1)];
  const d = (await call(SUPER, "dA1", { range: "7d" })).out.data;
  assert.equal(d.sampleIntervalSeconds, 30); // stored spacing
  assert.equal(d.sampleIntervalSamples, 4999);
  assert.equal(d.thinned, true);
  assert.ok(d.snapshots.stride > 1);
  assert.ok(d.usedIntervalSeconds >= 30 * d.snapshots.stride - 1); // thinned spacing is reported separately
  assert.notEqual(d.usedIntervalSeconds, d.sampleIntervalSeconds);
});
test("B3: interval is unavailable for fewer than 2 stored samples and flagged as thin for few", async () => {
  assert.deepEqual(intervalStats([]), { medianSeconds: null, intervals: 0 });
  assert.deepEqual(intervalStats([new Date(T0)]), { medianSeconds: null, intervals: 0 });
  assert.deepEqual(intervalStats([new Date(T0), new Date(T0 + 30_000), new Date(T0 + 30_000)]), { medianSeconds: 30, intervals: 1 });
  telemetry = [{ id: "only", createdAt: new Date(Date.now() - 60_000) }];
  stats = [{ telemetryId: "only", ...stat(P7, 1, 1) }];
  const d = (await call(SUPER, "dA1")).out.data;
  assert.equal(d.sampleIntervalSeconds, null);
  assert.equal(d.sampleIntervalSamples, 0);
});

test("query cap: the snapshot limit shrinks for many interfaces so rows stay under the cap", () => {
  assert.equal(snapshotLimitFor("all", 10), SNAPSHOT_LIMIT_ALL);
  assert.equal(snapshotLimitFor("all", 96), Math.floor(MAX_INTERFACE_ROWS / 120)); // 96 ports + 25 % headroom -> 1,666 snapshots
  assert.ok(snapshotLimitFor("all", 96) * Math.ceil(96 * 1.25) <= MAX_INTERFACE_ROWS);
  assert.ok(snapshotLimitFor("all", 300) * Math.ceil(300 * 1.25) <= MAX_INTERFACE_ROWS);
  assert.equal(snapshotLimitFor("all", 0), SNAPSHOT_LIMIT_ALL);
  assert.equal(snapshotLimitFor("one", 300), SNAPSHOT_LIMIT_ONE);
  assert.ok(snapshotLimitFor("all", 100000) >= 100);
});

test("query cap: chunks are read newest first and only complete chunks are kept", async () => {
  const ids = Array.from({ length: 10 }, (_, i) => `s${i}`); // oldest -> newest
  const calls: { ids: string[]; take: number }[] = [];
  const rowsFor = (id: string): StatRow[] => [0, 1, 2].map((n) => ({ telemetryId: id, ...stat(`p${n}`, 1, 1) }));
  const fetch = async (chunk: string[], take: number) => {
    calls.push({ ids: chunk, take });
    return chunk.flatMap(rowsFor).slice(0, take);
  };
  // chunk size 4 -> chunks [s6..s9], [s2..s5], [s0..s1]; cap 20 rows: 12 + 12 > 20 so the 2nd chunk is dropped
  const r = await collectStats(ids, 20, 4, fetch);
  assert.deepEqual([...r.complete].sort(), ["s6", "s7", "s8", "s9"]);
  assert.equal(r.rows, 12);
  assert.equal(calls[0]!.take, 21);
  assert.equal(calls[1]!.take, 9); // remaining 8 + 1
  assert.ok([...r.byTelemetry.values()].every((rows) => rows.length === 3), "no snapshot is half-read");
  // everything fits -> everything kept
  const all = await collectStats(ids, 1000, 4, fetch);
  assert.equal(all.complete.size, 10);
  // nothing fits -> nothing kept (no partial snapshot)
  const none = await collectStats(ids, 5, 4, fetch);
  assert.equal(none.complete.size, 0);
});

test("query cap: the controller reports dropped snapshots and the covered period instead of presenting partial data as complete", async () => {
  // every chunk returns more rows than can fit -> all dropped
  db.interfaceStat.findMany = async (a: any) => Array.from({ length: a.take }, () => ({ telemetryId: "t0", ...stat(P7, 1, 1) }));
  const d = (await call(SUPER, "dA1")).out.data;
  assert.equal(d.truncated, true);
  assert.equal(d.snapshots.used, 0);
  assert.equal(d.snapshots.dropped, 20);
  assert.equal(d.coveredFrom, null);
  assert.deepEqual(d.series, []);
});

test("query cap: when only older chunks are dropped the newest complete block is kept and coveredFrom is set", async () => {
  // 1,200 snapshots x 1 port; stub makes any chunk after the first overflow the cap
  const now = Date.now();
  telemetry = Array.from({ length: 1200 }, (_, i) => ({ id: `z${i}`, createdAt: new Date(now - (1200 - i) * 30_000) }));
  let n = 0;
  db.interfaceStat.findMany = async (a: any) => {
    n++;
    if (n > 1) return Array.from({ length: a.take }, () => ({ telemetryId: "zz", ...stat(P7, 1, 1) }));
    return a.where.telemetryId.in.map((id: string) => ({ telemetryId: id, ...stat(P7, Number(id.slice(1)) * 3_750_000, 0, 1, 1) }));
  };
  const d = (await call(SUPER, "dA1", { port: P7 })).out.data;
  assert.equal(d.truncated, true);
  assert.equal(d.snapshots.used, 500);
  assert.equal(d.snapshots.dropped, 700);
  assert.equal(new Date(d.coveredFrom).getTime(), telemetry[700]!.createdAt.getTime());
  assert.equal(d.ports[0].validIntervals, 499);
});
