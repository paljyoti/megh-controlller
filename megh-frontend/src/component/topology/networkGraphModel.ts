import dagre from "dagre";
import type { NetworkEdge, NetworkStubNode, NetworkSwitchNode, NetworkView } from "../../services/topologyApi";
import { buildDeviceRows, filtersActive, rowMatchesFilters, type DeviceRow, type Filters } from "./hierarchyModel";

// Pure logic of the Physical network graph (no React, no network): the layout (dagre, one run per
// location), parallel-link lanes, how a link is classed (fresh / stale / last known), and which
// nodes a filter or search dims. Links come only from the LLDP edges of GET /topology/network.

export type GraphNode = NetworkSwitchNode | NetworkStubNode;

export const NODE_W = 168;
export const NODE_H = 120;
export const STUB_W = 156;
export const STUB_H = 108;
export const UNGROUPED_ID = "__ungrouped__";
export const UNGROUPED_ORG = "__other-org__";

// ── MAC-table endpoints (drawn under a switch; never a physical link) ──────────────────

export const EP_W = 96;
export const EP_H = 84;
export const EP_MAX_LEAVES = 5;

// One leaf per port on which MAC addresses were learned (the count), hanging under its switch.
// Ports that carry an LLDP link are left out: the MACs on them belong to the network behind that
// link, not to a device plugged into the port. A learned MAC does not prove a directly connected
// device, so a leaf is joined by a dashed "MAC table" line, not drawn as a link.
export interface EndpointNode {
  kind: "endpoint";
  id: string;
  switchNodeId: string;
  deviceId: string;
  deviceName: string;
  // null for the "+N ports" leaf that sums up the ports beyond the first few.
  port: string | null;
  entries: number;
  morePorts: number;
  updatedAt: string | null;
  stale: boolean;
}

export interface TreeLink {
  id: string;
  source: string;
  target: string;
}

export type LayoutNode = GraphNode | EndpointNode;

export const sizeOf = (n: LayoutNode) =>
  n.kind === "switch" ? { w: NODE_W, h: NODE_H } : n.kind === "endpoint" ? { w: EP_W, h: EP_H } : { w: STUB_W, h: STUB_H };

export const buildEndpoints = (view: NetworkView): { nodes: EndpointNode[]; links: TreeLink[] } => {
  const linked = new Set<string>();
  for (const e of view.edges) {
    for (const o of e.observations) linked.add(`${o.deviceId}|${o.localPort}`);
    for (const p of e.localPorts) linked.add(`${p.deviceId}|${p.port}`);
  }
  const nodes: EndpointNode[] = [];
  const links: TreeLink[] = [];
  for (const sw of view.nodes) {
    if (sw.kind !== "switch") continue;
    const ports = view.ports
      .filter((p) => p.deviceId === sw.deviceId && p.endpointEntries > 0 && !linked.has(`${p.deviceId}|${p.port}`) && !(p.lldpNeighbors && p.lldpNeighbors > 0))
      .sort((a, b) => b.endpointEntries - a.endpointEntries || a.port.localeCompare(b.port));
    const shown = ports.slice(0, EP_MAX_LEAVES);
    const rest = ports.slice(EP_MAX_LEAVES);
    const base = { kind: "endpoint" as const, switchNodeId: sw.id, deviceId: sw.deviceId, deviceName: sw.name };
    for (const p of shown) {
      const id = `ep:${sw.id}:${p.port}`;
      nodes.push({ ...base, id, port: p.port, entries: p.endpointEntries, morePorts: 0, updatedAt: p.endpointsUpdatedAt, stale: p.endpointsStale });
      links.push({ id: `eplink:${id}`, source: sw.id, target: id });
    }
    if (rest.length) {
      const id = `ep:${sw.id}:more`;
      nodes.push({ ...base, id, port: null, entries: rest.reduce((n, p) => n + p.endpointEntries, 0), morePorts: rest.length, updatedAt: null, stale: rest.some((p) => p.endpointsStale) });
      links.push({ id: `eplink:${id}`, source: sw.id, target: id });
    }
  }
  return { nodes, links };
};

// ── Layout ───────────────────────────────────────────────────────────────────────────────
// One tree for the whole page, laid out by dagre top-down:
//   viewer → organization → location → switch → (LLDP neighbours) → endpoints
// Every item is its own small node; there are no boxes around groups.

export const ROOT_W = 176;
export const ROOT_H = 92;
export const ORG_W = 176;
export const ORG_H = 92;
export const LOC_W = 176;
export const LOC_H = 92;

export interface OrgInfo {
  id: string;
  name: string;
  locations: number;
  switches: number;
}

export interface GroupInfo {
  id: string;
  orgId: string;
  selected: boolean;
}

export interface TreeStructure {
  // The viewer's own root node (grouping, not a device).
  root: { role: string } | null;
  orgs: OrgInfo[];
  groups: GroupInfo[];
  groupOfNode: Map<string, string>;
}

export interface GraphLayout extends TreeStructure {
  // Absolute positions (top-left) of every node: "root", "org:<id>", "grp:<id>", switches,
  // stubs and endpoint cards.
  positions: Map<string, { x: number; y: number }>;
}

// The location a node hangs under: a switch its own, a stub (external / unknown device) the
// location of the switch that advertised it.
export const groupOfNodes = (view: NetworkView, endpoints: readonly EndpointNode[] = []): Map<string, string> => {
  const known = new Set(view.groups.map((g) => g.id));
  const byDevice = new Map<string, string>();
  const out = new Map<string, string>();
  for (const n of view.nodes) {
    if (n.kind !== "switch") continue;
    const g = known.has(n.groupId) ? n.groupId : UNGROUPED_ID;
    byDevice.set(n.deviceId, g);
    out.set(n.id, g);
  }
  for (const n of view.nodes) if (n.kind !== "switch") out.set(n.id, byDevice.get(n.anchorDeviceId) ?? UNGROUPED_ID);
  for (const n of endpoints) out.set(n.id, out.get(n.switchNodeId) ?? UNGROUPED_ID);
  return out;
};

export const buildStructure = (view: NetworkView, endpoints: readonly EndpointNode[]): TreeStructure => {
  const groupOfNode = groupOfNodes(view, endpoints);
  const used = new Set(groupOfNode.values());
  const order = [...view.groups]
    .sort((a, b) => Number(b.selected) - Number(a.selected))
    .filter((g) => used.has(g.id))
    .map((g) => ({ id: g.id, orgId: g.organizationId, orgName: g.organizationName, selected: g.selected }));
  if (used.has(UNGROUPED_ID)) order.push({ id: UNGROUPED_ID, orgId: UNGROUPED_ORG, orgName: "Other locations", selected: false });

  const orgs: OrgInfo[] = [];
  for (const g of order) {
    let o = orgs.find((x) => x.id === g.orgId);
    if (!o) {
      o = { id: g.orgId, name: g.orgName, locations: 0, switches: 0 };
      orgs.push(o);
    }
    o.locations += 1;
    o.switches += view.nodes.filter((n) => n.kind === "switch" && !n.outsideSelection && groupOfNode.get(n.id) === g.id).length;
  }
  return {
    root: orgs.length ? { role: view.viewer.role } : null,
    orgs,
    groups: order.map((g) => ({ id: g.id, orgId: g.orgId, selected: g.selected })),
    groupOfNode,
  };
};

// Grouping lines of the tree: viewer → organization → location → the switches at the top of that
// location (those no other switch of the same location links down to). They show where things
// belong; they are not network links and are drawn differently.
export interface HierarchyLink {
  id: string;
  source: string;
  target: string;
}

export const hierarchyLinks = (view: NetworkView, t: TreeStructure): HierarchyLink[] => {
  const out: HierarchyLink[] = [];
  if (t.root) for (const o of t.orgs) out.push({ id: `h:root:${o.id}`, source: "root", target: `org:${o.id}` });
  for (const g of t.groups) out.push({ id: `h:org:${g.id}`, source: `org:${g.orgId}`, target: `grp:${g.id}` });
  for (const g of t.groups) {
    const switches = view.nodes.filter((n) => n.kind === "switch" && t.groupOfNode.get(n.id) === g.id).sort((a, b) => a.id.localeCompare(b.id));
    const ids = new Set(switches.map((n) => n.id));
    const hasParent = new Set<string>();
    for (const e of view.edges) if (ids.has(e.source) && ids.has(e.target)) hasParent.add(e.target);
    let tops = switches.filter((n) => !hasParent.has(n.id));
    if (!tops.length && switches.length) tops = [switches[0]!];
    for (const n of tops) out.push({ id: `h:loc:${g.id}:${n.id}`, source: `grp:${g.id}`, target: n.id });
  }
  return out;
};

export const layoutGraph = (view: NetworkView): GraphLayout => {
  const extras = buildEndpoints(view);
  const tree = buildStructure(view, extras.nodes);
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: "TB", nodesep: 36, ranksep: 84, marginx: 24, marginy: 24 });
  const size = new Map<string, { w: number; h: number }>();
  const add = (id: string, w: number, h: number) => {
    size.set(id, { w, h });
    g.setNode(id, { width: w, height: h });
  };
  if (tree.root) add("root", ROOT_W, ROOT_H);
  for (const o of tree.orgs) add(`org:${o.id}`, ORG_W, ORG_H);
  for (const gr of tree.groups) add(`grp:${gr.id}`, LOC_W, LOC_H);
  for (const n of [...view.nodes, ...extras.nodes].sort((a, b) => a.id.localeCompare(b.id))) add(n.id, sizeOf(n).w, sizeOf(n).h);

  const edges: { source: string; target: string }[] = [
    ...hierarchyLinks(view, tree),
    // Links between locations or organizations are still drawn, but do not decide the levels of the
    // tree (otherwise one cross link would push a whole organization down a level).
    ...[...view.edges].filter((e) => tree.groupOfNode.get(e.source) === tree.groupOfNode.get(e.target)).sort((a, b) => a.id.localeCompare(b.id)),
    ...extras.links,
  ];
  for (const e of edges) if (e.source !== e.target && size.has(e.source) && size.has(e.target)) g.setEdge(e.source, e.target);
  dagre.layout(g);

  const positions = new Map<string, { x: number; y: number }>();
  for (const [id, sz] of size) {
    const p = g.node(id);
    positions.set(id, { x: p.x - sz.w / 2, y: p.y - sz.h / 2 });
  }
  return { ...tree, positions };
};

// The nodes and links that make up a layout; the graph is laid out again only when this changes,
// so a periodic refresh does not move boxes the user has arranged.
export const graphSignature = (view: NetworkView): string =>
  [
    view.nodes.map((n) => n.id).sort().join(","),
    view.edges.map((e) => e.id).sort().join(","),
    buildEndpoints(view).nodes.map((n) => n.id).sort().join(","),
    view.viewer.role,
  ].join("#");

// ── Links ────────────────────────────────────────────────────────────────────────────────

export type EdgeTone = "fresh" | "stale" | "last-known";

// Offline switches show their links as "last known"; otherwise a link not seen again within the
// stale limit is "stale". No colour implies the link or the remote port is healthy.
export const edgeTone = (e: Pick<NetworkEdge, "stale" | "lastKnown">): EdgeTone =>
  e.lastKnown ? "last-known" : e.stale ? "stale" : "fresh";

export const TONE_STROKE: Record<EdgeTone, { color: string; dash: string | undefined; name: string }> = {
  fresh: { color: "#3b82f6", dash: undefined, name: "Seen recently" },
  stale: { color: "#d97706", dash: "9 5", name: "Stale" },
  "last-known": { color: "#94a3b8", dash: "2 6", name: "Last known" },
};

export const LANE_GAP = 22;

// Several links between the same two nodes (e.g. two ports of a link aggregation) are drawn side by
// side instead of on top of each other.
export const laneOffsets = (edges: readonly NetworkEdge[]): Map<string, number> => {
  const byPair = new Map<string, string[]>();
  for (const e of edges) {
    const key = [e.source, e.target].sort().join("|");
    byPair.set(key, [...(byPair.get(key) ?? []), e.id]);
  }
  const out = new Map<string, number>();
  for (const ids of byPair.values()) {
    ids.sort();
    ids.forEach((id, i) => out.set(id, (i - (ids.length - 1) / 2) * LANE_GAP));
  }
  return out;
};

// Thicker for more traffic on the local port (a hint only; not a health signal).
export const edgeWidth = (e: Pick<NetworkEdge, "localPorts">): number => {
  const bps = Math.max(0, ...e.localPorts.map((p) => (p.rxBps ?? 0) + (p.txBps ?? 0)));
  return bps <= 0 ? 1.5 : Math.min(4, 1.5 + Math.log10(1 + bps / 1024) * 0.8);
};

// ── Filters and search ───────────────────────────────────────────────────────────────────

const lower = (v: string | null | undefined) => (v ?? "").toLowerCase();

export const nodeMatchesText = (n: GraphNode, q: string): boolean =>
  n.kind === "switch"
    ? [n.name, n.serialNumber, n.ipAddress, n.macAddress, n.model].some((v) => lower(v).includes(q))
    : [n.label, n.systemName, n.mgmtIp, n.chassisId].some((v) => lower(v).includes(q));

export interface GraphMarks {
  active: boolean;
  highlighted: Set<string>;
  dimmed: Set<string>;
}

// Switches of the selection are tested like rows of the Hierarchy tab. Far ends (stubs, switches
// outside the selection) stay lit only next to a node that passes, or when they match the search.
export const markGraph = (view: NetworkView, filters: Filters): GraphMarks => {
  const q = filters.search.trim().toLowerCase();
  const active = filtersActive(filters);
  const highlighted = new Set<string>();
  if (q) for (const n of view.nodes) if (nodeMatchesText(n, q)) highlighted.add(n.id);
  if (!active) return { active, highlighted, dimmed: new Set() };

  const rows = new Map<string, DeviceRow>(buildDeviceRows(view).map((r) => [r.id, r]));
  const passes = new Set<string>();
  for (const n of view.nodes) {
    if (n.kind !== "switch") continue;
    const row = rows.get(n.deviceId);
    if (row && rowMatchesFilters(row, { ...filters, labelsOnly: false }, false)) passes.add(n.id);
  }
  for (const n of view.nodes) {
    if (n.kind === "switch" && !n.outsideSelection) continue;
    if (highlighted.has(n.id)) passes.add(n.id);
  }
  const deviceFilter = filters.status !== "all" || filters.links !== "all" || filters.endpoints !== "all";
  // Far ends follow their neighbours, unless only a text search is active (then the text decides).
  if (deviceFilter || !q) {
    const lit = new Set(passes);
    const byId = new Map(view.nodes.map((n) => [n.id, n]));
    const far = (id: string) => {
      const n = byId.get(id);
      return !n || n.kind !== "switch" || n.outsideSelection;
    };
    for (const e of view.edges) {
      if (lit.has(e.source) && far(e.target)) passes.add(e.target);
      if (lit.has(e.target) && far(e.source)) passes.add(e.source);
    }
  }
  const dimmed = new Set<string>();
  for (const n of view.nodes) if (!passes.has(n.id)) dimmed.add(n.id);
  return { active, highlighted, dimmed };
};

// ── Wording ──────────────────────────────────────────────────────────────────────────────

// A neighbour that is not a visible switch is never called a switch. Same words for ADMIN/USER
// (they cannot tell an unmanaged device from another organization's) and for SUPERADMIN.
export const stubKindLabel = (kind: NetworkStubNode["kind"]): string =>
  kind === "external" ? "External / unknown device" : "Unknown neighbor";

export const stubSourceNote = "advertised via LLDP";

// ── Times ────────────────────────────────────────────────────────────────────────────────

export const formatWhen = (iso: string | null | undefined): string => {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
};

export const formatAge = (iso: string | null | undefined, now = Date.now()): string => {
  if (!iso) return "never";
  const ms = now - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return "just now";
  const min = Math.round(ms / 60000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
};
