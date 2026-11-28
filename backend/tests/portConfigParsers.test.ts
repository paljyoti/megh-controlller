// Run: npx tsx --test tests/portConfigParsers.test.ts   (from backend/; Node's built-in runner)
// Fixtures are raw output captured over MQTT from a real TR-MS2910-P (read-only "show" commands).
// port_channel.txt and vlan_all.txt were captured on a different day than interface_brief.txt, so
// their configuration differs (they also have a static po5).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  parsePortChannelBrief, parseVlanInterfaces, parseShowPortChannel, parseShowVlanAll,
} from "../src/services/monitor/portConfigParsers.ts";
import { MONITOR_SECTIONS } from "../src/services/monitor/monitorSections.ts";

const fx = (n: string) => readFileSync(new URL(`./fixtures/monitor/${n}.txt`, import.meta.url), "utf8");

test("interface brief: port-channel table (mode and PVID of po1)", () => {
  assert.deepEqual(parsePortChannelBrief(fx("interface_brief")), [
    { name: "po1", type: "AGG", pvid: "1", mode: "access", status: "down", reason: "PD", speed: "0" },
  ]);
});

test("interface brief: VLAN interfaces are listed apart from physical ports", () => {
  assert.deepEqual(parseVlanInterfaces(fx("interface_brief")), [
    { name: "vlan1", status: "up", reason: null },
    { name: "vlan15", status: "down", reason: "PD" },
    { name: "vlan100", status: "up", reason: null },
  ]);
});

test("show port-channel: groups, type and members exactly as printed", () => {
  const d = parseShowPortChannel(fx("port_channel"));
  assert.equal(d.recognized, true);
  assert.equal(d.loadBalance, "Source TCP/UDP Port");
  assert.deepEqual(d.groups.map((g) => [g.name, g.groupId, g.type, g.members.length]), [["po1", "1", "LACP", 4], ["po5", "5", "static", 1]]);
  assert.deepEqual(d.groups[0]!.members.map((m) => m.name), [1, 2, 3, 4].map((n) => `gigabitEthernet0/${n}`));
  assert.deepEqual(d.groups[0]!.members[0], { name: "gigabitEthernet0/1", link: "down", memberState: "Disable" });
});

test("show port-channel: CRLF is accepted; unrelated text is flagged, not guessed", () => {
  assert.equal(parseShowPortChannel(fx("port_channel").replace(/\n/g, "\r\n")).groups.length, 2);
  assert.deepEqual(parseShowPortChannel("% Invalid input detected"), { recognized: false, loadBalance: null, groups: [] });
  assert.equal(parseShowPortChannel("").recognized, false);
});

test("show vlan all: membership across continuation lines, including ten-gigabit and po", () => {
  const d = parseShowVlanAll(fx("vlan_all"));
  assert.equal(d.recognized, true);
  assert.deepEqual(d.vlans.map((v) => v.vlanId), [1, 2, 15, 99, 111]);
  const v1 = d.vlans[0]!;
  assert.deepEqual([v1.name, v1.state, v1.hwStatus], ["default", "ACTIVE", "Up"]);
  assert.equal(v1.untagged.length, 11);
  assert.ok(v1.untagged.includes("tengigabitEthernet0/10") && v1.untagged.includes("po1"));
  assert.deepEqual(v1.tagged, []);
  assert.deepEqual(d.vlans.slice(1).flatMap((v) => [...v.untagged, ...v.tagged]), []);
});

test("show vlan all: tagged members are kept apart (synthetic row in the verified format)", () => {
  const text = fx("vlan_all").replace("2       VLAN0002     ACTIVE  Up          ", "2       VLAN0002     ACTIVE  Up          gigabitEthernet0/8(t) \n                                             po1(t) ");
  assert.deepEqual(parseShowVlanAll(text).vlans[1]!.tagged, ["gigabitEthernet0/8", "po1"]);
  assert.deepEqual(parseShowVlanAll("% Invalid input"), { recognized: false, vlans: [] });
});

test("portconfig section: exactly two read-only commands; a failed one is null, not empty", () => {
  const def = MONITOR_SECTIONS.portconfig;
  assert.deepEqual(Object.values(def.commands), ["show port-channel", "show vlan all"]);
  const partial = def.build({ vlans: fx("vlan_all") }) as { portChannel: unknown; vlan: { vlans: unknown[] } };
  assert.equal(partial.portChannel, null);
  assert.equal(partial.vlan.vlans.length, 5);
});

test("Port Statistics ('ports' section) still runs the same three commands", () => {
  assert.deepEqual(Object.values(MONITOR_SECTIONS.ports.commands), [
    "show interface brief", "show interface counters", "show interface counters rate",
  ]);
  const data = MONITOR_SECTIONS.ports.build({ brief: fx("interface_brief") }) as Record<string, unknown[]>;
  assert.equal(data.ports!.length, 10);
  assert.equal(data.vlanInterfaces!.length, 3);
});

test("LLDP section is unchanged", () => {
  assert.deepEqual(MONITOR_SECTIONS.lldp.commands, { neighbors: "show lldp neighbors" });
});
