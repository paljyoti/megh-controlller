// Run: npx tsx --test tests/portDetailParsers.test.ts   (from backend/; Node's built-in runner)
// Fixtures are the exact CLI output of a real TR-MS2910-P (read-only "show" commands).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  parseShowInterface, parseShowSwitchport, parseSviInterface, parseShowLacp, rawLacpCounter,
} from "../src/services/monitor/portDetailParsers.ts";
import { isDetailSection, resolveDetailSection } from "../src/services/monitor/monitorDetailSections.ts";
import { parseShowPortChannel, parseShowVlanAll } from "../src/services/monitor/portConfigParsers.ts";
import { isMonitorSection, MONITOR_SECTIONS } from "../src/services/monitor/monitorSections.ts";

const fx = (n: string) => readFileSync(new URL(`./fixtures/monitor/${n}.txt`, import.meta.url), "utf8");

test("show interface: copper port with link down has no operating speed", () => {
  assert.deepEqual(parseShowInterface(fx("interface_gi0_1")), {
    recognized: true, raw: null, name: "gigabitEthernet0/1", portMode: "access", medium: "copper",
    adminStatus: "no shutdown", linkStatus: "DOWN", bandwidth: null, speed: null, duplex: null,
  });
});

test("show interface: link up; operating speed is not confused with the configured 'auto'", () => {
  const d = parseShowInterface(fx("interface_gi0_7"));
  assert.deepEqual([d.linkStatus, d.bandwidth, d.speed, d.duplex], ["UP", "100m", "100M", "full"]);
});

test("show interface: ten-gigabit fiber, and CRLF line endings", () => {
  const d = parseShowInterface(fx("interface_te0_9").replace(/\n/g, "\r\n"));
  assert.deepEqual([d.name, d.medium, d.portMode, d.linkStatus], ["tengigabitEthernet0/9", "fiber", "access", "DOWN"]);
});

test("show interface: unknown text is returned raw, not parsed", () => {
  const d = parseShowInterface("% Invalid input detected\n");
  assert.deepEqual([d.recognized, d.portMode, d.medium, d.raw], [false, null, null, "% Invalid input detected"]);
  assert.equal(parseShowInterface(fx("interface_vlan1")).recognized, false); // an SVI is not a physical port
});

test("show interface switchport: gigabit port and port-channel", () => {
  assert.deepEqual(parseShowSwitchport(fx("switchport_gi0_7")), {
    recognized: true, raw: null, name: "gigabitEthernet0/7", mode: "access", defaultVlan: "100", configuredVlans: "100",
  });
  const po = parseShowSwitchport(fx("switchport_po1"));
  assert.deepEqual([po.name, po.mode, po.defaultVlan, po.configuredVlans], ["po1", "access", "1", "1"]);
});

test("show interface switchport: a wrapped VLAN list is kept whole as text; unknown output is raw", () => {
  const wrapped = fx("switchport_gi0_7").replace("Configured Vlans        : 100  ", "Configured Vlans        : 100 101\n                            102");
  assert.equal(parseShowSwitchport(wrapped).configuredVlans, "100 101 102");
  assert.equal(parseShowSwitchport("% Invalid input").recognized, false);
});

test("show interface vlan 1: router mode, no switchport and the address", () => {
  assert.deepEqual(parseSviInterface(fx("interface_vlan1")), {
    recognized: true, raw: null, name: "vlan1", portMode: "Router", linkStatus: "UP", noSwitchport: true,
    addresses: [{ address: "192.0.2.139/24", broadcast: "192.0.2.255" }],
  });
});

test("SVI without a recognised address keeps the raw text; missing 'no switchport' is not 'false'", () => {
  const text = fx("interface_vlan1").replace(/^\s*inet .*$/m, "").replace(/^\s*no switchport\s*$/m, "");
  const d = parseSviInterface(text);
  assert.deepEqual([d.recognized, d.addresses, d.noSwitchport], [true, [], null]);
  assert.ok(d.raw?.includes("Interface vlan1"));
  const missing = parseSviInterface("% Interface not found");
  assert.deepEqual([missing.recognized, missing.addresses, missing.raw], [false, [], "% Interface not found"]);
});

test("show lacp 1: all-zero partner means no partner", () => {
  const d = parseShowLacp(fx("lacp_1"));
  assert.deepEqual(
    [d.recognized, d.aggregator, d.adminKey, d.operKey, d.partnerOperKey, d.partner],
    [true, "po1", "0001", "0001", "0000", "none"],
  );
});

test("show lacp: any other partner or extra lines are 'unknown', never 'negotiated'", () => {
  const other = fx("lacp_1").replace("0x0000,00-00-00-00-00-00,0x0000", "0x8000,00-11-22-33-44-55,0x0001");
  assert.equal(parseShowLacp(other).partner, "unknown");
  assert.equal(parseShowLacp(fx("lacp_1") + "something unseen\n").partner, "unknown");
  assert.equal(parseShowLacp("% Aggregator not found").partner, "unknown");
});

test("lacp counter output is returned verbatim and never split into per-port values", () => {
  const text = fx("lacp_counter_1");
  assert.equal(rawLacpCounter(text), text.trimEnd());
  assert.ok(rawLacpCounter(text).includes("gigabitEthernet0/10       0")); // untouched, not rewritten to 0/1
  const resolved = resolveDetailSection("lacp", { group: "1" });
  assert.ok(resolved.ok);
  const data = resolved.def.build({ counter: text }) as Record<string, unknown>;
  assert.deepEqual(Object.keys(data), ["group", "lacp", "counterRaw"]);
  assert.equal(data.lacp, null);
});

test("today's port-channel and VLAN outputs (VLAN 100 on ports 5-7)", () => {
  const v = parseShowVlanAll(fx("vlan_all_vlan100"));
  assert.deepEqual(v.vlans.map((x) => x.vlanId), [1, 2, 15, 45, 99, 100]);
  assert.deepEqual(v.vlans.at(-1)!.untagged, [5, 6, 7].map((n) => `gigabitEthernet0/${n}`));
  assert.equal(parseShowPortChannel(fx("port_channel")).groups[0]!.members[0]!.name, "gigabitEthernet0/1");
});

const commandsFor = (section: "portdetail" | "lacp" | "svi", query: Record<string, unknown>) => {
  const r = resolveDetailSection(section, query);
  return r.ok ? Object.values(r.def.commands) : null;
};

test("commands are exactly the forms run on the switch", () => {
  assert.deepEqual(commandsFor("portdetail", { port: "gigabitEthernet0/7" }),
    ["show interface gigabitEthernet 0/7", "show interface switchport gigabitEthernet 0/7"]);
  // The switchport form was never run for ten-gigabit ports, so it is not sent.
  assert.deepEqual(commandsFor("portdetail", { port: "tenGigabitEthernet0/9" }), ["show interface tengigabitEthernet 0/9"]);
  assert.deepEqual(commandsFor("lacp", { group: "1" }), ["show lacp 1", "show lacp counter 1"]);
  assert.deepEqual(commandsFor("svi", { vlan: "1" }), ["show interface vlan 1"]);
});

test("parameters are strictly validated (injection, lists, ranges, wrong name)", () => {
  const bad = ["", " ", "1 ", " 1", "01", "0", "-1", "1.5", "1e3", "1;reload", "1\nreload", "1\n", "1 | include x", "1 ?", "abc", "99999999"];
  for (const v of bad) {
    assert.equal(commandsFor("lacp", { group: v }), null, `group ${JSON.stringify(v)}`);
    assert.equal(commandsFor("svi", { vlan: v }), null, `vlan ${JSON.stringify(v)}`);
  }
  assert.equal(commandsFor("lacp", { group: "65536" }), null);
  assert.equal(commandsFor("svi", { vlan: "4095" }), null);
  assert.ok(commandsFor("svi", { vlan: "4094" }));
  for (const port of [
    "", "po1", "vlan1", "gigabitEthernet", "gigabitEthernet 0/1", "gigabitEthernet0/0", "gigabitEthernet0/1 ",
    "gigabitEthernet0/1\n", "gigabitEthernet0/1;reload", "gigabitEthernet0/1\nconfigure terminal",
    "gigabitEthernet0/1 | redirect x", "GIGABITETHERNET0/1", "GiE0/1", "gigabitEthernet0/1234", "../gigabitEthernet0/1",
  ])
    assert.equal(commandsFor("portdetail", { port }), null, JSON.stringify(port));
  for (const q of [{}, { port: ["gigabitEthernet0/1"] }, { port: { a: 1 } }, { group: "1" }])
    assert.equal(commandsFor("portdetail", q), null, JSON.stringify(q));
});

test("every on-demand command is a single-line show command", () => {
  const all = [
    ...commandsFor("portdetail", { port: "gigabitEthernet0/1" })!, ...commandsFor("lacp", { group: "65535" })!,
    ...commandsFor("svi", { vlan: "100" })!,
  ];
  for (const c of all) assert.match(c, /^show [A-Za-z0-9 /]+$/);
});

test("section names: detail sections are separate from the automatic ones; prototype keys are rejected", () => {
  for (const s of ["portdetail", "lacp", "svi"]) assert.ok(isDetailSection(s) && !isMonitorSection(s), s);
  for (const s of ["toString", "__proto__", "constructor", "ports"]) assert.equal(isDetailSection(s), false, s);
});

test("inherited object names are not sections (the route then answers 404 and sends nothing)", () => {
  const inherited = [...Object.getOwnPropertyNames(Object.prototype), "prototype", "", "Ports", "ports "];
  for (const s of inherited) assert.deepEqual([isMonitorSection(s), isDetailSection(s)], [false, false], JSON.stringify(s));
  for (const s of Object.keys(MONITOR_SECTIONS)) assert.ok(isMonitorSection(s), s);
});

test("ten-gigabit ports never send the unverified switchport command, so its fields stay unavailable", () => {
  for (const port of ["tenGigabitEthernet0/9", "tengigabitEthernet0/10"]) {
    const r = resolveDetailSection("portdetail", { port });
    assert.ok(r.ok);
    assert.ok(!Object.values(r.def.commands).some((c) => c.includes("switchport")), port);
    const data = r.def.build({ interface: fx("interface_te0_9") }) as { switchport: unknown; switchportSupported: boolean };
    assert.deepEqual([data.switchport, data.switchportSupported], [null, false]);
  }
});

test("detail fixtures contain only documentation MAC and IP addresses", () => {
  const names = [
    "interface_gi0_1", "interface_gi0_7", "interface_te0_9", "interface_vlan1", "switchport_gi0_7", "switchport_po1",
    "lacp_1", "lacp_counter_1", "port_channel", "vlan_all", "vlan_all_vlan100",
  ];
  for (const n of names) {
    const text = fx(n);
    // RFC 7042 documentation MAC block and RFC 5737 TEST-NET-1.
    for (const mac of text.match(/\b(?:[0-9a-f]{4}\.){2}[0-9a-f]{4}\b/gi) ?? []) assert.match(mac, /^0000\.5e00\.53/i, `${n}: ${mac}`);
    for (const ip of text.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g) ?? []) assert.match(ip, /^192\.0\.2\./, `${n}: ${ip}`);
  }
});
