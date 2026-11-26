import { buildInterfaceCommand } from "../types.js";
import { bool, cfg, fail, ifname, ipv4, optInt, target, toggle } from "./tr.js";
import type { ActionBuilder, Body, SecretSpec } from "./tr.js";

// Diagnosis: Network Utility (ping / traceroute) and Transceiver Information (optical module DDM).
// TR-S2528D-2AC guide, chapter 34 "Fault Diagnosis". Cable Detect and One-click Collection have no
// documented CLI, so they are not here.

const IPV6 = /^[0-9a-fA-F:]{2,45}$/;
const ipv6 = (b: Body, key: string): string => {
  const v = b[key];
  if (typeof v !== "string" || !IPV6.test(v) || (v.match(/:/g) ?? []).length < 2) return fail(`${key} must be an IPv6 address`);
  return v;
};
// ping/traceroute can take a while on the switch; allow more than the default 20 s.
const WAIT_MS = 45000;
const tool = (name: "ping" | "traceroute"): ActionBuilder => (b) => {
  const ip6 = b.ipv6 === true;
  const spec: SecretSpec = { command: `${name} ${ip6 ? `ipv6 ${ipv6(b, "address")}` : `ip ${ipv4(b, "address")}`}`, mode: "exec", timeoutMs: WAIT_MS };
  return [spec];
};

// Decimal value with at most 2 decimals inside [min, max].
const dec = (b: Body, key: string, min: number, max: number): number => {
  const v = b[key];
  if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max || Math.abs(Math.round(v * 100) - v * 100) > 1e-6) return fail(`${key} must be between ${min} and ${max} (2 decimals max)`);
  return v;
};
const THRESHOLDS: Record<string, { cli: string; min: number; max: number }> = {
  temperature: { cli: "temperature", min: -255, max: 255 },
  voltage: { cli: "voltage", min: 0, max: 5 },
  bias: { cli: "bias", min: 0, max: 500 },
  rxPower: { cli: "rx-power", min: -40, max: 10 },
  txPower: { cli: "tx-power", min: -40, max: 10 },
};

export const DIAG_ACTIONS: Record<string, ActionBuilder> = {
  // ── Network Utility — 34.1 ─────────────────────────────────────────────────────────────────
  "diag.ping": tool("ping"),
  "diag.traceroute": tool("traceroute"),

  // ── Cable Detect — interface mode "cable-detect" (no options); results via "show cable-detect ..."
  // Syntax confirmed on the switch with "?". The result format has not been seen yet, so it is shown raw.
  "cable.detect": (b) => [buildInterfaceCommand({ kind: "single", port: ifname(b, "port") }, "cable-detect")],

  // ── Transceiver (optical module) — 34.2 ────────────────────────────────────────────────────
  "transceiver.monitor": (b) => [buildInterfaceCommand(target(b), toggle(bool(b, "enabled"), "optical-transceiver monitor enable"))],
  "transceiver.interval": (b) => {
    const m = optInt(b, "minutes", 1, 1440);
    return [cfg(m === undefined ? "no optical-transceiver monitor interval" : `optical-transceiver monitor interval ${m}`)];
  },
  // High-alarm >= high-warn and low-warn >= low-alarm (doc rule). The module's own defaults are
  // normally right — the doc recommends not changing them.
  "transceiver.threshold": (b) => {
    const kind = typeof b.kind === "string" && Object.prototype.hasOwnProperty.call(THRESHOLDS, b.kind) ? THRESHOLDS[b.kind]! : fail("kind must be temperature, voltage, bias, rxPower or txPower");
    const t = target(b);
    if (b.remove === true) return [buildInterfaceCommand(t, `no optical-transceiver threshold ${kind.cli}`)];
    const ha = dec(b, "highAlarm", kind.min, kind.max);
    const hw = dec(b, "highWarn", kind.min, kind.max);
    const lw = dec(b, "lowWarn", kind.min, kind.max);
    const la = dec(b, "lowAlarm", kind.min, kind.max);
    if (ha < hw) return fail("high alarm must not be smaller than high warning");
    if (lw < la) return fail("low warning must not be smaller than low alarm");
    return [buildInterfaceCommand(t, `optical-transceiver threshold ${kind.cli} ${ha} ${hw} ${lw} ${la}`)];
  },
};

type Query = Record<string, unknown>;
// One-click Collection: the switch has no single "collect" command, so the platform runs these
// read-only show commands one after another. Every command is documented or was seen working on the
// switch. A command the model does not support is reported in the file instead of stopping the rest.
export const COLLECT_COMMANDS: Record<string, string> = {
  version: "show version",
  clock: "show clock",
  ntp: "show ntp status",
  interfaceBrief: "show interface brief",
  interfaceCounters: "show interface counters",
  errdisable: "show errdisable details",
  loggingSummary: "show logging summary",
  loggingLast: "show logging last 200",
  lldpNeighbors: "show lldp neighbors",
  macCount: "show mac-address-table count",
  spanningTree: "show spanning-tree",
  loopDetect: "show loop-detect",
  poe: "show poe powersupply",
  arp: "show arp",
  users: "show users",
  dns: "show ip dns hosts",
  runningConfig: "show running-config",
};

// Hide secrets before the text leaves the platform: password hashes, keys, communities.
export const maskSecrets = (text: string): string =>
  text
    .replace(/\b(password(?:\s+\d)?|secret(?:\s+\d)?|key(?:\s+\d)?|community)\s+(\S+)/gi, "$1 ******")
    // SNMPv3 user: "auth md5|sha <pass> priv aes|des <pass>"
    .replace(/\b(auth\s+(?:md5|sha)|priv\s+(?:aes|des))\s+(\S+)/gi, "$1 ******");

export const DIAG_SHOW: Record<string, (x: Query) => Record<string, string>> = {
  collect: () => ({ ...COLLECT_COMMANDS }),
  // One port ("show cable-detect interface <name>") or every port ("show cable-detect interfaces").
  cable: (x) => {
    const m = typeof x.port === "string" ? x.port.match(/^(gigabitEthernet|tenGigabitEthernet)(\d+\/\d+)$/) : null;
    // The form that was run on the switch: "show cable-detect interface gigabitEthernet 0/8" (with a space;
    // ten-gigabit ports are written "tengigabitEthernet").
    const name = m ? `${m[1] === "gigabitEthernet" ? "gigabitEthernet" : "tengigabitEthernet"} ${m[2]}` : "";
    return { out: name ? `show cable-detect interface ${name}` : "show cable-detect interfaces" };
  },
  // view: ddm (live readings, default) | info (full module info) | threshold. Optional port.
  transceiver: (x) => {
    const port = typeof x.port === "string" && /^(gigabitEthernet|tenGigabitEthernet)\d+\/\d+$/.test(x.port) ? `${x.port} ` : "";
    const view = x.view === "info" ? " info" : x.view === "threshold" ? " threshold" : "";
    return { out: `show interface ${port}optical-transceiver${view}` };
  },
};

// Output of "show cable-detect interface gigabitEthernet 0/8" (captured on the switch):
//   Interface                   : gigabitEthernet0/8
//   Pair A length(meters)       : 0
//   ...
//   Pair A state                : --
export interface CableResult { interface: string; pairs: { pair: string; length: string; state: string }[] }
export const parseCableDetect = (text: string): CableResult[] => {
  const out: CableResult[] = [];
  let cur: CableResult | null = null;
  const pair = (r: CableResult, p: string) => r.pairs.find((x) => x.pair === p) ?? (r.pairs.push({ pair: p, length: "", state: "" }), r.pairs[r.pairs.length - 1]!);
  for (const raw of text.replace(/\r/g, "").split("\n")) {
    const t = raw.trim();
    let m: RegExpMatchArray | null;
    if ((m = t.match(/^Interface\s*:\s*(\S+)/i))) { cur = { interface: m[1]!, pairs: [] }; out.push(cur); }
    else if (cur && (m = t.match(/^Pair\s+([A-D])\s+length\(meters\)\s*:\s*(\S+)/i))) pair(cur, m[1]!.toUpperCase()).length = m[2]!;
    else if (cur && (m = t.match(/^Pair\s+([A-D])\s+state\s*:\s*(.+)$/i))) pair(cur, m[1]!.toUpperCase()).state = m[2]!.trim();
  }
  return out;
};
