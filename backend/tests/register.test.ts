// Run: npx tsx --test tests/register.test.ts   (from backend/)
// Prisma is stubbed: no database is used.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import prisma from "../src/db/client.ts";
import { register } from "../src/controllers/UserController.ts";

const db = prisma as any;
const created: any[] = [];
db.user.findFirst = async () => null;
db.user.create = async (args: any) => {
  created.push(args.data);
  return { name: args.data.name, email: args.data.email, role: args.data.role };
};
// deptA belongs to orgA, deptB to orgB.
db.department.findUnique = async ({ where }: any) =>
  where.id === "deptA" ? { id: "deptA", organizationId: "orgA" } : where.id === "deptB" ? { id: "deptB", organizationId: "orgB" } : null;

beforeEach(() => {
  created.length = 0;
});

const adminA = { id: "a1", role: "ADMIN", orgs: { id: "orgA" } };
const superAdmin = { id: "s1", role: "SUPERADMIN", orgs: null };
const base = { name: "N", email: "n@x.test", password: "pw" };

const call = (user: unknown, body: Record<string, unknown>) =>
  new Promise<{ out?: any; err?: any }>((resolve) => {
    const res = { status: () => ({ json: (out: any) => resolve({ out }) }) };
    (register as any)({ user, body: { ...base, ...body } }, res, (err: any) => resolve({ err }));
  });

test("1. ADMIN creates a USER in their own organization; organizationId comes from the token", async () => {
  const r = await call(adminA, { role: "USER", orgsId: "orgA" });
  assert.equal(r.err, undefined);
  assert.equal(r.out.message, "user successfully created!!");
  assert.equal(created.length, 1);
  assert.equal(created[0].organizationId, "orgA");
  assert.equal(created[0].role, "USER");
});

test("1b. ADMIN with no role given still creates a USER-scope account in their organization", async () => {
  const r = await call(adminA, { orgsId: "orgA" });
  assert.equal(r.err, undefined);
  assert.equal(created[0].organizationId, "orgA");
});

test("2. ADMIN supplying another organization's id is rejected with 403", async () => {
  const r = await call(adminA, { role: "USER", orgsId: "orgB" });
  assert.equal(r.err.statusCode, 403);
  assert.equal(created.length, 0);
});

test("3. ADMIN cannot create an ADMIN or a SUPERADMIN (403)", async () => {
  for (const role of ["ADMIN", "SUPERADMIN"]) {
    const r = await call(adminA, { role, orgsId: "orgA" });
    assert.equal(r.err.statusCode, 403, role);
  }
  assert.equal(created.length, 0);
});

test("4. ADMIN using another organization's department is rejected with 403", async () => {
  const r = await call(adminA, { role: "USER", orgsId: "orgA", deptId: "deptB" });
  assert.equal(r.err.statusCode, 403);
  const unknown = await call(adminA, { role: "USER", orgsId: "orgA", deptId: "nope" });
  assert.equal(unknown.err.statusCode, 403);
  assert.equal(created.length, 0);
});

test("4b. ADMIN using a department of their own organization is accepted", async () => {
  const r = await call(adminA, { role: "USER", orgsId: "orgA", deptId: "deptA" });
  assert.equal(r.err, undefined);
  assert.equal(created[0].departmentId, "deptA");
  assert.equal(created[0].organizationId, "orgA");
});

test("5. ADMIN without an organization is rejected with 403", async () => {
  const r = await call({ id: "a2", role: "ADMIN", orgs: null }, { role: "USER", orgsId: "orgA" });
  assert.equal(r.err.statusCode, 403);
  assert.equal(created.length, 0);
});

test("6. SUPERADMIN behaviour is unchanged: any organization, any role", async () => {
  let r = await call(superAdmin, { role: "USER", orgsId: "orgB" });
  assert.equal(r.err, undefined);
  assert.equal(created[0].organizationId, "orgB");
  r = await call(superAdmin, { role: "ADMIN", orgsId: "orgC" });
  assert.equal(r.err, undefined);
  assert.equal(created[1].organizationId, "orgC");
  assert.equal(created[1].role, "ADMIN");
  r = await call(superAdmin, { role: "SUPERADMIN" });
  assert.equal(r.err, undefined);
  assert.equal(created[2].role, "SUPERADMIN");
});

test("7. Existing validation is unchanged: missing fields and super-admin creation by non-super-admins", async () => {
  assert.equal((await call(superAdmin, { name: "" })).err.statusCode, 400);
  assert.equal((await call(superAdmin, { role: "ADMIN" })).err.statusCode, 401); // admin needs an organization
  assert.equal((await call(superAdmin, { role: "USER" })).err.statusCode, 401); // user needs org or department
  assert.equal(created.length, 0);
});
