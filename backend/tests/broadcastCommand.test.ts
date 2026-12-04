// Run: npx tsx --test tests/broadcastCommand.test.ts   (from backend/)
// mqtt.connect is replaced by a fake client before the app code loads, so no broker, certificate
// or network is used and nothing is sent anywhere. The route's own middleware chain is run as is.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "mqtt-test-"));
for (const f of ["ca.crt", "client.crt", "client.key"]) writeFileSync(join(dir, f), "dummy");
process.env.MQTT_CERT_DIR = dir;

const { default: mqtt } = await import("mqtt");
(mqtt as any).connect = () => ({ on() {}, subscribe() {}, publish() {}, end() {} });
const { default: mqttClient } = await import("../src/config/mqttConfig.ts");
const { default: router } = await import("../src/routes/deviceRoutes.ts");

const published: { topic: string; payload: any; opts: any }[] = [];
(mqttClient as any).publish = (topic: string, payload: string, opts: any) => {
  published.push({ topic, payload: JSON.parse(payload), opts });
};

// Run the handlers registered for POST /broadcast (role check, then the controller).
const layer = (router as any).stack.find((l: any) => l.route?.path === "/broadcast" && l.route.methods.post);
const chain: ((req: any, res: any, next: (e?: any) => void) => unknown)[] = layer.route.stack.map((l: any) => l.handle);

const send = (user: unknown, body: unknown) =>
  new Promise<{ status?: number; out?: any; err?: any }>((resolve) => {
    published.length = 0;
    const req = { user, body };
    const res = { status: (status: number) => ({ json: (out: any) => resolve({ status, out }) }) };
    let i = 0;
    const next = (err?: any): void => {
      if (err) return resolve({ err });
      const h = chain[i++];
      if (h) void h(req, res, next);
    };
    next();
  });

test("ADMIN is rejected with 403 and nothing is published", async () => {
  const r = await send({ id: "a1", role: "ADMIN", orgs: { id: "orgA" } }, { command: "show version", mode: "exec" });
  assert.equal(r.err?.statusCode, 403);
  assert.equal(published.length, 0);
});

test("USER is rejected with 403 and nothing is published", async () => {
  const r = await send({ id: "u1", role: "USER", orgs: { id: "orgA" } }, { command: "show version", mode: "exec" });
  assert.equal(r.err?.statusCode, 403);
  assert.equal(published.length, 0);
});

test("SUPERADMIN still publishes to switch/all/request with the same payload, QoS and response", async () => {
  const r = await send({ id: "s1", role: "SUPERADMIN", orgs: null }, { command: "show version", mode: "exec", params: { a: 1 } });
  assert.equal(r.err, undefined);
  assert.equal(r.status, 200);
  assert.equal(r.out.message, "Broadcast command sent to all switches");
  assert.match(r.out.data.requestId, /^broadcast_[0-9a-f]{10}$/);
  assert.equal(published.length, 1);
  assert.equal(published[0]!.topic, "switch/all/request");
  assert.deepEqual(published[0]!.opts, { qos: 1 });
  assert.deepEqual(published[0]!.payload, { request_id: r.out.data.requestId, command: "show version", mode: "exec", params: { a: 1 } });
});

test("SUPERADMIN input validation is unchanged (missing command / bad mode -> 400, nothing published)", async () => {
  const su = { id: "s1", role: "SUPERADMIN", orgs: null };
  assert.equal((await send(su, { mode: "exec" })).err.statusCode, 400);
  assert.equal((await send(su, { command: "x", mode: "other" })).err.statusCode, 400);
  assert.equal(published.length, 0);
});
