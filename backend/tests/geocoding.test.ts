// Run: npx tsx --test tests/geocoding.test.ts   (from backend/) — HTTP is mocked, no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanAddress, createGeocoder, GeocodeError, isValidPincode } from "../src/services/geocoding.ts";

const jsonRes = (body: unknown, ok = true, status = 200) =>
  ({ ok, status, json: async () => body }) as unknown as Response;

const make = (impl: (url: string, init: RequestInit) => Promise<Response>) =>
  createGeocoder({ baseUrl: "http://geo.test/", minIntervalMs: 0, fetchImpl: impl as unknown as typeof fetch });

test("isValidPincode", () => {
  assert.ok(isValidPincode("400001"));
  for (const bad of ["012345", "12345", "1234567", "abcdef", "40 001", ""]) assert.ok(!isValidPincode(bad), bad);
});

test("address lookup sends q + User-Agent and parses lat/lon", async () => {
  let seen = { url: "", ua: "" };
  const g = make(async (url, init) => {
    seen = { url, ua: (init.headers as Record<string, string>)["User-Agent"] ?? "" };
    return jsonRes([{ lat: "19.07", lon: "72.87", display_name: "Mumbai" }]);
  });
  const r = await g.geocodeAddress("Gateway of India, Mumbai");
  assert.deepEqual(r, { latitude: 19.07, longitude: 72.87, displayName: "Mumbai" });
  assert.match(seen.url, /^http:\/\/geo\.test\/search\?/);
  assert.match(seen.url, /q=Gateway\+of\+India%2C\+Mumbai/);
  assert.match(seen.ua, /MeghController/);
});

test("pincode lookup uses postalcode and rejects results outside India", async () => {
  const ok = make(async (url) => {
    assert.match(url, /postalcode=400001/);
    return jsonRes([{ lat: "18.94", lon: "72.83", display_name: "Mumbai GPO" }]);
  });
  assert.equal((await ok.geocodePincode("400001")).latitude, 18.94);
  const wrong = make(async () => jsonRes([{ lat: "51.5", lon: "-0.12", display_name: "London" }]));
  await assert.rejects(wrong.geocodePincode("400001"), (e: GeocodeError) => e.code === "NOT_FOUND");
});

test("error mapping: empty result, bad input, HTTP error, network failure", async () => {
  await assert.rejects(make(async () => jsonRes([])).geocodeAddress("nowhere at all"), (e: GeocodeError) => e.code === "NOT_FOUND");
  await assert.rejects(make(async () => jsonRes([])).geocodeAddress("abc"), (e: GeocodeError) => e.code === "INVALID_INPUT");
  await assert.rejects(make(async () => jsonRes([])).geocodePincode("0123"), (e: GeocodeError) => e.code === "INVALID_INPUT");
  await assert.rejects(make(async () => jsonRes({}, false, 503)).geocodeAddress("some real address"), (e: GeocodeError) => e.code === "UNAVAILABLE");
  await assert.rejects(make(async () => { throw new Error("ECONNREFUSED"); }).geocodeAddress("some real address"), (e: GeocodeError) => e.code === "UNAVAILABLE");
});

test("calls are serialised and spaced by minIntervalMs", async () => {
  const starts: number[] = [];
  const g = createGeocoder({
    baseUrl: "http://geo.test",
    minIntervalMs: 60,
    fetchImpl: (async () => { starts.push(Date.now()); return jsonRes([{ lat: "20", lon: "78", display_name: "x" }]); }) as unknown as typeof fetch,
  });
  await Promise.all([g.geocodeAddress("first address here"), g.geocodeAddress("second address here")]);
  assert.equal(starts.length, 2);
  assert.ok(starts[1]! - starts[0]! >= 55, `gap was ${starts[1]! - starts[0]!}ms`);
});

test("cleanAddress strips control characters and keeps normal address text", () => {
  assert.equal(cleanAddress("Plot\u0000 12,\u0007 MG\u001b Road\u007f\u0085"), "Plot 12, MG Road");
  assert.equal(cleanAddress("  Line one\r\n\tLine two  "), "Line one Line two");
  const kept = "Flat #4/B, \"Sai\" Complex (Near St. Mary's) & Co. - Pune: 411001; क्‍ष नगर, Café";
  assert.equal(cleanAddress(kept), kept);
  assert.equal(cleanAddress("\u0000\u0001\u0002"), "");
});

test("an address made only of control characters is rejected without any lookup", async () => {
  let called = 0;
  const g = make(async () => { called += 1; return jsonRes([]); });
  await assert.rejects(g.geocodeAddress("\u0000\u0000\u0000\u0000\u0000\u0000"), (e: GeocodeError) => e.code === "INVALID_INPUT");
  assert.equal(called, 0);
});
