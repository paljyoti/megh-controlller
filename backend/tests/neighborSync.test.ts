// Run: npx tsx --test tests/neighborSync.test.ts   (from backend/; uses Node's built-in runner)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseLldpNeighbors } from "../src/services/topology/lldpParser.ts";
import {
  neighborIdentity,
  assignNeighborKeys,
  selectStaleNeighborIds,
  planNeighborSync,
  type ExistingNeighbor,
} from "../src/services/topology/neighborSync.ts";

const row = (o: Partial<ReturnType<typeof parseLldpNeighbors>[number]> = {}) => ({
  localPort: "gi0/1",
  remoteChassisId: null,
  remoteSystemName: null,
  remotePort: null,
  remoteMgmtIp: null,
  remoteDescription: null,
  ttlSeconds: null,
  ...o,
});

// ── identity ─────────────────────────────────────────────────────────────────────────────────
test("identity prefers chassis MAC, then management IP, then name/port, then none", () => {
  assert.equal(neighborIdentity(row({ remoteChassisId: "08df.cb00.0362", remoteMgmtIp: "10.0.0.1" })), "mac:08df.cb00.0362");
  assert.equal(neighborIdentity(row({ remoteMgmtIp: "10.0.0.1", remoteSystemName: "A" })), "ip:10.0.0.1");
  assert.equal(neighborIdentity(row({ remoteSystemName: "Sw A ", remotePort: "Fa0/1" })), "sn:sw a|rp:fa0/1");
  assert.equal(neighborIdentity(row({ remotePort: "Fa0/1" })), "rp:fa0/1");
  assert.equal(neighborIdentity(row()), "none");
  assert.equal(neighborIdentity(row({ remoteChassisId: "  ", remoteMgmtIp: "" })), "none");
});

test("identity is deterministic and does not depend on unrelated fields", () => {
  const a = row({ remoteChassisId: "aaaa.bbbb.cccc", ttlSeconds: 120, remoteDescription: "x" });
  const b = row({ remoteChassisId: "aaaa.bbbb.cccc", ttlSeconds: 999, remoteDescription: "y" });
  assert.equal(neighborIdentity(a), neighborIdentity(b));
  assert.equal(neighborIdentity(a), neighborIdentity(a));
});

// ── two neighbours on one local port (real Managed Ethernet Switch output) ───────────────────
test("the real two-neighbour output yields two distinct keys on the same port", () => {
  const text = readFileSync(new URL("./fixtures/managed-switch-lldp.txt", import.meta.url), "utf8");
  const { keyed, ambiguous } = assignNeighborKeys(parseLldpNeighbors(text));
  assert.equal(ambiguous.length, 0);
  assert.deepEqual(
    keyed.map((r) => [r.localPort, r.neighborKey]),
    [
      ["gigabitEthernet0/1", "mac:08df.cb00.0362"],
      ["gigabitEthernet0/1", "mac:5ccc.ff1b.2d6c"],
    ],
  );
});

test("missing chassis MAC falls back to management IP; neighbours stay distinct", () => {
  const { keyed } = assignNeighborKeys([row({ remoteMgmtIp: "10.0.0.1" }), row({ remoteMgmtIp: "10.0.0.2" })]);
  assert.deepEqual(keyed.map((r) => r.neighborKey), ["ip:10.0.0.1", "ip:10.0.0.2"]);
});

test("same strong identity with different remote ports stays two neighbours (suffix on both)", () => {
  const { keyed, ambiguous } = assignNeighborKeys([
    row({ remoteChassisId: "aaaa.bbbb.cccc", remotePort: "Fa0/1" }),
    row({ remoteChassisId: "aaaa.bbbb.cccc", remotePort: "Fa0/2" }),
  ]);
  assert.equal(ambiguous.length, 0);
  assert.deepEqual(keyed.map((r) => r.neighborKey), ["mac:aaaa.bbbb.cccc|rp:fa0/1", "mac:aaaa.bbbb.cccc|rp:fa0/2"]);
});

test("an exact repeat of a strong identity + remote port collapses to one neighbour", () => {
  const { keyed } = assignNeighborKeys([
    row({ remoteChassisId: "aaaa.bbbb.cccc", remotePort: "Fa0/1" }),
    row({ remoteChassisId: "aaaa.bbbb.cccc", remotePort: "Fa0/1" }),
  ]);
  assert.deepEqual(keyed.map((r) => r.neighborKey), ["mac:aaaa.bbbb.cccc"]);
});

test("indistinguishable weak identities on one port are reported ambiguous, never merged or stored", () => {
  const { keyed, ambiguous } = assignNeighborKeys([row(), row(), row({ localPort: "gi0/2" })]);
  assert.equal(ambiguous.length, 2);
  assert.deepEqual(keyed.map((r) => [r.localPort, r.neighborKey]), [["gi0/2", "none"]]);
  const named = assignNeighborKeys([row({ remoteSystemName: "A" }), row({ remoteSystemName: "A" })]);
  assert.equal(named.ambiguous.length, 2);
});

test("the same identity on DIFFERENT local ports is not a collision", () => {
  const { keyed, ambiguous } = assignNeighborKeys([
    row({ localPort: "gi0/1", remoteChassisId: "aaaa.bbbb.cccc" }),
    row({ localPort: "gi0/2", remoteChassisId: "aaaa.bbbb.cccc" }),
  ]);
  assert.equal(ambiguous.length, 0);
  assert.equal(keyed.length, 2);
});

// ── stale cleanup ────────────────────────────────────────────────────────────────────────────
const NOW = new Date("2026-11-04T12:00:00Z");
const MIN = 30 * 60 * 1000;
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const ex = (id: string, key: string, ageMs: number, ttl: number | null = 120, port = "gi0/1"): ExistingNeighbor => ({
  id,
  localPort: port,
  neighborKey: key,
  lastSeen: ago(ageMs),
  ttlSeconds: ttl,
});
const ref = (port: string, key: string) => `${port}\u0000${key}`;

test("one neighbour missing does not delete another neighbour on the same port", () => {
  const reportedB = new Set([ref("gi0/1", "mac:bb")]);
  // a missing but still inside the floor -> nothing deleted
  const fresh = [ex("a", "mac:aa", 2 * MIN), ex("b", "mac:bb", 2 * MIN)];
  assert.deepEqual(selectStaleNeighborIds(fresh, reportedB, new Set(), NOW, 3 * MIN), []);
  // a missing AND stale -> only a is deleted; b shares the port but was reported, so it survives
  const old = [ex("a", "mac:aa", 10 * MIN), ex("b", "mac:bb", 10 * MIN)];
  assert.deepEqual(selectStaleNeighborIds(old, reportedB, new Set(), NOW, MIN), ["a"]);
});

test("stale rule keeps the floor and the 3x TTL grace", () => {
  const e = [ex("short", "k1", MIN + 1000, 10), ex("long", "k2", MIN + 1000, 20 * 60), ex("nottl", "k3", MIN + 1000, null)];
  assert.deepEqual(selectStaleNeighborIds(e, new Set(), new Set(), NOW, MIN).sort(), ["nottl", "short"]);
});

test("a neighbour reported this poll is never stale, even if old", () => {
  const e = [ex("a", "mac:aa", 10 * MIN)];
  assert.deepEqual(selectStaleNeighborIds(e, new Set([ref("gi0/1", "mac:aa")]), new Set(), NOW, MIN), []);
});

test("ports with ambiguous reports are excluded from cleanup", () => {
  const e = [ex("a", "mac:aa", 10 * MIN, 120, "gi0/1"), ex("b", "mac:bb", 10 * MIN, 120, "gi0/2")];
  assert.deepEqual(selectStaleNeighborIds(e, new Set(), new Set(["gi0/1"]), NOW, MIN), ["b"]);
});

test("a neighbour on a port nothing reported any more is still expired individually", () => {
  const e = [ex("gone", "mac:zz", 10 * MIN, 120, "gi0/9")];
  assert.deepEqual(selectStaleNeighborIds(e, new Set([ref("gi0/1", "mac:aa")]), new Set(), NOW, MIN), ["gone"]);
});

// ── whole-poll plan ──────────────────────────────────────────────────────────────────────────
test("inconclusive poll (no parsed rows) plans no writes and no deletes", () => {
  const existing = [ex("a", "mac:aa", 100 * MIN)];
  const plan = planNeighborSync([], existing, NOW, MIN);
  assert.equal(plan.kind, "inconclusive");
  assert.deepEqual(plan.staleIds, []);
});

test("successful poll with two neighbours on one port keeps both and expires only the missing one", () => {
  const text = readFileSync(new URL("./fixtures/managed-switch-lldp.txt", import.meta.url), "utf8");
  const rows = parseLldpNeighbors(text);
  const existing = [
    ex("n1", "mac:08df.cb00.0362", 0, 120, "gigabitEthernet0/1"),
    ex("n2", "mac:5ccc.ff1b.2d6c", 0, 121, "gigabitEthernet0/1"),
    ex("old", "mac:dead.beef.0001", 5 * 60 * MIN, 120, "gigabitEthernet0/1"),
  ];
  const plan = planNeighborSync(rows, existing, NOW, MIN);
  assert.equal(plan.kind, "sync");
  if (plan.kind !== "sync") return;
  assert.equal(plan.keyed.length, 2);
  assert.deepEqual(plan.staleIds, ["old"]);
});
