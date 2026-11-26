// Run: npx tsx --test tests/keyedMutex.test.ts   (from backend/; uses Node's built-in runner)
// Drives the real mutex with promises the test controls — no MQTT, no database, no timers racing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createKeyedMutex } from "../src/services/topology/keyedMutex.ts";

const tick = () => new Promise<void>((r) => setImmediate(r));
const gate = () => {
  let open!: () => void;
  const promise = new Promise<void>((r) => (open = r));
  return { promise, open };
};

test("two simultaneous calls for the same key run their critical sections sequentially", async () => {
  const m = createKeyedMutex();
  const events: string[] = [];
  const g = gate();
  const a = m.run("dev1", async () => {
    events.push("A:start");
    await g.promise;
    events.push("A:end");
    return "a";
  });
  const b = m.run("dev1", async () => {
    events.push("B:start");
    events.push("B:end");
    return "b";
  });
  await tick();
  assert.deepEqual(events, ["A:start"], "B must wait while A is running");
  g.open();
  assert.deepEqual(await Promise.all([a, b]), ["a", "b"], "B still runs (not skipped) and returns its own result");
  assert.deepEqual(events, ["A:start", "A:end", "B:start", "B:end"]);
});

test("a read-modify-write across an await is serialized: no lost updates", async () => {
  const m = createKeyedMutex();
  let counter = 0;
  const bump = () =>
    m.run("dev1", async () => {
      const read = counter;
      await tick(); // another caller would interleave here without the lock
      counter = read + 1;
    });
  await Promise.all(Array.from({ length: 10 }, bump));
  assert.equal(counter, 10);

  // sanity check that the scenario really loses updates when unguarded
  counter = 0;
  await Promise.all(
    Array.from({ length: 10 }, async () => {
      const read = counter;
      await tick();
      counter = read + 1;
    }),
  );
  assert.ok(counter < 10, "unguarded version must race, otherwise this test proves nothing");
});

test("calls for different keys run concurrently", async () => {
  const m = createKeyedMutex();
  const started: string[] = [];
  const gA = gate();
  const gB = gate();
  const a = m.run("dev1", async () => {
    started.push("dev1");
    await gA.promise;
  });
  const b = m.run("dev2", async () => {
    started.push("dev2");
    await gB.promise;
  });
  await tick();
  assert.deepEqual(started.sort(), ["dev1", "dev2"], "both started while neither has finished");
  gA.open();
  gB.open();
  await Promise.all([a, b]);
});

test("a failed operation releases the lock and the next call proceeds", async () => {
  const m = createKeyedMutex();
  const failing = m.run("dev1", async () => {
    throw new Error("device timed out");
  });
  const next = m.run("dev1", async () => "ok");
  await assert.rejects(failing, /device timed out/, "the caller still sees its own error");
  assert.equal(await next, "ok");
  assert.equal(m.pendingKeys(), 0);
});

test("a failure while others are queued does not break the queue or leak an unhandled rejection", async () => {
  const unhandled: unknown[] = [];
  const onUnhandled = (e: unknown) => unhandled.push(e);
  process.on("unhandledRejection", onUnhandled);
  try {
    const m = createKeyedMutex();
    const g = gate();
    const a = m.run("dev1", async () => {
      await g.promise;
      throw new Error("boom");
    });
    const b = m.run("dev1", async () => "b");
    const c = m.run("dev1", async () => "c");
    g.open();
    await assert.rejects(a, /boom/);
    assert.deepEqual(await Promise.all([b, c]), ["b", "c"]);
    await tick();
    await tick();
  } finally {
    process.off("unhandledRejection", onUnhandled);
  }
  assert.deepEqual(unhandled, []);
});

test("the key is not removed while another caller is waiting, and is removed once the queue drains", async () => {
  const m = createKeyedMutex();
  const order: string[] = [];
  const gA = gate();
  const gB = gate();
  const a = m.run("dev1", async () => {
    order.push("A");
    await gA.promise;
  });
  const b = m.run("dev1", async () => {
    order.push("B");
    await gB.promise;
  });
  const c = m.run("dev1", async () => {
    order.push("C");
  });

  gA.open();
  await a; // A has finished and run its cleanup while B and C are queued
  assert.equal(m.pendingKeys(), 1, "entry must survive A finishing: B and C are still waiting");

  // a caller arriving now must still queue behind C, not slip in because the entry was dropped
  const d = m.run("dev1", async () => {
    order.push("D");
  });
  await tick();
  assert.deepEqual(order, ["A", "B"], "C and D wait for B");

  gB.open();
  await Promise.all([b, c, d]);
  assert.deepEqual(order, ["A", "B", "C", "D"]);
  assert.equal(m.pendingKeys(), 0, "no leaked entries after the queue drains");

  // and the key is reusable afterwards
  assert.equal(await m.run("dev1", async () => "again"), "again");
  assert.equal(m.pendingKeys(), 0);
});

test("many different keys leave no entries behind", async () => {
  const m = createKeyedMutex();
  await Promise.all(Array.from({ length: 50 }, (_, i) => m.run(`dev${i}`, async () => i)));
  assert.equal(m.pendingKeys(), 0);
});
