// Run: npx tsx --test tests/getAllUser.test.ts   (from backend/)
// Prisma is stubbed: no database is used.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import prisma from "../src/db/client.ts";
import { getAllUser } from "../src/controllers/UserController.ts";

const db = prisma as any;
const queries: any[] = [];
db.user.findMany = async (args: any) => {
  queries.push(args);
  return [{ id: "u1" }];
};
beforeEach(() => {
  queries.length = 0;
});

const call = (user: unknown) =>
  new Promise<{ out?: any; err?: any }>((resolve) => {
    const res = { status: () => ({ json: (out: any) => resolve({ out }) }) };
    (getAllUser as any)({ user }, res, (err: any) => resolve({ err }));
  });

test("SUPERADMIN lists all users (no organization filter)", async () => {
  const r = await call({ id: "s", role: "SUPERADMIN", orgs: null });
  assert.equal(r.err, undefined);
  assert.deepEqual(queries[0].where, {});
  assert.equal(r.out.data.users.length, 1);
});

test("ADMIN with an organization only gets that organization's users", async () => {
  const r = await call({ id: "a", role: "ADMIN", orgs: { id: "orgA" } });
  assert.equal(r.err, undefined);
  assert.deepEqual(queries[0].where, { organizationId: "orgA" });
});

test("ADMIN without an organization gets 403 and no query runs", async () => {
  for (const orgs of [null, undefined, {}, { id: "" }]) {
    const r = await call({ id: "a", role: "ADMIN", orgs });
    assert.equal(r.err.statusCode, 403);
  }
  assert.equal(queries.length, 0);
});

test("USER is denied and no query runs", async () => {
  const r = await call({ id: "u", role: "USER", orgs: { id: "orgA" } });
  assert.equal(r.err.statusCode, 403);
  assert.equal(queries.length, 0);
});

test("missing user is 401 and no query runs", async () => {
  const r = await call(undefined);
  assert.equal(r.err.statusCode, 401);
  assert.equal(queries.length, 0);
});

test("an unknown role gets 403 and no query runs", async () => {
  for (const role of ["AUDITOR", "", undefined, "superadmin"]) {
    const r = await call({ id: "x", role, orgs: { id: "orgA" } });
    assert.equal(r.err.statusCode, 403, String(role));
  }
  assert.equal(queries.length, 0);
});
