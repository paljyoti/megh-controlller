// Run: npx tsx --test tests/locationGroups.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { LOCATION_KEY_RE, classifyLocation, groupByLocation } from "../src/services/topology/locationGroups.ts";

test("1. a valid saved PIN code wins", () => {
  assert.deepEqual(classifyLocation({ pincode: "110001", address: null }), { key: "pin:110001", kind: "pin", pincode: "110001", pinSource: "saved", address: null });
  assert.equal(classifyLocation({ pincode: "110001", address: "Somewhere 560001" }).pincode, "110001");
});

test("2. else the LAST 6-digit PIN token inside the address text", () => {
  const c = classifyLocation({ pincode: null, address: "Plot 400001, Fort,  Mumbai   400002" });
  assert.deepEqual([c.key, c.pinSource, c.address], ["pin:400002", "address-text", "Plot 400001, Fort, Mumbai 400002"]);
});

test("PIN-like numbers that are not PIN codes are ignored", () => {
  for (const address of ["Flat 1234567, Delhi", "Call 9876543210 Delhi", "Block 012345 Delhi", "Sector 12, Delhi"])
    assert.equal(classifyLocation({ pincode: null, address }).key, "nopin", address);
  assert.equal(classifyLocation({ pincode: "12345", address: "Delhi" }).key, "nopin"); // an invalid saved PIN is not used
});

test("3. an address without a PIN, 4. no saved location", () => {
  assert.deepEqual(classifyLocation({ pincode: null, address: "  Main Road, Pune " }).key, "nopin");
  for (const loc of [{ pincode: null, address: null }, { pincode: "", address: "   " }])
    assert.deepEqual(classifyLocation(loc), { key: "unset", kind: "unset", pincode: null, pinSource: null, address: null });
});

test("location keys have a strict, closed format", () => {
  for (const k of ["pin:110001", "nopin", "unset"]) assert.ok(LOCATION_KEY_RE.test(k), k);
  for (const k of ["pin:012345", "pin:1100011", "pin:", "NOPIN", "unset ", "pin:110001\n", "x", ""]) assert.ok(!LOCATION_KEY_RE.test(k), JSON.stringify(k));
});

test("groups are per organization and describe themselves honestly", () => {
  const devices = [
    { id: "a", organizationId: "o1", pincode: "110001", address: null },
    { id: "b", organizationId: "o1", pincode: null, address: "Tower 2, Delhi 110001" },
    { id: "c", organizationId: "o1", pincode: null, address: "tower 2, delhi 110001" },
    { id: "d", organizationId: "o1", pincode: null, address: "Pune" },
    { id: "e", organizationId: "o1", pincode: null, address: null },
    { id: "f", organizationId: "o2", pincode: "110001", address: null },
  ];
  const { groups, groupOf } = groupByLocation(devices);
  assert.deepEqual(groups.map((g) => [g.id, g.label, g.deviceIds]), [
    ["o1|pin:110001", "PIN 110001", ["a", "b", "c"]],
    ["o1|nopin", "Address without PIN", ["d"]],
    ["o1|unset", "Location not set", ["e"]],
    ["o2|pin:110001", "PIN 110001", ["f"]],
  ]);
  const g = groups[0]!;
  assert.deepEqual(g.pinSources.sort(), ["address-text", "saved"]);
  assert.equal(g.labelNote, "PIN taken from the address text");
  assert.deepEqual(g.addresses, { sample: ["Tower 2, Delhi 110001"], total: 1 }); // case-insensitive duplicates collapse
  assert.equal(groups[3]!.labelNote, "PIN-only location (area level)");
  // the lookup returns the FINAL group objects (regression: it once pointed at a stale copy)
  for (const gr of groups) for (const id of gr.deviceIds) assert.equal(groupOf.get(id), gr);
});

test("only a few addresses are listed, but the real total is reported", () => {
  const devices = Array.from({ length: 7 }, (_, i) => ({ id: `d${i}`, organizationId: "o", pincode: null, address: `Building ${i} 560001` }));
  const g = groupByLocation(devices).groups[0]!;
  assert.equal(g.addresses.sample.length, 3);
  assert.equal(g.addresses.total, 7);
});
