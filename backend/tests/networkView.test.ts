// Run: npx tsx --test tests/networkView.test.ts   (from backend/; Node's built-in runner)
//
// No test database exists in this project, so these run against an in-memory stand-in for the
// parts of Prisma that networkView.ts uses (where / skip / take / orderBy / groupBy / count). It
// proves the rules (roles, leakage, links, pagination, no MAC-derived links). It does NOT prove
// real SQL or index use, and it is NOT a verification against real switches.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  MAX_SWITCHES_PER_VIEW,
  NetworkInputError,
  NetworkNotFoundError,
  buildNetwork,
  buildOverview,
  listPortEndpoints,
  parseNetworkFilters,
  type NetworkDb,
} from "../src/services/topology/networkView.ts";

const NOW = new Date("2026-12-02T12:00:00Z");
const MIN = 60 * 1000;
const ago = (ms: number) => new Date(NOW.getTime() - ms);

// ── in-memory stand-in ───────────────────────────────────────────────────────────────────
type Row = Record<string, any>;
const matches = (row: Row, where: any): boolean => {
  if (!where) return true;
  for (const [k, v] of Object.entries<any>(where)) {
    if (k === "AND") { if (!v.every((w: any) => matches(row, w))) return false; continue; }
    if (k === "OR") { if (!v.some((w: any) => matches(row, w))) return false; continue; }
    const val = row[k];
    if (v !== null && typeof v === "object" && !(v instanceof Date)) {
      if ("in" in v) { if (!v.in.includes(val)) return false; continue; }
      if ("not" in v) { if (v.not === null ? val == null : val === v.not) return false; continue; }
      if ("contains" in v) { if (!String(val).includes(v.contains)) return false; continue; }
      throw new Error(`stand-in does not support where on ${k}: ${JSON.stringify(v)}`);
    }
    if (val !== v) return false;
  }
  return true;
};
const sortBy = (rows: Row[], orderBy: any) => {
  const keys = ([] as any[]).concat(orderBy ?? []).map((o) => Object.entries<string>(o)[0]!);
  return [...rows].sort((a, b) => {
    for (const [k, dir] of keys) {
      const x = a[k], y = b[k];
      const c = x instanceof Date ? x.getTime() - y.getTime() : typeof x === "number" ? x - y : String(x).localeCompare(String(y));
      if (c) return dir === "desc" ? -c : c;
    }
    return 0;
  });
};

interface Data {
  orgs: { id: string; name: string }[];
  devices: Row[];
  neighbors: Row[];
  macs: Row[];
  telemetry: { deviceId: string; createdAt: Date; stats: Row[] }[];
}

const makeDb = (data: Data) => {
  const calls: { model: string; method: string; args: any }[] = [];
  const log = (model: string, method: string, args: any) => calls.push({ model, method, args });
  const db = {
    device: {
      findMany: async (args: any) => {
        log("device", "findMany", args);
        return sortBy(data.devices.filter((d) => matches(d, args.where)), args.orderBy).map((d) => ({
          ...d,
          orgs: d.organizationId ? data.orgs.find((o) => o.id === d.organizationId) ?? null : null,
          _count: { alarms: d.alarms ?? 0 },
        }));
      },
    },
    neighbor: {
      findMany: async (args: any) => { log("neighbor", "findMany", args); return sortBy(data.neighbors.filter((n) => matches(n, args.where)), args.orderBy); },
      count: async (args: any) => { log("neighbor", "count", args); return data.neighbors.filter((n) => matches(n, args.where)).length; },
    },
    macEntry: {
      groupBy: async (args: any) => {
        log("macEntry", "groupBy", args);
        const groups = new Map<string, Row[]>();
        for (const r of data.macs.filter((m) => matches(m, args.where))) {
          const key = JSON.stringify(args.by.map((f: string) => r[f]));
          groups.set(key, [...(groups.get(key) ?? []), r]);
        }
        return [...groups.values()].map((rows) => ({
          ...Object.fromEntries(args.by.map((f: string) => [f, rows[0]![f]])),
          _count: { _all: rows.length },
          _max: { lastSeen: rows.reduce((m: Date, r) => (r.lastSeen > m ? r.lastSeen : m), rows[0]!.lastSeen) },
        }));
      },
      count: async (args: any) => { log("macEntry", "count", args); return data.macs.filter((m) => matches(m, args.where)).length; },
      findMany: async (args: any) => {
        log("macEntry", "findMany", args);
        const rows = sortBy(data.macs.filter((m) => matches(m, args.where)), args.orderBy);
        return rows.slice(args.skip ?? 0, (args.skip ?? 0) + (args.take ?? rows.length));
      },
    },
    telemetry: {
      findMany: async (args: any) => {
        log("telemetry", "findMany", args);
        const samples = sortBy(data.telemetry.filter((t) => t.deviceId === args.where.deviceId) as Row[], args.orderBy).slice(0, args.take);
        const ports: string[] = args.select.interfaceStats.where.port.in;
        return samples.map((s) => ({ createdAt: s.createdAt, interfaceStats: s.stats.filter((x: Row) => ports.includes(x.port)) }));
      },
    },
  };
  return { db: db as unknown as NetworkDb, calls };
};

// ── scenario ─────────────────────────────────────────────────────────────────────────────
const MODEL = "TR-MS2910-P";
const device = (id: string, o: Row = {}): Row => ({
  id, name: `name-${id}`, serialNumber: `SN-${id}`, model: MODEL, status: "online", ipAddress: null, macAddress: null, softwareVersion: "1.0",
  organizationId: "o1", pincode: null, address: null, assignedToId: null, alarms: 0, ...o,
});
const nb = (deviceId: string, localPort: string, o: Row = {}): Row => ({
  deviceId, localPort, neighborKey: `mac:0000.5e00.${deviceId.toLowerCase()}${localPort}`, remoteChassisId: null, remoteSystemName: null, remotePort: null,
  remoteMgmtIp: null, remoteDeviceId: null, ttlSeconds: 120, firstSeen: ago(600 * MIN), lastSeen: ago(2 * MIN), ...o,
});
const mac = (deviceId: string, port: string, m: string, o: Row = {}): Row => ({
  id: `${deviceId}|${port}|${m}|${o.vlanId ?? 1}`, deviceId, port, mac: m, vlanId: 1, type: "dynamic", learnedAt: "2026-12-02 11:00:00", firstSeen: ago(900 * MIN), lastSeen: ago(3 * MIN), ...o,
});

const scenario = (): Data => ({
  orgs: [{ id: "o1", name: "Org One" }, { id: "o2", name: "Org Two" }],
  devices: [
    device("A", { pincode: "110001", macAddress: "00:00:5E:00:0A:01", assignedToId: "uA", alarms: 2 }),
    device("B", { address: "Tower 2, Delhi 110002", macAddress: "0000.5e00.0a02" }),
    device("C", { status: "offline", model: "Other-Model", macAddress: "0000.5e00.0a03" }),
    device("D", { organizationId: "o2", pincode: "400001", macAddress: "0000.5e00.0b01" }),
    device("E", { organizationId: "o2", pincode: "400001", macAddress: "0000.5e00.0b02" }),
    device("F", { organizationId: null, pincode: "110001" }), // not assigned to any organization
  ],
  neighbors: [
    nb("A", "g1", { remoteDeviceId: "B", remotePort: "g8", remoteChassisId: "0000.5e00.0a02", neighborKey: "mac:0000.5e00.0a02" }),
    nb("B", "g8", { remoteDeviceId: "A", remotePort: "g1", remoteChassisId: "0000.5e00.0a01", neighborKey: "mac:0000.5e00.0a01" }),
    nb("A", "g2", { remoteDeviceId: "D", remotePort: "g5", remoteChassisId: "0000.5e00.0b01", remoteSystemName: "adv-core-d", neighborKey: "mac:0000.5e00.0b01" }),
    nb("D", "g5", { remoteDeviceId: "A", remotePort: "g2", remoteChassisId: "0000.5e00.0a01", neighborKey: "mac:0000.5e00.0a01" }),
    nb("A", "g3", { remoteChassisId: "0000.5e00.dddd", remoteSystemName: "Unmanaged-1", remoteMgmtIp: "192.0.2.77", neighborKey: "mac:0000.5e00.dddd" }),
    nb("B", "g1", { remoteDeviceId: "C", remotePort: "g2", remoteChassisId: "0000.5e00.0a03", neighborKey: "mac:0000.5e00.0a03" }),
    nb("D", "g1", { remoteDeviceId: "E", remotePort: "g1", remoteChassisId: "0000.5e00.0b02", neighborKey: "mac:0000.5e00.0b02" }),
    nb("E", "g1", { remoteDeviceId: "D", remotePort: "g1", remoteChassisId: "0000.5e00.0b01", neighborKey: "mac:0000.5e00.0b01" }),
    nb("D", "g9", { remoteChassisId: "0000.5e00.eeee", neighborKey: "mac:0000.5e00.eeee" }),
  ],
  macs: [
    mac("A", "g1", "0000.5e00.0100"), mac("A", "g1", "0000.5e00.0101"), mac("A", "g4", "0000.5e00.0200"),
    mac("B", "g4", "0000.5e00.0100"), mac("D", "g4", "0000.5e00.0300"), mac("E", "g4", "0000.5e00.0100", { lastSeen: ago(90 * MIN) }),
  ],
  telemetry: [
    { deviceId: "A", createdAt: ago(30 * MIN), stats: [{ port: "g1", status: "up", rxBytes: "7200000", txBytes: "0" }, { port: "g2", status: "down", rxBytes: "0", txBytes: "0" }] },
    { deviceId: "A", createdAt: ago(90 * MIN), stats: [{ port: "g1", status: "up", rxBytes: "0", txBytes: "0" }] },
  ],
});

const ADMIN1 = { id: "u1", role: "ADMIN", orgs: { id: "o1" } };
const ADMIN2 = { id: "u2", role: "ADMIN", orgs: { id: "o2" } };
const SUPER = { id: "u0", role: "SUPERADMIN" };
const USER_A = { id: "uA", role: "USER" };

const nodeIds = (v: { nodes: { id: string }[] }) => v.nodes.map((n) => n.id).sort();

// ── overview ─────────────────────────────────────────────────────────────────────────────
test("overview (SUPERADMIN): organizations, locations, status and endpoint counts; unassigned devices are not part of it", async () => {
  const { db } = makeDb(scenario());
  const o = await buildOverview(db, SUPER, NOW);
  assert.deepEqual([o.totals.organizations, o.totals.locations, o.totals.switches, o.totals.online, o.totals.offline, o.totals.unknownStatus], [2, 4, 5, 4, 1, 0]);
  assert.equal(o.totals.learnedMacEntries, 6);
  assert.equal(o.totals.unknownNeighbors, 2); // only the two chassis nobody manages
  const one = o.organizations.find((x) => x.id === "o1")!;
  assert.deepEqual(one.locations.map((l) => [l.label, l.counts.switches]), [["PIN 110001", 1], ["PIN 110002", 1], ["Location not set", 1]]);
  assert.equal(one.locations[1]!.labelNote, "PIN taken from the address text");
  assert.deepEqual([one.counts.switches, one.counts.offline, one.counts.unknownNeighbors], [3, 1, 1]);
  assert.equal(o.timing.lldpStaleFloorMs, 2 * o.timing.lldpPollIntervalMs);
});

test("overview (ADMIN): only the own organization; a neighbour in another organization counts as external", async () => {
  const o = await buildOverview(makeDb(scenario()).db, ADMIN1, NOW);
  assert.deepEqual(o.organizations.map((x) => x.id), ["o1"]);
  assert.equal(o.totals.switches, 3);
  assert.equal(o.totals.unknownNeighbors, 2); // the unmanaged chassis + the other organization's switch
  assert.doesNotMatch(JSON.stringify(o), /Org Two|"o2"|name-D|SN-D/);
});

test("overview (USER): only assigned devices, even inside the same organization", async () => {
  const o = await buildOverview(makeDb(scenario()).db, USER_A, NOW);
  assert.deepEqual([o.totals.switches, o.organizations.length], [1, 1]);
  assert.equal(o.totals.unknownNeighbors, 3); // B and D are not assigned to this user, plus the unmanaged chassis
  assert.doesNotMatch(JSON.stringify(o), /name-B|name-D|Org Two/);
});

// ── network ──────────────────────────────────────────────────────────────────────────────
test("network (SUPERADMIN, organization o1): switches, cross-organization link with both owners, unknown neighbour", async () => {
  const { db } = makeDb(scenario());
  const v = await buildNetwork(db, SUPER, { organizationId: "o1" }, NOW);
  assert.deepEqual(nodeIds(v), ["A", "B", "C", "D", "unk:mac:0000.5e00.dddd"]); // E and D's own links are not part of o1
  const d = v.nodes.find((n) => n.id === "D")!;
  assert.equal(d.kind, "switch");
  if (d.kind === "switch") assert.deepEqual([d.outsideSelection, d.organization.name], [true, "Org Two"]);
  const cross = v.edges.find((e) => e.crossOrganization)!;
  assert.deepEqual([cross.source === "A" || cross.target === "A", cross.observedBy], [true, "both"]);
  assert.equal(v.edges.length, 4); // A-B both, A-D both, A-unknown, B-C one-way
  assert.equal(v.edges.find((e) => e.target === "C" || e.source === "C")!.observedBy, "one-way");
  assert.deepEqual([v.counts.switches, v.counts.online, v.counts.offline, v.counts.unknownNeighbors], [3, 2, 1, 1]);
  assert.equal(v.requiresLocationSelection, false);
});

test("network (ADMIN): the other organization's switch is only 'external' and nothing of its record is exposed", async () => {
  const v = await buildNetwork(makeDb(scenario()).db, ADMIN1, {}, NOW);
  assert.deepEqual(nodeIds(v), ["A", "B", "C", "ext:1", "ext:2"]); // ext:1 = D behind A:g2, ext:2 = unmanaged behind A:g3
  const ext = v.nodes.find((n) => n.id === "ext:1")!;
  assert.deepEqual(
    [ext.kind, (ext as any).label, (ext as any).systemName, (ext as any).chassisId, (ext as any).mgmtIp, (ext as any).anchorDeviceId],
    ["external", "External device", null, null, null, "A"],
  );
  const toD = v.edges.find((e) => e.target === "ext:1")!;
  assert.deepEqual([toD.source, toD.sourcePort, toD.targetPort, toD.observations[0]!.remotePort], ["A", "g2", null, null]);
  const text = JSON.stringify(v);
  // nothing of D / E: not their ids, names, serials, organization, chassis MAC, advertised name or IP
  assert.doesNotMatch(text, /"id":"D"|"D"|name-D|SN-D|Org Two|"o2"|name-E|SN-E|\bE\b|0b01|0b02|adv-core-d|dddd|Unmanaged-1|192\.0\.2\.77|"g5"/);
  assert.ok(v.edges.every((e) => e.targetKind !== "switch" || ["A", "B", "C"].includes(e.target)));
  assert.equal(v.edges.some((e) => e.crossOrganization), false);
});

test("network (ADMIN): every switch of the own organization, whoever it is assigned to, with full internal LLDP", async () => {
  const v = await buildNetwork(makeDb(scenario()).db, ADMIN1, {}, NOW);
  // A is assigned to user uA, B and C to nobody: the ADMIN sees all three with their full record
  const sw = v.nodes.filter((n) => n.kind === "switch") as any[];
  assert.deepEqual(sw.map((n) => [n.id, n.serialNumber, n.name]), [["A", "SN-A", "name-A"], ["B", "SN-B", "name-B"], ["C", "SN-C", "name-C"]]);
  const ab = v.edges.find((e) => [e.source, e.target].sort().join() === "A,B")!;
  assert.deepEqual([ab.targetKind, ab.observedBy, ab.portMatch], ["switch", "both", "mirrored"]);
  assert.ok(v.edges.some((e) => [e.source, e.target].sort().join() === "B,C"));
  const o = await buildOverview(makeDb(scenario()).db, ADMIN1, NOW);
  assert.equal(o.totals.switches, 3);
});

test("network (USER assigned only to A): a same-organization switch that is not assigned is external too", async () => {
  const v = await buildNetwork(makeDb(scenario()).db, USER_A, {}, NOW);
  assert.deepEqual(nodeIds(v), ["A", "ext:1", "ext:2", "ext:3"]); // behind A:g1 (B), A:g2 (D), A:g3 (unmanaged)
  assert.doesNotMatch(JSON.stringify(v), /name-B|SN-B|name-D|SN-D|Org Two|0a02|0b01|dddd|adv-core-d|192\.0\.2\.77|"g8"|"g5"/);
});

test("network / overview: unknown roles and an ADMIN without organization see nothing at all", async () => {
  for (const viewer of [
    { id: "x", role: "SOMETHING" },
    { id: "x", role: "superadmin" },
    { id: "x", role: "ADMIN", orgs: null },
    { id: "x", role: "ADMIN" },
  ]) {
    const v = await buildNetwork(makeDb(scenario()).db, viewer, {}, NOW);
    assert.deepEqual([v.nodes, v.edges, v.ports, v.selection.switches], [[], [], [], 0], JSON.stringify(viewer));
    const o = await buildOverview(makeDb(scenario()).db, viewer, NOW);
    assert.deepEqual([o.organizations, o.totals.switches], [[], 0], JSON.stringify(viewer));
    await assert.rejects(listPortEndpoints(makeDb(scenario()).db, viewer, { deviceId: "A", query: { port: "g1" } }, NOW), NetworkNotFoundError);
    await assert.rejects(listPortEndpoints(makeDb(scenario()).db, viewer, { deviceId: "F", query: { port: "g1" } }, NOW), NetworkNotFoundError);
  }
});

test("SUPERADMIN keeps the global view: other organizations' switches and full LLDP detail of unknown neighbours", async () => {
  const v = await buildNetwork(makeDb(scenario()).db, SUPER, {}, NOW);
  assert.deepEqual(nodeIds(v), ["A", "B", "C", "D", "E", "unk:mac:0000.5e00.dddd", "unk:mac:0000.5e00.eeee"]);
  const unk = v.nodes.find((n) => n.id === "unk:mac:0000.5e00.dddd") as any;
  assert.deepEqual([unk.systemName, unk.mgmtIp, unk.chassisId], ["Unmanaged-1", "192.0.2.77", "0000.5e00.dddd"]);
});

test("asking for another organization returns nothing and reveals nothing", async () => {
  const v = await buildNetwork(makeDb(scenario()).db, ADMIN1, { organizationId: "o2" }, NOW);
  assert.deepEqual([v.nodes, v.edges, v.groups, v.ports, v.selection.switches], [[], [], [], [], 0]);
  assert.doesNotMatch(JSON.stringify(v), /Org Two|name-D|SN-D/);
  const sub = await buildNetwork(makeDb(scenario()).db, ADMIN2, { organizationId: "o2" }, NOW);
  assert.equal(sub.selection.switches, 2);
});

test("a location narrows the selection; a link into another location stays visible", async () => {
  const v = await buildNetwork(makeDb(scenario()).db, ADMIN1, { organizationId: "o1", locationKey: "pin:110001" }, NOW);
  assert.equal(v.selection.switches, 1);
  const byId = new Map(v.nodes.map((n) => [n.id, n as any]));
  assert.equal(byId.get("A").outsideSelection, false);
  assert.equal(byId.get("B").outsideSelection, true); // other location, still drawn because A links to it
  assert.equal(byId.has("C"), false); // not linked to A
  assert.deepEqual(v.groups.map((g) => [g.label, g.selected]), [["PIN 110001", true], ["PIN 110002", false]]);
});

test("a selection above the limit is not drawn partially", async () => {
  const data = scenario();
  data.devices = Array.from({ length: MAX_SWITCHES_PER_VIEW + 1 }, (_, i) => device(`S${i}`, { pincode: i < 10 ? "110001" : "110002" }));
  data.neighbors = [];
  const { db } = makeDb(data);
  const all = await buildNetwork(db, SUPER, { organizationId: "o1" }, NOW);
  assert.deepEqual([all.requiresLocationSelection, all.nodes.length, all.selection.switches, all.counts.switches], [true, 0, 301, 301]);
  const some = await buildNetwork(db, SUPER, { organizationId: "o1", locationKey: "pin:110001" }, NOW);
  assert.deepEqual([some.requiresLocationSelection, some.nodes.length], [false, 10]);
});

test("filters are validated strictly", () => {
  assert.deepEqual(parseNetworkFilters({}), {});
  assert.deepEqual(parseNetworkFilters({ organizationId: "o1", locationKey: "unset" }), { organizationId: "o1", locationKey: "unset" });
  for (const q of [{ locationKey: "unset" }, { organizationId: "o1", locationKey: "pin:12" }, { organizationId: ["a", "b"] }, { organizationId: "o 1" }, { organizationId: "x".repeat(65) }, { organizationId: { a: 1 } }])
    assert.throws(() => parseNetworkFilters(q as any), NetworkInputError, JSON.stringify(q));
});

test("a MAC address can never create or change a link", async () => {
  const withMacs = scenario();
  const without = { ...scenario(), macs: [] as Row[] };
  // MAC rows that equal other switches' system MACs, on the very ports that have no LLDP neighbour
  withMacs.macs.push(mac("B", "g5", "0000.5e00.0a01"), mac("A", "g6", "0000.5e00.0a03"), mac("C", "g1", "0000.5e00.0a01"), mac("E", "g2", "0000.5e00.0a01"));
  const a = await buildNetwork(makeDb(withMacs).db, SUPER, { organizationId: "o1" }, NOW);
  const b = await buildNetwork(makeDb(without).db, SUPER, { organizationId: "o1" }, NOW);
  assert.deepEqual(a.edges, b.edges);
  assert.deepEqual(a.nodes.map((n) => n.id), b.nodes.map((n) => n.id));
  // and with no LLDP rows at all there is no link, whatever the MAC tables say
  const none = await buildNetwork(makeDb({ ...withMacs, neighbors: [] }).db, SUPER, {}, NOW);
  assert.deepEqual([none.edges, none.nodes.filter((n) => n.kind !== "switch")], [[], []]);
});

test("per-port endpoint counts, LLDP neighbours and freshness", async () => {
  const v = await buildNetwork(makeDb(scenario()).db, SUPER, { organizationId: "o1" }, NOW);
  const p = (d: string, port: string) => v.ports.find((x) => x.deviceId === d && x.port === port)!;
  assert.deepEqual([p("A", "g1").endpointEntries, p("A", "g1").lldpNeighbors, p("A", "g4").endpointEntries, p("A", "g4").lldpNeighbors], [2, 1, 1, 0]);
  assert.equal(p("A", "g1").endpointsStale, false);
  assert.equal(p("D", "g4") === undefined, false);
  assert.equal(p("D", "g4").lldpNeighbors, null); // D is only the far end of a link here: its neighbours are not loaded
  const a = v.nodes.find((n) => n.id === "A") as any;
  assert.deepEqual([a.endpoints.entries, a.lldp, a.activeAlarms], [3, "supported", 2]);
  assert.equal((v.nodes.find((n) => n.id === "C") as any).lldp, "not-supported"); // a model without verified LLDP
  const e = await buildNetwork(makeDb(scenario()).db, SUPER, { organizationId: "o2" }, NOW);
  assert.equal(e.ports.find((x) => x.deviceId === "E" && x.port === "g4")!.endpointsStale, true);
});

test("link evidence: lastSeen / TTL / stale and the local port status with its telemetry time", async () => {
  const data = scenario();
  data.neighbors.find((n) => n.deviceId === "B" && n.localPort === "g1")!.lastSeen = ago(45 * MIN);
  const v = await buildNetwork(makeDb(data).db, SUPER, { organizationId: "o1" }, NOW);
  const ab = v.edges.find((e) => [e.source, e.target].sort().join("") === "AB")!;
  assert.deepEqual([ab.stale, ab.ttlSeconds, ab.lastSeen], [false, 120, ago(2 * MIN).toISOString()]);
  const a = ab.localPorts.find((p) => p.deviceId === "A")!;
  assert.deepEqual([a.status, a.telemetryAt, a.rxBps, a.txBps], ["up", ago(30 * MIN).toISOString(), 7200000 / (60 * 60), 0]); // 7.2 MB over the 60 min between samples
  assert.deepEqual(ab.localPorts.find((p) => p.deviceId === "B"), { deviceId: "B", port: "g8", status: "unknown", telemetryAt: null, rxBps: null, txBps: null });
  const bc = v.edges.find((e) => [e.source, e.target].sort().join("") === "BC")!;
  assert.deepEqual([bc.stale, bc.lastKnown], [true, true]); // 45 min old, and C is offline
});

test("network and overview only read; the stand-in saw no unbounded MAC query", async () => {
  const { db, calls } = makeDb(scenario());
  await buildOverview(db, SUPER, NOW);
  await buildNetwork(db, SUPER, {}, NOW);
  assert.ok(calls.every((c) => ["findMany", "groupBy", "count"].includes(c.method)));
  assert.equal(calls.filter((c) => c.model === "macEntry" && c.method === "findMany").length, 0); // endpoint rows are only read page by page
});

// ── endpoints ────────────────────────────────────────────────────────────────────────────
const bigData = (n: number): Data => {
  const data = scenario();
  for (let i = 0; i < n; i++)
    data.macs.push(mac("A", "g7", `0000.5e01.${i.toString(16).padStart(4, "0")}`, { vlanId: i % 2 ? 20 : 10, lastSeen: ago((i % 5) * MIN) }));
  return data;
};

test("10,000 endpoints are paged, never truncated, and the total is reported", async () => {
  const { db, calls } = makeDb(bigData(10_000));
  const p1 = await listPortEndpoints(db, SUPER, { deviceId: "A", query: { port: "g7", limit: "100" } }, NOW);
  assert.deepEqual([p1.data.length, p1.pagination.totalRecords, p1.pagination.totalPages, p1.pagination.page, p1.summary.entries, p1.summary.distinctMacs], [100, 10000, 100, 1, 10000, 10000]);
  assert.deepEqual(p1.summary.vlans, [{ vlanId: 10, entries: 5000 }, { vlanId: 20, entries: 5000 }]);
  const seen = new Set(p1.data.map((e) => e.mac));
  let total = p1.data.length;
  for (const page of [2, 50, 100]) {
    const r = await listPortEndpoints(db, SUPER, { deviceId: "A", query: { port: "g7", limit: "100", page: String(page) } }, NOW);
    assert.equal(r.data.length, 100);
    for (const e of r.data) { assert.ok(!seen.has(e.mac), "no row repeats across pages"); seen.add(e.mac); }
    total += r.data.length;
  }
  assert.equal(total, 400);
  const beyond = await listPortEndpoints(db, SUPER, { deviceId: "A", query: { port: "g7", limit: "100", page: "101" } }, NOW);
  assert.deepEqual([beyond.data.length, beyond.pagination.totalRecords], [0, 10000]);
  const huge = await listPortEndpoints(db, SUPER, { deviceId: "A", query: { port: "g7", limit: "100000" } }, NOW);
  assert.equal(huge.data.length, 100); // the limit is capped
  // every row query was bounded by take
  const rowQueries = calls.filter((c) => c.model === "macEntry" && c.method === "findMany");
  assert.ok(rowQueries.length > 0 && rowQueries.every((c) => c.args.take <= 100));
});

test("endpoint rows are ordered by VLAN then MAC", async () => {
  const r = await listPortEndpoints(makeDb(bigData(50)).db, SUPER, { deviceId: "A", query: { port: "g7", limit: "100" } }, NOW);
  const keys = r.data.map((e) => `${String(e.vlanId).padStart(4, "0")}${e.mac}`);
  assert.deepEqual(keys, [...keys].sort());
});

test("registered-device match uses only devices the viewer may see", async () => {
  const data = scenario();
  data.macs.push(mac("A", "g7", "0000.5e00.0a02"), mac("A", "g7", "0000.5e00.0b01"), mac("A", "g7", "0000.5e00.0b99"), mac("A", "g7", "1234.5678.9abc"));
  const q = { deviceId: "A", query: { port: "g7", limit: "100" } };
  const byMac = (r: Awaited<ReturnType<typeof listPortEndpoints>>) => new Map(r.data.map((e) => [e.mac, e]));
  const admin = byMac(await listPortEndpoints(makeDb(data).db, ADMIN1, q, NOW));
  assert.deepEqual([admin.get("00:00:5e:00:0a:02")!.classification, admin.get("00:00:5e:00:0a:02")!.registeredDevice], ["registered-device", { id: "B", name: "name-B" }]);
  const hidden = admin.get("00:00:5e:00:0b:01")!; // D belongs to another organization
  // (every test MAC shares the 00:00:5E prefix with the visible switches, so the OUI hint applies)
  assert.deepEqual([hidden.classification, hidden.registeredDevice, hidden.classificationLabel], ["unknown-endpoint", null, "Unknown endpoint (OUI matches a managed switch)"]);
  assert.doesNotMatch(JSON.stringify(hidden), /name-D|o2/);
  assert.equal(admin.get("12:34:56:78:9a:bc")!.ouiMatchesManagedSwitch, false);
  const sup = byMac(await listPortEndpoints(makeDb(data).db, SUPER, q, NOW));
  assert.equal(sup.get("00:00:5e:00:0b:01")!.registeredDevice!.id, "D");
  assert.equal(sup.get("00:00:5e:00:0b:99")!.classificationLabel, "Unknown endpoint (OUI matches a managed switch)");
  assert.equal(sup.get("00:00:5e:00:0b:99")!.classification, "unknown-endpoint"); // never "a switch"
});

test("seenOnSwitches counts only switches the viewer may see; the port note mentions LLDP neighbours", async () => {
  const data = scenario(); // 0000.5e00.0100 is on A:g1, B:g4 and E:g4 (E belongs to the other organization)
  const sup = await listPortEndpoints(makeDb(data).db, SUPER, { deviceId: "A", query: { port: "g1" } }, NOW);
  assert.equal(sup.data.find((e) => e.mac === "00:00:5e:00:01:00")!.seenOnSwitches, 3);
  const adm = await listPortEndpoints(makeDb(data).db, ADMIN1, { deviceId: "A", query: { port: "g1" } }, NOW);
  assert.equal(adm.data.find((e) => e.mac === "00:00:5e:00:01:00")!.seenOnSwitches, 2);
  assert.equal(adm.port.lldpNeighborCount, 1);
  assert.match(adm.port.note, /LLDP neighbour.*not direct connections/);
  const plain = await listPortEndpoints(makeDb(data).db, ADMIN1, { deviceId: "A", query: { port: "g4" } }, NOW);
  assert.deepEqual([plain.port.lldpNeighborCount, /not direct/.test(plain.port.note)], [0, false]);
});

test("filters: VLAN, MAC search (any notation), and text that cannot be a MAC", async () => {
  const data = bigData(40);
  const run = (query: Row) => listPortEndpoints(makeDb(data).db, SUPER, { deviceId: "A", query: { port: "g7", limit: "100", ...query } }, NOW);
  assert.equal((await run({ vlan: "20" })).pagination.totalRecords, 20);
  assert.equal((await run({ search: "0000.5e01.0001" })).data.length, 1);
  assert.equal((await run({ search: "00:00:5E:01:00:01" })).data.length, 1);
  assert.equal((await run({ search: "0000.5e01" })).pagination.totalRecords, 40);
  const none = await run({ search: "gigabit" });
  assert.deepEqual([none.data.length, none.pagination.totalRecords, none.summary.entries], [0, 0, 40]);
  assert.equal((await run({ vlan: "10", search: "0000.5e01.0000" })).data[0]!.vlanId, 10);
});

test("endpoint access follows the device scope; unknown or hidden devices are 'not found'", async () => {
  const q = { port: "g1" };
  const run = (viewer: any, deviceId: string) => listPortEndpoints(makeDb(scenario()).db, viewer, { deviceId, query: q }, NOW);
  assert.equal((await run(SUPER, "SN-A")).device.id, "A"); // by serial number as well
  await assert.rejects(run(ADMIN2, "A"), NetworkNotFoundError); // another organization's device
  await assert.rejects(run(USER_A, "B"), NetworkNotFoundError); // same organization, not assigned
  await assert.rejects(run(ADMIN1, "F"), NetworkNotFoundError); // not assigned to an organization
  await assert.rejects(run(SUPER, "nope"), NetworkNotFoundError);
  assert.equal((await run(USER_A, "A")).device.name, "name-A");
});

test("endpoint request validation", async () => {
  const run = (query: Row) => listPortEndpoints(makeDb(scenario()).db, SUPER, { deviceId: "A", query }, NOW);
  for (const q of [{}, { port: "" }, { port: ["a"] }, { port: "g1;reload" }, { port: "g 1" }, { port: "../x" }, { port: "g".repeat(65) }, { port: "g1", vlan: "0" }, { port: "g1", vlan: "4095" }, { port: "g1", vlan: "x" }, { port: "g1", vlan: ["1"] }])
    await assert.rejects(run(q), NetworkInputError, JSON.stringify(q));
  assert.equal((await run({ port: "gigabitEthernet0/6" })).pagination.totalRecords, 0);
});

// ── safety ───────────────────────────────────────────────────────────────────────────────
test("the new topology services never talk to a switch", () => {
  for (const f of ["networkView", "networkLinks", "endpointInventory", "locationGroups", "topologyScope", "topologyTiming"]) {
    const src = readFileSync(new URL(`../src/services/topology/${f}.ts`, import.meta.url), "utf8");
    const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, ""); // comments may mention MQTT
    const imports = [...code.matchAll(/from "([^"]+)"/g)].map((m) => m[1]!);
    for (const spec of imports) assert.doesNotMatch(spec, /mqtt|deviceCommand\.js$|commandWaiter|config\/|topologyPoller/i, `${f} imports ${spec}`);
    assert.doesNotMatch(code, /runDeviceCommand|publishCommand|mqttClient|snmp/i, f);
  }
});
