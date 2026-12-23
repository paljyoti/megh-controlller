import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import bcrypt from "bcrypt";
import { Prisma } from "@prisma/client";
import prisma from "../src/db/client.ts";
import { login } from "../src/controllers/UserController.ts";
import { getLoginHistory } from "../src/controllers/loginHistoryController.ts";

function invoke(handler: any, req: unknown) {
  return new Promise<{
    status: number;
    body?: any;
    error?: any;
    cookies: Map<string, { value: string; options: unknown }>;
    headers: Map<string, string>;
  }>((resolve) => {
    let status = 200;
    const cookies = new Map();
    const headers = new Map();
    const res = {
      set: (name: string, value: string) => { headers.set(name, value); return res; },
      status: (code: number) => { status = code; return res; },
      cookie: (name: string, value: string, options: unknown) => { cookies.set(name, { value, options }); return res; },
      json: (body: unknown) => resolve({ status, body, cookies, headers }),
    };
    handler(req, res, (error: any) => resolve({ status: error.statusCode ?? 500, error, cookies, headers }));
  });
}

const db = prisma as any;
const orgs = { id: "org-a", name: "Organization A" };
const caller = (role: string, org?: typeof orgs) => ({ role, orgs: org });

// Prisma exposes generated methods through proxies, so assign stubs directly.
function stub(t: TestContext, target: any, name: string, implementation: (...args: any[]) => unknown) {
  const original = target[name];
  target[name] = implementation;
  t.after(() => { target[name] = original; });
}

test("login records successful and failed attempts without altering response contracts or writing credentials", async (t) => {
  const submittedPassword = "test-password";
  const existingUser = {
    id: "user-a", name: "Example User", email: "user@example.test", role: "USER", orgs, dept: null,
    password: await bcrypt.hash(submittedPassword, 4),
  };
  const updatedUser = { name: existingUser.name, email: existingUser.email, role: existingUser.role, orgs, dept: null };
  const loginEvents: any[] = [];
  let refreshToken: string | undefined;
  const previousAccess = process.env.ACCESS_TOKEN_SECRET;
  const previousRefresh = process.env.REFRESH_TOKEN_SECRET;
  process.env.ACCESS_TOKEN_SECRET = "login-history-test-access";
  process.env.REFRESH_TOKEN_SECRET = "login-history-test-refresh";
  t.after(() => {
    if (previousAccess === undefined) delete process.env.ACCESS_TOKEN_SECRET;
    else process.env.ACCESS_TOKEN_SECRET = previousAccess;
    if (previousRefresh === undefined) delete process.env.REFRESH_TOKEN_SECRET;
    else process.env.REFRESH_TOKEN_SECRET = previousRefresh;
  });
  stub(t, db.user, "findFirst", async ({ where }: any) => where.email === existingUser.email ? existingUser : null);
  stub(t, db.user, "update", async ({ data }: any) => {
    refreshToken = data.refreshToken;
    return { ...updatedUser, refreshToken };
  });
  stub(t, db.loginEvent, "create", async ({ data }: any) => { loginEvents.push(data); });

  const attempt = (email: string, password: string) => invoke(login, {
    body: { email, password },
    ip: "192.0.2.10",
    get: (name: string) => name === "User-Agent" ? "Windows Chrome/130 raw-user-agent-test-value" : undefined,
  });

  const success = await attempt(existingUser.email, submittedPassword);
  assert.equal(success.status, 200);
  assert.deepEqual(success.body.data.updatedUser, { ...updatedUser, refreshToken });
  assert.equal(success.cookies.get("accessToken")?.value, success.body.data.accessToken);
  assert.deepEqual(success.cookies.get("refreshToken"), { value: refreshToken, options: { httpOnly: true, secure: true } });
  assert.equal(success.body.message, "login successful");

  const wrongPassword = await attempt(existingUser.email, "incorrect");
  const unknownAccount = await attempt("unknown@example.test", "incorrect");
  const incomplete = await attempt(existingUser.email, "");
  assert.equal(wrongPassword.status, 501);
  assert.equal(wrongPassword.error.message, "password is wrong");
  assert.equal(unknownAccount.status, 404);
  assert.equal(unknownAccount.error.message, "user doesn't exits!!");
  assert.equal(incomplete.status, 400);
  assert.equal(wrongPassword.cookies.size + unknownAccount.cookies.size + incomplete.cookies.size, 0);

  const [successEvent, failedEvent, anonymousEvent] = loginEvents.map(({ occurredAt, ...event }) => {
    assert.ok(occurredAt instanceof Date);
    return event;
  });
  const metadata = { ipAddress: "192.0.2.10", clientInfo: "Chrome / Windows" };
  assert.deepEqual(successEvent, {
    status: "SUCCESSFUL", userId: existingUser.id, userName: existingUser.name, email: existingUser.email,
    role: existingUser.role, organizationId: orgs.id, organizationName: orgs.name, ...metadata,
  });
  assert.deepEqual(failedEvent, { ...successEvent, status: "FAILED" });
  assert.deepEqual(anonymousEvent, {
    status: "FAILED", userId: null, userName: null, email: null, role: null,
    organizationId: null, organizationName: null, ...metadata,
  });
  assert.equal(loginEvents.length, 3);
});

test("audit storage errors do not change the existing login error or leak audit data in logs", async (t) => {
  stub(t, db.user, "findFirst", async () => null);
  stub(t, db.loginEvent, "create", async () => { throw new Error("sensitive test detail"); });
  const log = t.mock.method(console, "error", () => {});
  const response = await invoke(login, { body: { email: "unknown@example.test", password: "incorrect" }, get: () => undefined });
  assert.equal(response.status, 404);
  assert.deepEqual(log.mock.calls.map((call) => call.arguments), [["[login history] Failed to persist a login event"]]);
});

test("history uses parameterized filters, matching counts, stable pagination and both admin scope checks", async (t) => {
  const rows = [{
    id: "e1", status: "FAILED", role: "USER", userName: "Example User", email: "user@example.test",
    occurredAt: new Date("2026-12-23T08:00:00.000Z"), organizationName: orgs.name, ipAddress: null, clientInfo: null,
  }];
  const queries: Prisma.Sql[] = [];
  stub(t, db, "$queryRaw", (strings: TemplateStringsArray, ...values: unknown[]) => {
    const query = Prisma.sql(strings, ...values);
    queries.push(query);
    return Promise.resolve(query.text.includes("COUNT(*)") ? [{ total: 12n }] : rows);
  });
  stub(t, db, "$transaction", (operations: Promise<unknown>[], options: unknown) => {
    assert.deepEqual(options, { isolationLevel: "RepeatableRead" });
    return Promise.all(operations);
  });
  const response = await invoke(getLoginHistory, {
    user: caller("ADMIN", orgs),
    query: {
      organizationId: "org-b", status: "FAILED", search: "  example%_  ", page: "2", limit: "5",
      from: "2026-12-23T00:00:00.000Z", before: "2026-12-24T00:00:00.000Z",
    },
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(response.body.data, { data: rows, pagination: { page: 2, limit: 5, totalPages: 3, totalRecords: 12 } });

  const [list, count] = queries;
  assert.ok(list && count);
  assert.match(list.text, /e\."organizationId" = \$1 AND EXISTS/);
  assert.match(list.text, /u\."id" = e\."userId" AND u\."organizationId" = \$2/);
  assert.match(list.text, /strpos\(lower\(e\."userName"\), lower\(\$3\)\)/);
  assert.match(list.text, /ORDER BY e\."occurredAt" DESC, e\."id" DESC/);
  assert.match(list.text, /e\."occurredAt" >= \$6.*e\."occurredAt" < \$7/s);
  assert.doesNotMatch(list.text, /password|accessToken|refreshToken|org-b|example%_/);
  assert.deepEqual(count.values, [orgs.id, orgs.id, "example%_", "example%_", "FAILED",
    new Date("2026-12-23T00:00:00.000Z"), new Date("2026-12-24T00:00:00.000Z")]);
  assert.deepEqual(list.values, [...count.values, 5, 5]);

  queries.length = 0;
  const global = await invoke(getLoginHistory, { user: caller("SUPERADMIN"), query: {} });
  assert.equal(global.status, 200);
  assert.equal(queries.length, 2);
  assert.doesNotMatch(queries.map((query) => query.text).join(" "), /WHERE|EXISTS/);
});

test("history rejects unauthorized callers and invalid filters before querying", async (t) => {
  const queryRaw = t.mock.fn(() => { throw new Error("unexpected database call"); });
  stub(t, db, "$queryRaw", queryRaw);
  for (const [user, status] of [
    [undefined, 401], [caller("USER", orgs), 403], [caller("ADMIN"), 403], [caller("UNKNOWN", orgs), 403],
  ] as const) {
    assert.equal((await invoke(getLoginHistory, { user, query: {} })).status, status);
  }
  for (const query of [
    { status: "UNKNOWN" }, { from: "2026-02-30T00:00:00.000Z" }, { before: ["2026-12-23"] },
    { from: "2026-12-24T00:00:00.000Z", before: "2026-12-23T00:00:00.000Z" },
  ]) {
    const response = await invoke(getLoginHistory, { user: caller("SUPERADMIN"), query });
    assert.equal(response.status, 400);
  }
  assert.equal(queryRaw.mock.callCount(), 0);
});
