// Run: npx tsx --test tests/deviceLocationController.test.ts   (from backend/)
// Prisma and the geocoder are stubbed: no database and no network are used.
import { test } from "node:test";
import assert from "node:assert/strict";
import prisma from "../src/db/client.ts";
import { geocoder } from "../src/services/geocoding.ts";
import { setDeviceLocation } from "../src/controllers/deviceLocationController.ts";

const writes: any[] = [];
const lookups: string[] = [];
const db = prisma as any;
db.device.findUnique = async () => ({ id: "d1", organizationId: "orgA" });
db.device.update = async (args: any) => { writes.push(args.data); return { id: "d1", ...args.data }; };
let point = { latitude: 18.94, longitude: 72.83, displayName: "Mumbai GPO, Maharashtra, India" };
(geocoder as any).geocodeAddress = async (a: string) => { lookups.push(a); return point; };
(geocoder as any).geocodePincode = async (p: string) => { lookups.push(p); return point; };

const admin = { id: "u1", role: "ADMIN", orgs: { id: "orgA" } };
const put = (body: unknown, user: unknown = admin) =>
  new Promise<{ out?: any; err?: any }>((resolve) => {
    writes.length = 0;
    const res = { status: () => ({ json: (out: any) => resolve({ out }) }) };
    (setDeviceLocation as any)({ user, params: { id: "d1" }, query: {}, body }, res, (err: any) => resolve({ err }));
  });

test("preview returns the resolved place and saves nothing", async () => {
  const r = await put({ method: "pincode", pincode: "400001", preview: true });
  assert.equal(r.out.data.preview, true);
  assert.equal(r.out.data.displayName, "Mumbai GPO, Maharashtra, India");
  assert.equal(r.out.data.location.latitude, 18.94);
  assert.equal(writes.length, 0);
});

test("confirming the previewed point saves it", async () => {
  const r = await put({ method: "pincode", pincode: "400001", expected: { latitude: 18.94, longitude: 72.83 } });
  assert.equal(r.err, undefined);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].latitude, 18.94);
});

test("a changed or malformed confirmation is refused with 409 and nothing is saved", async () => {
  for (const expected of [{ latitude: 19.5, longitude: 72.83 }, { latitude: "18.94", longitude: "72.83" }, {}, null]) {
    const r = await put({ method: "pincode", pincode: "400001", expected });
    assert.equal(r.err?.statusCode, 409, JSON.stringify(expected));
    assert.equal(writes.length, 0);
  }
});

test("without preview/expected the save works as before (Assign dialog path)", async () => {
  const r = await put({ method: "pincode", pincode: "400001" });
  assert.equal(r.out.message, "Location saved");
  assert.equal(writes.length, 1);
});

test("the stored address has control characters removed", async () => {
  await put({ method: "address", address: "  12 MG\u0000 Road,\n\tPune\u007f " });
  assert.equal(writes[0].address, "12 MG Road, Pune");
});

test("preview keeps the same access rules as saving", async () => {
  lookups.length = 0;
  const asUser = await put({ method: "pincode", pincode: "400001", preview: true }, { id: "u3", role: "USER" });
  assert.equal(asUser.err?.statusCode, 403);
  const otherOrg = await put({ method: "pincode", pincode: "400001", preview: true }, { id: "u2", role: "ADMIN", orgs: { id: "orgB" } });
  assert.equal(otherOrg.err?.statusCode, 403);
  assert.equal(lookups.length, 0);
});
