// Run: npx tsx --test tests/endpointInventory.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CLASSIFICATION, LABEL_REGISTERED, LABEL_UNKNOWN, LABEL_UNKNOWN_OUI, buildEndpointContext, classifyEndpoint, macSearchFragment,
} from "../src/services/topology/endpointInventory.ts";

const NOW = new Date("2026-12-02T12:00:00Z");
const row = (mac: string, o: Partial<{ vlanId: number; lastSeen: Date }> = {}) => ({
  mac, vlanId: o.vlanId ?? 1, type: "dynamic", learnedAt: "2026-12-02 11:00:00", firstSeen: new Date("2026-12-01T00:00:00Z"), lastSeen: o.lastSeen ?? new Date("2026-12-02T11:55:00Z"),
});
const dev = (id: string, mac: string | null) => ({ id, name: `name-${id}`, macAddress: mac });

test("a MAC equal to a visible managed device's system MAC is that registered device", () => {
  const ctx = buildEndpointContext([dev("A", "00:00:5E:00:53:10"), dev("B", null)]);
  const e = classifyEndpoint(row("0000.5e00.5310"), ctx, NOW);
  assert.deepEqual([e.classification, e.classificationLabel, e.registeredDevice, e.ouiMatchesManagedSwitch, e.mac], [CLASSIFICATION.registered, LABEL_REGISTERED, { id: "A", name: "name-A" }, false, "00:00:5e:00:53:10"]);
});

test("a MAC of a device the viewer cannot see is just an unknown endpoint (nothing about that device leaks)", () => {
  const visibleOnly = buildEndpointContext([dev("A", "0000.5e00.5310")]); // "HIDDEN" (…5320) is not passed in
  const e = classifyEndpoint(row("0000.5e00.5320"), visibleOnly, NOW);
  assert.deepEqual([e.classification, e.registeredDevice], [CLASSIFICATION.unknown, null]);
  assert.doesNotMatch(JSON.stringify(e), /HIDDEN|name-/);
});

test("an OUI shared with a managed switch is only a hint, with the neutral wording", () => {
  const ctx = buildEndpointContext([dev("A", "0000.5e00.5310")]);
  const hint = classifyEndpoint(row("0000.5e00.9999"), ctx, NOW);
  assert.deepEqual([hint.classification, hint.ouiMatchesManagedSwitch, hint.classificationLabel], [CLASSIFICATION.unknown, true, LABEL_UNKNOWN_OUI]);
  assert.equal(LABEL_UNKNOWN_OUI, "Unknown endpoint (OUI matches a managed switch)");
  assert.doesNotMatch(JSON.stringify(hint), /[Ss]witch \(same vendor\)/);
  const other = classifyEndpoint(row("1234.5678.9abc"), ctx, NOW);
  assert.deepEqual([other.ouiMatchesManagedSwitch, other.classificationLabel], [false, LABEL_UNKNOWN]);
});

test("two managed devices claiming one MAC are ambiguous: not matched to either", () => {
  const ctx = buildEndpointContext([dev("A", "0000.5e00.5310"), dev("B", "00:00:5e:00:53:10")]);
  const e = classifyEndpoint(row("0000.5e00.5310"), ctx, NOW);
  assert.deepEqual([e.classification, e.registeredDevice], [CLASSIFICATION.unknown, null]);
});

test("aging: an entry older than the poller's 20 minute window is flagged, not removed", () => {
  const ctx = buildEndpointContext([]);
  assert.equal(classifyEndpoint(row("0000.5e00.5311", { lastSeen: new Date("2026-12-02T11:41:00Z") }), ctx, NOW).stale, false);
  assert.equal(classifyEndpoint(row("0000.5e00.5311", { lastSeen: new Date("2026-12-02T11:39:00Z") }), ctx, NOW).stale, true);
});

test("seenOnSwitches is carried through and VLAN is kept as learned", () => {
  const e = classifyEndpoint(row("0000.5e00.5311", { vlanId: 100 }), buildEndpointContext([]), NOW, 3);
  assert.deepEqual([e.seenOnSwitches, e.vlanId, e.type], [3, 100, "dynamic"]);
});

test("MAC search: notations are converted to the stored dotted form; nonsense is invalid", () => {
  assert.equal(macSearchFragment(""), null);
  assert.equal(macSearchFragment("   "), null);
  assert.equal(macSearchFragment("00:00:5E:00:53:01"), "0000.5e00.5301");
  assert.equal(macSearchFragment("0000.5e00.5301"), "0000.5e00.5301");
  assert.equal(macSearchFragment("00-00-5e"), "0000.5e");
  assert.equal(macSearchFragment("0000.5e"), "0000.5e");
  assert.equal(macSearchFragment("AB"), "ab");
  for (const bad of ["gigabitEthernet0/1", "zz", "::", "00005e0053010000"]) assert.equal(macSearchFragment(bad), "invalid", bad);
});
