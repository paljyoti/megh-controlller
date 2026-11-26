import { buildInterfaceCommand } from "../types.js";
import type { CommandSpec } from "../types.js";
import { bool, cfg, fail, int, ipv4, optInt, target, toggle, ifname } from "./tr.js";
import type { ActionBuilder, Body } from "./tr.js";

// Advanced > Layer 3 (ARP/Neighbor) and Advanced > Security (ACL, QoS, DoS, ARP Spoofing).
// Commands come from the TR-S2528D-2AC Configuration Guide (chapters 17, 20, 21, 26, 27).
// DHCP Relay has no documented CLI, so it is not here. Same rules as tr.ts: strict validation.

const exec = (command: string): CommandSpec => ({ command, mode: "exec" });
const oneOf = <T extends string>(b: Body, key: string, allowed: readonly T[]): T => {
  if (typeof b[key] !== "string" || !allowed.includes(b[key] as T)) return fail(`${key} must be one of ${allowed.join(", ")}`);
  return b[key] as T;
};
const nameWord = (b: Body, key: string): string => {
  const v = b[key];
  if (typeof v !== "string" || !/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(v)) return fail(`${key} must start with a letter (letters, digits, _ -, max 32)`);
  return v;
};
// An ACL referenced from QoS: a number (e.g. 1, 100, 200) or a name starting with a letter.
const aclRef = (b: Body, key: string): string => (typeof b[key] === "string" && /^\d{1,4}$/.test(b[key] as string) ? (b[key] as string) : nameWord(b, key));
const val = (b: Body, key: string, min: number, max: number) => int(b, key, min, max);

// ── MAC / IPv6 helpers (accepted forms only; each is a single CLI token) ──────────────────────
const MAC_ANY = /^([0-9a-fA-F]{4}\.){2}[0-9a-fA-F]{4}$|^([0-9a-fA-F]{2}:){5}[0-9a-fA-F]{2}$/;
const macAny = (b: Body, key: string): string => {
  const v = b[key];
  if (typeof v !== "string" || !MAC_ANY.test(v)) return fail(`${key} must be a MAC like 0001.0001.0001`);
  return v;
};
const IPV6 = /^[0-9a-fA-F:]{2,45}$/;
const ipv6 = (b: Body, key: string): string => {
  const v = b[key];
  if (typeof v !== "string" || !IPV6.test(v) || (v.match(/:/g) ?? []).length < 2) return fail(`${key} must be an IPv6 address`);
  return v;
};
const sviOrPort = (b: Body, key: string): string => {
  const v = b[key];
  if (typeof v === "string" && /^vlan\d{1,4}$/.test(v)) return v;
  return ifname(b, key);
};

// ── ACL ────────────────────────────────────────────────────────────────────────────────────────
const ACL_TYPES = ["standard", "extended", "mac", "ipv6"] as const;
type AclType = (typeof ACL_TYPES)[number];
const aclType = (b: Body): AclType => oneOf(b, "type", ACL_TYPES);
const inRange = (n: number, ranges: [number, number][]) => ranges.some(([a, z]) => n >= a && n <= z);
// Numbered ACLs (standard 1-99/1300-1999, extended 100-199/2000-2699, mac 200-699) or a name that
// starts with a letter (doc: "the first character cannot be a number").
const aclName = (b: Body, type: AclType, key = "name"): string => {
  const v = b[key];
  if (typeof v === "string" && /^\d{1,4}$/.test(v)) {
    const n = Number(v);
    const ok = type === "standard" ? inRange(n, [[1, 99], [1300, 1999]]) : type === "extended" ? inRange(n, [[100, 199], [2000, 2699]]) : type === "mac" ? inRange(n, [[200, 699]]) : false;
    if (!ok) return fail(`${key} number is not valid for a ${type} ACL`);
    return v;
  }
  return nameWord(b, key);
};
const aclHead = (type: AclType, name: string): string =>
  type === "standard" ? `ip-access-list standard ${name}` : type === "extended" ? `ip-access-list extended ${name}` : type === "mac" ? `mac-access-list ${name}` : `ipv6-access-list ${name}`;
const inAcl = (type: AclType, name: string, command: string): CommandSpec => ({ command, mode: "config", params: { "Pre-command": [aclHead(type, name)] } });

// Address specs: "any" | "host X" | "X MASK" (IPv4/MAC, mask in wildcard form) | IPv6 prefix.
const addr = (b: Body, key: string, type: AclType): string => {
  const v = b[key];
  if (typeof v !== "string") return fail(`${key} is required (any, host X, or X MASK)`);
  const s = v.trim().replace(/\s+/g, " ");
  if (s === "any") return s;
  const p = s.split(" ");
  const ip4 = (x: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(x) && x.split(".").every((o) => Number(o) <= 255);
  const ok = (x: string) => (type === "mac" ? MAC_ANY.test(x) : type === "ipv6" ? IPV6.test(x) || /^[0-9a-fA-F:]+\/\d{1,3}$/.test(x) : ip4(x));
  if (p[0] === "host" && p.length === 2 && ok(p[1]!)) return s;
  if (type === "ipv6" && p.length === 1 && /^[0-9a-fA-F:]+\/\d{1,3}$/.test(p[0]!)) return s;
  if (type !== "ipv6" && p.length === 2 && ok(p[0]!) && ok(p[1]!)) return s;
  return fail(`${key} must be any, host <addr>${type === "ipv6" ? ", or <prefix>/<len>" : ", or <addr> <mask>"}`);
};
const PROTOS = ["any", "gre", "icmp", "igmp", "ip", "ipcomp", "ospf", "pim", "rsvp", "tcp", "udp", "vrrp"];
const proto = (b: Body, optional: boolean): string | undefined => {
  const v = b.protocol;
  if (v === undefined || v === "") return optional ? undefined : fail("protocol is required");
  if (typeof v === "string" && (PROTOS.includes(v) || (/^\d{1,3}$/.test(v) && Number(v) <= 255))) return v;
  return fail("protocol must be a name (tcp, udp, icmp, ip, any, ...) or a number 0-255");
};
const PORT_NAMES = ["bgp", "ftp", "ftp-data", "login", "pop2", "pop3", "smtp", "telnet", "www", "bootpc", "boots", "domain", "echo", "rip", "snmp", "syslog", "tftp", "biff", "discard", "dnsix", "isakmp", "ntp", "pim-auto-rp", "snmptrap"];
const portSpec = (b: Body, key: string, protocol: string | undefined): string => {
  const v = b[key];
  if (v === undefined || v === "") return "";
  if (protocol !== "tcp" && protocol !== "udp") return fail("ports (eq) are only allowed for tcp/udp");
  const s = String(v).toLowerCase();
  if ((/^\d{1,5}$/.test(s) && Number(s) <= 65535) || PORT_NAMES.includes(s)) return ` eq ${s}`;
  return fail(`${key} must be a port number or a known port name`);
};
const sn = (b: Body): string => {
  const n = optInt(b, "sn", 1, 2147483647);
  return n === undefined ? "" : `${n} `;
};
const ruleLine = (b: Body, type: AclType): string => {
  const action = oneOf(b, "action", ["permit", "deny"] as const);
  const head = `${sn(b)}${action} `;
  if (type === "standard") return head + addr(b, "src", type);
  if (type === "mac") {
    const et = b.ethertype === undefined || b.ethertype === "" ? "" : /^0x[0-9a-fA-F]{3,4}$/.test(String(b.ethertype)) ? ` ethertype ${b.ethertype}` : fail("ethertype must look like 0x0806");
    const cos = optInt(b, "cos", 0, 7);
    return `${head}${addr(b, "src", type)} ${addr(b, "dst", type)}${et}${cos !== undefined ? ` cos ${cos}` : ""}`;
  }
  const p = proto(b, type === "ipv6");
  return `${head}${p ? p + " " : ""}${addr(b, "src", type)}${portSpec(b, "sport", p)} ${addr(b, "dst", type)}${portSpec(b, "dport", p)}`;
};
const direction = (b: Body): "in" | "out" => oneOf(b, "direction", ["in", "out"] as const);

// ── QoS ────────────────────────────────────────────────────────────────────────────────────────
const inClass = (cls: string, command: string): CommandSpec => ({ command, mode: "config", params: { "Pre-command": [`class-map ${cls}`] } });
const inPolicy = (pol: string, command: string, cls?: string): CommandSpec => ({
  command, mode: "config", params: { "Pre-command": cls ? [`policy-map ${pol}`, `class ${cls}`] : [`policy-map ${pol}`] },
});
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"] as const;
const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const inTimeRange = (name: string, command: string): CommandSpec => ({ command, mode: "config", params: { "Pre-command": [`time-range ${name}`] } });
const hhmm = (b: Body, key: string): string => {
  const v = b[key];
  if (typeof v !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) return fail(`${key} must be a time like 08:00`);
  return v;
};
// "daily", "weekdays", "weekend", or one or more distinct weekday names ("monday friday").
const periodicDays = (b: Body): string => {
  const v = typeof b.days === "string" ? b.days.trim().toLowerCase().replace(/\s+/g, " ") : "";
  if (v === "daily" || v === "weekdays" || v === "weekend") return v;
  const parts = v.split(" ");
  if (v !== "" && parts.every((p) => WEEKDAYS.includes(p)) && new Set(parts).size === parts.length) return v;
  return fail("days must be daily, weekdays, weekend, or weekday names such as 'monday friday'");
};
const FLOODS = ["syn", "arp", "icmp"] as const;
const DENIES = ["null-scan", "syn-fin", "syn-sportl1024", "fin-noack"] as const;

export const L3SEC_ACTIONS: Record<string, ActionBuilder> = {
  // ── ARP / Neighbor — chapter 17 ────────────────────────────────────────────────────────────
  "arp.static.add": (b) => [cfg(`arp ${ipv4(b, "ip")} ${macAny(b, "mac")}`)],
  "arp.static.remove": (b) => [cfg(`no arp ${ipv4(b, "ip")}`)],
  "arp.clear": () => [exec("clear arp-cache")],
  "arp.neighbor.add": (b) => [cfg(`ipv6 neighbor ${ipv6(b, "ip")} ${sviOrPort(b, "interface")} ${macAny(b, "mac")}`)],
  "arp.neighbor.remove": (b) => [cfg(`no ipv6 neighbor ${ipv6(b, "ip")} ${sviOrPort(b, "interface")}`)],

  // ── Time Range — syntax confirmed on the switch ────────────────────────────────────────────────
  //   time-range <NAME>                              create / enter (global config)
  //   periodic <daily|weekdays|weekend|day [day...]> HH:MM to HH:MM    (inside the time-range)
  //   no periodic <same text>                        remove that line (works on the switch)
  //   absolute start|end HH:MM <1-31> <month> <1970-2099>   (each on its own line; confirmed on the switch)
  //   no time-range <NAME>                           delete
  "timerange.create": (b) => [cfg(`time-range ${nameWord(b, "name")}`)],
  "timerange.delete": (b) => [cfg(`no time-range ${nameWord(b, "name")}`)],
  "timerange.periodic.add": (b) => [inTimeRange(nameWord(b, "name"), `periodic ${periodicDays(b)} ${hhmm(b, "start")} to ${hhmm(b, "end")}`)],
  "timerange.periodic.remove": (b) => [inTimeRange(nameWord(b, "name"), `no periodic ${periodicDays(b)} ${hhmm(b, "start")} to ${hhmm(b, "end")}`)],
  "timerange.absolute.add": (b) => {
    const which = oneOf(b, "which", ["start", "end"] as const);
    const month = oneOf(b, "month", MONTHS);
    return [inTimeRange(nameWord(b, "name"), `absolute ${which} ${hhmm(b, "time")} ${val(b, "day", 1, 31)} ${month} ${val(b, "year", 1970, 2099)}`)];
  },

  // ── DHCP Relay — syntax confirmed on the switch with "?" (not in the guide) ───────────────────
  //   ip dhcp relay                                 relay on/off (global; "show ip dhcp relay" prints Enabled/Disabled)
  //   ip dhcp relay verify mac-address              verify the client MAC
  //   ip dhcp relay information option-82           insert option 82
  //   ip helper-address A.B.C.D                     DHCP server to forward to (global)
  //   ip dhcp relay suppression                     per interface
  // The "no ..." forms were accepted for option-82; the others use the same negation.
  "relay.global": (b) => [cfg(toggle(bool(b, "enabled"), "ip dhcp relay"))],
  "relay.verify": (b) => [cfg(toggle(bool(b, "enabled"), "ip dhcp relay verify mac-address"))],
  "relay.option82": (b) => [cfg(toggle(bool(b, "enabled"), "ip dhcp relay information option-82"))],
  "relay.helper.add": (b) => [cfg(`ip helper-address ${ipv4(b, "ip")}`)],
  "relay.helper.remove": (b) => [cfg(`no ip helper-address ${ipv4(b, "ip")}`)],
  // Per interface: "ip dhcp relay information strategy drop|keep|replace" (what to do with a packet that already
  // carries option 82). The switch accepts the words one after another; one is offered here.
  "relay.port.strategy": (b) => {
    const t = target(b);
    if (b.strategy === null || b.strategy === undefined || b.strategy === "") return [buildInterfaceCommand(t, "no ip dhcp relay information strategy")];
    return [buildInterfaceCommand(t, `ip dhcp relay information strategy ${oneOf(b, "strategy", ["drop", "keep", "replace"] as const)}`)];
  },
  "relay.port.suppression": (b) => [buildInterfaceCommand(target(b), toggle(bool(b, "enabled"), "ip dhcp relay suppression"))],

  // ── ACL — chapter 20 ───────────────────────────────────────────────────────────────────────
  "acl.create": (b) => { const t = aclType(b); return [cfg(aclHead(t, aclName(b, t)))]; },
  "acl.delete": (b) => { const t = aclType(b); return [cfg(`no ${aclHead(t, aclName(b, t))}`)]; },
  "acl.rule.add": (b) => { const t = aclType(b); return [inAcl(t, aclName(b, t), ruleLine(b, t))]; },
  "acl.rule.remove": (b) => { const t = aclType(b); return [inAcl(t, aclName(b, t), `no ${val(b, "sn", 1, 2147483647)}`)]; },
  "acl.counter": (b) => { const t = aclType(b); return [inAcl(t, aclName(b, t), toggle(bool(b, "enabled"), "counter enable"))]; },
  "acl.description": (b) => {
    const t = aclType(b);
    const d = b.text;
    if (d === null || d === undefined || d === "") return [inAcl(t, aclName(b, t), "no description")];
    if (typeof d !== "string" || !/^[A-Za-z0-9_ .-]{1,64}$/.test(d)) return fail("text must be 1-64 characters (letters, digits, space, . _ -)");
    return [inAcl(t, aclName(b, t), `description ${d}`)];
  },
  "acl.resequence": (b) => { const t = aclType(b); return [inAcl(t, aclName(b, t), `resequence ${val(b, "start", 1, 2147483647)} ${val(b, "step", 1, 2147483647)}`)]; },
  "acl.clearCounter": (b) => { const t = aclType(b); return [exec(`clear access-list counter ${aclName(b, t)}`)]; },
  "acl.apply.port": (b) => {
    const t = aclType(b);
    return [buildInterfaceCommand(target(b), toggle(bool(b, "enabled"), `access-group ${aclName(b, t)} ${direction(b)}`))];
  },
  "acl.apply.vlan": (b) => { const t = aclType(b); return [cfg(toggle(bool(b, "enabled"), `access-group ${aclName(b, t)} ${direction(b)} vlan ${val(b, "vlan", 1, 4094)}`))]; },

  // ── QoS — chapter 21 ───────────────────────────────────────────────────────────────────────
  "qos.global": (b) => [cfg(bool(b, "enabled") ? "mls qos enable" : "no mls qos")],
  "qos.algorithm": (b) => [cfg(`mls qos algorithm ${oneOf(b, "algorithm", ["sp", "wrr"] as const)}`)],
  "qos.weight": (b) => [cfg(`mls qos weight ${val(b, "queue", 0, 7)} ${val(b, "weight", 0, 32)}`)],
  "qos.port.trust": (b) => [buildInterfaceCommand(target(b), b.mode === null || b.mode === undefined ? "no mls qos trust" : `mls qos trust ${oneOf(b, "mode", ["cos", "dscp"] as const)}`)],
  "qos.port.cos": (b) => [buildInterfaceCommand(target(b), b.cos === null || b.cos === undefined ? "no mls qos cos" : `mls qos cos ${val(b, "cos", 0, 7)}`)],
  // Mapping tables: set one entry, or reset (cos-queue/dscp-queue reset one entry, the others reset the whole table).
  "qos.map.set": (b) => {
    switch (oneOf(b, "map", ["cosQueue", "dscpCos", "dscpQueue", "dscpMutation"] as const)) {
      case "cosQueue": return [cfg(`mls qos cos-queue ${val(b, "from", 0, 7)} ${val(b, "to", 0, 7)}`)];
      case "dscpCos": return [cfg(`mls qos dscp-cos ${val(b, "from", 0, 63)} to ${val(b, "to", 0, 7)}`)];
      case "dscpQueue": return [cfg(`mls qos dscp-queue ${val(b, "from", 0, 63)} ${val(b, "to", 0, 7)}`)];
      default: return [cfg(`mls qos dscp-mutation ${val(b, "from", 0, 63)} to ${val(b, "to", 0, 63)}`)];
    }
  },
  "qos.map.reset": (b) => {
    switch (oneOf(b, "map", ["cosQueue", "dscpCos", "dscpQueue", "dscpMutation", "cosDscp"] as const)) {
      case "cosQueue": return [cfg(`no mls qos cos-queue ${val(b, "from", 0, 7)}`)];
      case "dscpQueue": return [cfg(`no mls qos dscp-queue ${val(b, "from", 0, 63)}`)];
      case "dscpCos": return [cfg("no mls qos dscp-cos")];
      case "dscpMutation": return [cfg("no mls qos dscp-mutation")];
      default: return [cfg("no mls qos cos-dscp")];
    }
  },
  // CoS 0..7 -> DSCP, all eight values in one command.
  "qos.cosDscp.set": (b) => {
    const v = b.values;
    if (!Array.isArray(v) || v.length !== 8 || !v.every((n) => Number.isInteger(n) && n >= 0 && n <= 63)) return fail("values must be 8 integers between 0 and 63");
    return [cfg(`mls qos cos-dscp ${v.join(" ")}`)];
  },
  "qos.class.create": (b) => [cfg(`class-map ${nameWord(b, "name")}`)],
  "qos.class.delete": (b) => [cfg(`no class-map ${nameWord(b, "name")}`)],
  "qos.class.match": (b) => {
    const c = nameWord(b, "name");
    const rm = b.remove === true;
    switch (oneOf(b, "kind", ["acl", "dscp", "cos", "ethertype", "vlan", "vlanRange", "layer4"] as const)) {
      case "acl": return [inClass(c, `${rm ? "no " : ""}match access-group ${aclRef(b, "acl")}`)];
      case "dscp": return [inClass(c, rm ? "no match ip-dscp" : `match ip-dscp ${val(b, "value", 0, 63)}`)];
      case "cos": return [inClass(c, rm ? "no match cos" : `match cos ${val(b, "value", 0, 7)}`)];
      case "ethertype": {
        const e = String(b.value ?? "");
        if (!rm && !/^0x[0-9a-fA-F]{3,4}$/.test(e)) return fail("value must look like 0x0806");
        return [inClass(c, rm ? "no match ethertype" : `match ethertype ${e}`)];
      }
      case "vlan": return [inClass(c, rm ? "no match vlan" : `match vlan ${val(b, "value", 1, 4094)}`)];
      case "vlanRange": return [inClass(c, rm ? "no match vlan-range" : `match vlan-range ${val(b, "value", 1, 4094)} to ${val(b, "to", 1, 4094)}`)];
      default: {
        const p = oneOf(b, "proto", ["tcp", "udp"] as const);
        const side = oneOf(b, "side", ["source-port", "destination-port"] as const);
        return [inClass(c, `${rm ? "no " : ""}match layer4 ${p} ${side} ${val(b, "value", 0, 65535)}`)];
      }
    }
  },
  "qos.policy.create": (b) => [cfg(`policy-map ${nameWord(b, "name")}`)],
  "qos.policy.delete": (b) => [cfg(`no policy-map ${nameWord(b, "name")}`)],
  "qos.policy.class": (b) => [inPolicy(nameWord(b, "name"), toggle(bool(b, "enabled"), `class ${nameWord(b, "cname")}`))],
  // Actions of a class inside a policy-map: set cos/dscp/vlan, nest vlan, police.
  "qos.policy.action": (b) => {
    const p = nameWord(b, "name");
    const c = nameWord(b, "cname");
    const rm = b.remove === true;
    const type = oneOf(b, "type", ["cos", "dscp", "vlan", "nest", "police"] as const);
    const line =
      type === "cos" ? (rm ? "no set cos" : `set cos ${val(b, "value", 0, 7)}`)
      : type === "dscp" ? (rm ? "no set ip-dscp" : `set ip-dscp ${val(b, "value", 0, 63)}`)
      : type === "vlan" ? (rm ? "no set vlan" : `set vlan ${val(b, "value", 1, 4094)}`)
      : type === "nest" ? (rm ? "no nest vlan" : `nest vlan ${val(b, "value", 1, 4094)}`)
      : rm ? "no police" : `police cir ${val(b, "cir", 32, 1000000)} cbs ${val(b, "cbs", 4, 31250)} exceed-action drop`;
    return [inPolicy(p, line, c)];
  },
  "qos.port.policy": (b) => [buildInterfaceCommand(target(b), toggle(bool(b, "enabled"), `service-policy input ${nameWord(b, "name")}`))],
  // Port rate limit (also the "Rate Limiting" table on Port Extension): kbps limit + KB burst.
  "ratelimit.set": (b) => {
    const d = oneOf(b, "direction", ["input", "output"] as const);
    return [buildInterfaceCommand(target(b), `rate-limit ${d} ${val(b, "limit", 64, 1000000)} ${val(b, "burst", 32, 16384)}`)];
  },
  "ratelimit.clear": (b) => [buildInterfaceCommand(target(b), `no rate-limit ${oneOf(b, "direction", ["input", "output"] as const)}`)],

  // ── DoS — chapter 27 ───────────────────────────────────────────────────────────────────────
  "dos.flood": (b) => {
    const k = oneOf(b, "kind", FLOODS);
    const l = optInt(b, "limit", 0, 10000);
    return [cfg(l === undefined ? `no dos ${k}-flood rate-limit` : `dos ${k}-flood rate-limit ${l}`)];
  },
  "dos.flood.port": (b) => {
    const k = oneOf(b, "kind", FLOODS);
    const l = optInt(b, "limit", 0, 10000);
    return [buildInterfaceCommand(target(b), l === undefined ? `no dos ${k}-flood rate-limit` : `dos ${k}-flood rate-limit ${l}`)];
  },
  "dos.counter": (b) => [cfg(toggle(bool(b, "enabled"), `dos ${oneOf(b, "kind", FLOODS)}-flood counter enable`))],
  "dos.deny": (b) => [cfg(toggle(bool(b, "enabled"), `dos ${oneOf(b, "kind", DENIES)} deny`))],

  // ── ARP Spoofing = Arp-check — chapter 26 (works with IP Source Guard bindings) ────────────
  "arpcheck.port": (b) => [buildInterfaceCommand(target(b), toggle(bool(b, "enabled"), "arp-check"))],
};

type Query = Record<string, unknown>;
const safeName = (x: Query, key = "name"): string | undefined =>
  typeof x[key] === "string" && /^[A-Za-z0-9_-]{1,32}$/.test(x[key] as string) ? (x[key] as string) : undefined;

export const L3SEC_SHOW: Record<string, (x: Query) => Record<string, string>> = {
  // The list comes from the saved config ("time-range NAME" blocks); one range can also be shown on its own.
  timerange: (x) => {
    const n = typeof x.name === "string" && /^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(x.name) ? x.name : undefined;
    return { config: "show running-config", ...(n ? { detail: `show time-range ${n}` } : {}) };
  },
  relay: () => ({ status: "show ip dhcp relay" }),
  arp: () => ({ arp: "show arp", neighbors: "show ipv6 neighbors" }),
  // The doc only documents "show access-list <id|name>", so an ACL name must be given.
  acl: (x) => { const n = safeName(x); return n ? { acl: `show access-list ${n}` } : {}; },
  qos: () => ({
    algorithm: "show mls qos algorithm", cosMaps: "show mls qos cos-maps", dscpMaps: "show mls qos dscp-maps",
    interfaces: "show mls qos interfaces", classMap: "show class-map", policyMap: "show policy-map", rateLimit: "show rate-limit",
  }),
  dos: () => ({ config: "show dos", syn: "show dos syn-flood counter", arp: "show dos arp-flood counter", icmp: "show dos icmp-flood counter" }),
  arpcheck: () => ({ rules: "show ip verify source" }),
};

// Output of "show ip dhcp relay" (captured on the switch):
//   Ip dhcp relay                        : Disabled
//   Verify mac-address                   : Disabled
//   Information option-82                : No
//
//   Interface   Suppression     Strategy
//   ----------------------------------------
export interface RelayStatus { relay: string | null; verifyMac: string | null; option82: string | null }
export const parseRelayStatus = (text: string): RelayStatus => {
  const get = (re: RegExp) => text.match(re)?.[1]?.trim() ?? null;
  return {
    relay: get(/^\s*Ip dhcp relay\s*:\s*(.+)$/im),
    verifyMac: get(/^\s*Verify mac-address\s*:\s*(.+)$/im),
    option82: get(/^\s*Information option-82\s*:\s*(.+)$/im),
  };
};

// "time-range NAME" blocks in "show running-config" (captured on the switch):
//   time-range T1
//    periodic daily 08:00 to 17:00
//   !
export interface TimeRangeRow { name: string; entries: string[] }
export const parseTimeRanges = (text: string): TimeRangeRow[] => {
  const out: TimeRangeRow[] = [];
  let cur: TimeRangeRow | null = null;
  for (const raw of text.replace(/\r/g, "").split("\n")) {
    const m = raw.match(/^time-range\s+(\S+)\s*$/);
    if (m) { cur = { name: m[1]!, entries: [] }; out.push(cur); continue; }
    if (cur && /^\s+\S/.test(raw)) cur.entries.push(raw.trim());
    else cur = null;
  }
  return out;
};
