import apiClient from "./api";

// Read-only Monitor API (backend: GET /device/:id/monitor/:section). Separate module so the
// existing `api` object in api.ts stays untouched. All data is parsed LIVE device output.

export type MonitorSectionKey =
  | "ports" | "poe" | "lldp" | "loopdetect" | "loopprotection" | "arp"
  | "security" | "igmp" | "dhcpsnooping" | "ntp" | "users" | "dhcpserver";

export interface MonitorError {
  command: string;
  message: string;
}

export interface MonitorUnsupported {
  supported: false;
  section: string;
  model: string;
  reason: string;
}

export interface MonitorOk<T> {
  supported: true;
  section: string;
  model: string;
  collectedAt: string;
  data: T;
  errors: MonitorError[];
}

export type MonitorResult<T> = MonitorOk<T> | MonitorUnsupported;

// ── Section payloads (mirror backend/src/services/monitor/monitorParsers.ts) ──────────────
export interface PortCounters {
  port: string;
  octetsRx: string;
  packetsRx: string;
  octetsTx: string;
  packetsTx: string;
  packetsErr: string;
}
export interface PortRate {
  port: string;
  inBitsPerSec: string;
  inPacketsPerSec: string;
  outBitsPerSec: string;
  outPacketsPerSec: string;
}
export interface PortRow {
  port: string;
  name: string;
  mediaType: string | null;
  status: string | null;
  reason: string | null;
  speed: string | null;
  duplex: string | null;
  flowControl: string | null;
  autoneg: string | null;
  portChannel: string | null;
  counters: PortCounters | null;
  rate: PortRate | null;
}
export interface PortsData {
  ports: PortRow[];
  unavailable: string[];
}

export interface PoeData {
  supply: {
    powerSupply: string | null;
    powerReserved: string | null;
    powerAvailable: string | null;
    powerConsume: string | null;
    powerManagement: string | null;
    temperature: string | null;
    poweredPorts: string | null;
    powerAlarm: string | null;
  };
  ports: {
    port: string;
    name: string;
    type: string | null;
    enabled: boolean | null;
    status: string | null;
    reason: string | null;
    poeClass: string | null;
    icutMa: string | null;
    powerW: string | null;
  }[];
}

export interface LldpData {
  neighbors: {
    localPort: string;
    remoteChassisId: string | null;
    remoteSystemName: string | null;
    remotePort: string | null;
    remoteMgmtIp: string | null;
    remoteDescription: string | null;
    ttlSeconds: number | null;
  }[];
  unrecognizedOutput: string | null;
}

export interface LoopDetectData {
  global: { state: string | null; interval: string | null; trap: string | null };
}

export interface StpData {
  global: {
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
  };
  ports: {
    name: string;
    role: string | null;
    state: string | null;
    portId: string | null;
    priority: string | null;
    pathCost: string | null;
    forwardTransitions: string | null;
  }[];
}

export interface ArpData {
  arp: { ip: string; mac: string; interface: string; type: string }[];
  ipv6Lines: string[];
}

export interface SecurityData {
  portSecurity: {
    port: string;
    name: string;
    maxMac: string;
    macCount: string;
    violationCount: string;
    violationAction: string;
  }[];
  dot1x: {
    dot1xEnabled: boolean | null;
    macAuthEnabled: boolean | null;
    currentUsers: string | null;
    maxUsers: string | null;
    acceptUsers: string | null;
    rejectUsers: string | null;
    radiusClient: string | null;
  };
  ipsgLines: string[];
}

export interface IgmpData {
  groupLines: string[];
  mrouterLines: string[];
}

export interface DhcpSnoopingData {
  global: {
    enabled: boolean | null;
    vlanDisabledList: string | null;
    verifyMac: boolean | null;
    verifyGiaddr: boolean | null;
    option82: string | null;
    databaseWriteDelay: string | null;
  };
  interfaceLines: string[];
}

export interface NtpData {
  peers: {
    tally: string | null;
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
  }[];
  clock: string | null;
}

export interface UsersData {
  lines: string[];
}

export interface DhcpServerData {
  status: { stateLine: string | null; output: string };
  leases: { totalDynamicLeases: string | null; rows: string[] };
}

export interface MonitorDataMap {
  ports: PortsData;
  poe: PoeData;
  lldp: LldpData;
  loopdetect: LoopDetectData;
  loopprotection: StpData;
  arp: ArpData;
  security: SecurityData;
  igmp: IgmpData;
  dhcpsnooping: DhcpSnoopingData;
  ntp: NtpData;
  users: UsersData;
  dhcpserver: DhcpServerData;
}

export const monitorApi = {
  get: <K extends MonitorSectionKey>(deviceId: string, section: K) =>
    apiClient.get<{ data: MonitorResult<MonitorDataMap[K]> }>(`/device/${deviceId}/monitor/${section}`),
};
