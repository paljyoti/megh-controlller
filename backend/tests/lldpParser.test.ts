// Run: npx tsx --test tests/lldpParser.test.ts   (from backend/; uses Node's built-in runner)
// Kept outside src/ on purpose: tsconfig has `types: []` and includes only src/, so a test file
// under src/ would break `tsc -b` (and therefore the Docker build) on the node:test imports.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseLldpNeighbors } from "../src/services/topology/lldpParser.ts";

const entry = (opts: { port: string; ttl?: string; mac?: string; ip?: string; name?: string }) =>
  [
    `Interface Name        : ${opts.port}`,
    `Neighbor               : 08-DF-CB-00-03-76`,
    `    System Name             : ${opts.name ?? "Switch"}`,
    `    System Description      : Systrome(tm) SE228C Software, Version 2.1.1B`,
    `    Port Description        : FastEthernet0/16`,
    ...(opts.ttl === undefined ? [] : [`    TTL                     : ${opts.ttl}`]),
    `    Management IP Address: ${opts.ip ?? "172.16.0.80"}`,
    `      Chassis MAC Address: ${opts.mac ?? "08df.cb00.0362"}`,
    `      LOCALLY ASSIGNED: Fas0/16`,
    ``,
  ].join("\n");

const ttlOf = (raw: string | undefined) => parseLldpNeighbors(entry({ port: "gi0/1", ttl: raw }))[0]?.ttlSeconds;

test("valid TTL values are kept", () => {
  assert.equal(ttlOf("120"), 120);
  assert.equal(ttlOf("1"), 1);
  assert.equal(ttlOf("65535"), 65535);
});

test("invalid or missing TTL values become null", () => {
  for (const bad of ["0", "-5", "+5", "1.5", "abc", "120 seconds", "1e3", "0x10", "65536", "99999999999", " "]) {
    assert.equal(ttlOf(bad), null, `TTL ${JSON.stringify(bad)} should be null`);
  }
  assert.equal(ttlOf(undefined), null, "missing TTL line should be null");
});

test("multiple neighbour entries are split and parsed independently", () => {
  const text =
    entry({ port: "gigabitEthernet0/8", ttl: "120" }) +
    entry({ port: "gigabitEthernet0/9", ttl: "bogus", mac: "aabb.cc00.0001", ip: "10.0.0.2", name: "SW2" });
  const rows = parseLldpNeighbors(text);

  assert.equal(rows.length, 2);
  assert.deepEqual(
    rows.map((r) => r.localPort),
    ["gigabitEthernet0/8", "gigabitEthernet0/9"],
  );
  assert.equal(rows[0]?.remoteChassisId, "08df.cb00.0362");
  assert.equal(rows[0]?.remoteMgmtIp, "172.16.0.80");
  assert.equal(rows[0]?.remotePort, "FastEthernet0/16");
  assert.equal(rows[0]?.ttlSeconds, 120);
  assert.equal(rows[1]?.remoteChassisId, "aabb.cc00.0001");
  assert.equal(rows[1]?.remoteMgmtIp, "10.0.0.2");
  assert.equal(rows[1]?.remoteSystemName, "SW2");
  assert.equal(rows[1]?.ttlSeconds, null, "one bad TTL must not affect the other entry");
});

test("blank and unrecognized text produce no rows", () => {
  assert.deepEqual(parseLldpNeighbors(""), []);
  assert.deepEqual(parseLldpNeighbors("  \n\t\n"), []);
  assert.deepEqual(parseLldpNeighbors("% LLDP is not enabled"), []);
  assert.deepEqual(parseLldpNeighbors("show lldp neighbors"), []);
});

// ── Multiple neighbours under ONE "Interface Name" (real "Managed Ethernet Switch" output) ──────
const managedSwitchOutput = readFileSync(new URL("./fixtures/managed-switch-lldp.txt", import.meta.url), "utf8");

test("two Neighbor entries under one Interface Name give two rows sharing the local port", () => {
  const rows = parseLldpNeighbors(managedSwitchOutput);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((r) => r.localPort), ["gigabitEthernet0/1", "gigabitEthernet0/1"]);

  assert.equal(rows[0]?.remoteChassisId, "08df.cb00.0362");
  assert.equal(rows[0]?.remoteSystemName, "Switch");
  assert.equal(rows[0]?.remotePort, "FastEthernet0/12");
  assert.equal(rows[0]?.remoteMgmtIp, "172.16.0.80");
  assert.equal(rows[0]?.ttlSeconds, 120);

  assert.equal(rows[1]?.remoteChassisId, "5ccc.ff1b.2d6c");
  assert.equal(rows[1]?.remoteSystemName, null, "blank System Name is null, not the next line");
  assert.equal(rows[1]?.remoteDescription, "TR-MS2910-P");
  assert.equal(rows[1]?.remotePort, "gigabitEthernet0/8");
  assert.equal(rows[1]?.remoteMgmtIp, "172.16.0.139");
  assert.equal(rows[1]?.ttlSeconds, 121);
});

test("a missing chassis MAC / management IP is null per neighbour, not borrowed from the other", () => {
  const text = [
    "Interface Name : gigabitEthernet0/2",
    "Neighbor : 08-DF-CB-00-03-72",
    "    System Name : A",
    "    Port Description : Fa0/1",
    "    Management IP Address: 10.0.0.1",
    "      Chassis MAC Address: 08df.cb00.0362",
    "Neighbor : zz",
    "    System Name : B",
    "    Port Description : Fa0/2",
    "",
  ].join("\n");
  const rows = parseLldpNeighbors(text);
  assert.equal(rows.length, 2);
  assert.equal(rows[0]?.remoteMgmtIp, "10.0.0.1");
  assert.equal(rows[1]?.remoteMgmtIp, null);
  assert.equal(rows[1]?.remoteChassisId, null);
  assert.equal(rows[1]?.remoteSystemName, "B");
});

test("a section without any Neighbor line is still parsed as one row (old behaviour)", () => {
  const rows = parseLldpNeighbors(
    ["Interface Name : gigabitEthernet0/3", "    System Name : X", "    Port Description : Fa0/9", ""].join("\n"),
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.localPort, "gigabitEthernet0/3");
  assert.equal(rows[0]?.remoteSystemName, "X");
});

test("Neighbor lines with leading spaces/tabs still split into independent neighbours", () => {
  const text = [
    "Interface Name : gigabitEthernet0/4",
    "  Neighbor : 08-DF-CB-00-03-72",
    "    System Name : A",
    "    Port Description : Fa0/1",
    "    TTL : 120",
    "    Management IP Address: 10.0.0.1",
    "      Chassis MAC Address: 08df.cb00.0362",
    "\tNeighbor\t: 5C-CC-FF-1B-2D-6C",
    "    System Name : B",
    "    Port Description : Gi0/8",
    "    TTL : 121",
    "    Management IP Address: 10.0.0.2",
    "      Chassis MAC Address: 5ccc.ff1b.2d6c",
    "",
  ].join("\n");
  const rows = parseLldpNeighbors(text);

  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((r) => r.localPort), ["gigabitEthernet0/4", "gigabitEthernet0/4"]);
  assert.deepEqual(
    rows.map((r) => [r.remoteSystemName, r.remotePort, r.remoteMgmtIp, r.remoteChassisId, r.ttlSeconds]),
    [
      ["A", "Fa0/1", "10.0.0.1", "08df.cb00.0362", 120],
      ["B", "Gi0/8", "10.0.0.2", "5ccc.ff1b.2d6c", 121],
    ],
  );
});
