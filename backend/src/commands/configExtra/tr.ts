import { buildInterfaceCommand } from "../types.js";
import type { CommandSpec, InterfaceTarget } from "../types.js";

// Configuration-page features added on top of the existing ones: Port Mirroring (SPAN), ERPS,
// 802.1X, MAC-auth, RADIUS and IP Source Guard. Every command string below is taken from the
// TR-S2528D-2AC Configuration Guide (chapters 4, 10, 23, 25) — nothing is guessed. TR family only.
//
// Nothing here talks to the switch: each action validates the request body (strictly — values end
// up inside a CLI line, so anything that could add a second line or option is rejected) and
// returns the ordered CommandSpec list the controller runs.

export class ValidationError extends Error {}

export type Body = Record<string, unknown>;
// `redacted` replaces the command text in CommandLog after it runs, so secrets (RADIUS keys,
// passwords) are not kept in the database in clear text.
export type SecretSpec = CommandSpec & { redacted?: string; timeoutMs?: number };
export type ActionBuilder = (b: Body) => SecretSpec[];

export const fail = (msg: string): never => {
  throw new ValidationError(msg);
};

export const int = (b: Body, key: string, min: number, max: number): number => {
  // Numbers from free-text inputs may arrive as digit-only strings; accept only that exact shape.
  const v = typeof b[key] === "string" && /^\d{1,10}$/.test(b[key] as string) ? Number(b[key]) : b[key];
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max)
    return fail(`${key} must be an integer between ${min} and ${max}`);
  return v;
};
export const optInt = (b: Body, key: string, min: number, max: number): number | undefined =>
  b[key] === undefined || b[key] === null ? undefined : int(b, key, min, max);

export const bool = (b: Body, key: string): boolean => {
  if (typeof b[key] !== "boolean") return fail(`${key} must be a boolean`);
  return b[key] as boolean;
};

const IFNAME = /^(gigabitEthernet|tenGigabitEthernet)\d+\/\d+$/;
export const ifname = (b: Body, key: string): string => {
  const v = b[key];
  if (typeof v !== "string" || !IFNAME.test(v)) return fail(`${key} must be a port name like gigabitEthernet0/1`);
  return v;
};

// "gigabitEthernet0/1-4,gigabitEthernet0/9-12" — up to five comma-separated ranges (CLI ref:
// "Configuring Interface Range Mode").
const IFRANGE = /^(gigabitEthernet|tenGigabitEthernet)\d+\/\d+(-\d+)?$/;
export const target = (b: Body): InterfaceTarget => {
  if (typeof b.rangeSpec === "string") {
    const parts = b.rangeSpec.split(",");
    if (parts.length > 5 || !parts.every((p) => IFRANGE.test(p))) return fail("rangeSpec is not a valid interface range");
    return { kind: "range", rangeSpec: b.rangeSpec };
  }
  return { kind: "single", port: ifname(b, "port") };
};

export const name = (b: Body, key: string): string => {
  const v = b[key];
  if (typeof v !== "string" || !/^[A-Za-z0-9_-]{1,32}$/.test(v)) return fail(`${key} must be 1-32 letters, digits, "_" or "-"`);
  return v;
};

export const ipv4 = (b: Body, key: string): string => {
  const v = b[key];
  const ok =
    typeof v === "string" &&
    /^\d{1,3}(\.\d{1,3}){3}$/.test(v) &&
    v.split(".").every((o) => Number(o) <= 255);
  if (!ok) return fail(`${key} must be an IPv4 address`);
  return v as string;
};

// Cisco-style "0001.0001.0001" — the format the IP-source-binding command documents.
export const mac = (b: Body, key: string): string => {
  const v = b[key];
  if (typeof v !== "string" || !/^[0-9a-fA-F]{4}\.[0-9a-fA-F]{4}\.[0-9a-fA-F]{4}$/.test(v))
    return fail(`${key} must look like 0001.0001.0001`);
  return v;
};

// Shared secrets: printable ASCII, no whitespace (it is a single CLI token).
export const secret = (b: Body, key: string): string => {
  const v = b[key];
  if (typeof v !== "string" || !/^[\x21-\x7E]{1,63}$/.test(v)) return fail(`${key} must be 1-63 printable characters without spaces`);
  return v;
};

// VLAN list/range such as "20-25" or "10,20-25" (SPAN source VLAN supports range mode).
export const vlanSpec = (b: Body, key: string): string => {
  const v = b[key];
  if (typeof v !== "string" || !/^\d{1,4}(-\d{1,4})?(,\d{1,4}(-\d{1,4})?)*$/.test(v)) return fail(`${key} must be a VLAN id, range or comma list`);
  for (const n of v.split(/[,-]/)) if (Number(n) < 1 || Number(n) > 4094) return fail(`${key} VLAN ids must be 1-4094`);
  return v;
};

export const hostname = (b: Body, key: string): string => {
  const v = b[key];
  if (typeof v !== "string" || v.length > 63 || !/^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$/.test(v))
    return fail(`${key} must be a host name like megh.techroutes.com`);
  return v;
};

export const cfg = (command: string): CommandSpec => ({ command, mode: "config" });
const inSession = (session: number, command: string): CommandSpec => ({
  command,
  mode: "config",
  params: { "Pre-command": [`monitor session ${session}`] },
});
const inErps = (instance: string, command: string): CommandSpec => ({
  command,
  mode: "config",
  params: { "Pre-command": [`erps instance ${instance}`] },
});
// "no X" when enabled is false, "X" when true — the doc's standard enable/disable pair.
export const toggle = (on: boolean, command: string): string => (on ? command : `no ${command}`);
// Optional numeric global: a value sets it, null/absent resets to default ("no ...").
const valueOrNo = (b: Body, key: string, min: number, max: number, command: string): CommandSpec[] => {
  const v = optInt(b, key, min, max);
  return [cfg(v === undefined ? `no ${command}` : `${command} ${v}`)];
};

const direction = (b: Body): "both" | "rx" | "tx" => {
  if (b.direction !== "both" && b.direction !== "rx" && b.direction !== "tx") return fail("direction must be both, rx or tx");
  return b.direction;
};

export const CONFIG_EXTRA_ACTIONS: Record<string, ActionBuilder> = {
  // ── Port Mirroring (SPAN / RSPAN) — chapter 4 ──────────────────────────────────────────────
  "mirror.session.create": (b) => [cfg(`monitor session ${int(b, "session", 1, 7)}`)],
  "mirror.session.delete": (b) => [cfg(`no monitor session ${int(b, "session", 1, 7)}`)],
  "mirror.description": (b) => {
    const d = b.description;
    if (typeof d !== "string" || !/^[A-Za-z0-9_ .-]{1,32}$/.test(d)) return fail("description must be 1-32 characters (letters, digits, space, . _ -)");
    return [inSession(int(b, "session", 1, 7), `description ${d}`)];
  },
  // "remote source|destination", or "no remote" for a local mirror. Changing it wipes the
  // session's source/destination config (doc warning), so the UI confirms first.
  "mirror.mode": (b) => {
    const s = int(b, "session", 1, 7);
    if (b.mode === "local") return [inSession(s, "no remote")];
    if (b.mode === "source" || b.mode === "destination") return [inSession(s, `remote ${b.mode}`)];
    return fail("mode must be local, source or destination");
  },
  "mirror.source.add": (b) => [inSession(int(b, "session", 1, 7), `source interface ${ifname(b, "port")} ${direction(b)}`)],
  "mirror.source.remove": (b) => [inSession(int(b, "session", 1, 7), `no source interface ${ifname(b, "port")} ${direction(b)}`)],
  "mirror.sourceVlan.add": (b) => [inSession(int(b, "session", 1, 7), `source vlan ${vlanSpec(b, "vlans")} rx`)],
  "mirror.sourceVlan.remove": (b) => [inSession(int(b, "session", 1, 7), `no source vlan ${vlanSpec(b, "vlans")}`)],
  // remoteVlan only for RSPAN; `switch` lets the destination port keep forwarding normal traffic.
  "mirror.destination.set": (b) => {
    const remoteVlan = optInt(b, "remoteVlan", 1, 4094);
    const sw = b.switchForwarding === true;
    return [
      inSession(
        int(b, "session", 1, 7),
        `destination interface ${ifname(b, "port")}${remoteVlan !== undefined ? ` remote-vlan ${remoteVlan}` : ""}${sw ? " switch" : ""}`
      ),
    ];
  },
  "mirror.destination.remove": (b) => [inSession(int(b, "session", 1, 7), `no destination interface ${ifname(b, "port")}`)],

  // ── ERPS — chapter 10 ──────────────────────────────────────────────────────────────────────
  "erps.ring.create": (b) => {
    const east = ifname(b, "east");
    const west = ifname(b, "west");
    if (east === west) return fail("east and west ports must differ");
    return [cfg(`erps ring ${int(b, "ring", 1, 255)} east ${east} west ${west}`)];
  },
  "erps.ring.delete": (b) => [cfg(`no erps ring ${int(b, "ring", 1, 255)}`)],
  "erps.instance.create": (b) => [cfg(`erps instance ${name(b, "name")}`)],
  "erps.instance.delete": (b) => [cfg(`no erps instance ${name(b, "name")}`)],
  // Every field optional; only the ones sent are applied, each as one line inside the instance.
  "erps.instance.configure": (b) => {
    const n = name(b, "name");
    const out: CommandSpec[] = [];
    const ring = optInt(b, "ring", 1, 255);
    if (ring !== undefined) out.push(inErps(n, `ring ${ring}`));
    const level = optInt(b, "level", 0, 7);
    if (level !== undefined) out.push(inErps(n, `level ${level}`));
    if (b.rplRole !== undefined) {
      if (!["non-owner", "owner east", "owner west"].includes(b.rplRole as string))
        return fail("rplRole must be non-owner, owner east or owner west");
      out.push(inErps(n, `rpl-role ${b.rplRole}`));
    }
    const raps = optInt(b, "rapsVlan", 1, 4094);
    if (raps !== undefined) out.push(inErps(n, `vlan ${raps} raps-channel`));
    const mst = optInt(b, "mstInstance", 0, 255);
    if (mst !== undefined) out.push(inErps(n, `protected-mst-instance ${mst}`));
    if (b.revertive !== undefined) out.push(inErps(n, bool(b, "revertive") ? "revertive" : "non-revertive"));
    // Timers: wtr 1-12 min, holdoff 0-100 (x100ms), guard 1-200 (x10ms); "default" resets.
    const timer = (key: string, cliName: string, min: number, max: number) => {
      if (b[key] === undefined) return;
      out.push(inErps(n, `${cliName} ${b[key] === "default" ? "default" : int(b, key, min, max)}`));
    };
    timer("wtrTimer", "wtr-timer", 1, 12);
    timer("holdoffTimer", "holdoff-timer", 0, 100);
    timer("guardTimer", "guard-timer", 1, 200);
    if (out.length === 0) return fail("nothing to configure");
    return out;
  },
  "erps.logging": (b) => [cfg(toggle(bool(b, "enabled"), "erps logging"))],

  // ── 802.1X — chapter 23 ────────────────────────────────────────────────────────────────────
  "dot1x.global": (b) => [cfg(toggle(bool(b, "enabled"), "dot1x enable"))],
  "dot1x.port": (b) => [buildInterfaceCommand(target(b), toggle(bool(b, "enabled"), "dot1x port-control auto"))],
  "dot1x.portParams": (b) => {
    const t = target(b);
    const out: CommandSpec[] = [];
    const add = (sub: string) => out.push(buildInterfaceCommand(t, sub));
    const pv = optInt(b, "protocolVersion", 1, 2);
    if (pv !== undefined) add(`dot1x protocol-version ${pv}`);
    const quiet = optInt(b, "quietPeriod", 1, 65535);
    if (quiet !== undefined) add(`dot1x quiet-period ${quiet}`);
    if (b.reauthentication !== undefined) add(toggle(bool(b, "reauthentication"), "dot1x reauthentication"));
    const rmax = optInt(b, "reauthMax", 1, 10);
    if (rmax !== undefined) add(`dot1x reauthMax ${rmax}`);
    if (b.keyTransfer !== undefined) add(`dot1x keytxenabled ${bool(b, "keyTransfer") ? "enable" : "disable"}`);
    const ra = optInt(b, "reAuthPeriod", 1, 4294967295);
    if (ra !== undefined) add(`dot1x timeout re-authperiod ${ra}`);
    const st = optInt(b, "serverTimeout", 1, 65535);
    if (st !== undefined) add(`dot1x timeout server-timeout ${st}`);
    const su = optInt(b, "suppTimeout", 1, 65535);
    if (su !== undefined) add(`dot1x timeout supp-timeout ${su}`);
    const tx = optInt(b, "txPeriod", 1, 65535);
    if (tx !== undefined) add(`dot1x timeout tx-period ${tx}`);
    if (out.length === 0) return fail("nothing to configure");
    return out;
  },

  // ── MAC authentication — chapter 23 ────────────────────────────────────────────────────────
  "macauth.global": (b) => [cfg(toggle(bool(b, "enabled"), "mac-auth enable"))],
  "macauth.port": (b) => [buildInterfaceCommand(target(b), `mac-auth ${bool(b, "enabled") ? "enable" : "disable"}`)],

  // ── RADIUS — chapter 23 ────────────────────────────────────────────────────────────────────
  "radius.host.add": (b) => {
    const authPort = optInt(b, "authPort", 0, 65535);
    const acctPort = optInt(b, "acctPort", 0, 65535);
    const base = `radius-server host ${ipv4(b, "ip")}${authPort !== undefined ? ` auth-port ${authPort}` : ""}${
      acctPort !== undefined ? ` acct-port ${acctPort}` : ""
    }`;
    return [{ ...cfg(`${base} key ${secret(b, "key")}`), redacted: `${base} key ******` }];
  },
  "radius.host.remove": (b) => [cfg(`no radius-server host ${ipv4(b, "ip")}`)],
  "radius.deadtime": (b) => valueOrNo(b, "minutes", 0, 1440, "radius-server deadtime"),
  "radius.retransmit": (b) => valueOrNo(b, "times", 1, 100, "radius-server retransmit"),
  "radius.timeout": (b) => valueOrNo(b, "seconds", 1, 60, "radius-server timeout"),
  "radius.key": (b) =>
    b.key === null || b.key === undefined
      ? [cfg("no radius-server key")]
      : [{ ...cfg(`radius-server key ${secret(b, "key")}`), redacted: "radius-server key ******" }],

  // ── Port Extension: Storm Control (chapter 3) + Port Isolation (chapter 2) ───────────────────
  // level 0.00-100.00 (% of port bandwidth; 100 = no limit, 0 = block that traffic type).
  "storm.set": (b) => {
    const types = ["broadcast", "multicast", "unicast", "all", "unicast-broadcast", "multicast-broadcast"];
    if (typeof b.type !== "string" || !types.includes(b.type)) return fail(`type must be one of ${types.join(", ")}`);
    const lvl = b.level;
    if (typeof lvl !== "number" || !Number.isFinite(lvl) || lvl < 0 || lvl > 100 || Math.abs(Math.round(lvl * 100) - lvl * 100) > 1e-6)
      return fail("level must be between 0 and 100 with at most 2 decimals");
    return [buildInterfaceCommand(target(b), `storm-control ${b.type} level ${lvl}`)];
  },
  "storm.clear": (b) => [buildInterfaceCommand(target(b), "no storm-control")],
  "isolate.port": (b) => [buildInterfaceCommand(target(b), toggle(bool(b, "enabled"), "switchport isolate"))],

  // ── Port Violation (errdisable auto-recovery, chapter 15.2.6-15.2.7) ──────────────────────
  // Shared by every errdisable-triggering feature on the switch (doc warning).
  "violation.recovery": (b) => {
    const out = [cfg(`errdisable timeout ${bool(b, "enabled") ? "enable" : "disable"}`)];
    const interval = optInt(b, "interval", 10, 1000000);
    if (interval !== undefined) out.push(cfg(`errdisable timeout interval ${interval}`));
    return out;
  },
  // Which events put a port into error-disable. Syntax confirmed on the switch for stp-bpdu-guard and
  // intf-up-down ("errdisable <service> {enable|disable}"); loop-detect and port-security-violation
  // show the same help text. These four match the web UI's Service checkboxes.
  "violation.service": (b) => {
    // The seven causes listed by "show errdisable details" / "errdisable ?" (names are the CLI keywords).
    const services = ["lag-mismatch", "stp-bpdu-guard", "intf-up-down", "port-security-violation", "mac-address-table-flapping", "loop-detect", "efm-remote-failure"];
    if (typeof b.service !== "string" || !services.includes(b.service)) return fail(`service must be one of ${services.join(", ")}`);
    return [cfg(`errdisable ${b.service} ${bool(b, "enabled") ? "enable" : "disable"}`)];
  },
  "violation.recoverPort": (b) => [{ command: `errdisable recovery interface ${ifname(b, "port")}`, mode: "exec" }],

  // ── DNS — syntax taken from a real switch's `show running-config`: "ip dns name-server A.B.C.D",
  // "ip dns host NAME A.B.C.D". The "no ..." removal forms are the CLI's standard negation
  // (not yet seen in a capture). IPv6 host and the Domain List have no known command, so omitted.
  "dns.server.add": (b) => [cfg(`ip dns name-server ${ipv4(b, "ip")}`)],
  "dns.server.remove": (b) => [cfg(`no ip dns name-server ${ipv4(b, "ip")}`)],
  // "ip dns host NAME A.B.C.D [IPV6]" - one host can carry an IPv4 and an IPv6 address on the same line
  // (seen on the switch: "ip dns host JyotiPal 8.8.8.8 2606:4700:4700::1001").
  "dns.host.add": (b) => {
    const v6 = b.ipv6;
    const tail = v6 === undefined || v6 === null || v6 === ""
      ? ""
      : typeof v6 === "string" && /^[0-9a-fA-F:]{2,45}$/.test(v6) && (v6.match(/:/g) ?? []).length >= 2 ? ` ${v6}` : fail("ipv6 must be an IPv6 address");
    return [cfg(`ip dns host ${hostname(b, "name")} ${ipv4(b, "ip")}${tail}`)];
  },
  "dns.host.remove": (b) => [cfg(`no ip dns host ${hostname(b, "name")}`)],

  // ── IP Source Guard — chapter 25 ───────────────────────────────────────────────────────────
  "ipsg.port": (b) => [buildInterfaceCommand(target(b), toggle(bool(b, "enabled"), "ip verify source"))],
  "ipsg.binding.add": (b) => [
    cfg(`ip source binding ${mac(b, "mac")} vlan ${int(b, "vlan", 1, 4094)} ${ipv4(b, "ip")} interface ${ifname(b, "port")}`),
  ],
  "ipsg.binding.remove": (b) => [
    cfg(`no ip source binding ${mac(b, "mac")} vlan ${int(b, "vlan", 1, 4094)} ${ipv4(b, "ip")} interface ${ifname(b, "port")}`),
  ],
};

// Read-only "show" commands per section (all documented in the same chapters). `query` params
// (ring id / instance name / session) are validated before being appended.
export type ShowSectionKey = "dns" | "extend" | "violation" | "mirror" | "erps" | "dot1x" | "macauth" | "radius" | "ipsg";

export const SHOW_SECTIONS: Record<ShowSectionKey, (q: Record<string, unknown>) => Record<string, string>> = {
  // DNS entries only exist inside the running config ("ip dns ..." lines).
  // "show ip dns hosts" prints the name servers and the host table (format captured on the switch).
  dns: () => ({ hosts: "show ip dns hosts" }),
  extend: () => ({ storm: "show storm-control", isolate: "show switchport isolate", rate: "show rate-limit" }),
  // Current state of every error-disable cause plus the auto-recovery status/interval.
  violation: () => ({ details: "show errdisable details" }),
  // One command per session id; unconfigured sessions simply come back as errors and are skipped.
  mirror: () => Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((i) => [`session${i}`, `show monitor session ${i}`])),
  // The doc has no command that lists rings/instances, so the user supplies the id to look up.
  erps: (q) => {
    const out: Record<string, string> = {};
    const ring = Number(q.ring);
    if (q.ring !== undefined && q.ring !== "" && Number.isInteger(ring) && ring >= 1 && ring <= 255) out.ring = `show erps ring ${ring}`;
    if (typeof q.instance === "string" && /^[A-Za-z0-9_-]{1,32}$/.test(q.instance)) out.instance = `show erps instance ${q.instance}`;
    return out;
  },
  // "show dot1x all" also prints the configured RADIUS server address, so it backs RADIUS too.
  dot1x: () => ({ all: "show dot1x all" }),
  radius: () => ({ all: "show dot1x all" }),
  // Doc: MAC-auth information is displayed through "show bridge".
  macauth: () => ({ bridge: "show bridge" }),
  ipsg: () => ({ rules: "show ip verify source", bindings: "show ip source binding" }),
};

export const isShowSection = (s: string): s is ShowSectionKey => Object.prototype.hasOwnProperty.call(SHOW_SECTIONS, s);

// "GiE0/1 1 1.1.1.1 0001.0001.0001 infinite static" (doc: "Display Ip Source Binding Entrys").
export interface IpSourceBindingRow {
  port: string;
  vlan: string;
  ip: string;
  mac: string;
  lease: string;
  type: string;
}
export const parseIpSourceBindings = (text: string): IpSourceBindingRow[] => {
  const rows: IpSourceBindingRow[] = [];
  for (const line of text.replace(/\r/g, "").split("\n")) {
    const c = line.trim().split(/\s+/);
    if (c.length >= 6 && /^(GiE|TeE)\d+\/\d+$/.test(c[0]!) && /^\d+\.\d+\.\d+\.\d+$/.test(c[2]!))
      rows.push({ port: c[0]!, vlan: c[1]!, ip: c[2]!, mac: c[3]!, lease: c[4]!, type: c[5]! });
  }
  return rows;
};

// "GiE0/1  100.00%  10.00%  100.00%" (doc: "Display All Port Storm Control Configurations").
export interface StormRow { port: string; broadcast: string; multicast: string; unicast: string }
export const parseStormControl = (text: string): StormRow[] => {
  const rows: StormRow[] = [];
  for (const line of text.replace(/\r/g, "").split("\n")) {
    const c = line.trim().split(/\s+/);
    if (c.length >= 4 && /^(GiE|TeE)\d+\/\d+$/.test(c[0]!) && c[1]!.endsWith("%"))
      rows.push({ port: c[0]!, broadcast: c[1]!, multicast: c[2]!, unicast: c[3]! });
  }
  return rows;
};

// "GiE0/1     isolated" (doc: "Display Port Isolation Configuration").
export interface IsolateRow { port: string; state: string }
export const parseIsolation = (text: string): IsolateRow[] => {
  const rows: IsolateRow[] = [];
  for (const line of text.replace(/\r/g, "").split("\n")) {
    const c = line.trim().split(/\s+/);
    if (c.length >= 2 && /^(GiE|TeE)\d+\/\d+$/.test(c[0]!) && (c[1] === "isolated" || c[1] === "normal"))
      rows.push({ port: c[0]!, state: c[1]! });
  }
  return rows;
};

// Picks the "ip dns name-server X" / "ip dns host NAME X" lines out of `show running-config`.
export const parseDnsConfig = (text: string): { servers: string[]; hosts: { name: string; ip: string }[] } => {
  const servers: string[] = [];
  const hosts: { name: string; ip: string }[] = [];
  for (const line of text.replace(/\r/g, "").split("\n")) {
    const c = line.trim().split(/\s+/);
    if (c[0] !== "ip" || c[1] !== "dns") continue;
    if (c[2] === "name-server" && c[3]) servers.push(c[3]);
    else if (c[2] === "host" && c[3] && c[4]) hosts.push({ name: c[3], ip: c[4] });
  }
  return { servers, hosts };
};

// "GiE0/3  1024  4096  --  --" (doc: "Display Rate-limit Configuration on the Interfaces").
export interface RateLimitRow { port: string; inLimit: string; inBurst: string; outLimit: string; outBurst: string }
export const parseRateLimit = (text: string): RateLimitRow[] => {
  const rows: RateLimitRow[] = [];
  for (const line of text.replace(/\r/g, "").split("\n")) {
    const c = line.trim().split(/\s+/);
    if (c.length >= 5 && /^(GiE|TeE)\d+\/\d+$/.test(c[0]!)) rows.push({ port: c[0]!, inLimit: c[1]!, inBurst: c[2]!, outLimit: c[3]!, outBurst: c[4]! });
  }
  return rows;
};

// Output of "show ip dns hosts" (captured on the switch):
//   Codes: * - dynamic configuration
//   Name Servers:
//     8.8.8.8
//   Host                       Address
//   megh.techroutes.com        172.16.0.63
// A leading "*" marks a dynamic (learned) entry, which cannot be removed with "no ip dns ...".
export interface DnsHostRow { name: string; ip: string; ipv6: string; dynamic: boolean }
export const parseDnsHosts = (text: string): { servers: string[]; hosts: DnsHostRow[] } => {
  const servers: string[] = [];
  const hosts: DnsHostRow[] = [];
  let mode: "none" | "servers" | "hosts" = "none";
  const isAddr = (x: string) => /^[0-9a-fA-F.:]+$/.test(x) && /[.:]/.test(x);
  const setAddr = (h: DnsHostRow, a: string) => { if (a.includes(":")) h.ipv6 = a; else h.ip = a; };
  for (const raw of text.replace(/\r/g, "").split("\n")) {
    const t = raw.trim();
    if (!t || /^Codes:/i.test(t)) continue;
    if (/^Name Servers:/i.test(t)) { mode = "servers"; continue; }
    if (/^Host\s+Address/i.test(t)) { mode = "hosts"; continue; }
    const dynamic = t.startsWith("*");
    const c = t.replace(/^\*\s*/, "").split(/\s+/);
    if (mode === "servers" && c[0] && /^[0-9a-fA-F.:]+$/.test(c[0])) servers.push(c[0]);
    else if (mode === "hosts") {
      // A line with only an address continues the previous host (a second address of the same name).
      if (c.length === 1 && isAddr(c[0]!) && hosts.length) setAddr(hosts[hosts.length - 1]!, c[0]!);
      else if (c.length >= 2) {
        const h: DnsHostRow = { name: c[0]!, ip: "", ipv6: "", dynamic };
        for (const a of c.slice(1)) if (isAddr(a)) setAddr(h, a);
        hosts.push(h);
      }
    }
  }
  return { servers, hosts };
};

// Output of "show errdisable details" (captured on the switch):
//  Error Disable Timeout : Enabled
//  Error Disable Timeout Interval : 300
// ErrDisable Cause                     Status
// ----------------                     ------
// Lag-Mismatch                         Disabled
// ...
export interface ErrdisableState { timeoutEnabled: boolean | null; interval: number | null; causes: { name: string; enabled: boolean }[] }
export const parseErrdisableDetails = (text: string): ErrdisableState => {
  const out: ErrdisableState = { timeoutEnabled: null, interval: null, causes: [] };
  for (const raw of text.replace(/\r/g, "").split("\n")) {
    const t = raw.trim();
    let m: RegExpMatchArray | null;
    if ((m = t.match(/^Error Disable Timeout Interval\s*:\s*(\d+)/i))) out.interval = Number(m[1]);
    else if ((m = t.match(/^Error Disable Timeout\s*:\s*(Enabled|Disabled)/i))) out.timeoutEnabled = /enabled/i.test(m[1]!);
    else if ((m = t.match(/^([A-Za-z][A-Za-z0-9-]*)\s+(Enabled|Disabled)$/))) out.causes.push({ name: m[1]!.toLowerCase(), enabled: m[2] === "Enabled" });
  }
  return out;
};
