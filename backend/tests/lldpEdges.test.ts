// Run: npx tsx --test tests/lldpEdges.test.ts   (from backend/; uses Node's built-in runner)
import { test } from "node:test";
import assert from "node:assert/strict";
import { collectLldpEdges, lldpEdgeId, type LldpNeighborRef } from "../src/services/topology/lldpEdges.ts";

const stat = () => ({ status: "up" as const, rxBps: 1, txBps: 2 });
const nb = (o: Partial<LldpNeighborRef>): LldpNeighborRef => ({
  localPort: "gi0/1",
  neighborKey: "mac:aa",
  remotePort: "Fa0/1",
  remoteDeviceId: null,
  ...o,
});

test("two managed neighbours on one local port give two edges with distinct ids", () => {
  const nodes = new Set(["A", "B", "C"]);
  const { edges, lldpPorts } = collectLldpEdges(
    "A",
    [nb({ neighborKey: "mac:bb", remoteDeviceId: "B" }), nb({ neighborKey: "mac:cc", remoteDeviceId: "C", remotePort: "gi0/8" })],
    nodes,
    new Set(),
    stat,
  );
  assert.equal(edges.length, 2);
  assert.notEqual(edges[0]?.id, edges[1]?.id);
  assert.equal(edges[0]?.id, lldpEdgeId("A", "gi0/1", "mac:bb"));
  assert.deepEqual(edges.map((e) => e.target), ["B", "C"]);
  assert.equal(edges[1]?.targetPort, "gi0/8");
  assert.deepEqual([...lldpPorts], ["gi0/1"]);
});

test("reverse reports of the same endpoint-port pair draw one edge", () => {
  const nodes = new Set(["A", "B"]);
  const linked = new Set<string>();
  // A:Gi0/1 -> B:Gi0/8   and   B:Gi0/8 -> A:Gi0/1  (same physical link)
  const a = collectLldpEdges("A", [nb({ localPort: "Gi0/1", remotePort: "Gi0/8", remoteDeviceId: "B" })], nodes, linked, stat);
  const b = collectLldpEdges("B", [nb({ localPort: "Gi0/8", remotePort: "Gi0/1", remoteDeviceId: "A" })], nodes, linked, stat);
  assert.equal(a.edges.length, 1);
  assert.equal(b.edges.length, 0);
  assert.deepEqual([...b.lldpPorts], ["Gi0/8"], "the deduplicated side still claims its port so MAC hosts stay hidden");
});

test("the reverse match ignores case and surrounding whitespace only", () => {
  const nodes = new Set(["A", "B"]);
  const linked = new Set<string>();
  const a = collectLldpEdges("A", [nb({ localPort: "Gi0/1", remotePort: " GI0/8 ", remoteDeviceId: "B" })], nodes, linked, stat);
  const b = collectLldpEdges("B", [nb({ localPort: "gi0/8", remotePort: "gi0/1", remoteDeviceId: "A" })], nodes, linked, stat);
  assert.equal(a.edges.length + b.edges.length, 1);
});

test("two different port pairs between the same two switches produce two edges", () => {
  const nodes = new Set(["A", "B"]);
  const linked = new Set<string>();
  const a = collectLldpEdges(
    "A",
    [
      nb({ localPort: "Gi0/1", neighborKey: "mac:bb", remotePort: "Gi0/8", remoteDeviceId: "B" }),
      nb({ localPort: "Gi0/2", neighborKey: "mac:bb", remotePort: "Gi0/9", remoteDeviceId: "B" }),
    ],
    nodes,
    linked,
    stat,
  );
  // B reports both back; both are the same two physical links, so nothing extra is drawn.
  const b = collectLldpEdges(
    "B",
    [
      nb({ localPort: "Gi0/8", neighborKey: "mac:aa", remotePort: "Gi0/1", remoteDeviceId: "A" }),
      nb({ localPort: "Gi0/9", neighborKey: "mac:aa", remotePort: "Gi0/2", remoteDeviceId: "A" }),
    ],
    nodes,
    linked,
    stat,
  );
  assert.equal(a.edges.length, 2);
  assert.equal(b.edges.length, 0);
  assert.notEqual(a.edges[0]?.id, a.edges[1]?.id);
  assert.deepEqual(a.edges.map((e) => [e.sourcePort, e.targetPort]), [["Gi0/1", "Gi0/8"], ["Gi0/2", "Gi0/9"]]);
});

test("a reverse report with a different port pair is a different link, not a duplicate", () => {
  const nodes = new Set(["A", "B"]);
  const linked = new Set<string>();
  const a = collectLldpEdges("A", [nb({ localPort: "Gi0/1", remotePort: "Gi0/8", remoteDeviceId: "B" })], nodes, linked, stat);
  const b = collectLldpEdges("B", [nb({ localPort: "Gi0/9", remotePort: "Gi0/2", remoteDeviceId: "A" })], nodes, linked, stat);
  assert.equal(a.edges.length, 1);
  assert.equal(b.edges.length, 1);
});

test("a missing or blank remote port never collapses links: each directional report is kept", () => {
  const nodes = new Set(["A", "B"]);
  const linked = new Set<string>();
  const a = collectLldpEdges(
    "A",
    [
      nb({ localPort: "Gi0/1", neighborKey: "k1", remotePort: null, remoteDeviceId: "B" }),
      nb({ localPort: "Gi0/2", neighborKey: "k2", remotePort: "   ", remoteDeviceId: "B" }),
    ],
    nodes,
    linked,
    stat,
  );
  const b = collectLldpEdges("B", [nb({ localPort: "Gi0/8", remotePort: null, remoteDeviceId: "A" })], nodes, linked, stat);
  assert.equal(a.edges.length, 2, "two unrelated links to the same switch both survive");
  assert.equal(b.edges.length, 1, "the reverse report cannot be matched, so it is preserved");
  assert.equal(linked.size, 0, "nothing is recorded as a known link when ports are unknown");
  assert.equal(new Set([...a.edges, ...b.edges].map((e) => e.id)).size, 3, "ids stay unique");
});

test("a blank-port report does not hide a later report that has ports, and vice versa", () => {
  const nodes = new Set(["A", "B"]);
  const linked = new Set<string>();
  const first = collectLldpEdges("A", [nb({ localPort: "Gi0/1", remotePort: null, remoteDeviceId: "B" })], nodes, linked, stat);
  const second = collectLldpEdges("B", [nb({ localPort: "Gi0/8", remotePort: "Gi0/1", remoteDeviceId: "A" })], nodes, linked, stat);
  assert.equal(first.edges.length, 1);
  assert.equal(second.edges.length, 1);
});

test("different neighbour keys on different ports remain distinct and ids are deterministic", () => {
  const nodes = new Set(["A", "B", "C"]);
  const run = () =>
    collectLldpEdges(
      "A",
      [
        nb({ localPort: "Gi0/1", neighborKey: "mac:bb", remotePort: "Gi0/8", remoteDeviceId: "B" }),
        nb({ localPort: "Gi0/2", neighborKey: "mac:cc", remotePort: "Gi0/8", remoteDeviceId: "C" }),
      ],
      nodes,
      new Set(),
      stat,
    ).edges.map((e) => e.id);
  const ids = run();
  assert.equal(new Set(ids).size, 2);
  assert.deepEqual(ids, run(), "same input, same ids");
  assert.equal(ids[0], lldpEdgeId("A", "Gi0/1", "mac:bb"));
});

test("port names containing separator characters cannot make different links look identical", () => {
  const nodes = new Set(["A", "B"]);
  const linked = new Set<string>();
  const a = collectLldpEdges("A", [nb({ localPort: "p|q", remotePort: "r", remoteDeviceId: "B" })], nodes, linked, stat);
  const b = collectLldpEdges("B", [nb({ localPort: "r|x", remotePort: "p", remoteDeviceId: "A" })], nodes, linked, stat);
  assert.equal(a.edges.length + b.edges.length, 2);
});

test("unmanaged, out-of-scope and self neighbours produce no edge and do not claim the port", () => {
  const { edges, lldpPorts } = collectLldpEdges(
    "A",
    [nb({ remoteDeviceId: null }), nb({ neighborKey: "k2", remoteDeviceId: "Z" }), nb({ neighborKey: "k3", remoteDeviceId: "A" })],
    new Set(["A", "B"]),
    new Set(),
    stat,
  );
  assert.equal(edges.length, 0);
  assert.equal(lldpPorts.size, 0);
});

test("edge status and rates come from the local port", () => {
  const { edges } = collectLldpEdges("A", [nb({ remoteDeviceId: "B" })], new Set(["A", "B"]), new Set(), (p) =>
    p === "gi0/1" ? { status: "down", rxBps: null, txBps: null } : stat(),
  );
  assert.equal(edges[0]?.status, "down");
});
