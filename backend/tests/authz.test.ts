// Run: npx tsx --test tests/authz.test.ts   (from backend/)
// Prisma is replaced by a tiny in-memory store that honours the `where` filters the controllers
// send, so cross-organisation / unassigned access is really tested. No database, no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
process.env.ACCESS_TOKEN_SECRET = "test-secret";
const { default: prisma } = await import("../src/db/client.ts");
const { getDeviceAlarms, acknowledgeAlarm, resolveAlarm, getAllAlarms } = await import("../src/controllers/alarmController.ts");
const { getOrgDetails, getOrgUsers } = await import("../src/controllers/organisationController.ts");
const { getOrgDevicesPaginated, getOrgUsersPaginated } = await import("../src/controllers/paginatedListController.ts");
const { verifyUser } = await import("../src/middlewares/authMiddleware.ts");
const { errorHandler } = await import("../src/middlewares/errorHandler.ts");

const db = prisma as any;
const devices = [
  { id: "dA1", serialNumber: "SA1", organizationId: "orgA", assignedToId: "uA" },
  { id: "dA2", serialNumber: "SA2", organizationId: "orgA", assignedToId: null },
  { id: "dB1", serialNumber: "SB1", organizationId: "orgB", assignedToId: "uB" },
];
const alarms: any[] = [
  { id: "aA1", deviceId: "dA1", status: "active" },
  { id: "aA2", deviceId: "dA2", status: "active" },
  { id: "aB1", deviceId: "dB1", status: "active" },
];
const users = [
  { id: "uA", name: "A", email: "a@x", role: "USER", organizationId: "orgA" },
  { id: "uB", name: "B", email: "b@x", role: "USER", organizationId: "orgB" },
];

const matchDevice = (d: any, w: any = {}): boolean => {
  if (w.AND && !w.AND.every((x: any) => matchDevice(d, x))) return false;
  if (w.OR && !w.OR.some((x: any) => matchDevice(d, x))) return false;
  for (const k of ["id", "serialNumber", "organizationId", "assignedToId", "status"])
    if (k in w && d[k] !== w[k]) return false;
  return true;
};
db.device.findFirst = async (a: any) => devices.find((d) => matchDevice(d, a.where)) ?? null;
db.alarm.findMany = async (a: any) => alarms.filter((x) => x.deviceId === a.where.deviceId);
db.alarm.findFirst = async (a: any) => {
  const x = alarms.find((al) => al.id === a.where.id);
  const dev = x && devices.find((d) => d.id === x.deviceId);
  return x && dev && matchDevice(dev, a.where.device) ? x : null;
};
db.alarm.update = async (a: any) => ({ ...alarms.find((x) => x.id === a.where.id), ...a.data });
db.alarm.count = async () => 0;
db.organization.findUnique = async (a: any) =>
  ["orgA", "orgB"].includes(a.where.id) ? { id: a.where.id, name: a.where.id, devices: [], users: [], _count: {} } : null;
db.device.findMany = async () => [];
db.device.count = async () => 0;
db.user.findMany = async () => users;
db.user.count = async () => users.length;

const SUPER = { id: "uS", role: "SUPERADMIN", orgs: null };
const ADMIN_A = { id: "uAd", role: "ADMIN", orgs: { id: "orgA" } };
const USER_A = { id: "uA", role: "USER", orgs: { id: "orgA" } };
const ADMIN_NOORG = { id: "uX", role: "ADMIN", orgs: null };

const call = (fn: any, user: unknown, params: any = {}, query: any = {}) =>
  new Promise<{ out?: any; err?: any }>((resolve) => {
    const res = { status: () => ({ json: (out: any) => resolve({ out }) }) };
    fn({ user, params, query }, res, (err: any) => resolve({ err }));
  });

// ── H1: alarms ────────────────────────────────────────────────────────────────
test("alarms: SUPERADMIN reads and changes any organisation's alarms", async () => {
  assert.equal((await call(getDeviceAlarms, SUPER, { id: "dB1" })).err, undefined);
  assert.equal((await call(acknowledgeAlarm, SUPER, { id: "aB1" })).out.data.alarm.status, "acknowledged");
  assert.equal((await call(resolveAlarm, SUPER, { id: "aA1" })).out.data.alarm.status, "resolved");
});
test("alarms: ADMIN works inside their organisation", async () => {
  assert.equal((await call(getDeviceAlarms, ADMIN_A, { id: "dA2" })).err, undefined);
  assert.equal((await call(getDeviceAlarms, ADMIN_A, { id: "SA2" })).err, undefined, "serial number lookup");
  assert.equal((await call(acknowledgeAlarm, ADMIN_A, { id: "aA2" })).err, undefined);
  assert.equal((await call(resolveAlarm, ADMIN_A, { id: "aA2" })).err, undefined);
});
test("alarms: ADMIN cannot touch another organisation (by id or serial)", async () => {
  for (const id of ["dB1", "SB1"]) assert.equal((await call(getDeviceAlarms, ADMIN_A, { id })).err.statusCode, 404);
  assert.equal((await call(acknowledgeAlarm, ADMIN_A, { id: "aB1" })).err.statusCode, 404);
  assert.equal((await call(resolveAlarm, ADMIN_A, { id: "aB1" })).err.statusCode, 404);
});
test("alarms: USER only reaches alarms of devices assigned to them", async () => {
  assert.equal((await call(getDeviceAlarms, USER_A, { id: "dA1" })).err, undefined);
  assert.equal((await call(acknowledgeAlarm, USER_A, { id: "aA1" })).err, undefined);
  assert.equal((await call(resolveAlarm, USER_A, { id: "aA1" })).err, undefined);
});
test("alarms: USER is refused on same-org unassigned and other-org devices", async () => {
  assert.equal((await call(getDeviceAlarms, USER_A, { id: "dA2" })).err.statusCode, 404);
  assert.equal((await call(getDeviceAlarms, USER_A, { id: "dB1" })).err.statusCode, 404);
  for (const id of ["aA2", "aB1"]) {
    assert.equal((await call(acknowledgeAlarm, USER_A, { id })).err.statusCode, 404);
    assert.equal((await call(resolveAlarm, USER_A, { id })).err.statusCode, 404);
  }
});
test("alarms: unknown alarm is 404; missing user is 401; ADMIN without org fails closed (403)", async () => {
  assert.equal((await call(acknowledgeAlarm, SUPER, { id: "nope" })).err.statusCode, 404);
  for (const fn of [getDeviceAlarms, acknowledgeAlarm, resolveAlarm, getAllAlarms])
    assert.equal((await call(fn, undefined, { id: "x" })).err.statusCode, 401);
  assert.equal((await call(getDeviceAlarms, ADMIN_NOORG, { id: "dA1" })).err.statusCode, 403);
  assert.equal((await call(acknowledgeAlarm, ADMIN_NOORG, { id: "aA1" })).err.statusCode, 403);
  assert.equal((await call(resolveAlarm, ADMIN_NOORG, { id: "aA1" })).err.statusCode, 403);
});
test("alarms: a rejected write does not update anything", async () => {
  let updates = 0;
  const orig = db.alarm.update;
  db.alarm.update = async (a: any) => (updates++, orig(a));
  await call(acknowledgeAlarm, USER_A, { id: "aB1" });
  await call(resolveAlarm, ADMIN_A, { id: "aB1" });
  db.alarm.update = orig;
  assert.equal(updates, 0);
});

// ── H2: organisation reads ────────────────────────────────────────────────────
const orgEndpoints: [string, any][] = [
  ["details", getOrgDetails],
  ["users", getOrgUsers],
  ["devices-paginated", getOrgDevicesPaginated],
  ["users-paginated", getOrgUsersPaginated],
];
for (const [name, fn] of orgEndpoints) {
  test(`orgs/${name}: SUPERADMIN can read any organisation`, async () => {
    assert.equal((await call(fn, SUPER, { orgId: "orgA" })).err, undefined);
    assert.equal((await call(fn, SUPER, { orgId: "orgB" })).err, undefined);
  });
  test(`orgs/${name}: ADMIN reads own organisation, 403 for another`, async () => {
    assert.equal((await call(fn, ADMIN_A, { orgId: "orgA" })).err, undefined);
    assert.equal((await call(fn, ADMIN_A, { orgId: "orgB" })).err.statusCode, 403);
  });
  test(`orgs/${name}: USER is refused, even for their own organisation`, async () => {
    assert.equal((await call(fn, USER_A, { orgId: "orgA" })).err.statusCode, 403);
    assert.equal((await call(fn, USER_A, { orgId: "orgB" })).err.statusCode, 403);
  });
  test(`orgs/${name}: ADMIN without organisation and anonymous callers fail closed`, async () => {
    assert.equal((await call(fn, ADMIN_NOORG, { orgId: "orgA" })).err.statusCode, 403);
    assert.equal((await call(fn, undefined, { orgId: "orgA" })).err.statusCode, 401);
  });
}

// ── H3: JWT handling ──────────────────────────────────────────────────────────
const runAuth = async (headers: Record<string, string>, cookies?: any) => {
  const req: any = { cookies, header: (n: string) => headers[n] };
  let status = 0, body: any, nextCalled = false;
  const res: any = { status: (s: number) => ((status = s), { json: (b: any) => (body = b) }) };
  await new Promise<void>((done) => {
    verifyUser(req, res, (err?: any) => {
      if (err) errorHandler(err, req, res, () => {});
      else nextCalled = true;
      done();
    });
  });
  return { status, body, nextCalled, req };
};
const sign = (payload: object, opts: jwt.SignOptions = {}, secret = "test-secret") => jwt.sign(payload, secret, opts);

test("jwt: valid token authenticates and loads the user", async () => {
  db.user.findFirst = async () => ({ id: "uA", role: "USER" });
  const r = await runAuth({ Authorization: `Bearer ${sign({ id: "uA" })}` });
  assert.equal(r.nextCalled, true);
  assert.equal(r.req.user.id, "uA");
});
test("jwt: expired token → 401 without raw jwt message", async () => {
  const r = await runAuth({ Authorization: `Bearer ${sign({ id: "uA" }, { expiresIn: -10 })}` });
  assert.equal(r.status, 401);
  assert.equal(r.nextCalled, false);
  assert.doesNotMatch(JSON.stringify(r.body), /jwt|expired at|signature/i);
});
test("jwt: malformed, wrong-signature and payload-less tokens → 401", async () => {
  for (const t of ["garbage", sign({ id: "uA" }, {}, "other-secret"), sign({ foo: 1 })]) {
    const r = await runAuth({ Authorization: `Bearer ${t}` });
    assert.equal(r.status, 401, t);
    assert.equal(r.body.message, "Invalid or expired token");
  }
});
test("jwt: valid token for a deleted user → 401", async () => {
  db.user.findFirst = async () => null;
  assert.equal((await runAuth({ Authorization: `Bearer ${sign({ id: "gone" })}` })).status, 401);
});
test("jwt: missing token → 401", async () => {
  assert.equal((await runAuth({})).status, 401);
});
