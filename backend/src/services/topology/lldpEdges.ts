/*
  Switch-to-switch edges from stored LLDP neighbours (Neighbor rows). Split out of
  topologyGraph.ts so it is testable without a database (tests/lldpEdges.test.ts).

  - LLDP is the ONLY source here; nothing is inferred from MAC tables or system names. A
    neighbour only becomes an edge when the poller already matched it to a managed Device
    (remoteDeviceId, via chassis MAC / management IP) that is in the requested scope.
  - Several neighbours may share one local port, so the edge id includes neighborKey.
  - A physical link is identified by BOTH endpoints (device + port). When both switches report
    each other, the two reports are the same link only if the ports mirror each other
    (A:Gi0/1 -> B:Gi0/8 and B:Gi0/8 -> A:Gi0/1) and only then is one edge drawn. Several genuine
    links between the same two switches (different port pairs, e.g. a LAG's members) stay
    separate edges.
  - If a report has no remote port, there is nothing to match its reverse against, so it is kept
    as its own directional edge instead of being collapsed by device pair (hiding a real link is
    worse than a possible duplicate).
  - Known limitation: remote ports are free text from the neighbour ("Port Description"), local
    ports are the switch's own interface names. If the two sides spell the same port differently
    (e.g. "Gi0/8" vs "gigabitEthernet0/8") the reverse report is not recognised and the link is
    drawn twice. Only case and surrounding whitespace are normalised; no abbreviation guessing.
  - Neighbours not matched to a managed Device (no remoteDeviceId) produce no edge and do not
    claim the port, exactly as before, so end-host nodes behind that port still render.
 */

export interface LldpNeighborRef {
  localPort: string;
  neighborKey: string;
  remotePort: string | null;
  remoteDeviceId: string | null;
}

export interface LldpPortStat {
  status: "up" | "down" | "unknown";
  rxBps: number | null;
  txBps: number | null;
}

export interface LldpEdge {
  id: string;
  source: string;
  target: string;
  sourcePort: string;
  targetPort: string | null;
  status: "up" | "down" | "unknown";
  rxBps: number | null;
  txBps: number | null;
  via: "lldp";
}

export const lldpEdgeId = (deviceId: string, localPort: string, neighborKey: string) =>
  `lldp:${deviceId}:${localPort}:${neighborKey}`;

export const portToken = (port: string | null | undefined): string | null => {
  const t = port?.trim().toLowerCase();
  return t ? t : null;
};

// Canonical, collision-safe id of a physical link: the two (device, port) endpoints, sorted, then
// JSON-encoded so no separator character in a port name can make two different links look equal.
// A->B and B->A produce the same key.
const linkKey = (deviceA: string, portA: string, deviceB: string, portB: string): string =>
  JSON.stringify([JSON.stringify([deviceA, portA]), JSON.stringify([deviceB, portB])].sort());

// Mutates linkedPairs (a set of canonical link keys) so the caller can share it across devices
// for reverse-direction dedupe.
export const collectLldpEdges = (
  deviceId: string,
  neighbors: LldpNeighborRef[],
  nodeIds: ReadonlySet<string>,
  linkedPairs: Set<string>,
  statFor: (port: string) => LldpPortStat,
): { edges: LldpEdge[]; lldpPorts: Set<string> } => {
  const edges: LldpEdge[] = [];
  const lldpPorts = new Set<string>();
  for (const n of neighbors) {
    if (!n.remoteDeviceId || n.remoteDeviceId === deviceId || !nodeIds.has(n.remoteDeviceId)) continue;
    lldpPorts.add(n.localPort);
    // Reverse-report dedupe needs both endpoint ports; without a remote port keep the report.
    const localToken = portToken(n.localPort);
    const remoteToken = portToken(n.remotePort);
    if (localToken && remoteToken) {
      const key = linkKey(deviceId, localToken, n.remoteDeviceId, remoteToken);
      if (linkedPairs.has(key)) continue;
      linkedPairs.add(key);
    }
    const s = statFor(n.localPort);
    edges.push({
      id: lldpEdgeId(deviceId, n.localPort, n.neighborKey),
      source: deviceId,
      target: n.remoteDeviceId,
      sourcePort: n.localPort,
      targetPort: n.remotePort,
      status: s.status,
      rxBps: s.rxBps,
      txBps: s.txBps,
      via: "lldp",
    });
  }
  return { edges, lldpPorts };
};
