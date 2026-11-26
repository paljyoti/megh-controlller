// Run: npx tsx --test tests/neighborPersist.test.ts   (from backend/; uses Node's built-in runner)
//
// No test database exists in this project, so these run against an in-memory stand-in for the
// parts of Prisma that syncDeviceNeighbors uses. The stand-in models what matters for these
// rules: upsert/deleteMany only describe an operation, and $transaction([...]) applies all of
// them to a copy of the table and commits only if every one succeeds (all-or-nothing, like
// Prisma's array transaction). What this does NOT prove: real SQL, the unique index, or the
// migration — those need a database and remain untested here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseLldpNeighbors } from "../src/services/topology/lldpParser.ts";
import { syncDeviceNeighbors, type NeighborDb } from "../src/services/topology/neighborPersist.ts";

type Row = {
  id: string;
  deviceId: string;
  localPort: string;
  neighborKey: string;
  remoteDeviceId: string | null;
  remoteChassisId: string | null;
  remoteMgmtIp: string | null;
  ttlSeconds: number | null;
  firstSeen: Date;
  lastSeen: Date;
};
type Op =
  | { op: "upsert"; args: any }
  | { op: "deleteMany"; args: { where: { deviceId: string; id: { in: string[] } } } };

const makeDb = (seed: Row[] = [], opts: { failOnOp?: number } = {}) => {
  let table = new Map(seed.map((r) => [r.id, { ...r }]));
  let nextId = 1000;
  const stats = { transactions: 0, topLevelWrites: 0 };

  const db = {
    neighbor: {
      findMany: async (args: { where: { deviceId: string } }) =>
        [...table.values()].filter((r) => r.deviceId === args.where.deviceId).map((r) => ({ ...r })),
      upsert: (args: any): Op => ({ op: "upsert", args }),
      deleteMany: (args: any): Op => ({ op: "deleteMany", args }),
    },
    $transaction: async (ops: Op[]) => {
      stats.transactions++;
      const copy = new Map([...table].map(([k, v]) => [k, { ...v }]));
      ops.forEach((o, i) => {
        if (opts.failOnOp === i) throw new Error("simulated database failure");
        if (o.op === "upsert") {
          const k = o.args.where.deviceId_localPort_neighborKey;
          const hit = [...copy.values()].find(
            (r) => r.deviceId === k.deviceId && r.localPort === k.localPort && r.neighborKey === k.neighborKey,
          );
          if (hit) Object.assign(hit, o.args.update);
          else {
            const id = `new${nextId++}`;
            copy.set(id, { id, ...o.args.create });
          }
        } else {
          for (const id of o.args.where.id.in) {
            const r = copy.get(id);
            if (r && r.deviceId === o.args.where.deviceId) copy.delete(id);
          }
        }
      });
      table = copy; // commit
      return [];
    },
  };
  return {
    db: db as unknown as NeighborDb,
    rows: () => [...table.values()].sort((a, b) => a.id.localeCompare(b.id)),
    stats,
  };
};

const NOW = new Date("2026-11-04T12:00:00Z");
const MIN = 30 * 60 * 1000;
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const DEV = { id: "dev1", serialNumber: "202503120004" };
const stored = (id: string, key: string, ageMs: number, extra: Partial<Row> = {}): Row => ({
  id,
  deviceId: "dev1",
  localPort: "gigabitEthernet0/1",
  neighborKey: key,
  remoteDeviceId: null,
  remoteChassisId: null,
  remoteMgmtIp: null,
  ttlSeconds: 120,
  firstSeen: ago(ageMs),
  lastSeen: ago(ageMs),
  ...extra,
});
const fixtureRows = () =>
  parseLldpNeighbors(readFileSync(new URL("./fixtures/managed-switch-lldp.txt", import.meta.url), "utf8"));
const managed = [
  { id: "swA", macAddress: "08-DF-CB-00-03-62", ipAddress: null },
  { id: "swB", macAddress: null, ipAddress: "172.16.0.139" },
];

test("two neighbours on one local port are both upserted, in one transaction", async () => {
  const { db, rows, stats } = makeDb();
  const res = await syncDeviceNeighbors(db, DEV, fixtureRows(), managed, NOW, MIN);
  assert.equal(res.rows, 2);
  assert.equal(stats.transactions, 1);
  assert.deepEqual(
    rows().map((r) => [r.localPort, r.neighborKey]),
    [
      ["gigabitEthernet0/1", "mac:08df.cb00.0362"],
      ["gigabitEthernet0/1", "mac:5ccc.ff1b.2d6c"],
    ],
  );
});

test("remoteDeviceId matches normalized chassis MAC first, management IP as fallback", async () => {
  const { db, rows } = makeDb();
  // neighbour 1: chassis 08df.cb00.0362 matches swA by MAC (device stored with dashes).
  // neighbour 2: chassis 5ccc.ff1b.2d6c matches no MAC, but 172.16.0.139 matches swB by IP.
  await syncDeviceNeighbors(db, DEV, fixtureRows(), managed, NOW, MIN);
  const byKey = Object.fromEntries(rows().map((r) => [r.neighborKey, r.remoteDeviceId]));
  assert.equal(byKey["mac:08df.cb00.0362"], "swA");
  assert.equal(byKey["mac:5ccc.ff1b.2d6c"], "swB");
});

test("MAC match wins over an IP match; unmatched neighbours get null (never matched by name)", async () => {
  const { db, rows } = makeDb();
  const devices = [
    { id: "byMac", macAddress: "08df.cb00.0362", ipAddress: null },
    { id: "byIp", macAddress: null, ipAddress: "172.16.0.80" }, // same neighbour's IP, different device
  ];
  await syncDeviceNeighbors(db, DEV, fixtureRows(), devices, NOW, MIN);
  const byKey = Object.fromEntries(rows().map((r) => [r.neighborKey, r.remoteDeviceId]));
  assert.equal(byKey["mac:08df.cb00.0362"], "byMac");
  assert.equal(byKey["mac:5ccc.ff1b.2d6c"], null);
});

test("re-polling the same neighbours updates lastSeen, keeps firstSeen, adds no duplicates", async () => {
  const { db, rows } = makeDb();
  await syncDeviceNeighbors(db, DEV, fixtureRows(), managed, ago(5 * 60 * 1000), MIN);
  await syncDeviceNeighbors(db, DEV, fixtureRows(), managed, NOW, MIN);
  assert.equal(rows().length, 2);
  for (const r of rows()) {
    assert.equal(r.lastSeen.getTime(), NOW.getTime());
    assert.equal(r.firstSeen.getTime(), ago(5 * 60 * 1000).getTime());
  }
});

test("a missing neighbour is deleted only after its stale grace has expired", async () => {
  const keep = fixtureRows();
  // within the floor: nothing is deleted
  const fresh = makeDb([stored("gone", "mac:dead.beef.0001", MIN - 60_000)]);
  await syncDeviceNeighbors(fresh.db, DEV, keep, managed, NOW, MIN);
  assert.ok(fresh.rows().some((r) => r.id === "gone"), "not yet stale -> kept");

  // past the floor but inside 3x its own TTL: still kept
  const longTtl = makeDb([stored("gone", "mac:dead.beef.0001", MIN + 60_000, { ttlSeconds: 20 * 60 })]);
  await syncDeviceNeighbors(longTtl.db, DEV, keep, managed, NOW, MIN);
  assert.ok(longTtl.rows().some((r) => r.id === "gone"), "inside 3x TTL -> kept");

  // past both: deleted, and the two reported neighbours (same port) are untouched
  const old = makeDb([stored("gone", "mac:dead.beef.0001", MIN + 60_000)]);
  await syncDeviceNeighbors(old.db, DEV, keep, managed, NOW, MIN);
  assert.ok(!old.rows().some((r) => r.id === "gone"), "expired -> deleted");
  assert.equal(old.rows().length, 2);
  assert.equal(old.stats.transactions, 1, "upserts and the delete share one transaction");
});

test("another switch's neighbours are never touched", async () => {
  const other = { ...stored("other", "mac:dead.beef.0001", 99 * MIN), deviceId: "dev2" };
  const { db, rows } = makeDb([other]);
  await syncDeviceNeighbors(db, DEV, fixtureRows(), managed, NOW, MIN);
  assert.ok(rows().some((r) => r.id === "other"));
});

test("ambiguous rows on a port do not cause existing neighbours there to be deleted", async () => {
  const warnings: string[] = [];
  const ambiguousRows = [
    { localPort: "gigabitEthernet0/1", remoteChassisId: null, remoteSystemName: null, remotePort: null, remoteMgmtIp: null, remoteDescription: null, ttlSeconds: null },
    { localPort: "gigabitEthernet0/1", remoteChassisId: null, remoteSystemName: null, remotePort: null, remoteMgmtIp: null, remoteDescription: null, ttlSeconds: null },
    { localPort: "gigabitEthernet0/2", remoteChassisId: "aaaa.bbbb.cccc", remoteSystemName: null, remotePort: null, remoteMgmtIp: null, remoteDescription: null, ttlSeconds: 120 },
  ];
  const { db, rows } = makeDb([
    stored("oldOnAmbiguousPort", "mac:dead.beef.0001", 99 * MIN), // would be stale, but its port is ambiguous
    { ...stored("oldElsewhere", "mac:dead.beef.0002", 99 * MIN), localPort: "gigabitEthernet0/9" },
  ]);
  const res = await syncDeviceNeighbors(db, DEV, ambiguousRows, [], NOW, MIN, (m) => warnings.push(m));
  assert.equal(res.rows, 1, "only the unambiguous neighbour is stored");
  const ids = rows().map((r) => r.id);
  assert.ok(ids.includes("oldOnAmbiguousPort"), "protected by the ambiguous-port rule");
  assert.ok(!ids.includes("oldElsewhere"), "other ports still expire normally");
  assert.equal(warnings.length, 1);
  assert.match(warnings[0]!, /gigabitEthernet0\/1/);
});

test("an inconclusive poll (nothing parsed) performs no writes and no deletes", async () => {
  const seed = [stored("a", "mac:aa", 99 * MIN), stored("b", "mac:bb", 99 * MIN)];
  const { db, rows, stats } = makeDb(seed);
  const res = await syncDeviceNeighbors(db, DEV, [], managed, NOW, MIN);
  assert.equal(res.rows, 0);
  assert.equal(stats.transactions, 0, "no transaction is even opened");
  assert.deepEqual(rows().map((r) => r.id), ["a", "b"]);
});

test("a transaction failure leaves no partial changes (upserts and deletes both rolled back)", async () => {
  const seed = [stored("gone", "mac:dead.beef.0001", 99 * MIN)];
  // ops order: upsert, upsert, deleteMany -> fail on the LAST op (the delete) and on the first.
  for (const failOnOp of [2, 0]) {
    const { db, rows } = makeDb(seed, { failOnOp });
    await assert.rejects(syncDeviceNeighbors(db, DEV, fixtureRows(), managed, NOW, MIN), /simulated database failure/);
    assert.deepEqual(
      rows().map((r) => r.id),
      ["gone"],
      `failOnOp=${failOnOp}: neither new neighbours nor the delete may persist`,
    );
  }
});
