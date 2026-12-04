// Run: npx tsx --test tests/topologyScope.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { deviceWhereForUser, isSuperAdmin, networkScopeWhere } from "../src/services/topology/topologyScope.ts";

const EMPTY = { id: { in: [] } };

test("deviceWhereForUser: SUPERADMIN sees every organization-assigned device", () => {
  assert.deepEqual(deviceWhereForUser({ id: "u", role: "SUPERADMIN" }), { organizationId: { not: null } });
  assert.deepEqual(deviceWhereForUser({ id: "u", role: "SUPERADMIN", orgs: { id: "o1" } }), { organizationId: { not: null } });
});

test("deviceWhereForUser: ADMIN sees ALL devices of their organization, never filtered by assignment", () => {
  const w = deviceWhereForUser({ id: "u", role: "ADMIN", orgs: { id: "o1" } });
  assert.deepEqual(w, { organizationId: "o1" });
  assert.equal("assignedToId" in w, false);
});

test("deviceWhereForUser: USER sees only devices assigned to them", () => {
  assert.deepEqual(deviceWhereForUser({ id: "u", role: "USER" }), { assignedToId: "u" });
  // an organization on the user does not widen a USER's scope
  assert.deepEqual(deviceWhereForUser({ id: "u", role: "USER", orgs: { id: "o1" } }), { assignedToId: "u" });
});

test("deviceWhereForUser fails closed: ADMIN without organization, unknown roles, wrong case", () => {
  assert.deepEqual(deviceWhereForUser({ id: "u", role: "ADMIN", orgs: null }), EMPTY);
  assert.deepEqual(deviceWhereForUser({ id: "u", role: "ADMIN" }), EMPTY);
  assert.deepEqual(deviceWhereForUser({ id: "u", role: "ADMIN", orgs: { id: "" } }), EMPTY);
  assert.deepEqual(deviceWhereForUser({ id: "", role: "USER" }), EMPTY);
  for (const role of ["SOMETHING", "", "superadmin", "Admin", "user", "OWNER"])
    assert.deepEqual(deviceWhereForUser({ id: "u", role }), EMPTY, role);
});

test("deviceWhereForUser returns a fresh object each time (callers cannot mutate a shared scope)", () => {
  const a = deviceWhereForUser({ id: "u", role: "X" });
  const b = deviceWhereForUser({ id: "u", role: "X" });
  assert.notEqual(a, b);
});

test("networkScopeWhere is never wider: organization devices only, everything else sees nothing", () => {
  assert.deepEqual(networkScopeWhere({ id: "u", role: "ADMIN", orgs: { id: "o1" } }), { AND: [{ organizationId: "o1" }, { organizationId: { not: null } }] });
  assert.deepEqual(networkScopeWhere({ id: "u", role: "USER" }), { AND: [{ assignedToId: "u" }, { organizationId: { not: null } }] });
  assert.deepEqual(networkScopeWhere({ id: "u", role: "SUPERADMIN" }), { AND: [{ organizationId: { not: null } }, { organizationId: { not: null } }] });
  assert.deepEqual(networkScopeWhere({ id: "u", role: "SOMETHING" }), EMPTY);
  assert.deepEqual(networkScopeWhere({ id: "u", role: "ADMIN" }).AND, [EMPTY, { organizationId: { not: null } }]);
});

test("isSuperAdmin", () => {
  assert.equal(isSuperAdmin({ id: "u", role: "SUPERADMIN" }), true);
  for (const role of ["ADMIN", "USER", "superadmin", ""]) assert.equal(isSuperAdmin({ id: "u", role }), false, role);
});
