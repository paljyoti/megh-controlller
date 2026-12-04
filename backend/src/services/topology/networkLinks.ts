import { lldpEdgeId, portToken } from "./lldpEdges.js";
import { isLldpStale } from "./topologyTiming.js";

// Switch-to-switch links for the organization / location network view, built ONLY from stored
// LLDP neighbours (Neighbor rows). Pure logic: no database, no MQTT.
//
//  - A MAC address never creates or confirms a link. Nothing in this file reads MAC data.
//  - A link is not reported as "healthy" or "active". Each link carries its evidence separately:
//    when LLDP last saw it, the advertised TTL, whether that is stale, and (per observing switch)
//    the status of THAT switch's local port from its own latest telemetry. Nothing about a remote
//    port is inferred from a local one.
//  - A neighbour the viewer may not see: its database record, organization and id are never read
//    here. A SUPERADMIN sees what the reporting switch received over LLDP (chassis id, system
//    name, management IP); an ADMIN / USER gets an opaque "External device" with none of those.

export interface LinkDevice {
  id: string;
  name: string;
  status: string;
  organizationId: string;
}

export interface LinkNeighbor {
  deviceId: string;
  localPort: string;
  neighborKey: string;
  remoteChassisId: string | null;
  remoteSystemName: string | null;
  remotePort: string | null;
  remoteMgmtIp: string | null;
  remoteDeviceId: string | null;
  ttlSeconds: number | null;
  firstSeen: Date;
  lastSeen: Date;
}

export interface PortStatusInfo {
  status: "up" | "down" | "unknown";
  telemetryAt: Date | null;
  rxBps: number | null;
  txBps: number | null;
}

export type ObservedBy = "both" | "one-way" | "unverified";
export type PortMatch = "mirrored" | "unverified" | "single-direction";
export type StubKind = "external" | "unknown";

export interface LinkObservation {
  deviceId: string;
  localPort: string;
  remotePort: string | null; // as the neighbour advertised it
  lastSeen: string;
  ttlSeconds: number | null;
  stale: boolean;
}

export interface LinkLocalPort {
  deviceId: string;
  port: string;
  status: "up" | "down" | "unknown";
  telemetryAt: string | null;
  rxBps: number | null;
  txBps: number | null;
}

export interface NetworkEdge {
  id: string;
  source: string;
  target: string;
  sourcePort: string;
  targetPort: string | null;
  targetKind: "switch" | StubKind;
  observedBy: ObservedBy;
  portMatch: PortMatch;
  lastSeen: string;
  ttlSeconds: number | null;
  stale: boolean;
  lastKnown: boolean; // an end of this link is a registered switch that is not online
  crossOrganization: boolean;
  observations: LinkObservation[];
  localPorts: LinkLocalPort[];
}

export interface StubNode {
  id: string;
  kind: StubKind;
  label: string;
  chassisId: string | null;
  systemName: string | null;
  mgmtIp: string | null;
  anchorDeviceId: string; // the viewer's own switch that reported it
  seenBy: string[];
  lastSeen: string;
}

export interface LinkInput {
  viewerIsSuperAdmin: boolean;
  devicesById: ReadonlyMap<string, LinkDevice>; // every device the viewer may see
  selectionIds: ReadonlySet<string>; // the devices of the selected organization / location
  neighbors: readonly LinkNeighbor[];
  portInfo: (deviceId: string, port: string) => PortStatusInfo | null;
  now: Date;
  pollIntervalMs: number;
}

export interface LinkResult {
  edges: NetworkEdge[];
  stubs: StubNode[];
  switchIds: Set<string>; // registered switches referenced by an edge
}

const strongIdentity = (neighborKey: string): string | null => {
  if (!neighborKey.startsWith("mac:") && !neighborKey.startsWith("ip:")) return null;
  const i = neighborKey.indexOf("|rp:"); // one chassis seen twice on a port: same neighbour
  return i === -1 ? neighborKey : neighborKey.slice(0, i);
};

// Identity of a neighbour that is not a switch the viewer can see. A chassis MAC / management IP
// identifies it across switches; a weaker key is only meaningful on the switch that reported it.
export const stubIdentity = (n: Pick<LinkNeighbor, "deviceId" | "neighborKey">): string =>
  strongIdentity(n.neighborKey) ?? `${n.deviceId}|${n.neighborKey}`;

// Registered AND visible to the viewer, and not the reporting switch itself.
export const visibleRemoteId = (n: LinkNeighbor, devicesById: ReadonlyMap<string, unknown>): string | null =>
  n.remoteDeviceId && n.remoteDeviceId !== n.deviceId && devicesById.has(n.remoteDeviceId) ? n.remoteDeviceId : null;

const mirrors = (a: LinkNeighbor, b: LinkNeighbor): boolean => {
  const aLocal = portToken(a.localPort);
  const aRemote = portToken(a.remotePort);
  const bLocal = portToken(b.localPort);
  const bRemote = portToken(b.remotePort);
  return !!aLocal && !!aRemote && !!bLocal && !!bRemote && aLocal === bRemote && aRemote === bLocal;
};

const freshestFirst = (a: LinkNeighbor, b: LinkNeighbor) =>
  b.lastSeen.getTime() - a.lastSeen.getTime() || a.deviceId.localeCompare(b.deviceId) || a.localPort.localeCompare(b.localPort);

interface RawLink {
  rows: LinkNeighbor[]; // freshest first
  observedBy: ObservedBy;
  portMatch: PortMatch;
}

export const buildNetworkLinks = (input: LinkInput): LinkResult => {
  const { devicesById, selectionIds, now, pollIntervalMs } = input;
  const edges: NetworkEdge[] = [];
  const switchIds = new Set<string>();
  const stubRows = new Map<string, LinkNeighbor[]>();
  const pairs = new Map<string, { a: string; b: string; ab: LinkNeighbor[]; ba: LinkNeighbor[] }>();

  for (const n of input.neighbors) {
    if (!devicesById.has(n.deviceId) || n.remoteDeviceId === n.deviceId) continue;
    const remote = visibleRemoteId(n, devicesById);
    if (remote) {
      if (!selectionIds.has(n.deviceId) && !selectionIds.has(remote)) continue;
      const [a, b] = n.deviceId < remote ? [n.deviceId, remote] : [remote, n.deviceId];
      const key = `${a}\u0000${b}`;
      const pair = pairs.get(key) ?? { a, b, ab: [], ba: [] };
      (n.deviceId === a ? pair.ab : pair.ba).push(n);
      pairs.set(key, pair);
    } else if (selectionIds.has(n.deviceId)) {
      const id = stubIdentity(n);
      stubRows.set(id, [...(stubRows.get(id) ?? []), n]);
    }
  }

  const deviceStatusIsOnline = (id: string) => devicesById.get(id)?.status === "online";

  // redactedId: set for a hidden external neighbour. The edge then gets this opaque id instead of
  // one built from the neighbour key (which carries its chassis MAC / management IP), and no
  // remote port is reported.
  const emit = (
    raw: RawLink,
    target: { kind: "switch"; id: string } | { kind: StubKind; id: string },
    redactedId?: string,
  ) => {
    const rows = [...raw.rows].sort(freshestFirst);
    const primary = rows[0]!;
    const secondary = rows.length > 1 ? rows[1]! : null;
    const source = primary.deviceId;
    const observations: LinkObservation[] = rows.map((r) => ({
      deviceId: r.deviceId,
      localPort: r.localPort,
      remotePort: redactedId ? null : r.remotePort,
      lastSeen: r.lastSeen.toISOString(),
      ttlSeconds: r.ttlSeconds,
      stale: isLldpStale(r.lastSeen, r.ttlSeconds, now, pollIntervalMs),
    }));
    const localPorts: LinkLocalPort[] = rows.map((r) => {
      const info = input.portInfo(r.deviceId, r.localPort);
      return {
        deviceId: r.deviceId,
        port: r.localPort,
        status: info?.status ?? "unknown",
        telemetryAt: info?.telemetryAt ? info.telemetryAt.toISOString() : null,
        rxBps: info?.rxBps ?? null,
        txBps: info?.txBps ?? null,
      };
    });
    const registeredEnds = target.kind === "switch" ? [source, target.id] : [source];
    const org = (id: string) => devicesById.get(id)?.organizationId;
    edges.push({
      id: redactedId ?? lldpEdgeId(primary.deviceId, primary.localPort, primary.neighborKey),
      source,
      target: target.id,
      sourcePort: primary.localPort,
      // Two observations: the other switch's own interface name. One: as the neighbour advertised it.
      targetPort: redactedId ? null : secondary ? secondary.localPort : primary.remotePort,
      targetKind: target.kind,
      observedBy: raw.observedBy,
      portMatch: raw.portMatch,
      lastSeen: observations[0]!.lastSeen,
      ttlSeconds: primary.ttlSeconds,
      stale: observations[0]!.stale,
      lastKnown: registeredEnds.some((id) => !deviceStatusIsOnline(id)),
      crossOrganization: target.kind === "switch" && org(source) !== org(target.id),
      observations,
      localPorts,
    });
    switchIds.add(source);
    if (target.kind === "switch") switchIds.add(target.id);
  };

  // Switch <-> switch links.
  for (const { a, b, ab, ba } of [...pairs.values()].sort((x, y) => `${x.a}${x.b}`.localeCompare(`${y.a}${y.b}`))) {
    const usedBa = new Set<LinkNeighbor>();
    const matched = new Set<LinkNeighbor>();
    const links: RawLink[] = [];
    for (const f of ab) {
      const r = ba.find((x) => !usedBa.has(x) && mirrors(f, x));
      if (!r) continue;
      usedBa.add(r);
      matched.add(f);
      links.push({ rows: [f, r], observedBy: "both", portMatch: "mirrored" });
    }
    const restAb = ab.filter((x) => !matched.has(x));
    const restBa = ba.filter((x) => !usedBa.has(x));
    if (links.length === 0 && ab.length === 1 && ba.length === 1) {
      // One report each way between exactly these two switches, but the port names cannot be
      // compared (they are spelled differently). Most likely one link; says so, not "confirmed".
      links.push({ rows: [ab[0]!, ba[0]!], observedBy: "unverified", portMatch: "unverified" });
    } else {
      for (const r of [...restAb, ...restBa]) links.push({ rows: [r], observedBy: "one-way", portMatch: "single-direction" });
    }
    for (const link of links) {
      const primary = [...link.rows].sort(freshestFirst)[0]!;
      emit(link, { kind: "switch", id: primary.deviceId === a ? b : a });
    }
  }

  // Neighbours that are not a switch the viewer can see.
  //  - SUPERADMIN ("unknown"): every organization device is visible, so these are unregistered
  //    devices; what the switch advertised over LLDP is shown.
  //  - ADMIN / USER ("external"): the neighbour may be another organization's switch or one not
  //    assigned to them, so its identity is hidden: no chassis id, system name, management IP or
  //    remote port, and ids that are not derived from them. Only the viewer's own side (switch,
  //    local port, when it was seen) is reported. Rows with the same chassis still form one node.
  const kind: StubKind = input.viewerIsSuperAdmin ? "unknown" : "external";
  const redact = !input.viewerIsSuperAdmin;
  const stubs: StubNode[] = [];
  const firstPort = (rows: LinkNeighbor[]) =>
    rows.map((r) => `${r.deviceId}\u0000${r.localPort}`).sort()[0]!;
  const ordered = redact
    ? // never ordered by the hidden identity, so the order cannot hint at it
      [...stubRows.values()].sort((x, y) => firstPort(x).localeCompare(firstPort(y)) || freshestFirst(x[0]!, y[0]!))
        .map((rows, i) => [`${i + 1}`, rows] as const)
    : [...stubRows.entries()].sort(([x], [y]) => x.localeCompare(y));
  for (const [identity, rows] of ordered) {
    const fresh = [...rows].sort(freshestFirst);
    if (redact) {
      const id = `ext:${identity}`;
      stubs.push({
        id,
        kind,
        label: "External device",
        chassisId: null,
        systemName: null,
        mgmtIp: null,
        anchorDeviceId: fresh[0]!.deviceId,
        seenBy: [...new Set(fresh.map((r) => r.deviceId))].sort(),
        lastSeen: fresh[0]!.lastSeen.toISOString(),
      });
      fresh.forEach((r, i) =>
        emit({ rows: [r], observedBy: "one-way", portMatch: "single-direction" }, { kind, id }, `lldp:${id}:${i + 1}`),
      );
      continue;
    }
    const pick = <K extends "remoteChassisId" | "remoteSystemName" | "remoteMgmtIp">(k: K) =>
      fresh.map((r) => r[k]).find((v) => !!v) ?? null;
    const chassisId = pick("remoteChassisId");
    const systemName = pick("remoteSystemName");
    const mgmtIp = pick("remoteMgmtIp");
    const id = `${kind === "unknown" ? "unk" : "ext"}:${identity}`;
    stubs.push({
      id,
      kind,
      label: systemName ?? chassisId ?? mgmtIp ?? (kind === "unknown" ? "Unknown device" : "External device"),
      chassisId,
      systemName,
      mgmtIp,
      anchorDeviceId: fresh[0]!.deviceId,
      seenBy: [...new Set(fresh.map((r) => r.deviceId))].sort(),
      lastSeen: fresh[0]!.lastSeen.toISOString(),
    });
    for (const r of fresh) emit({ rows: [r], observedBy: "one-way", portMatch: "single-direction" }, { kind, id });
  }

  edges.sort((x, y) => x.id.localeCompare(y.id));
  return { edges, stubs, switchIds };
};
