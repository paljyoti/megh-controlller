// Run: npx tsx --test tests/performance.test.ts   (from backend/)
// Prisma is stubbed: no database, MQTT or switch is used.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import prisma from "../src/db/client.ts";
import { getPerformanceHistory, buildPerformance, parseMetric, MAX_SAMPLES } from "../src/controllers/performanceController.ts";
import { parseTemperature } from "../src/services/monitor/temperatureParser.ts";
import { MONITOR_SECTIONS } from "../src/services/monitor/monitorSections.ts";

const db = prisma as any;
const fx = (n: string) => readFileSync(new URL(`./fixtures/monitor/${n}.txt`, import.meta.url), "utf8");

const devices = [
  { id: "dA1", serialNumber: "SA1", name: "A1", organizationId: "orgA", assignedToId: "uA" },
  { id: "dA2", serialNumber: "SA2", name: "A2", organizationId: "orgA", assignedToId: null },
  { id: "dB1", serialNumber: "SB1", name: "B1", organizationId: "orgB", assignedToId: "uB" },
];
const telemetryQueries: any[] = [];
let rows: any[] = [];
db.device.findFirst = async (a: any) => {
  const ids: string[] = a.where.OR.map((o: any) => o.id ?? o.serialNumber);
  return devices.find((d) => ids.includes(d.id) || ids.includes(d.serialNumber)) ?? null;
};
db.telemetry.findMany = async (a: any) => {
  telemetryQueries.push(a);
  return [...rows];
};
beforeEach(() => {
  telemetryQueries.length = 0;
  rows = [];
});

const SUPER = { id: "uS", role: "SUPERADMIN", orgs: null };
const ADMIN_A = { id: "uAd", role: "ADMIN", orgs: { id: "orgA" } };
const USER_A = { id: "uA", role: "USER", orgs: { id: "orgA" } };

const call = (user: unknown, id: string, query: any = {}) =>
  new Promise<{ out?: any; err?: any }>((resolve) => {
    const res = { status: () => ({ json: (out: any) => resolve({ out }) }) };
    (getPerformanceHistory as any)({ user, params: { id }, query }, res, (err: any) => resolve({ err }));
  });

const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000);

// ── access control ────────────────────────────────────────────────────────────
test("SUPERADMIN reads any device (by id or serial)", async () => {
  assert.equal((await call(SUPER, "dB1")).err, undefined);
  assert.equal((await call(SUPER, "SA1")).err, undefined);
});
test("ADMIN reads own organisation only", async () => {
  assert.equal((await call(ADMIN_A, "dA2")).err, undefined);
  assert.equal((await call(ADMIN_A, "dB1")).err.statusCode, 403);
  assert.equal((await call(ADMIN_A, "SB1")).err.statusCode, 403);
});
test("USER reads only an assigned device", async () => {
  assert.equal((await call(USER_A, "dA1")).err, undefined);
  assert.equal((await call(USER_A, "dA2")).err.statusCode, 403);
  assert.equal((await call(USER_A, "dB1")).err.statusCode, 403);
});
test("fail closed: ADMIN without organisation, unknown role, anonymous, unknown device", async () => {
  assert.equal((await call({ id: "x", role: "ADMIN", orgs: null }, "dA1")).err.statusCode, 403);
  assert.equal((await call({ id: "x", role: "AUDITOR", orgs: { id: "orgA" } }, "dA1")).err.statusCode, 403);
  assert.equal((await call(undefined, "dA1")).err.statusCode, 401);
  assert.equal((await call(SUPER, "nope")).err.statusCode, 404);
});
test("no telemetry query runs when access is denied", async () => {
  await call(USER_A, "dB1");
  await call(ADMIN_A, "dB1");
  assert.equal(telemetryQueries.length, 0);
});

// ── ranges / bounded query ───────────────────────────────────────────────────
test("range defaults to 24h; 4h, 24h and 7d are accepted", async () => {
  assert.equal((await call(SUPER, "dA1")).out.data.range, "24h");
  for (const r of ["4h", "24h", "7d"]) assert.equal((await call(SUPER, "dA1", { range: r })).out.data.range, r);
});
test("invalid or oversized ranges are rejected before any query", async () => {
  for (const range of ["30d", "8d", "1h", "", "custom", ["7d"], "7D"]) {
    const r = await call(SUPER, "dA1", { range });
    assert.equal(r.err?.statusCode, 400, JSON.stringify(range));
  }
  assert.equal(telemetryQueries.length, 0);
});
test("the query is bounded: window <= 7 days, row cap, only needed columns", async () => {
  const r = await call(SUPER, "dA1", { range: "7d" });
  const q = telemetryQueries[0];
  const span = q.where.createdAt.lte.getTime() - q.where.createdAt.gte.getTime();
  assert.equal(span, 7 * 24 * 3600 * 1000);
  assert.equal(q.take, MAX_SAMPLES);
  assert.equal(q.where.deviceId, "dA1");
  assert.deepEqual(Object.keys(q.select).sort(), ["cpuUsage", "createdAt", "memoryUsage", "temperature"]);
  assert.equal(q.include, undefined);
  assert.equal(r.out.data.bucketSeconds, 3600);
});

// ── aggregation, invalid values, empty ───────────────────────────────────────
test("empty result is a normal response with no points and null summary", async () => {
  const r = await call(SUPER, "dA1");
  assert.equal(r.err, undefined);
  assert.deepEqual(r.out.data.points, []);
  assert.deepEqual(r.out.data.summary, { current: { cpu: null, memory: null, temperature: null }, peak: { cpu: null, memory: null, temperature: null } });
  assert.equal(r.out.data.samples, 0);
  assert.equal(r.out.data.truncated, false);
});
test("controller returns buckets, current and peak (rows come newest-first from the DB)", async () => {
  rows = [
    { createdAt: at(1), cpuUsage: "30", memoryUsage: "50", temperature: "66" },
    { createdAt: at(2), cpuUsage: "92", memoryUsage: "40", temperature: "64" },
  ];
  const r = await call(SUPER, "dA1", { range: "4h" });
  const d = r.out.data;
  assert.equal(d.summary.current.cpu.value, 30); // the newest sample
  assert.equal(d.summary.peak.cpu.value, 92);
  assert.equal(d.summary.peak.temperature.value, 66);
  assert.equal(d.samples, 2);
  assert.ok(d.points.length >= 1 && d.points.length <= 2);
});
test("buildPerformance averages per bucket and keeps true peak and latest value", () => {
  const base = Date.UTC(2026, 0, 1, 10, 0, 0);
  const s = (min: number, cpu: string, mem: string, t: string) => ({ createdAt: new Date(base + min * 60_000), cpuUsage: cpu, memoryUsage: mem, temperature: t });
  const out = buildPerformance([s(0, "10", "20", "60"), s(1, "30", "40", "62"), s(6, "50", "60", "64")], 5 * 60_000);
  assert.equal(out.points.length, 2);
  assert.deepEqual([out.points[0]!.cpu, out.points[0]!.memory, out.points[0]!.temperature], [20, 30, 61]);
  assert.equal(out.points[1]!.cpu, 50);
  assert.equal(out.summary.current.cpu!.value, 50);
  assert.equal(out.summary.peak.cpu!.value, 50);
  assert.equal(out.invalidValues, 0);
});
test("invalid values are skipped and counted, never turned into 0", () => {
  const base = Date.UTC(2026, 0, 1, 10, 0, 0);
  const out = buildPerformance(
    [
      { createdAt: new Date(base), cpuUsage: "abc", memoryUsage: "", temperature: "NaN" },
      { createdAt: new Date(base + 1000), cpuUsage: "150", memoryUsage: "-5", temperature: "999" },
      { createdAt: new Date(base + 2000), cpuUsage: "40%", memoryUsage: "55.5", temperature: "65 C" },
    ],
    5 * 60_000,
  );
  assert.equal(out.invalidValues, 6);
  assert.deepEqual([out.points[0]!.cpu, out.points[0]!.memory, out.points[0]!.temperature], [40, 55.5, 65]);
  const allBad = buildPerformance([{ createdAt: new Date(base), cpuUsage: "x", memoryUsage: "y", temperature: "z" }], 60_000);
  assert.deepEqual(allBad.points, []);
  assert.equal(allBad.summary.current.cpu, null);
});
test("parseMetric accepts numbers with optional unit and rejects everything else", () => {
  assert.equal(parseMetric("45", 0, 100), 45);
  assert.equal(parseMetric(" 45.5 % ", 0, 100), 45.5);
  assert.equal(parseMetric("65°C", -100, 300), 65);
  for (const bad of ["", "abc", "1e3", "Infinity", "NaN", "101", null, undefined, 5]) assert.equal(parseMetric(bad, 0, 100), null, String(bad));
});
test("truncated is reported when the row cap is hit", async () => {
  const one = { createdAt: at(1), cpuUsage: "1", memoryUsage: "1", temperature: "1" };
  rows = Array.from({ length: MAX_SAMPLES }, () => one);
  assert.equal((await call(SUPER, "dA1")).out.data.truncated, true);
});

// ── "show temperature" ───────────────────────────────────────────────────────
test("show temperature: the real switch output is parsed, nothing hardcoded", () => {
  assert.deepEqual(parseTemperature(fx("temperature")), {
    current: 65, status: "Normal", warningTrigger: 120, warningClear: 115, shutdown: 125,
  });
  const other = parseTemperature("Temperature: 40.5 C\nStatus: Normal\nWarning trigger level: 90.0 C\nWarning clear level: 85.0 C\nSystem shutdown level: 100.0 C\n");
  assert.deepEqual([other.warningTrigger, other.warningClear, other.shutdown], [90, 85, 100]);
});
test("show temperature: missing, garbled or implausible values become null", () => {
  assert.deepEqual(parseTemperature(""), { current: null, status: null, warningTrigger: null, warningClear: null, shutdown: null });
  const t = parseTemperature("Temperature: hot\nStatus: Normal\nWarning trigger level: 9999 C\nWarning clear level:\nSystem shutdown level: 125.0 C");
  assert.deepEqual([t.current, t.warningTrigger, t.warningClear, t.shutdown], [null, null, null, 125]);
  assert.doesNotThrow(() => MONITOR_SECTIONS.temperature.build({}));
});
test("the temperature monitor section is one read-only show command", () => {
  assert.deepEqual(MONITOR_SECTIONS.temperature.commands, { temperature: "show temperature" });
});
