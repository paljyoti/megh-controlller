// Run: npx tsx --test tests/getAllDepts.test.ts   (from backend/)
// Prisma is stubbed: no database is used. The test checks the query that is sent, so a password hash
// or refresh token can never come back from getAllDepts.
import { test } from "node:test";
import assert from "node:assert/strict";
import prisma from "../src/db/client.ts";
import { getAllDepts } from "../src/controllers/organisationController.ts";

const db = prisma as any;
const queries: any[] = [];
db.organization.findFirst = async (args: any) => {
  queries.push(args);
  return { id: args.where.id, name: "Org", departments: [] };
};

const call = (user: unknown) =>
  new Promise<{ out?: any; err?: any }>((resolve) => {
    queries.length = 0;
    const res = { status: () => ({ json: (out: any) => resolve({ out }) }) };
    (getAllDepts as any)({ user }, res, (err: any) => resolve({ err }));
  });

const SENSITIVE = ["password", "refreshToken"];

test("users are selected explicitly and never include password or refresh token", async () => {
  const r = await call({ id: "u1", role: "USER", orgs: { id: "orgA" } });
  assert.equal(r.err, undefined);
  const users = queries[0].include.departments.include.users;
  assert.notEqual(users, true, "users must not be included wholesale");
  assert.equal(typeof users.select, "object");
  for (const key of SENSITIVE) assert.equal(users.select[key], undefined, `${key} must not be selected`);
  for (const [k, v] of Object.entries(users.select)) assert.equal(v, true, `${k} must be an explicit true`);
});

test("the fields the user list already exposes are still returned", async () => {
  await call({ id: "u1", role: "ADMIN", orgs: { id: "orgA" } });
  const selected = Object.keys(queries[0].include.departments.include.users.select).sort();
  assert.deepEqual(selected, ["createdAt", "departmentId", "email", "id", "name", "organizationId", "role", "updateAt"]);
});

test("organization scope is unchanged: always the caller's own organization", async () => {
  const r = await call({ id: "u1", role: "ADMIN", orgs: { id: "orgA" } });
  assert.deepEqual(queries[0].where, { id: "orgA" });
  assert.deepEqual(r.out.data.AllDept.id, "orgA");
  assert.equal(r.out.message, "successfully fetched all departments");
});

test("a caller without an organization is still rejected", async () => {
  const r = await call({ id: "u2", role: "USER", orgs: null });
  assert.equal(r.err.statusCode, 401);
  assert.equal(queries.length, 0);
});
