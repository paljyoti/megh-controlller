// Run: npx tsx --test tests/topologyTiming.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  LLDP_MIN_STALE_MS, LLDP_POLL_INTERVAL_MS, STALE_AFTER_MS, isLldpStale, isMacStale, lldpStaleAfterMs,
} from "../src/services/topology/topologyTiming.ts";

const MIN = 60 * 1000;
const at = (base: Date, ms: number) => new Date(base.getTime() + ms);
const t0 = new Date("2026-12-02T10:00:00Z");

test("staleAfter = max(2 x polling interval, advertised TTL)", () => {
  assert.equal(lldpStaleAfterMs(null, 10 * MIN), 20 * MIN); // the default case: 20 minutes
  assert.equal(lldpStaleAfterMs(120, 10 * MIN), 20 * MIN); // a normal 120 s TTL never matters
  assert.equal(lldpStaleAfterMs(3600, 10 * MIN), 60 * MIN); // a TTL above 2 x interval wins
  assert.equal(lldpStaleAfterMs(1200, 10 * MIN), 20 * MIN);
  assert.equal(lldpStaleAfterMs(0, 10 * MIN), 20 * MIN); // a missing / non-positive TTL is ignored
  assert.equal(lldpStaleAfterMs(-5, 5 * MIN), 10 * MIN);
  assert.equal(lldpStaleAfterMs(null, 5 * MIN), 10 * MIN); // follows a changed polling interval
});

test("stale only when strictly older than the threshold", () => {
  assert.equal(isLldpStale(t0, 120, at(t0, 20 * MIN), 10 * MIN), false);
  assert.equal(isLldpStale(t0, 120, at(t0, 20 * MIN + 1), 10 * MIN), true);
  assert.equal(isLldpStale(t0, 7200, at(t0, 90 * MIN), 10 * MIN), false); // within a long TTL
  assert.equal(isLldpStale(t0, 7200, at(t0, 121 * MIN), 10 * MIN), true);
});

test("MAC entries use the poller's own 20 minute clean-up window", () => {
  assert.equal(STALE_AFTER_MS, 20 * MIN);
  assert.equal(isMacStale(t0, at(t0, 20 * MIN)), false);
  assert.equal(isMacStale(t0, at(t0, 20 * MIN + 1)), true);
});

test("the grace before a neighbour is deleted is unchanged (3 x polling interval)", () => {
  assert.equal(LLDP_MIN_STALE_MS, 3 * LLDP_POLL_INTERVAL_MS);
});

test("topologyPoller uses these constants and defines none of its own", () => {
  const src = readFileSync(new URL("../src/services/topology/topologyPoller.ts", import.meta.url), "utf8");
  assert.match(src, /from "\.\/topologyTiming\.js"/);
  for (const name of ["POLL_INTERVAL_MS", "STALE_AFTER_MS", "COMMAND_TIMEOUT_MS", "LLDP_POLL_INTERVAL_MS", "LLDP_COMMAND_TIMEOUT_MS", "LLDP_MIN_STALE_MS"])
    assert.doesNotMatch(src, new RegExp(`^const ${name}\\b`, "m"), name);
});
