import type { Response } from "express";
import prisma from "../db/client.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import ApiError from "../utils/ApiError.js";
import { asyncHandlers } from "../utils/asyncHandler.js";
import type { newReq } from "../schema/types.js";

// GET /api/v1/device/:id/performance?range=4h|24h|7d
// Historical CPU / memory / temperature from the existing Telemetry table (read-only). Values are
// stored as strings, so every one is parsed strictly; a bad value is skipped and counted, never
// turned into 0. Samples are averaged into fixed time buckets on the server.

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

// Maximum window is 7 days. Bucket size keeps every chart at <= 168 points.
export const PERFORMANCE_RANGES = {
  "4h": { ms: 4 * HOUR_MS, bucketMs: 5 * MINUTE_MS },
  "24h": { ms: 24 * HOUR_MS, bucketMs: 15 * MINUTE_MS },
  "7d": { ms: 7 * 24 * HOUR_MS, bucketMs: HOUR_MS },
} as const;
export type PerformanceRange = keyof typeof PERFORMANCE_RANGES;

// Hard cap on rows read. Telemetry arrives about every 30 s (~20,200 rows in 7 days), so this is
// never reached in normal operation; if it is, `truncated` is reported instead of reading more.
export const MAX_SAMPLES = 30_000;

const RANGE_KEYS = Object.keys(PERFORMANCE_RANGES);

// Same device scoping as deviceController / monitorController: SUPERADMIN any device, ADMIN only
// their own organisation, USER only devices assigned to them. Anything else fails closed.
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

// Accepts "45", "45.5", "45%" and "65 C" / "65°C". Anything else (empty, "NaN", "abc") is invalid.
export const parseMetric = (raw: unknown, min: number, max: number): number | null => {
  if (typeof raw !== "string") return null;
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*(?:%|°?\s*C)?\s*$/i.exec(raw);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
};

type Metric = "cpu" | "memory" | "temperature";
const LIMITS: Record<Metric, [number, number]> = { cpu: [0, 100], memory: [0, 100], temperature: [-100, 300] };
const round1 = (n: number) => Math.round(n * 10) / 10;

interface Acc { sum: number; count: number }

export interface PerformanceSample {
  createdAt: Date;
  cpuUsage: string;
  memoryUsage: string;
  temperature: string;
}

// Pure aggregation (exported for tests). `samples` must be ordered oldest -> newest.
export const buildPerformance = (samples: PerformanceSample[], bucketMs: number) => {
  const buckets = new Map<number, Record<Metric, Acc>>();
  const current: Record<Metric, { value: number; at: string } | null> = { cpu: null, memory: null, temperature: null };
  const peak: Record<Metric, { value: number; at: string } | null> = { cpu: null, memory: null, temperature: null };
  let invalid = 0;

  for (const s of samples) {
    const at = s.createdAt.toISOString();
    const key = Math.floor(s.createdAt.getTime() / bucketMs) * bucketMs;
    const values: Record<Metric, number | null> = {
      cpu: parseMetric(s.cpuUsage, ...LIMITS.cpu),
      memory: parseMetric(s.memoryUsage, ...LIMITS.memory),
      temperature: parseMetric(s.temperature, ...LIMITS.temperature),
    };
    for (const metric of Object.keys(values) as Metric[]) {
      const v = values[metric];
      if (v === null) { invalid++; continue; }
      const bucket = buckets.get(key) ?? { cpu: { sum: 0, count: 0 }, memory: { sum: 0, count: 0 }, temperature: { sum: 0, count: 0 } };
      bucket[metric].sum += v;
      bucket[metric].count += 1;
      buckets.set(key, bucket);
      current[metric] = { value: v, at }; // ordered ascending, so the last valid value wins
      if (!peak[metric] || v > peak[metric]!.value) peak[metric] = { value: v, at };
    }
  }

  const points = [...buckets.entries()]
    .sort(([a], [b]) => a - b)
    .map(([key, b]) => ({
      time: new Date(key).toISOString(),
      cpu: b.cpu.count ? round1(b.cpu.sum / b.cpu.count) : null,
      memory: b.memory.count ? round1(b.memory.sum / b.memory.count) : null,
      temperature: b.temperature.count ? round1(b.temperature.sum / b.temperature.count) : null,
    }));

  return { points, summary: { current, peak }, invalidValues: invalid };
};

export const getPerformanceHistory = asyncHandlers(async (req: newReq, res: Response) => {
  const deviceId = req.params.id;
  if (!deviceId) throw new ApiError(400, "Missing route parameter: id");

  const rangeParam = req.query.range === undefined ? "24h" : req.query.range;
  if (typeof rangeParam !== "string" || !RANGE_KEYS.includes(rangeParam)) throw new ApiError(400, `Invalid range: use ${RANGE_KEYS.join(", ")}`);
  const range = rangeParam as PerformanceRange;

  const device = await verifyDeviceAccess(req, deviceId);

  const to = new Date();
  const from = new Date(to.getTime() - PERFORMANCE_RANGES[range].ms);

  // Newest MAX_SAMPLES rows in the window; only the four needed columns (no interface stats).
  const rows = await prisma.telemetry.findMany({
    where: { deviceId: device.id, createdAt: { gte: from, lte: to } },
    select: { createdAt: true, cpuUsage: true, memoryUsage: true, temperature: true },
    orderBy: { createdAt: "desc" },
    take: MAX_SAMPLES,
  });
  rows.reverse();

  const { points, summary, invalidValues } = buildPerformance(rows, PERFORMANCE_RANGES[range].bucketMs);

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        device: { id: device.id, name: device.name },
        range,
        from: from.toISOString(),
        to: to.toISOString(),
        bucketSeconds: PERFORMANCE_RANGES[range].bucketMs / 1000,
        samples: rows.length,
        invalidValues,
        truncated: rows.length >= MAX_SAMPLES,
        points,
        summary,
      },
      "Performance history fetched",
    ),
  );
});
