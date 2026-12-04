import apiClient from "./api";

// Separate module so the existing `api` object in api.ts stays untouched.

export type TopologyNodeType = "switch" | "cloud" | "host";
export type NodeStatus = "online" | "offline" | "rebooting" | "unknown";
export type LinkStatus = "up" | "down" | "unknown";

export type TopologyNode = {
  id: string;
  type: TopologyNodeType;
  label: string;
  status: NodeStatus;
  deviceId?: string;
  serialNumber?: string;
  model?: string;
  ipAddress?: string | null;
  softwareVersion?: string | null;
  macAddress?: string | null;
  activeAlarms?: number;
  portCount?: number;
  mac?: string;
  vlanId?: number;
  macCount?: number;
  sameVendor?: boolean;
  learnedAt?: string | null;
};

export type TopologyEdge = {
  id: string;
  source: string;
  target: string;
  sourcePort: string;
  targetPort?: string | null;
  status: LinkStatus;
  rxBps: number | null;
  txBps: number | null;
  via: "mac" | "lldp";
};

export interface TopologyGraph {
  nodes: TopologyNode[];
  edges: TopologyEdge[];
  generatedAt: string;
  macTableUpdatedAt: string | null;
}

export interface MacTableEntry {
  id: string;
  port: string;
  mac: string;
  vlanId: number;
  type: string;
  learnedAt: string | null;
  firstSeen: string;
  lastSeen: string;
}

export interface MacTableResponse {
  device: { id: string; name: string; serialNumber: string };
  total: number;
  ports: Record<string, number>;
  updatedAt: string | null;
  entries: MacTableEntry[];
}

// ── Organization / location views ────────────────────────────────────────────────────────
// GET /topology/overview and GET /topology/network (backend: services/topology/networkView.ts).
// Both read stored discovery data only; they never send a command to a switch.

export interface TopologyCounts {
  switches: number;
  online: number;
  offline: number;
  unknownStatus: number;
  unknownNeighbors: number;
  learnedMacEntries: number;
}

export interface TopologyTiming {
  lldpPollIntervalMs: number;
  lldpStaleFloorMs: number;
  macStaleAfterMs: number;
}

export interface OverviewLocation {
  id: string;
  key: string;
  kind: "pin" | "nopin" | "unset";
  pincode: string | null;
  label: string;
  labelNote: string | null;
  pinSources: ("saved" | "address-text")[];
  addresses: { sample: string[]; total: number };
  counts: TopologyCounts;
}

export interface OverviewOrganization {
  id: string;
  name: string;
  counts: TopologyCounts;
  locations: OverviewLocation[];
}

export interface TopologyOverview {
  generatedAt: string;
  viewer: { role: string };
  timing: TopologyTiming;
  totals: TopologyCounts & { organizations: number; locations: number };
  organizations: OverviewOrganization[];
}

export interface NetworkSwitchNode {
  kind: "switch";
  id: string;
  deviceId: string;
  name: string;
  serialNumber: string;
  model: string;
  status: string;
  ipAddress: string | null;
  macAddress: string | null;
  softwareVersion: string | null;
  organization: { id: string; name: string };
  groupId: string;
  locationKey: string;
  outsideSelection: boolean;
  lldp: "supported" | "not-supported";
  activeAlarms: number;
  endpoints: { entries: number; updatedAt: string | null; stale: boolean };
}

export interface NetworkStubNode {
  kind: "external" | "unknown";
  id: string;
  label: string;
  chassisId: string | null;
  systemName: string | null;
  mgmtIp: string | null;
  anchorDeviceId: string;
  seenBy: string[];
  lastSeen: string;
}

export interface NetworkEdge {
  id: string;
  source: string;
  target: string;
  sourcePort: string;
  targetPort: string | null;
  targetKind: "switch" | "external" | "unknown";
  observedBy: "both" | "one-way" | "unverified";
  portMatch: "mirrored" | "unverified" | "single-direction";
  lastSeen: string;
  ttlSeconds: number | null;
  stale: boolean;
  lastKnown: boolean;
  crossOrganization: boolean;
  observations: {
    deviceId: string;
    localPort: string;
    remotePort: string | null;
    lastSeen: string;
    ttlSeconds: number | null;
    stale: boolean;
  }[];
  localPorts: {
    deviceId: string;
    port: string;
    status: "up" | "down" | "unknown";
    telemetryAt: string | null;
    rxBps: number | null;
    txBps: number | null;
  }[];
}

export interface NetworkView {
  generatedAt: string;
  viewer: { role: string };
  scope: { organizationId: string | null; locationKey: string | null };
  timing: TopologyTiming;
  limits: { maxSwitches: number };
  selection: { switches: number };
  requiresLocationSelection: boolean;
  groups: (Omit<OverviewLocation, "counts" | "id"> & {
    id: string;
    organizationId: string;
    organizationName: string;
    selected: boolean;
  })[];
  nodes: (NetworkSwitchNode | NetworkStubNode)[];
  edges: NetworkEdge[];
  ports: {
    deviceId: string;
    port: string;
    endpointEntries: number;
    endpointsUpdatedAt: string | null;
    endpointsStale: boolean;
    lldpNeighbors: number | null;
  }[];
  counts: TopologyCounts;
}

export interface PortEndpoint {
  mac: string;
  vlanId: number | null;
  type: string | null;
  learnedAt: string | null;
  firstSeen: string;
  lastSeen: string;
  stale: boolean;
  classification: "registered-device" | "unknown-endpoint";
  classificationLabel: string;
  registeredDevice: { id: string; name: string } | null;
  ouiMatchesManagedSwitch: boolean;
  seenOnSwitches: number;
}

export interface PortEndpointsResponse {
  device: { id: string; name: string; serialNumber: string; status: string };
  port: { name: string; lldpNeighborCount: number; note: string };
  summary: { entries: number; distinctMacs: number; vlans: { vlanId: number; entries: number }[]; updatedAt: string | null; stale: boolean };
  data: PortEndpoint[];
  pagination: { page: number; limit: number; totalRecords: number; totalPages: number };
}

export const topologyApi = {
  getTopology: () => apiClient.get<{ data: TopologyGraph }>("/topology"),
  refresh: (deviceId?: string) =>
    apiClient.post<{ data: { results: { deviceId: string; name: string; ok: boolean; rows?: number; error?: string }[] } }>(
      "/topology/refresh",
      null,
      { params: deviceId ? { device: deviceId } : {} },
    ),
  getMacTable: (deviceId: string) =>
    apiClient.get<{ data: MacTableResponse }>(`/topology/device/${deviceId}/mac-table`),
  // Organization / location views (read stored data; nothing is sent to a switch).
  getOverview: () => apiClient.get<{ data: TopologyOverview }>("/topology/overview"),
  getNetwork: (params: { organizationId?: string; locationKey?: string } = {}) =>
    apiClient.get<{ data: NetworkView }>("/topology/network", { params }),
  // Learned MAC addresses of a switch (optionally one port), paged. Stored data only.
  getPortEndpoints: (deviceId: string, params: Record<string, string | number>) =>
    apiClient.get<{ data: PortEndpointsResponse }>(`/topology/device/${deviceId}/endpoints`, { params }),
};

// "1.2 MB/s", "340 KB/s"
export const formatRate = (bps: number | null): string => {
  if (bps === null) return "—";
  const units = ["B/s", "KB/s", "MB/s", "GB/s"];
  let v = bps;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v < 10 && i > 0 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
};

// "gigabitEthernet0/6" → "Gi0/6"
export const shortPort = (port: string): string =>
  port.replace(/^gigabitEthernet/i, "Gi").replace(/^tenGigabitEthernet/i, "Te");
