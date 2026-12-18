import {
  parseInterfaceBrief, parseInterfaceCounters, parseInterfaceRate, parsePoeSupply, parsePoeInterfaces,
  parseLoopDetect, parseSpanningTree, parseArp, parsePortSecurityBrief, parseDot1x, parseDhcpSnooping,
  parseDhcpServerStatus, parseDhcpServerLeases, parseNtpStatus, parseClock, bodyLines,
} from "./monitorParsers.js";
import { parseTemperature } from "./temperatureParser.js";
import { parseLldpNeighbors } from "../topology/lldpParser.js";
import { parsePortChannelBrief, parseVlanInterfaces, parseShowPortChannel, parseShowVlanAll } from "./portConfigParsers.js";

// Monitor sections. Every command below is a documented, READ-ONLY exec-mode "show" command
// (TR configuration guide) whose real output was captured from a TR-MS2910-P over MQTT.
// Nothing here can enter config mode; the controller refuses any command not starting "show ".

// Models whose output formats have actually been captured and verified. Any other model (AC5
// family etc.) is reported as unsupported for Monitor rather than parsed on assumption.
export const MONITOR_VERIFIED_MODELS = new Set<string>(["TR-MS2910-P"]);

export type MonitorSectionKey =
  | "ports" | "poe" | "lldp" | "loopdetect" | "loopprotection" | "arp"
  | "security" | "igmp" | "dhcpsnooping" | "ntp" | "users" | "dhcpserver" | "portconfig" | "temperature";

type Outputs = Record<string, string>;

interface SectionDef {
  commands: Record<string, string>;
  build: (out: Outputs) => unknown;
}

const merge = <T extends { port: string }>(rows: T[]): Map<string, T> => new Map(rows.map((r) => [r.port, r]));

export const MONITOR_SECTIONS: Record<MonitorSectionKey, SectionDef> = {
  // Speed/duplex/link from "show interface brief", cumulative counters from
  // "show interface counters", live rates from "show interface counters rate".
  // CRC/oversize/undersize/collision counters are NOT available: the documented per-port counter
  // commands are rejected by this firmware ("% Invalid input"), so they are reported as such.
  ports: {
    commands: {
      brief: "show interface brief",
      counters: "show interface counters",
      rate: "show interface counters rate",
    },
    build: (o) => {
      const counters = merge(parseInterfaceCounters(o.counters ?? ""));
      const rate = merge(parseInterfaceRate(o.rate ?? ""));
      return {
        ports: parseInterfaceBrief(o.brief ?? "").map((b) => ({
          ...b,
          counters: counters.get(b.port) ?? null,
          rate: rate.get(b.port) ?? null,
        })),
        unavailable: ["crcErrors", "oversizePackets", "undersizePackets", "collisions", "lateCollisions"],
        // The other two tables of the same "show interface brief" output (no extra command).
        portChannels: parsePortChannelBrief(o.brief ?? ""),
        vlanInterfaces: parseVlanInterfaces(o.brief ?? ""),
      };
    },
  },
  // Aggregation membership/type and per-port VLAN membership for the Overview port panel. Kept
  // separate from "ports" so that Port Statistics does not run these commands. A part is null when
  // its command failed.
  portconfig: {
    commands: { channels: "show port-channel", vlans: "show vlan all" },
    build: (o) => ({
      portChannel: o.channels === undefined ? null : parseShowPortChannel(o.channels),
      vlan: o.vlans === undefined ? null : parseShowVlanAll(o.vlans),
    }),
  },
  // Current switch temperature and its configured warning / shutdown levels (read-only).
  temperature: {
    commands: { temperature: "show temperature" },
    build: (o) => parseTemperature(o.temperature ?? ""),
  },
  poe: {
    commands: { supply: "show poe powersupply", interfaces: "show poe interfaces" },
    build: (o) => ({ supply: parsePoeSupply(o.supply ?? ""), ports: parsePoeInterfaces(o.interfaces ?? "") }),
  },
  lldp: {
    commands: { neighbors: "show lldp neighbors" },
    build: (o) => {
      const text = o.neighbors ?? "";
      const neighbors = parseLldpNeighbors(text);
      // Non-blank output that yields no rows is not proof of "no neighbours" — flag it.
      return { neighbors, unrecognizedOutput: neighbors.length === 0 && text.trim() !== "" ? text.trim() : null };
    },
  },
  loopdetect: {
    commands: { global: "show loop-detect" },
    build: (o) => ({ global: parseLoopDetect(o.global ?? "") }),
  },
  // STP only. ERPS needs a ring id ("show erps ring <id>") and no documented command lists
  // configured rings, so ERPS cannot be enumerated.
  loopprotection: {
    commands: { stp: "show spanning-tree" },
    build: (o) => parseSpanningTree(o.stp ?? ""),
  },
  arp: {
    commands: { arp: "show arp", ipv6: "show ipv6 neighbors" },
    build: (o) => ({
      arp: parseArp(o.arp ?? ""),
      // IPv6 neighbour rows have not been seen with real data: show raw lines, do not guess columns.
      ipv6Lines: bodyLines(o.ipv6 ?? "", ["IPv6 Address"]),
    }),
  },
  security: {
    commands: {
      portSecurity: "show port-security brief",
      dot1x: "show dot1x all",
      ipsg: "show ip source binding",
    },
    build: (o) => ({
      portSecurity: parsePortSecurityBrief(o.portSecurity ?? ""),
      dot1x: parseDot1x(o.dot1x ?? ""),
      // IP source guard rows have not been seen with real data: raw lines only.
      ipsgLines: bodyLines(o.ipsg ?? "", ["interface  vlan", "interface vlan"]),
    }),
  },
  // Both IGMP commands print nothing when there are no groups/router ports; their non-empty
  // format is unverified, so output is returned raw. Empty output does NOT prove IGMP snooping
  // is disabled (neither command reports the feature state).
  igmp: {
    commands: { groups: "show igmp snooping groups", mrouter: "show igmp snooping mrouter vlan1" },
    build: (o) => ({
      groupLines: bodyLines(o.groups ?? "", []),
      mrouterLines: bodyLines(o.mrouter ?? "", ["VLAN    Interface", "VLAN Interface"]),
    }),
  },
  dhcpsnooping: {
    commands: { snooping: "show ip dhcp snooping" },
    build: (o) => ({
      global: parseDhcpSnooping(o.snooping ?? ""),
      // Per-interface trust table rows are unverified (header only was seen).
      interfaceLines: bodyLines((o.snooping ?? "").split(/^Interface\s+Trusted.*$/m)[1] ?? "", []),
    }),
  },
  ntp: {
    commands: { status: "show ntp status", clock: "show clock" },
    build: (o) => ({ peers: parseNtpStatus(o.status ?? ""), clock: parseClock(o.clock ?? "") }),
  },
  // "show users" returned only its header on the lab switch (no row format seen): raw lines only.
  users: {
    commands: { users: "show users" },
    build: (o) => ({ lines: bodyLines(o.users ?? "", ["Type "]) }),
  },
  dhcpserver: {
    commands: { status: "show ip dhcp-server status", leases: "show ip dhcp-server leases" },
    build: (o) => ({ status: parseDhcpServerStatus(o.status ?? ""), leases: parseDhcpServerLeases(o.leases ?? "") }),
  },
};

// Own keys only: "in" would also accept inherited names such as "toString" or "__proto__".
export const isMonitorSection = (s: string): s is MonitorSectionKey => Object.hasOwn(MONITOR_SECTIONS, s);
