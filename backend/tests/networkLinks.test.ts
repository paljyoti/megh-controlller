// Run: npx tsx --test tests/networkLinks.test.ts
// Fixture-based: neighbour rows are written by hand in the shape the poller stores them. These
// prove the LINK RULES; they are not a verification against real switches.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildNetworkLinks, stubIdentity, type LinkDevice, type LinkNeighbor, type PortStatusInfo } from "../src/services/topology/networkLinks.ts";

const MIN = 60 * 1000;
const NOW = new Date("2026-12-02T12:00:00Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms);

const dev = (id: string, org = "o1", status = "online"): LinkDevice => ({ id, name: `name-${id}`, status, organizationId: org });
const devices = (...d: LinkDevice[]) => new Map(d.map((x) => [x.id, x]));

let seq = 0;
const row = (deviceId: string, localPort: string, o: Partial<LinkNeighbor> = {}): LinkNeighbor => ({
  deviceId,
  localPort,
  neighborKey: `mac:0000.5e00.${(++seq).toString(16).padStart(4, "0")}`,
  remoteChassisId: null,
  remoteSystemName: null,
  remotePort: null,
  remoteMgmtIp: null,
  remoteDeviceId: null,
  ttlSeconds: 120,
  firstSeen: ago(60 * MIN),
  lastSeen: ago(1 * MIN),
  ...o,
});

const build = (o: {
  devs: LinkDevice[];
  select?: string[];
  rows: LinkNeighbor[];
  superAdmin?: boolean;
  portInfo?: (d: string, p: string) => PortStatusInfo | null;
}) =>
  buildNetworkLinks({
    viewerIsSuperAdmin: o.superAdmin ?? true,
    devicesById: devices(...o.devs),
    selectionIds: new Set(o.select ?? o.devs.map((d) => d.id)),
    neighbors: o.rows,
    portInfo: o.portInfo ?? (() => null),
    now: NOW,
    pollIntervalMs: 10 * MIN,
  });

test("both switches report the same link with mirrored ports: ONE edge, observed by both", () => {
  const r = build({
    devs: [dev("A"), dev("B")],
    rows: [
      row("A", "gigabitEthernet0/1", { remoteDeviceId: "B", remotePort: "gigabitEthernet0/8", lastSeen: ago(2 * MIN) }),
      row("B", "gigabitEthernet0/8", { remoteDeviceId: "A", remotePort: "GigabitEthernet0/1 ", lastSeen: ago(1 * MIN) }),
    ],
  });
  assert.equal(r.edges.length, 1);
  const e = r.edges[0]!;
  assert.deepEqual([e.observedBy, e.portMatch, e.targetKind, e.observations.length], ["both", "mirrored", "switch", 2]);
  assert.deepEqual([e.source, e.sourcePort, e.target, e.targetPort], ["B", "gigabitEthernet0/8", "A", "gigabitEthernet0/1"]); // freshest report first
  assert.equal(e.lastSeen, ago(1 * MIN).toISOString());
});

test("a link reported by one switch only is one-way (not 'confirmed' by the other side)", () => {
  const e = build({ devs: [dev("A"), dev("B")], rows: [row("A", "g1", { remoteDeviceId: "B", remotePort: "g8" })] }).edges[0]!;
  assert.deepEqual([e.observedBy, e.portMatch, e.observations.length, e.targetPort], ["one-way", "single-direction", 1, "g8"]);
});

test("one report each way but port names that cannot be compared: one edge, marked unverified", () => {
  const e = build({
    devs: [dev("A"), dev("B")],
    rows: [row("A", "gigabitEthernet0/1", { remoteDeviceId: "B", remotePort: "Gi0/8" }), row("B", "gigabitEthernet0/8", { remoteDeviceId: "A", remotePort: "Gi0/1" })],
  }).edges;
  assert.equal(e.length, 1);
  assert.deepEqual([e[0]!.observedBy, e[0]!.portMatch], ["unverified", "unverified"]);
});

test("several genuine links between the same two switches stay separate edges", () => {
  const mk = (a: string, b: string) => [
    row("A", `g${a}`, { remoteDeviceId: "B", remotePort: `g${b}` }),
    row("B", `g${b}`, { remoteDeviceId: "A", remotePort: `g${a}` }),
  ];
  const e = build({ devs: [dev("A"), dev("B")], rows: [...mk("1", "8"), ...mk("2", "7")] }).edges;
  assert.equal(e.length, 2);
  assert.ok(e.every((x) => x.observedBy === "both"));
  assert.deepEqual(e.map((x) => [x.sourcePort, x.targetPort].sort().join("-")).sort(), ["g1-g8", "g2-g7"]);
});

test("a mirrored pair plus an extra one-sided report: one 'both' edge and one 'one-way' edge", () => {
  const e = build({
    devs: [dev("A"), dev("B")],
    rows: [
      row("A", "g1", { remoteDeviceId: "B", remotePort: "g8" }),
      row("B", "g8", { remoteDeviceId: "A", remotePort: "g1" }),
      row("A", "g2", { remoteDeviceId: "B", remotePort: "g7" }),
    ],
  }).edges;
  assert.deepEqual(e.map((x) => x.observedBy).sort(), ["both", "one-way"]);
});

test("several neighbours on ONE port become several edges", () => {
  const e = build({
    devs: [dev("A"), dev("B"), dev("C")],
    rows: [row("A", "g1", { remoteDeviceId: "B", remotePort: "g8" }), row("A", "g1", { remoteDeviceId: "C", remotePort: "g3" })],
  }).edges;
  assert.equal(e.length, 2);
  assert.deepEqual(e.map((x) => x.target).sort(), ["B", "C"]);
  assert.ok(e.every((x) => x.sourcePort === "g1"));
});

test("a neighbour that is not a visible switch is a stub carrying only what the switch advertised", () => {
  const r = build({
    devs: [dev("A")],
    rows: [row("A", "g5", { neighborKey: "mac:0000.5e00.9999", remoteChassisId: "0000.5e00.9999", remoteSystemName: "Printer-SW", remoteMgmtIp: "192.0.2.50", remotePort: "port1" })],
  });
  assert.equal(r.stubs.length, 1);
  assert.deepEqual(r.stubs[0], {
    id: "unk:mac:0000.5e00.9999", kind: "unknown", label: "Printer-SW", chassisId: "0000.5e00.9999", systemName: "Printer-SW",
    mgmtIp: "192.0.2.50", anchorDeviceId: "A", seenBy: ["A"], lastSeen: ago(1 * MIN).toISOString(),
  });
  assert.deepEqual([r.edges[0]!.target, r.edges[0]!.targetKind, r.edges[0]!.targetPort, r.edges[0]!.observedBy], ["unk:mac:0000.5e00.9999", "unknown", "port1", "one-way"]);
  assert.deepEqual([...r.switchIds], ["A"]);
});

test("the same chassis seen by two switches is ONE stub; a weak identity is not merged across switches", () => {
  const strong = { neighborKey: "mac:0000.5e00.7777", remoteChassisId: "0000.5e00.7777" };
  const r = build({
    devs: [dev("A"), dev("B")],
    rows: [row("A", "g1", strong), row("B", "g2", { ...strong, remoteSystemName: "Core" }), row("A", "g3", { neighborKey: "sn:switch|rp:g1" }), row("B", "g3", { neighborKey: "sn:switch|rp:g1" })],
  });
  assert.equal(r.stubs.length, 3); // 1 shared strong + 2 separate weak
  const shared = r.stubs.find((s) => s.id === "unk:mac:0000.5e00.7777")!;
  assert.deepEqual([shared.seenBy, shared.label], [["A", "B"], "Core"]);
  assert.equal(stubIdentity({ deviceId: "A", neighborKey: "mac:0000.5e00.7777|rp:g1" }), "mac:0000.5e00.7777");
  assert.equal(stubIdentity({ deviceId: "A", neighborKey: "none" }), "A|none");
});

test("a viewer who is not a SUPERADMIN gets 'external' stubs and never the other device's identity", () => {
  const r = build({
    superAdmin: false,
    devs: [dev("A")], // "SECRET" is registered elsewhere and NOT visible to this viewer
    rows: [row("A", "g1", { neighborKey: "mac:0000.5e00.1234", remoteChassisId: "0000.5e00.1234", remoteSystemName: "adv-name", remoteMgmtIp: "198.51.100.9", remoteDeviceId: "SECRET", remotePort: "g9" })],
  });
  assert.deepEqual(r.stubs[0], {
    id: "ext:1", kind: "external", label: "External device", chassisId: null, systemName: null, mgmtIp: null,
    anchorDeviceId: "A", seenBy: ["A"], lastSeen: ago(1 * MIN).toISOString(),
  });
  const e = r.edges[0]!;
  assert.deepEqual([e.id, e.source, e.sourcePort, e.target, e.targetKind, e.targetPort, e.observations[0]!.remotePort], ["lldp:ext:1:1", "A", "g1", "ext:1", "external", null, null]);
  // nothing of the neighbour survives anywhere in the result: no id, MAC (any notation), IP, name or port
  const text = JSON.stringify(r);
  assert.doesNotMatch(text, /SECRET|5e00|1234|198\.51\.100\.9|adv-name|"g9"/i);
});

test("ADMIN/USER: unregistered neighbours are hidden the same way (registration cannot be inferred)", () => {
  const common = { neighborKey: "ip:203.0.113.5", remoteMgmtIp: "203.0.113.5", remoteSystemName: "Unmanaged", remotePort: "p1" };
  const registered = build({ superAdmin: false, devs: [dev("A")], rows: [row("A", "g1", { ...common, remoteDeviceId: "OTHER" })] });
  const unregistered = build({ superAdmin: false, devs: [dev("A")], rows: [row("A", "g1", { ...common, remoteDeviceId: null })] });
  assert.deepEqual(registered, unregistered);
  assert.doesNotMatch(JSON.stringify(unregistered), /203\.0\.113\.5|Unmanaged|"p1"/);
});

test("ADMIN/USER: one hidden chassis seen by two own switches is still ONE external node, ids are opaque and stable", () => {
  const strong = { neighborKey: "mac:0000.5e00.7777", remoteChassisId: "0000.5e00.7777", remoteDeviceId: "X" };
  const r = build({
    superAdmin: false,
    devs: [dev("A"), dev("B")],
    rows: [row("B", "g2", strong), row("A", "g1", strong), row("A", "g5", { neighborKey: "mac:0000.5e00.0001", remoteChassisId: "0000.5e00.0001" })],
  });
  assert.deepEqual(r.stubs.map((s) => [s.id, s.seenBy]), [["ext:1", ["A", "B"]], ["ext:2", ["A"]]]); // ordered by own switch/port, not by the hidden MAC
  assert.deepEqual(r.edges.map((e) => [e.id, e.source, e.target]).sort(), [["lldp:ext:1:1", "A", "ext:1"], ["lldp:ext:1:2", "B", "ext:1"], ["lldp:ext:2:1", "A", "ext:2"]].sort());
  assert.equal(new Set(r.edges.map((e) => e.id)).size, r.edges.length);
  assert.doesNotMatch(JSON.stringify(r), /5e00/);
});

test("ADMIN/USER: links between their own visible switches keep full LLDP detail", () => {
  const r = build({
    superAdmin: false,
    devs: [dev("A"), dev("B")],
    rows: [row("A", "g1", { remoteDeviceId: "B", remotePort: "g8", neighborKey: "mac:0000.5e00.000b" }), row("B", "g8", { remoteDeviceId: "A", remotePort: "g1", neighborKey: "mac:0000.5e00.000a" })],
  });
  assert.equal(r.stubs.length, 0);
  assert.equal(r.edges.length, 1);
  const e = r.edges[0]!;
  assert.deepEqual([e.targetKind, e.observedBy, e.portMatch, [e.sourcePort, e.targetPort].sort()], ["switch", "both", "mirrored", ["g1", "g8"]]);
  assert.match(e.id, /^lldp:/);
});

test("cross-organization link between two visible switches is flagged and keeps both owners' ids", () => {
  const e = build({
    devs: [dev("A", "o1"), dev("B", "o2")],
    rows: [row("A", "g1", { remoteDeviceId: "B", remotePort: "g8" })],
  }).edges[0]!;
  assert.deepEqual([e.crossOrganization, e.source, e.target], [true, "A", "B"]);
  assert.equal(build({ devs: [dev("A"), dev("B")], rows: [row("A", "g1", { remoteDeviceId: "B", remotePort: "g8" })] }).edges[0]!.crossOrganization, false);
});

test("stale = not seen again for longer than max(2 x polling interval, TTL)", () => {
  const ed = (lastSeen: Date, ttl: number | null) =>
    build({ devs: [dev("A"), dev("B")], rows: [row("A", "g1", { remoteDeviceId: "B", remotePort: "g8", lastSeen, ttlSeconds: ttl })] }).edges[0]!;
  assert.equal(ed(ago(19 * MIN), 120).stale, false);
  assert.equal(ed(ago(21 * MIN), 120).stale, true);
  assert.equal(ed(ago(21 * MIN), 3600).stale, false); // a long advertised TTL keeps it fresh
  assert.equal(ed(ago(61 * MIN), 3600).stale, true);
  assert.equal(ed(ago(21 * MIN), null).stale, true);
  assert.equal(ed(ago(5 * MIN), 120).ttlSeconds, 120);
});

test("a link stays stale only if its FRESHEST report is stale", () => {
  const e = build({
    devs: [dev("A"), dev("B")],
    rows: [
      row("A", "g1", { remoteDeviceId: "B", remotePort: "g8", lastSeen: ago(60 * MIN) }),
      row("B", "g8", { remoteDeviceId: "A", remotePort: "g1", lastSeen: ago(2 * MIN) }),
    ],
  }).edges[0]!;
  assert.equal(e.stale, false);
  assert.deepEqual(e.observations.map((o) => o.stale), [false, true]); // each observation keeps its own state
});

test("an offline switch makes its links 'last known'; old observations are kept, not dropped", () => {
  const rows = [row("A", "g1", { remoteDeviceId: "B", remotePort: "g8", lastSeen: ago(5 * MIN) }), row("A", "g2", { neighborKey: "mac:0000.5e00.4444" })];
  const off = (a: string, b: string) => build({ devs: [dev("A", "o1", a), dev("B", "o1", b)], rows });
  assert.deepEqual(off("online", "online").edges.map((e) => e.lastKnown), [false, false]);
  assert.deepEqual(off("offline", "online").edges.map((e) => e.lastKnown), [true, true]); // source offline: link and stub link
  const tgt = off("online", "offline").edges;
  assert.deepEqual(tgt.map((e) => [e.targetKind, e.lastKnown]).sort(), [["switch", true], ["unknown", false]]);
  assert.equal(off("offline", "online").edges.length, 2);
});

test("local port status comes from each observing switch's own telemetry and is never copied across", () => {
  const info = (status: "up" | "down", at: Date): PortStatusInfo => ({ status, telemetryAt: at, rxBps: 10, txBps: null });
  const portInfo = (d: string, p: string) => (d === "A" && p === "g1" ? info("up", ago(30 * MIN)) : null);
  const one = build({ devs: [dev("A"), dev("B")], portInfo, rows: [row("A", "g1", { remoteDeviceId: "B", remotePort: "g8" })] }).edges[0]!;
  assert.deepEqual(one.localPorts, [{ deviceId: "A", port: "g1", status: "up", telemetryAt: ago(30 * MIN).toISOString(), rxBps: 10, txBps: null }]);
  const both = build({
    devs: [dev("A"), dev("B")], portInfo,
    rows: [row("A", "g1", { remoteDeviceId: "B", remotePort: "g8" }), row("B", "g8", { remoteDeviceId: "A", remotePort: "g1" })],
  }).edges[0]!;
  assert.equal(both.localPorts.length, 2);
  const b = both.localPorts.find((p) => p.deviceId === "B")!;
  assert.deepEqual([b.status, b.telemetryAt], ["unknown", null]); // B has no telemetry: not guessed from A's port
});

test("selection: a link into another location is kept, a link entirely outside is not", () => {
  const rows = [
    row("A", "g1", { remoteDeviceId: "B", remotePort: "g8" }), // A selected, B outside
    row("B", "g2", { remoteDeviceId: "C", remotePort: "g3" }), // both outside
    row("B", "g4", { neighborKey: "mac:0000.5e00.5555" }), // stub reported by a switch outside
    row("C", "g5", { remoteDeviceId: "A", remotePort: "g6" }), // reverse report from outside into the selection
  ];
  const r = build({ devs: [dev("A"), dev("B"), dev("C")], select: ["A"], rows });
  assert.deepEqual(r.edges.map((e) => [e.source, e.target].sort().join("")).sort(), ["AB", "AC"]);
  assert.deepEqual([...r.switchIds].sort(), ["A", "B", "C"]);
  assert.equal(r.stubs.length, 0);
});

test("rows of switches the viewer cannot see, and self-references, are ignored", () => {
  const r = build({ devs: [dev("A")], rows: [row("GHOST", "g1", { remoteDeviceId: "A" }), row("A", "g2", { remoteDeviceId: "A" })] });
  assert.deepEqual([r.edges.length, r.stubs.length], [0, 0]);
});

test("without neighbour rows there is no link at all (nothing else can create one)", () => {
  const r = build({ devs: [dev("A"), dev("B"), dev("C")], rows: [] });
  assert.deepEqual([r.edges, r.stubs, [...r.switchIds]], [[], [], []]);
});
