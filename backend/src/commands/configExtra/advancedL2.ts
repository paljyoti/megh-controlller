import { buildInterfaceCommand } from "../types.js";
import type { CommandSpec } from "../types.js";
import { bool, cfg, fail, int, ipv4, mac, optInt, target, toggle, vlanSpec, ifname } from "./tr.js";
import type { ActionBuilder, Body } from "./tr.js";

// Advanced > Layer 2: LLDP, IGMP Snooping, MAC Configuration, DHCP Snooping, QinQ (TR-S2528D-2AC
// Configuration Guide chapters 14, 11, 13, 22, 9). Voice VLAN has no documented CLI, so it is not here.
// Same rules as tr.ts: strict validation, no guessed commands.

const exec = (command: string): CommandSpec => ({ command, mode: "exec" });
const word = (b: Body, key: string, min: number, max: number): string => {
  const v = b[key];
  if (typeof v !== "string" || v.length < min || v.length > max || !/^[A-Za-z0-9_.:-]+$/.test(v))
    return fail(`${key} must be ${min}-${max} characters (letters, digits, . _ : -)`);
  return v;
};
const oneOf = <T extends string>(b: Body, key: string, allowed: readonly T[]): T => {
  if (typeof b[key] !== "string" || !allowed.includes(b[key] as T)) return fail(`${key} must be one of ${allowed.join(", ")}`);
  return b[key] as T;
};
const svi = (b: Body) => ({ kind: "svi" as const, vlanId: int(b, "vlan", 1, 4094) });
const FWD = ["forward", "drop"] as const;
// Optional value: present -> set it, null/absent -> "no <command>".
const setOrNo = (b: Body, key: string, min: number, max: number, command: string): string => {
  const v = optInt(b, key, min, max);
  return v === undefined ? `no ${command}` : `${command} ${v}`;
};

// LLDP per-port settings live inside the "lldp-agent" sub-mode of an interface.
const inAgent = (port: string, command: string): CommandSpec => ({
  command,
  mode: "config",
  params: { "Pre-command": [`interface ${port}`, "lldp-agent"] },
});
const inVpn = (vpn: string, command: string): CommandSpec => ({
  command,
  mode: "config",
  params: { "Pre-command": [`vlan-vpn ${vpn}`] },
});

export const L2_ACTIONS: Record<string, ActionBuilder> = {
  // ── LLDP — chapter 14 ──────────────────────────────────────────────────────────────────────
  "lldp.global": (b) => [cfg(toggle(bool(b, "enabled"), "lldp run"))],
  "lldp.systemName": (b) => [cfg(b.name === null || b.name === undefined || b.name === "" ? "no lldp system-name" : `lldp system-name ${word(b, "name", 1, 32)}`)],
  "lldp.port.mode": (b) => {
    const port = ifname(b, "port");
    const mode = oneOf(b, "mode", ["txrx", "rxonly", "txonly", "disable"] as const);
    return [inAgent(port, mode === "disable" ? "lldp disable" : `lldp enable ${mode}`)];
  },
  "lldp.port.timers": (b) => {
    const port = ifname(b, "port");
    const out: CommandSpec[] = [];
    const add = (key: string, cli: string, min: number, max: number) => {
      const v = optInt(b, key, min, max);
      if (v !== undefined) out.push(inAgent(port, `${cli} ${v}`));
    };
    add("msgTxInterval", "lldp timer msg-tx-interval", 5, 3600);
    add("msgTxHold", "lldp msg-tx-hold", 1, 100);
    add("reinitDelay", "lldp timer reinit-delay", 1, 10);
    add("txFastInit", "lldp tx-fast-init", 1, 8);
    add("msgFastTx", "lldp timer msg-fast-tx", 1, 3600);
    if (out.length === 0) return fail("nothing to configure");
    return out;
  },

  // ── Voice VLAN — syntax confirmed on the switch with "?" (not in the guide) ────────────────────
  // Global: "voice vlan aging <5-10000>", "voice vlan cos <0-7>", "voice vlan dscp <0-63>".
  // Each field is optional; a null value removes that setting ("no voice vlan <field>").
  "voice.global": (b) => {
    const out: CommandSpec[] = [];
    const field = (key: string, cli: string, min: number, max: number) => {
      if (b[key] === undefined) return;
      out.push(cfg(b[key] === null ? `no voice vlan ${cli}` : `voice vlan ${cli} ${int(b, key, min, max)}`));
    };
    field("aging", "aging", 5, 10000);
    field("cos", "cos", 0, 7);
    field("dscp", "dscp", 0, 63);
    if (out.length === 0) return fail("nothing to configure");
    return out;
  },
  // OUI list: "voice vlan mac-address <HHHH.HHHH.HHHH> mask <HHHH.HHHH.HHHH> [description <text>]" (add accepted
  // on the switch); "no voice vlan mac-address <MAC>" removes it (accepted on the switch).
  "voice.oui.add": (b) => {
    const d = b.description;
    const desc = d === undefined || d === "" ? "" : typeof d === "string" && /^[A-Za-z0-9_.-]{1,32}$/.test(d) ? ` description ${d}` : fail("description must be 1-32 characters (letters, digits, . _ -), no spaces");
    return [cfg(`voice vlan mac-address ${mac(b, "mac")} mask ${mac(b, "mask")}${desc}`)];
  },
  "voice.oui.remove": (b) => [cfg(`no voice vlan mac-address ${mac(b, "mac")}`)],
  // Interface: "voice vlan <2-4094> [include-all]" and "voice vlan remark-mode mac-address|vlan".
  "voice.port.vlan": (b) => {
    const t = target(b);
    if (b.vlan === null || b.vlan === undefined) return [buildInterfaceCommand(t, "no voice vlan")];
    return [buildInterfaceCommand(t, `voice vlan ${int(b, "vlan", 2, 4094)}${b.includeAll === true ? " include-all" : ""}`)];
  },
  // "voice vlan security enable" works once the port has a voice VLAN; "no voice vlan security enable" turns it off.
  // Both were accepted on the switch. Without a voice VLAN on the port the switch refuses it.
  "voice.port.security": (b) => [buildInterfaceCommand(target(b), toggle(bool(b, "enabled"), "voice vlan security enable"))],
  "voice.port.mode": (b) => {
    const t = target(b);
    if (b.mode === null || b.mode === undefined || b.mode === "") return [buildInterfaceCommand(t, "no voice vlan remark-mode")];
    return [buildInterfaceCommand(t, `voice vlan remark-mode ${oneOf(b, "mode", ["mac-address", "vlan"] as const)}`)];
  },

  // ── Port BackupLink — syntax confirmed on the switch with "?" (not in the guide) ───────────────
  //   backup-link-group <1-8>                         create the group (global config)
  //   backup-link-group <1-8> preemption-mode forced [delay <1-60>]  active port takes over again
  //   backup-link-group <N> active | backup           in an interface: make it the active / backup port
  // The "no ..." removal forms are the CLI's standard negation (not yet seen in a capture).
  "backuplink.group.create": (b) => [cfg(`backup-link-group ${int(b, "group", 1, 8)}`)],
  "backuplink.group.delete": (b) => [cfg(`no backup-link-group ${int(b, "group", 1, 8)}`)],
  // "... preemption-mode forced [delay <1-60>]" (delay confirmed with "?").
  "backuplink.preemption": (b) => {
    const g = int(b, "group", 1, 8);
    if (!bool(b, "forced")) return [cfg(`no backup-link-group ${g} preemption-mode`)];
    const d = optInt(b, "delay", 1, 60);
    return [cfg(`backup-link-group ${g} preemption-mode forced${d !== undefined ? ` delay ${d}` : ""}`)];
  },
  "backuplink.port": (b) => {
    const g = int(b, "group", 1, 8);
    const role = oneOf(b, "role", ["active", "backup"] as const);
    return [buildInterfaceCommand({ kind: "single", port: ifname(b, "port") }, toggle(bool(b, "enabled"), `backup-link-group ${g} ${role}`))];
  },

  // ── IGMP Snooping — chapter 11 (per-VLAN settings are given in the VLAN's SVI mode) ────────
  "igmp.global": (b) => [cfg(toggle(bool(b, "enabled"), "igmp snooping"))],
  "igmp.vlan.fastLeave": (b) => [buildInterfaceCommand(svi(b), toggle(bool(b, "enabled"), "igmp snooping fast-leave"))],
  "igmp.vlan.mrouter": (b) => [buildInterfaceCommand(svi(b), toggle(bool(b, "enabled"), `igmp snooping mrouter interface ${ifname(b, "port")}`))],
  "igmp.vlan.staticGroup": (b) => [
    buildInterfaceCommand(svi(b), toggle(bool(b, "enabled"), `igmp snooping static-group ${ipv4(b, "group")} source ${ipv4(b, "source")} interface ${ifname(b, "port")}`)),
  ],

  // ── MAC Configuration — chapter 13 ─────────────────────────────────────────────────────────
  "mac.aging": (b) => [cfg(setOrNo(b, "seconds", 0, 600, "mac-address-table aging-time"))],
  "mac.static.add": (b) => [cfg(`mac-address-table static ${mac(b, "mac")} vlan ${int(b, "vlan", 1, 4094)} interface ${ifname(b, "port")}`)],
  "mac.static.remove": (b) => [cfg(`no mac-address-table static ${mac(b, "mac")} vlan ${int(b, "vlan", 1, 4094)} interface ${ifname(b, "port")}`)],
  "mac.filter.add": (b) => [cfg(`mac-address-table filter ${mac(b, "mac")} vlan ${int(b, "vlan", 1, 4094)}`)],
  "mac.filter.remove": (b) => [cfg(`no mac-address-table filter ${mac(b, "mac")} vlan ${int(b, "vlan", 1, 4094)}`)],
  // Clear dynamic entries: all, or by VLAN, or by interface.
  "mac.clear": (b) => {
    if (b.vlan !== undefined && b.port !== undefined) return fail("choose vlan or port, not both");
    if (b.vlan !== undefined) return [exec(`clear mac-address-table dynamic vlan ${int(b, "vlan", 1, 4094)}`)];
    if (b.port !== undefined) return [exec(`clear mac-address-table dynamic interface ${ifname(b, "port")}`)];
    return [exec("clear mac-address-table dynamic")];
  },
  "mac.port.learning": (b) =>
    [buildInterfaceCommand(target(b), bool(b, "disabled") ? `mac-address-table learning disable action ${oneOf(b, "action", FWD)}` : "no mac-address-table learning disable")],
  "mac.port.limit": (b) => {
    const max = optInt(b, "maximum", 1, 32767);
    return [buildInterfaceCommand(target(b), max === undefined ? "no mac-address-table limit" : `mac-address-table limit maximum ${max} action ${oneOf(b, "action", FWD)}`)];
  },
  "mac.vlan.learning": (b) => {
    const v = vlanSpec(b, "vlans");
    return [cfg(bool(b, "disabled") ? `mac-address-table learning disable vlan ${v} action ${oneOf(b, "action", FWD)}` : `no mac-address-table learning disable vlan ${v}`)];
  },
  // Flapping detection: enable/disable, optional shutdown action, optional migration threshold.
  "mac.flapping": (b) => {
    const out: CommandSpec[] = [cfg(toggle(bool(b, "enabled"), "mac-address-table flapping detect"))];
    if (b.shutdown !== undefined) out.push(cfg(toggle(bool(b, "shutdown"), "mac-address-table flapping detect action shutdown")));
    const times = optInt(b, "times", 1, 50);
    if (times !== undefined) out.push(cfg(`mac-address-table flapping detect times ${times}`));
    return out;
  },
  "mac.flapping.clear": () => [exec("clear mac-address-table flapping")],

  // ── DHCP Snooping — chapter 22 ─────────────────────────────────────────────────────────────
  "dhcpsnoop.global": (b) => [cfg(toggle(bool(b, "enabled"), "ip dhcp snooping"))],
  "dhcpsnoop.vlan": (b) => [cfg(toggle(bool(b, "enabled"), `ip dhcp snooping vlan ${vlanSpec(b, "vlans")}`))],
  "dhcpsnoop.verifyMac": (b) => [cfg(toggle(bool(b, "enabled"), "ip dhcp snooping verify mac-address"))],
  "dhcpsnoop.port.trust": (b) => [buildInterfaceCommand(target(b), toggle(bool(b, "enabled"), "ip dhcp snooping trust"))],
  "dhcpsnoop.port.rateLimit": (b) => [buildInterfaceCommand(target(b), setOrNo(b, "pps", 0, 128, "ip dhcp snooping rate-limit"))],
  "dhcpsnoop.option82": (b) => [cfg(bool(b, "enabled") ? `ip dhcp snooping information option-82${b.extendFormat === true ? " extend-format" : ""}` : "no ip dhcp snooping information option-82")],
  "dhcpsnoop.port.option82Ids": (b) => {
    const t = target(b);
    const out: CommandSpec[] = [];
    if (b.circuitId !== undefined) out.push(buildInterfaceCommand(t, b.circuitId === null ? "no ip dhcp snooping information option-82 circuit-id" : `ip dhcp snooping information option-82 circuit-id ${word(b, "circuitId", 3, 63)}`));
    if (b.remoteId !== undefined) out.push(buildInterfaceCommand(t, b.remoteId === null ? "no ip dhcp snooping information option-82 remote-id" : `ip dhcp snooping information option-82 remote-id ${word(b, "remoteId", 1, 63)}`));
    if (out.length === 0) return fail("nothing to configure");
    return out;
  },
  "dhcpsnoop.db.writeDelay": (b) => [cfg(setOrNo(b, "seconds", 600, 86400, "ip dhcp snooping database write-delay"))],
  "dhcpsnoop.db.writeFlash": () => [cfg("ip dhcp snooping database write-flash")],
  "dhcpsnoop.db.renew": () => [cfg("ip dhcp snooping database renew")],
  // clear ip dhcp snooping database (vlan N | interface IF | mac-address X | ip-address A | flash)
  "dhcpsnoop.db.clear": (b) => {
    const by = oneOf(b, "by", ["vlan", "interface", "mac", "ip", "flash"] as const);
    const tail =
      by === "vlan" ? `vlan ${int(b, "vlan", 1, 4094)}`
      : by === "interface" ? `interface ${ifname(b, "port")}`
      : by === "mac" ? `mac-address ${mac(b, "mac")}`
      : by === "ip" ? `ip-address ${ipv4(b, "ip")}`
      : "flash";
    return [exec(`clear ip dhcp snooping database ${tail}`)];
  },

  // ── QinQ — chapter 9 ───────────────────────────────────────────────────────────────────────
  "qinq.vpn.create": (b) => [cfg(`vlan-vpn ${word(b, "name", 1, 32)}`)],
  "qinq.vpn.delete": (b) => [cfg(`no vlan-vpn ${word(b, "name", 1, 32)}`)],
  "qinq.vpn.map": (b) => [inVpn(word(b, "name", 1, 32), `cvlan ${vlanSpec(b, "cvlans")} svlan ${int(b, "svlan", 1, 4094)}`)],
  "qinq.vpn.unmap": (b) => [inVpn(word(b, "name", 1, 32), b.cvlans === undefined ? "no cvlan" : `no cvlan ${vlanSpec(b, "cvlans")}`)],
  "qinq.port.basic": (b) => [buildInterfaceCommand(target(b), toggle(bool(b, "enabled"), "switchport vlan-stacking basic"))],
  "qinq.port.map": (b) => [buildInterfaceCommand(target(b), `switchport vlan-stacking cvlan ${vlanSpec(b, "cvlans")} svlan ${int(b, "svlan", 1, 4094)}`)],
  "qinq.port.unmap": (b) => [buildInterfaceCommand(target(b), b.cvlans === undefined ? "no switchport vlan-stacking cvlan" : `no switchport vlan-stacking cvlan ${vlanSpec(b, "cvlans")}`)],
  "qinq.port.vpn": (b) => [buildInterfaceCommand(target(b), b.name === null || b.name === undefined ? "no switchport vlan-stacking vpn" : `switchport vlan-stacking vpn ${word(b, "name", 1, 32)}`)],
  "qinq.port.clear": (b) => [buildInterfaceCommand(target(b), "no switchport vlan-stacking")],
  "qinq.port.vlanMappingVpn": (b) => [buildInterfaceCommand(target(b), b.name === null || b.name === undefined ? "no switchport vlan-mapping" : `switchport vlan-mapping vpn ${word(b, "name", 1, 32)}`)],
};

type Query = Record<string, unknown>;
const q = {
  vlan: (x: Query): number | undefined => {
    const n = Number(x.vlan);
    return x.vlan !== undefined && x.vlan !== "" && Number.isInteger(n) && n >= 1 && n <= 4094 ? n : undefined;
  },
  port: (x: Query): string | undefined => (typeof x.port === "string" && /^(gigabitEthernet|tenGigabitEthernet)\d+\/\d+$/.test(x.port) ? x.port : undefined),
};

// Read-only "show" commands (all documented in the chapters above). Optional ?vlan= / ?port=
// narrow the per-interface views.
export const L2_SHOW: Record<string, (x: Query) => Record<string, string>> = {
  // Port BackupLink: all groups, or one group. A missing group answers "% Backup-link-group not found.".
  backuplink: (x) => {
    const g = Number(x.group);
    return { out: x.group !== undefined && x.group !== "" && Number.isInteger(g) && g >= 1 && g <= 8 ? `show backup-link-group ${g}` : "show backup-link-group all" };
  },
  // Voice VLAN: aging/dscp + the per-port table, and the OUI table.
  voice: () => ({ status: "show voice vlan", oui: "show voice vlan oui" }),
  lldp: (x) => {
    const p = q.port(x);
    return { neighbors: "show lldp neighbors", ...(p ? { interface: `show lldp interface ${p}` } : {}) };
  },
  igmp: (x) => {
    const v = q.vlan(x);
    return {
      groups: "show igmp snooping groups",
      ...(v ? { interface: `show igmp snooping interface vlan${v}`, mrouter: `show igmp snooping mrouter vlan${v}`, statistics: `show igmp snooping statistics interface vlan${v}` } : {}),
    };
  },
  mac: () => ({
    count: "show mac-address-table count",
    learning: "show mac-address-table learning",
    limit: "show mac-address-table limit",
    flapping: "show mac-address-table flapping",
  }),
  dhcpsnoop: () => ({ status: "show ip dhcp snooping" }),
  qinq: (x) => {
    const n = typeof x.name === "string" && /^[A-Za-z0-9_.:-]{1,32}$/.test(x.name) ? x.name : undefined;
    return { vpn: n ? `show vlan-vpn ${n}` : "show vlan-vpn" };
  },
};
