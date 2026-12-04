// Run: npx tsx --test tests/macTableParser.test.ts   (from backend/; Node's built-in runner)
// Fixture: a real "show mac-address-table" capture from a TR-MS2910-P (command log), with every MAC
// address replaced by an RFC 7042 documentation address. Structure, columns and timestamps are real.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { macOui, macToColon, normalizeMac, parseMacTable } from "../src/services/topology/macTableParser.ts";

const fixture = readFileSync(new URL("./fixtures/mac_table_sanitized.txt", import.meta.url), "utf8");

test("real capture: every data row is parsed, header and ruler are skipped", () => {
  const rows = parseMacTable(fixture);
  assert.equal(rows.length, 29);
  assert.deepEqual(rows[0], {
    vlanId: 1, mac: "0000.5e00.5301", type: "dynamic", port: "gigabitEthernet0/8", forward: true, learnedAt: "2026-10-28 17:41:01",
  });
  assert.ok(rows.every((r) => /^0000\.5e00\.[0-9a-f]{4}$/.test(r.mac) && r.vlanId >= 1 && r.port.length > 0));
  assert.equal(new Set(rows.map((r) => r.mac)).size, 29);
});

test("extra spaces, upper-case hex and a missing time column", () => {
  // The switch's output has no carriage returns (checked against the stored responses), and the
  // existing parser does not accept them; that is not changed here.
  const text = "VLAN MAC Address Type Ports FWD Time\n--\n10   0000.5e00.5401   static   gigabitEthernet0/1   1\n  20  0000.5E00.5402  dynamic  tenGigabitEthernet0/9  0  2026-11-28 10:00:00\n";
  assert.deepEqual(parseMacTable(text).map((r) => [r.vlanId, r.mac, r.type, r.port, r.forward, r.learnedAt]), [
    [10, "0000.5e00.5401", "static", "gigabitEthernet0/1", true, null],
    [20, "0000.5e00.5402", "dynamic", "tenGigabitEthernet0/9", false, "2026-11-28 10:00:00"],
  ]);
});

test("blank output, an error banner and malformed rows give no rows", () => {
  for (const text of ["", "\n", "% Invalid input detected", "1 not-a-mac dynamic gigabitEthernet0/1 1", "1 0000.5e00.54 dynamic gi0/1 1"])
    assert.deepEqual(parseMacTable(text), [], JSON.stringify(text));
});

test("MAC helpers: any notation normalises to the switch's dotted form", () => {
  for (const raw of ["0000.5e00.5301", "00:00:5E:00:53:01", "00-00-5e-00-53-01", "00005e005301"]) assert.equal(normalizeMac(raw), "0000.5e00.5301", raw);
  for (const raw of ["", "0000.5e00", "zz:00:5e:00:53:01", "0000.5e00.5301.ff"]) assert.equal(normalizeMac(raw), null, raw);
  assert.equal(macToColon("0000.5e00.5301"), "00:00:5e:00:53:01");
  assert.equal(macOui("0000.5e00.5301"), "00:00:5E");
});
