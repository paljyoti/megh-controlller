// Parsers for the READ-ONLY "show" commands used by the Monitor feature.
//
// Every parser here is written against raw output captured from a real TR-MS2910-P over MQTT
// (see tests/fixtures/monitor/*.txt). Where a table's header was seen but no data rows were
// (the lab switch had that feature unconfigured), the row format is UNVERIFIED, so those
// parsers return the raw lines instead of guessing columns.

const lines = (text: string): string[] => text.replace(/\r/g, "").split("\n");
const nul = (v: string | undefined): string | null => (v === undefined || v === "--" || v === "-" || v === "" ? null : v);

// "GiE0/7" -> "gigabitEthernet0/7", "TeE0/9" -> "tenGigabitEthernet0/9" (the long names the
// controller already uses for ports in telemetry and the Port table). Other names unchanged.
export const longPortName = (short: string): string =>
  short.replace(/^GiE/, "gigabitEthernet").replace(/^TeE/, "tenGigabitEthernet");

const isPhysical = (name: string): boolean => /^(GiE|TeE)\d+\/\d+$/.test(name);

// ── show interface brief ─────────────────────────────────────────────────────────────────
export interface InterfaceBriefRow {
  port: string; // as printed by the switch, e.g. "GiE0/7"
  name: string; // long name, e.g. "gigabitEthernet0/7"
  mediaType: string | null; // Copper | Fiber
  status: string | null; // up | down
  reason: string | null; // e.g. "PD" (protocol down), "none"
  speed: string | null; // e.g. "100M"
  duplex: string | null; // e.g. "FULL"
  flowControl: string | null;
  autoneg: string | null;
  portChannel: string | null;
}

export const parseInterfaceBrief = (text: string): InterfaceBriefRow[] => {
  const rows: InterfaceBriefRow[] = [];
  for (const line of lines(text)) {
    const c = line.trim().split(/\s+/);
    const port = c[0] ?? "";
    if (!isPhysical(port) || c.length < 9) continue;
    rows.push({
      port,
      name: longPortName(port),
      mediaType: nul(c[1]),
      status: nul(c[2]),
      reason: nul(c[3]),
      speed: nul(c[4]),
      duplex: nul(c[5]),
      flowControl: nul(c[6]),
      autoneg: nul(c[7]),
      portChannel: nul(c[8]),
    });
  }
  return rows;
};

// ── show interface counters ──────────────────────────────────────────────────────────────
// Counters are kept as strings: they are 64-bit and must not be rounded through a JS number.
export interface InterfaceCountersRow {
  port: string;
  octetsRx: string;
  packetsRx: string;
  octetsTx: string;
  packetsTx: string;
  packetsErr: string;
}

export const parseInterfaceCounters = (text: string): InterfaceCountersRow[] => {
  const rows: InterfaceCountersRow[] = [];
  for (const line of lines(text)) {
    const c = line.trim().split(/\s+/);
    const port = c[0] ?? "";
    if (!isPhysical(port) || c.length < 6 || !c.slice(1, 6).every((v) => /^\d+$/.test(v))) continue;
    rows.push({
      port,
      octetsRx: c[1] ?? "",
      packetsRx: c[2] ?? "",
      octetsTx: c[3] ?? "",
      packetsTx: c[4] ?? "",
      packetsErr: c[5] ?? "",
    });
  }
  return rows;
};

// ── show interface counters rate ─────────────────────────────────────────────────────────
export interface InterfaceRateRow {
  port: string;
  inBitsPerSec: string;
  inPacketsPerSec: string;
  outBitsPerSec: string;
  outPacketsPerSec: string;
}

export const parseInterfaceRate = (text: string): InterfaceRateRow[] => {
  const rows: InterfaceRateRow[] = [];
  for (const line of lines(text)) {
    const c = line.trim().split(/\s+/);
    const port = c[0] ?? "";
    if (!isPhysical(port) || c.length < 5 || !c.slice(1, 5).every((v) => /^\d+$/.test(v))) continue;
    rows.push({
      port,
      inBitsPerSec: c[1] ?? "",
      inPacketsPerSec: c[2] ?? "",
      outBitsPerSec: c[3] ?? "",
      outPacketsPerSec: c[4] ?? "",
    });
  }
  return rows;
};

// ── show poe powersupply / show poe interfaces ───────────────────────────────────────────
const keyValues = (text: string): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const line of lines(text)) {
    const i = line.indexOf(":");
    if (i <= 0) continue;
    const key = line.slice(0, i).trim();
    if (key) out[key] = line.slice(i + 1).trim();
  }
  return out;
};

export interface PoeSupply {
  powerSupply: string | null;
  powerReserved: string | null;
  powerAvailable: string | null;
  powerConsume: string | null;
  powerManagement: string | null;
  temperature: string | null;
  poweredPorts: string | null;
  powerAlarm: string | null;
}

export const parsePoeSupply = (text: string): PoeSupply => {
  const kv = keyValues(text);
  return {
    powerSupply: nul(kv["Power supply"]),
    powerReserved: nul(kv["Power reserved"]),
    powerAvailable: nul(kv["Power available"]),
    powerConsume: nul(kv["Power consume"]),
    powerManagement: nul(kv["Power management"]),
    temperature: nul(kv["Temperature"]),
    poweredPorts: nul(kv["Powered ports"]),
    powerAlarm: nul(kv["Power alarm"]),
  };
};

export interface PoeInterfaceRow {
  port: string;
  name: string;
  type: string | null;
  enabled: boolean | null;
  status: string | null; // ON | OFF
  reason: string | null;
  poeClass: string | null;
  icutMa: string | null;
  powerW: string | null;
}

export const parsePoeInterfaces = (text: string): PoeInterfaceRow[] => {
  const rows: PoeInterfaceRow[] = [];
  for (const line of lines(text)) {
    const c = line.trim().split(/\s+/);
    const port = c[0] ?? "";
    if (!isPhysical(port) || c.length < 8) continue;
    const en = (c[2] ?? "").toUpperCase();
    rows.push({
      port,
      name: longPortName(port),
      type: nul(c[1]),
      enabled: en === "YES" ? true : en === "NO" ? false : null,
      status: nul(c[3]),
      reason: nul(c[4]),
      poeClass: nul(c[5]),
      icutMa: nul(c[6]),
      powerW: nul(c[7]),
    });
  }
  return rows;
};

// ── show loop-detect ─────────────────────────────────────────────────────────────────────
export interface LoopDetectGlobal {
  state: string | null;
  interval: string | null;
  trap: string | null;
}

export const parseLoopDetect = (text: string): LoopDetectGlobal => {
  const kv = keyValues(text);
  return {
    state: nul(kv["Loop-detect State"]),
    interval: nul(kv["Loop-detect Interval"]),
    trap: nul(kv["Loop-detect Trap"]),
  };
};

// ── show spanning-tree ───────────────────────────────────────────────────────────────────
export interface StpGlobal {
  enabled: boolean | null;
  bridgeState: string | null;
  rootPathCost: string | null;
  rootPort: string | null;
  bridgePriority: string | null;
  forwardDelay: string | null;
  helloTime: string | null;
  maxAge: string | null;
  txHoldCount: string | null;
  rootId: string | null;
  bridgeId: string | null;
  topologyChanges: string | null;
}

export interface StpPortRow {
  name: string;
  role: string | null;
  state: string | null;
  portId: string | null;
  priority: string | null;
  pathCost: string | null;
  forwardTransitions: string | null;
}

export const parseSpanningTree = (text: string): { global: StpGlobal; ports: StpPortRow[] } => {
  const global: StpGlobal = {
    enabled: null, bridgeState: null, rootPathCost: null, rootPort: null, bridgePriority: null,
    forwardDelay: null, helloTime: null, maxAge: null, txHoldCount: null, rootId: null, bridgeId: null,
    topologyChanges: null,
  };
  const ports = new Map<string, StpPortRow>();
  const port = (name: string): StpPortRow => {
    let p = ports.get(name);
    if (!p) {
      p = { name, role: null, state: null, portId: null, priority: null, pathCost: null, forwardTransitions: null };
      ports.set(name, p);
    }
    return p;
  };

  for (const raw of lines(text)) {
    const line = raw.replace(/^%\s*/, "").trim();
    let m: RegExpMatchArray | null;
    if ((m = line.match(/^Default: Bridge (\S+) - Spanning Tree (Enabled|Disabled)/i))) {
      global.bridgeState = m[1] ?? null;
      global.enabled = /enabled/i.test(m[2] ?? "");
    } else if ((m = line.match(/^Default: Root Path Cost (\d+) - Root Port (\d+) - +Bridge Priority (\d+)/))) {
      global.rootPathCost = m[1] ?? null; global.rootPort = m[2] ?? null; global.bridgePriority = m[3] ?? null;
    } else if ((m = line.match(/^Default: Forward Delay (\d+) - Hello Time (\d+) - Max Age (\d+) - Transmit Hold Count (\d+)/))) {
      global.forwardDelay = m[1] ?? null; global.helloTime = m[2] ?? null; global.maxAge = m[3] ?? null; global.txHoldCount = m[4] ?? null;
    } else if ((m = line.match(/^Default: Root Id (\S+)/))) {
      global.rootId = m[1] ?? null;
    } else if ((m = line.match(/^Default: Bridge Id (\S+)/))) {
      global.bridgeId = m[1] ?? null;
    } else if ((m = line.match(/^Default: (\d+) topology change/))) {
      global.topologyChanges = m[1] ?? null;
    } else if ((m = line.match(/^(\w+Ethernet\d+\/\d+): Port Number \d+ - Ifindex \d+ - Port Id (\S+) - Role (\S+) - State (\S+)/i))) {
      const p = port(m[1] ?? "");
      p.portId = m[2] ?? null; p.role = m[3] ?? null; p.state = m[4] ?? null;
    } else if ((m = line.match(/^(\w+Ethernet\d+\/\d+): Configured Path Cost (\d+)/i))) {
      port(m[1] ?? "").pathCost = m[2] ?? null;
    } else if ((m = line.match(/^(\w+Ethernet\d+\/\d+): Designated Port Id \S+ - Priority (\d+)/i))) {
      port(m[1] ?? "").priority = m[2] ?? null;
    } else if ((m = line.match(/^(\w+Ethernet\d+\/\d+): forward-transitions (\d+)/i))) {
      port(m[1] ?? "").forwardTransitions = m[2] ?? null;
    }
  }
  return { global, ports: [...ports.values()] };
};

// ── show arp ─────────────────────────────────────────────────────────────────────────────
export interface ArpRow {
  ip: string;
  mac: string;
  interface: string;
  type: string;
}

export const parseArp = (text: string): ArpRow[] => {
  const rows: ArpRow[] = [];
  for (const line of lines(text)) {
    const m = line.trim().match(/^(\d+\.\d+\.\d+\.\d+)\s+([0-9a-fA-F]{4}\.[0-9a-fA-F]{4}\.[0-9a-fA-F]{4})\s+(\S+)\s+(\S+)/);
    if (m) rows.push({ ip: m[1] ?? "", mac: m[2] ?? "", interface: m[3] ?? "", type: m[4] ?? "" });
  }
  return rows;
};

// Lines of a table's body (everything that is not blank, a header, or a ruler), for tables whose
// row format has not been seen with real data yet.
export const bodyLines = (text: string, headerStarts: string[]): string[] =>
  lines(text)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim() !== "" && !/^[-=\s]+$/.test(l) && !headerStarts.some((h) => l.trim().startsWith(h)));

// ── show port-security brief ─────────────────────────────────────────────────────────────
export interface PortSecurityRow {
  port: string;
  name: string;
  maxMac: string;
  macCount: string;
  violationCount: string;
  violationAction: string;
}

export const parsePortSecurityBrief = (text: string): PortSecurityRow[] => {
  const rows: PortSecurityRow[] = [];
  for (const line of lines(text)) {
    const c = line.trim().split(/\s+/);
    const port = c[0] ?? "";
    if (!/^(GiE|TeE|po)\d+(\/\d+)?$/.test(port) || c.length < 5) continue;
    rows.push({
      port,
      name: longPortName(port),
      maxMac: c[1] ?? "",
      macCount: c[2] ?? "",
      violationCount: c[3] ?? "",
      violationAction: c[4] ?? "",
    });
  }
  return rows;
};

// ── show dot1x all ───────────────────────────────────────────────────────────────────────
export interface Dot1xSummary {
  dot1xEnabled: boolean | null;
  macAuthEnabled: boolean | null;
  currentUsers: string | null;
  maxUsers: string | null;
  acceptUsers: string | null;
  rejectUsers: string | null;
  radiusClient: string | null;
}

export const parseDot1x = (text: string): Dot1xSummary => {
  const flag = (re: RegExp): boolean | null => {
    const m = text.match(re);
    return m ? /enabled/i.test(m[1] ?? "") : null;
  };
  const num = (re: RegExp): string | null => text.match(re)?.[1] ?? null;
  return {
    dot1xEnabled: flag(/802\.1X Port-Based Authentication\s+(Enabled|Disabled)/i),
    macAuthEnabled: flag(/MAC Authentication\s+(Enabled|Disabled)/i),
    currentUsers: num(/Current user\(s\):\s*(\d+)/),
    maxUsers: num(/Max user\(s\)\s*:\s*(\d+)/),
    acceptUsers: num(/Accept user\(s\)\s*:\s*(\d+)/),
    rejectUsers: num(/Reject user\(s\):\s*(\d+)/),
    radiusClient: text.match(/RADIUS client address:\s*(.+)/)?.[1]?.trim() ?? null,
  };
};

// ── show ip dhcp snooping ────────────────────────────────────────────────────────────────
export interface DhcpSnoopingGlobal {
  enabled: boolean | null;
  vlanDisabledList: string | null;
  verifyMac: boolean | null;
  verifyGiaddr: boolean | null;
  option82: string | null;
  databaseWriteDelay: string | null;
}

export const parseDhcpSnooping = (text: string): DhcpSnoopingGlobal => {
  const kv = keyValues(text);
  const en = (v: string | undefined): boolean | null => (v === undefined ? null : /^enabled$/i.test(v) ? true : /^disabled$/i.test(v) ? false : null);
  return {
    enabled: en(kv["Ip dhcp snooping"]),
    vlanDisabledList: nul(kv["No ip dhcp snooping vlan"]),
    verifyMac: en(kv["Verify mac-address"]),
    verifyGiaddr: en(kv["Verify giaddr"]),
    option82: nul(kv["Information option-82"]),
    databaseWriteDelay: nul(kv["database write-delay"]),
  };
};

// ── show ip dhcp-server status / leases ──────────────────────────────────────────────────
export const parseDhcpServerStatus = (text: string): { stateLine: string | null; output: string } => ({
  stateLine: lines(text).find((l) => /^DHCP Server:/i.test(l.trim()))?.trim() ?? null,
  output: text.trim(),
});

export const parseDhcpServerLeases = (text: string): { totalDynamicLeases: string | null; rows: string[] } => ({
  totalDynamicLeases: text.match(/Total dynamic leases:\s*(\d+)/i)?.[1] ?? null,
  rows: bodyLines(text, ["Name ", "Total dynamic leases"]),
});

// ── show ntp status / show clock ─────────────────────────────────────────────────────────
export interface NtpPeerRow {
  tally: string | null; // "*" = selected sync source, "+" = candidate, "" = none
  remote: string;
  refId: string;
  stratum: string;
  type: string;
  whenSec: string;
  pollSec: string;
  reach: string;
  delayMs: string;
  offsetMs: string;
  jitterMs: string;
}

export const parseNtpStatus = (text: string): NtpPeerRow[] => {
  const rows: NtpPeerRow[] = [];
  for (const line of lines(text)) {
    const m = line.match(/^([*+#ox.\-]?)(\S+)\s+(\S+)\s+(\d+)\s+(\S)\s+(\S+)\s+(\d+)\s+(\d+)\s+([\d.]+)\s+([+-]?[\d.]+)\s+([\d.]+)\s*$/);
    if (m)
      rows.push({
        tally: nul(m[1]), remote: m[2] ?? "", refId: m[3] ?? "", stratum: m[4] ?? "", type: m[5] ?? "",
        whenSec: m[6] ?? "", pollSec: m[7] ?? "", reach: m[8] ?? "", delayMs: m[9] ?? "", offsetMs: m[10] ?? "", jitterMs: m[11] ?? "",
      });
  }
  return rows;
};

export const parseClock = (text: string): string | null => text.trim() || null;
