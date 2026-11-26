// Run: npx tsx --test tests/monitorParsers.test.ts   (from backend/; Node's built-in runner)
// Fixtures are raw output captured over MQTT from a real TR-MS2910-P (read-only "show" commands).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  parseInterfaceBrief, parseInterfaceCounters, parseInterfaceRate, parsePoeSupply, parsePoeInterfaces,
  parseLoopDetect, parseSpanningTree, parseArp, parsePortSecurityBrief, parseDot1x, parseDhcpSnooping,
  parseDhcpServerStatus, parseDhcpServerLeases, parseNtpStatus, bodyLines, longPortName,
} from "../src/services/monitor/monitorParsers.ts";
import { MONITOR_SECTIONS, MONITOR_VERIFIED_MODELS } from "../src/services/monitor/monitorSections.ts";

const fx = (n: string) => readFileSync(new URL(`./fixtures/monitor/${n}.txt`, import.meta.url), "utf8");

test("longPortName maps short names", () => {
  assert.equal(longPortName("GiE0/7"), "gigabitEthernet0/7");
  assert.equal(longPortName("TeE0/9"), "tenGigabitEthernet0/9");
});

test("interface brief: physical ports only, '--' becomes null", () => {
  const rows = parseInterfaceBrief(fx("interface_brief"));
  assert.equal(rows.length, 10);
  const g7 = rows.find((r) => r.port === "GiE0/7")!;
  assert.deepEqual([g7.status, g7.speed, g7.duplex, g7.autoneg, g7.portChannel], ["up", "100M", "FULL", "ON", null]);
  const g1 = rows.find((r) => r.port === "GiE0/1")!;
  assert.deepEqual([g1.status, g1.reason, g1.speed, g1.portChannel], ["down", "PD", null, "(P)1"]);
  assert.equal(rows.find((r) => r.port === "TeE0/9")!.mediaType, "Fiber");
  assert.ok(!rows.some((r) => r.port.startsWith("po") || r.port.startsWith("vlan")));
});

test("interface counters / rate", () => {
  const c = parseInterfaceCounters(fx("interface_counters"));
  assert.equal(c.length, 10);
  const g7 = c.find((r) => r.port === "GiE0/7")!;
  assert.deepEqual([g7.octetsRx, g7.packetsRx, g7.octetsTx, g7.packetsTx, g7.packetsErr], ["58924992", "920703", "9392510", "48415", "0"]);
  const r = parseInterfaceRate(fx("interface_rate"));
  assert.equal(r.length, 10);
  const g8 = r.find((x) => x.port === "GiE0/8")!;
  assert.deepEqual([g8.inBitsPerSec, g8.inPacketsPerSec, g8.outBitsPerSec], ["3344", "1", "168"]);
});

test("poe", () => {
  const s = parsePoeSupply(fx("poe_supply"));
  assert.equal(s.powerSupply, "123.2W");
  assert.equal(s.powerManagement, "energy-saving");
  assert.equal(s.powerAlarm, null);
  assert.equal(s.poweredPorts, "0");
  const p = parsePoeInterfaces(fx("poe_interfaces"));
  assert.equal(p.length, 8);
  assert.deepEqual([p[0]!.port, p[0]!.type, p[0]!.enabled, p[0]!.status, p[0]!.powerW], ["GiE0/1", "AT", true, "OFF", null]);
});

test("loop-detect global", () => {
  assert.deepEqual(parseLoopDetect(fx("loop_detect")), { state: "Disabled", interval: "5", trap: "Disabled" });
});

test("spanning tree", () => {
  const { global, ports } = parseSpanningTree(fx("spanning_tree"));
  assert.equal(global.enabled, false);
  assert.equal(global.bridgePriority, "32768");
  assert.equal(global.forwardDelay, "15");
  assert.equal(global.bridgeId, "8000000000000000");
  assert.ok(ports.length > 0);
  const p5 = ports.find((p) => p.name === "gigabitEthernet0/5")!;
  assert.deepEqual([p5.role, p5.state, p5.priority, p5.pathCost, p5.forwardTransitions], ["Disabled", "Forwarding", "128", "20000000", "0"]);
});

test("arp", () => {
  const rows = parseArp(fx("arp"));
  assert.equal(rows.length, 6);
  assert.deepEqual(rows.find((r) => r.ip === "172.16.0.1"), { ip: "172.16.0.1", mac: "ccd8.1f48.b641", interface: "vlan1", type: "Dynamic" });
  assert.deepEqual(bodyLines(fx("ipv6_neighbors"), ["IPv6 Address"]), []);
});

test("port security / dot1x / ipsg", () => {
  const ps = parsePortSecurityBrief(fx("port_security_brief"));
  assert.equal(ps.length, 7);
  assert.deepEqual(ps[0], { port: "GiE0/5", name: "gigabitEthernet0/5", maxMac: "1", macCount: "0", violationCount: "0", violationAction: "restrict" });
  const d = parseDot1x(fx("dot1x"));
  assert.deepEqual([d.dot1xEnabled, d.macAuthEnabled, d.currentUsers, d.maxUsers], [false, false, "0", "0"]);
  assert.equal(d.radiusClient, "not configured");
  assert.deepEqual(bodyLines(fx("source_binding"), ["interface  vlan"]), []);
});

test("dhcp snooping / server", () => {
  const s = parseDhcpSnooping(fx("dhcp_snooping"));
  assert.deepEqual([s.enabled, s.verifyMac, s.verifyGiaddr, s.option82, s.databaseWriteDelay], [false, false, false, "No", "0 seconds"]);
  assert.equal(s.vlanDisabledList, null);
  assert.equal(parseDhcpServerStatus(fx("dhcp_server_status")).stateLine, "DHCP Server: Disable (conf.Enable)");
  const l = parseDhcpServerLeases(fx("dhcp_server_leases"));
  assert.deepEqual([l.totalDynamicLeases, l.rows], ["0", []]);
});

test("ntp", () => {
  const peers = parseNtpStatus(fx("ntp_status"));
  assert.equal(peers.length, 1);
  assert.deepEqual(peers[0], {
    tally: "*", remote: "216.239.35.8", refId: ".GOOG.", stratum: "1", type: "u", whenSec: "835",
    pollSec: "1024", reach: "377", delayMs: "75.551", offsetMs: "+0.712", jitterMs: "2.145",
  });
});

test("every monitor command is a read-only show command; only the verified model is enabled", () => {
  for (const def of Object.values(MONITOR_SECTIONS))
    for (const cmd of Object.values(def.commands)) assert.match(cmd, /^show /);
  assert.deepEqual([...MONITOR_VERIFIED_MODELS], ["TR-MS2910-P"]);
});

test("section builders tolerate empty / missing output", () => {
  for (const def of Object.values(MONITOR_SECTIONS)) assert.doesNotThrow(() => def.build({}));
});

test("users section returns only raw non-header lines (never parsed credentials)", () => {
  const built = MONITOR_SECTIONS.users.build({ users: fx("users") }) as { lines: string[] };
  assert.deepEqual(built.lines, []);
});
