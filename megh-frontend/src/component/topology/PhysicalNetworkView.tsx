import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Background, BackgroundVariant, Controls, MarkerType, MiniMap, ReactFlow, ReactFlowProvider, useNodesState, useEdgesState, useReactFlow, type NodeMouseHandler, type EdgeMouseHandler, type OnNodeDrag } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { ChevronDown, LayoutGrid, Maximize2, RefreshCw, Download } from "lucide-react";
import { useTheme } from "../../context/ThemeContext";
import { canSendCommands } from "../../services/api";
import { topologyApi, type NetworkView, type TopologyOverview } from "../../services/topologyApi";
import TopologyKpis from "./TopologyKpis";
import TopologyToolbar from "./TopologyToolbar";
import NetworkDetailsPanel, { type DetailSelection } from "./NetworkDetailsPanel";
import PortEndpointsPanel from "./PortEndpointsPanel";
import { LinkEdge, StubNode, SwitchNode, GroupNode, OrgNode, RootNode, EndpointsNode, TreeEdge, type GraphFlowNode, type LinkFlowEdge, type TreeFlowEdge } from "./NetworkGraphParts";
import { LOC_H, LOC_W, ORG_H, ORG_W, ROOT_H, ROOT_W, TONE_STROKE, buildEndpoints, graphSignature, hierarchyLinks, laneOffsets, layoutGraph, markGraph, sizeOf, type GraphLayout } from "./networkGraphModel";
import { kpiScope, resolveSelection, type Filters, type Selection } from "./hierarchyModel";

// Physical network tab: the LLDP links between switches, one box per location. Links come only from
// LLDP (GET /topology/network); learned MAC addresses are counts on the switches and a list per
// port, never links. Reading is GET only; "Refresh from switches" (admins) is a separate, confirmed
// action that asks the switches to report again.

const AUTO_REFRESH_MS = 60 * 1000;

const nodeTypes = { switch: SwitchNode, stub: StubNode, location: GroupNode, org: OrgNode, root: RootNode, endpoints: EndpointsNode };
const edgeTypes = { link: LinkEdge, tree: TreeEdge };

const errorText = (err: unknown, fallback: string) =>
  (err as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;

const switchName = (view: NetworkView, deviceId: string): string => {
  const n = view.nodes.find((x) => x.kind === "switch" && x.deviceId === deviceId);
  return n && n.kind === "switch" ? n.name : deviceId;
};

const Legend = ({ role }: { role: string }) => (
  <div data-legend className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-[11px] text-gray-600 dark:text-gray-300">
    <span className="text-gray-400 dark:text-gray-500 font-medium">LLDP link</span>
    {(["fresh", "stale", "last-known"] as const).map((t) => (
      <span key={t} className="flex items-center gap-1.5">
        <svg width="24" height="4" className="shrink-0">
          <line x1="1" y1="2" x2="23" y2="2" stroke={TONE_STROKE[t].color} strokeWidth="2.5" strokeDasharray={TONE_STROKE[t].dash} strokeLinecap={t === "last-known" ? "round" : undefined} />
        </svg>
        {TONE_STROKE[t].name}
      </span>
    ))}
    <span className="flex items-center gap-1.5">
      <svg width="24" height="4" className="shrink-0"><line x1="1" y1="2" x2="23" y2="2" stroke="#9333ea" strokeWidth="2.5" /></svg>
      Other organization
    </span>
    <span className="border-l border-gray-200 dark:border-slate-600 pl-4 text-gray-400 dark:text-gray-500 font-medium">Switch</span>
    <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-green-500" /> Online</span>
    <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-red-500" /> Offline</span>
    <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-amber-500" /> Rebooting</span>
    <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-gray-400" /> Unknown</span>
    <span className="border-l border-gray-200 dark:border-slate-600 pl-4 flex items-center gap-1.5" title="Shows where a switch belongs. It is not a network link.">
      <svg width="24" height="4" className="shrink-0"><line x1="1" y1="2" x2="23" y2="2" stroke="#64748b" strokeWidth="2" opacity="0.6" /></svg>
      Grouping (not a link)
    </span>
    <span className="flex items-center gap-1.5" title="MAC addresses learned on a port. A learned MAC does not prove a directly connected device.">
      <svg width="24" height="4" className="shrink-0"><line x1="1" y1="2" x2="23" y2="2" stroke="#0ea5e9" strokeWidth="1.5" strokeDasharray="4 4" /></svg>
      Endpoints from MAC table
    </span>
    <span className="border-l border-gray-200 dark:border-slate-600 pl-4 flex items-center gap-1.5">
      <span className="w-3.5 h-3.5 rounded-full border-2 border-dashed border-gray-400 dark:border-slate-500" />
      {role === "SUPERADMIN" ? "Unknown neighbor" : "External / unknown device"} (advertised via LLDP)
    </span>
    <span className="text-gray-400 dark:text-gray-500" title="Link colours show when an LLDP link was last seen, not that it is healthy. MAC counts come from switch MAC tables; they never draw links.">
      Colour = last seen, not health · MAC counts are not links
    </span>
    <span className="text-gray-400 dark:text-gray-500">Links between locations or organizations run around the outer edge of the tree.</span>
  </div>
);

interface Scope {
  organizationId: string | null;
  locationKey: string | null;
}

interface Ui {
  scope: string;
  detail: DetailSelection | null;
  endpoints: { deviceId: string; name: string; port: string } | null;
}

const Inner = ({
  selection,
  onSelection,
  filters,
  onFilters,
}: {
  selection: Selection;
  onSelection: (s: Selection) => void;
  filters: Filters;
  onFilters: (f: Filters) => void;
}) => {
  const { theme } = useTheme();
  const { fitView, setCenter, getNodes, setViewport } = useReactFlow();
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const [legendOpen, setLegendOpen] = useState(false);

  const [overview, setOverview] = useState<TopologyOverview | null>(null);
  const [overviewError, setOverviewError] = useState("");
  const [loaded, setLoaded] = useState<{ key: string; view: NetworkView } | null>(null);
  const [viewError, setViewError] = useState<{ key: string; message: string } | null>(null);
  const [layoutState, setLayoutState] = useState<{ sig: string; layout: GraphLayout } | null>(null);
  const [fitKey, setFitKey] = useState(0);
  const [reloading, setReloading] = useState(false);
  const [ui, setUi] = useState<Ui>({ scope: "", detail: null, endpoints: null });
  const [confirm, setConfirm] = useState<{ deviceId: string | null; name: string | null } | null>(null);
  const [refreshing, setRefreshing] = useState<string | "all" | null>(null);
  const [refreshNote, setRefreshNote] = useState<string | null>(null);
  const [nodes, setNodes, onNodesChange] = useNodesState<GraphFlowNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<LinkFlowEdge | TreeFlowEdge>([]);
  const dragged = useRef(new Map<string, { x: number; y: number }>());
  const lastKey = useRef("");

  // ── Which organization / location is drawn ──
  // No organization chosen = every organization the viewer may see, drawn together (the backend
  // filters by role). A viewer who sees a single organization has it implied.
  const orgId = selection.organizationId ?? (overview?.organizations.length === 1 ? overview.organizations[0]!.id : null);
  const { org: selOrg, loc: selLoc } = resolveSelection(overview, { organizationId: orgId, locationId: selection.locationId });
  const locationKey = selLoc?.key ?? null;
  const scopeKey = overview && overview.organizations.length > 0 ? `${orgId ?? "all"}|${locationKey ?? ""}` : "";
  const scopeRef = useRef<Scope>({ organizationId: null, locationKey: null });
  scopeRef.current = { organizationId: orgId, locationKey };

  const loadOverview = useCallback(async () => {
    try {
      setOverview((await topologyApi.getOverview()).data.data);
      setOverviewError("");
    } catch (err) {
      setOverviewError(errorText(err, "Failed to load the topology overview"));
    }
  }, []);

  useEffect(() => {
    loadOverview();
    const t = setInterval(loadOverview, AUTO_REFRESH_MS);
    return () => clearInterval(t);
  }, [loadOverview]);

  const requestId = useRef(0);
  const loadNetwork = useCallback(async () => {
    const scope = scopeRef.current;
    const key = `${scope.organizationId ?? "all"}|${scope.locationKey ?? ""}`;
    const id = ++requestId.current;
    try {
      const res = await topologyApi.getNetwork({
        ...(scope.organizationId ? { organizationId: scope.organizationId } : {}),
        ...(scope.locationKey ? { locationKey: scope.locationKey } : {}),
      });
      if (id !== requestId.current) return;
      const view = res.data.data;
      const sig = graphSignature(view);
      if (lastKey.current !== key) {
        lastKey.current = key;
        dragged.current = new Map();
        setFitKey((k) => k + 1);
      }
      setLayoutState((prev) => (prev && prev.sig === sig ? prev : { sig, layout: layoutGraph(view) }));
      setLoaded({ key, view });
      setViewError(null);
    } catch (err) {
      if (id !== requestId.current) return;
      setViewError({ key, message: errorText(err, "Failed to load the physical network") });
    } finally {
      if (id === requestId.current) setReloading(false);
    }
  }, []);

  const overviewReady = overview !== null;
  useEffect(() => {
    if (!overviewReady || !scopeKey) return;
    loadNetwork();
    const t = setInterval(loadNetwork, AUTO_REFRESH_MS);
    return () => clearInterval(t);
  }, [overviewReady, scopeKey, loadNetwork]);

  const view = loaded && loaded.key === scopeKey ? loaded.view : null;
  const error = viewError && viewError.key === scopeKey ? viewError.message : "";
  const loading = !!scopeKey && !view && !error;
  const detail = ui.scope === scopeKey ? ui.detail : null;
  const endpoints = ui.scope === scopeKey ? ui.endpoints : null;
  // Changes are applied to the latest state, so two quick changes (close a panel, open another)
  // cannot overwrite each other; state of an earlier scope is dropped.
  const patchUi = (patch: Partial<Pick<Ui, "detail" | "endpoints">>) =>
    setUi((prev) => ({ ...(prev.scope === scopeKey ? prev : { scope: scopeKey, detail: null, endpoints: null }), ...patch, scope: scopeKey }));
  const setDetail = (d: DetailSelection | null) => patchUi({ detail: d });
  const setEndpoints = (e: Ui["endpoints"]) => patchUi({ endpoints: e });
  // A stable callback for the endpoint cards, so opening a port does not rebuild the whole graph.
  const setEndpointsRef = useRef(setEndpoints);
  setEndpointsRef.current = setEndpoints;
  const onOpenPort = useCallback((deviceId: string, name: string, port: string) => setEndpointsRef.current({ deviceId, name, port }), []);

  const marks = useMemo(() => (view ? markGraph(view, filters) : null), [view, filters]);
  const role = overview?.viewer.role ?? "";

  // ── React Flow nodes and edges ──
  useEffect(() => {
    if (!view || !layoutState || !marks) {
      setNodes([]);
      setEdges([]);
      return;
    }
    const { layout } = layoutState;
    const out: GraphFlowNode[] = [];
    const at = (id: string) => dragged.current.get(id) ?? layout.positions.get(id) ?? { x: 0, y: 0 };
    const fixed = { draggable: false, selectable: false, focusable: false } as const;
    // One tree: viewer → organization → location → switch. Every item is a node of its own.
    if (layout.root) {
      const title = layout.root.role === "SUPERADMIN" ? "Super Admin" : layout.root.role === "ADMIN" ? "Admin" : "User";
      const subtitle = layout.root.role === "SUPERADMIN" ? "Global network view" : layout.root.role === "ADMIN" ? "Your organization" : "Your assigned devices";
      out.push({ id: "root", type: "root", position: at("root"), width: ROOT_W, height: ROOT_H, ...fixed, zIndex: 2, data: { title, subtitle } });
    }
    for (const o of layout.orgs) {
      out.push({ id: `org:${o.id}`, type: "org", position: at(`org:${o.id}`), width: ORG_W, height: ORG_H, ...fixed, zIndex: 2, data: { name: o.name, locations: o.locations, switches: o.switches } });
    }
    for (const box of layout.groups) {
      const g = view.groups.find((x) => x.id === box.id);
      out.push({
        id: `grp:${box.id}`,
        type: "location",
        position: at(`grp:${box.id}`),
        width: LOC_W,
        height: LOC_H,
        ...fixed,
        zIndex: 2,
        data: {
          label: g?.label ?? "Other locations",
          note: g?.labelNote ?? null,
          selected: box.selected,
          switches: view.nodes.filter((n) => n.kind === "switch" && !n.outsideSelection && layout.groupOfNode.get(n.id) === box.id).length,
        },
      });
    }
    for (const n of view.nodes) {
      const base = {
        id: n.id,
        position: at(n.id),
        width: sizeOf(n).w,
        height: sizeOf(n).h,
        zIndex: 2,
        selected: detail?.type === "node" && detail.id === n.id,
      };
      const dimmed = marks.dimmed.has(n.id);
      const highlighted = marks.highlighted.has(n.id);
      out.push(
        n.kind === "switch"
          ? { ...base, type: "switch", data: { node: n, dimmed, highlighted } }
          : { ...base, type: "stub", data: { node: n, dimmed, highlighted } },
      );
    }
    const extras = buildEndpoints(view);
    for (const n of extras.nodes) {
      out.push({
        id: n.id,
        type: "endpoints",
        position: at(n.id),
        width: sizeOf(n).w,
        height: sizeOf(n).h,
        zIndex: 2,
        draggable: true,
        data: { node: n, dimmed: marks.dimmed.has(n.switchNodeId), onOpenPort },
      });
    }
    setNodes(out);
    const byId = new Map(view.nodes.map((n) => [n.id, n]));
    const label = (id: string) => {
      const n = byId.get(id);
      return n ? (n.kind === "switch" ? n.name : n.label) : id;
    };
    const lanes = laneOffsets(view.edges);
    // Outer margins of the drawn tree, for links that leave their own location.
    let minX = Infinity;
    let maxX = -Infinity;
    for (const n of view.nodes) {
      const q = at(n.id);
      minX = Math.min(minX, q.x);
      maxX = Math.max(maxX, q.x + sizeOf(n).w);
    }
    let slotL = 0;
    let slotR = 0;
    const treeEdges: TreeFlowEdge[] = [
      ...hierarchyLinks(view, layout).map((h) => ({
        id: h.id,
        source: h.source,
        target: h.target,
        type: "tree" as const,
        zIndex: 2,
        selectable: false,
        focusable: false,
        markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14, color: "#64748b" },
        data: { variant: "grouping" as const },
      })),
      ...extras.links.map((l) => ({ id: l.id, source: l.source, target: l.target, type: "tree" as const, zIndex: 2, selectable: false, focusable: false, markerEnd: { type: MarkerType.ArrowClosed, width: 12, height: 12, color: "#64748b" }, data: { variant: "mac" as const } })),
    ];
    setEdges([
      ...treeEdges,
      ...view.edges
        .filter((e) => byId.has(e.source) && byId.has(e.target))
        .map((e) => ({
          id: e.id,
          source: e.source,
          target: e.target,
          type: "link" as const,
          zIndex: 3,
          selected: detail?.type === "edge" && detail.id === e.id,
          markerEnd: { type: MarkerType.Arrow, width: 12, height: 12, color: "transparent" },
          data: {
            edge: e,
            dimmed: marks.dimmed.has(e.source) || marks.dimmed.has(e.target),
            lane: lanes.get(e.id) ?? 0,
            route: (() => {
              const gs = layout.groupOfNode.get(e.source);
              const gt = layout.groupOfNode.get(e.target);
              if (!gs || !gt || gs === gt) return null;
              const a = at(e.source);
              const b = at(e.target);
              const mid = (a.x + b.x) / 2 + 84;
              const right = mid > (minX + maxX) / 2;
              const slot = right ? slotR++ : slotL++;
              return { marginX: right ? maxX + 50 + slot * 14 : minX - 50 - slot * 14, slot: slot % 4 };
            })(),
            sourceLabel: label(e.source),
            targetLabel: label(e.target),
          },
        })),
    ]);
  }, [view, layoutState, marks, detail, setNodes, setEdges, onOpenPort]);

  // Fit: the whole tree when it stays readable; otherwise a readable scale centred on the top of the
  // tree (the viewer), and the rest is reached by panning/zooming. Nothing is cropped for good.
  const fitReadable = useCallback(() => {
    const box = canvasRef.current;
    const ns = getNodes();
    if (!box || ns.length === 0) return;
    const MIN_READABLE = 0.6;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const n of ns) {
      x0 = Math.min(x0, n.position.x);
      y0 = Math.min(y0, n.position.y);
      x1 = Math.max(x1, n.position.x + (n.width ?? 0));
      y1 = Math.max(y1, n.position.y + (n.height ?? 0));
    }
    const w = box.clientWidth;
    const h = box.clientHeight;
    const pad = 1.12;
    const z = Math.min(w / ((x1 - x0 + 120) * pad), h / ((y1 - y0) * pad), 1);
    if (z >= MIN_READABLE) {
      fitView({ padding: 0.1, minZoom: MIN_READABLE, duration: 300 });
      return;
    }
    const root = ns.find((n) => n.type === "root");
    const cx = root ? root.position.x + (root.width ?? 0) / 2 : (x0 + x1) / 2;
    setViewport({ x: w / 2 - cx * MIN_READABLE, y: 20 - y0 * MIN_READABLE, zoom: MIN_READABLE }, { duration: 300 });
  }, [fitView, getNodes, setViewport]);

  // New scope or Auto layout: fit.
  useEffect(() => {
    if (fitKey === 0) return;
    const t = setTimeout(fitReadable, 80);
    return () => clearTimeout(t);
  }, [fitKey, fitReadable]);

  // Search: zoom to the first match.
  const search = filters.search.trim();
  useEffect(() => {
    if (!search || !view || !layoutState || !marks) return;
    const hit = view.nodes.find((n) => marks.highlighted.has(n.id));
    if (!hit) return;
    const p = dragged.current.get(hit.id) ?? layoutState.layout.positions.get(hit.id);
    if (!p) return;
    const s = sizeOf(hit);
    setCenter(p.x + s.w / 2, p.y + s.h / 2, { zoom: 1, duration: 400 });
    // Only a changed search moves the view, not a refresh of the data.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const onNodeClick: NodeMouseHandler = (_e, node) => {
    if (node.type === "switch" || node.type === "stub") setDetail({ type: "node", id: node.id });
  };
  const onEdgeClick: EdgeMouseHandler = (_e, edge) => {
    if (edge.type === "link") setDetail({ type: "edge", id: edge.id });
  };
  const onNodeDragStop: OnNodeDrag = (_e, node) => {
    if (node.type === "switch" || node.type === "stub" || node.type === "endpoints") dragged.current.set(node.id, node.position);
  };

  const handleReload = () => {
    setReloading(true);
    loadOverview();
    loadNetwork();
  };

  const autoLayout = () => {
    if (!view) return;
    dragged.current = new Map();
    setLayoutState({ sig: graphSignature(view), layout: layoutGraph(view) });
    setFitKey((k) => k + 1);
  };

  const runRefresh = async () => {
    if (!confirm) return;
    const target = confirm.deviceId;
    setConfirm(null);
    setRefreshing(target ?? "all");
    setRefreshNote(null);
    try {
      const res = await topologyApi.refresh(target ?? undefined);
      const results = res.data.data.results;
      const ok = results.filter((r) => r.ok).length;
      setRefreshNote(`Asked ${results.length} switch${results.length === 1 ? "" : "es"} to report again: ${ok} answered, ${results.length - ok} did not. Showing the stored data again.`);
      await loadNetwork();
    } catch (err) {
      setRefreshNote(errorText(err, "Refresh failed"));
    } finally {
      setRefreshing(null);
    }
  };

  const canRefresh = canSendCommands();
  const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const pill = "h-9 flex items-center gap-1.5 text-sm px-3 rounded-lg border border-gray-300 dark:border-slate-600 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-slate-700 disabled:opacity-50";
  // Glass-card look of the zoom controls and the minimap.
  const glass = {
    borderRadius: 12,
    overflow: "hidden",
    border: `1px solid ${theme === "dark" ? "#334155" : "#E2E8F0"}`,
    boxShadow: "0 1px 3px rgba(15,23,42,0.08)",
    background: theme === "dark" ? "rgba(30,41,59,0.85)" : "rgba(255,255,255,0.85)",
    backdropFilter: "blur(6px)",
  } as const;
  const canvasReady = !!view && !view.requiresLocationSelection && view.nodes.length > 0;

  return (
    <div className="flex flex-col gap-2 min-h-[34rem] h-[calc(100vh-5.75rem)]" data-view="network">
      {/* Only the tree is shown on this page. The toolbar, KPIs, legend and error line stay mounted
          (hidden) so every handler, filter and state keeps working unchanged. */}
      {overview && overview.organizations.length > 0 && (
        <div hidden aria-hidden="true" data-chrome="hidden">
          <TopologyToolbar overview={overview} organizationId={orgId} selection={selection} onSelection={onSelection} filters={filters} onFilters={onFilters}>
            <button type="button" data-action="fit" disabled={!view} onClick={fitReadable} className={pill} title="Fit the whole network on screen">
              <Maximize2 size={15} /> Fit
            </button>
            <button type="button" data-action="auto-layout" disabled={!view} onClick={autoLayout} className={pill} title="Arrange the nodes automatically">
              <LayoutGrid size={15} /> Auto layout
            </button>
            <button type="button" data-action="reload" onClick={handleReload} disabled={reloading || !scopeKey} title="Fetch the stored data again. Nothing is sent to the switches." className={`${pill} disabled:opacity-60`}>
              <RefreshCw size={15} className={reloading ? "animate-spin" : ""} /> Reload
            </button>
            {canRefresh && (
              <button type="button" data-action="refresh-all" disabled={!scopeKey || refreshing !== null} onClick={() => setConfirm({ deviceId: null, name: null })} title="Ask the switches to report again (read-only commands)" className="h-9 flex items-center gap-1.5 text-sm px-3 rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60">
                <Download size={15} className={refreshing === "all" ? "animate-pulse" : ""} /> Refresh from switches
              </button>
            )}
          </TopologyToolbar>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <TopologyKpis scope={kpiScope(overview, selOrg, selLoc)} role={role} compact lldpLinks={view && !view.requiresLocationSelection ? view.edges.length : null} />
            {view && (
              <span className="text-[11px] text-gray-400 dark:text-gray-500" data-summary>
                Stored data as of {fmtTime(view.generatedAt)} · LLDP polled every {Math.round(view.timing.lldpPollIntervalMs / 60000)} min
              </span>
            )}
          </div>
          <div>
            <button type="button" data-action="toggle-legend" onClick={() => setLegendOpen((o) => !o)} aria-expanded={legendOpen} className="flex items-center gap-1 text-[11px] text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200">
              <ChevronDown size={13} className={legendOpen ? "" : "-rotate-90"} /> Legend
            </button>
            {legendOpen && <div className="mt-1"><Legend role={role} /></div>}
          </div>
        </div>
      )}

      {(overviewError || error) && <p hidden className="text-red-500 text-sm" data-error>{overviewError || error}</p>}
      {refreshNote && !detail && <p className="text-xs text-gray-500 dark:text-gray-400" data-refresh-note>{refreshNote}</p>}

      {overview && overview.organizations.length === 0 && !overviewError && (
        <div data-empty className="rounded-xl border border-dashed border-gray-300 dark:border-slate-600 p-10 text-center text-sm text-gray-500 dark:text-gray-400">
          No organization with registered devices is visible to your account yet.
        </div>
      )}
      {!overview && !overviewError && <div className="p-6 text-gray-400 dark:text-gray-500">Loading...</div>}
      {loading && <div className="p-6 text-gray-400 dark:text-gray-500">Loading...</div>}
      {view?.requiresLocationSelection && (
        <div data-empty="too-large" className="rounded-xl border border-dashed border-gray-300 dark:border-slate-600 p-10 text-center text-sm text-gray-500 dark:text-gray-400">
          This selection has {view.selection.switches} switches, more than the {view.limits.maxSwitches} that can be drawn at once. Choose a location to draw its physical network.
        </div>
      )}
      {view && !view.requiresLocationSelection && view.nodes.length === 0 && (
        <div data-empty="no-switches" className="rounded-xl border border-dashed border-gray-300 dark:border-slate-600 p-10 text-center text-sm text-gray-500 dark:text-gray-400">
          No switches in this selection.
        </div>
      )}
      {view && !view.requiresLocationSelection && view.nodes.length > 0 && view.edges.length === 0 && (
        <p data-notice="no-links" className="text-xs text-gray-500 dark:text-gray-400">
          No LLDP link has been seen for these switches yet. Learned MAC addresses are shown as counts on the switches; they are not used to draw links.
        </p>
      )}

      {canvasReady && view && (
        <div className="flex gap-3 flex-1 min-h-0">
          <div ref={canvasRef} className="relative flex-1 min-w-0 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-900 overflow-hidden" data-canvas>
            <ReactFlow
              nodes={nodes}
              edges={edges}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              onNodeClick={onNodeClick}
              onEdgeClick={onEdgeClick}
              onNodeDragStop={onNodeDragStop}
              onPaneClick={() => setDetail(null)}
              nodesConnectable={false}
              minZoom={0.05}
              maxZoom={2}
              colorMode={theme === "dark" ? "dark" : "light"}
              style={{ backgroundColor: theme === "dark" ? "#0f172a" : "#F8FAFC" }}
              proOptions={{ hideAttribution: true }}
            >
              <Background variant={BackgroundVariant.Dots} gap={22} size={1.4} color={theme === "dark" ? "#334155" : "#CBD5E1"} />
              <Controls showInteractive={false} position="bottom-left" style={glass} />
              <MiniMap pannable zoomable position="bottom-right" style={{ ...glass, width: 180, height: 112 }} maskColor={theme === "dark" ? "rgba(15,23,42,0.6)" : "rgba(241,245,249,0.7)"} nodeColor={(n) => (n.type === "location" || n.type === "org" ? "transparent" : n.type === "stub" ? "#9ca3af" : n.type === "endpoints" ? "#38bdf8" : n.type === "root" ? "#4f46e5" : "#3b82f6")} />
            </ReactFlow>
          </div>
          {detail && (
            <div className="w-[22rem] max-w-[40%] shrink-0 min-h-0">
              <NetworkDetailsPanel
                view={view}
                selection={detail}
                canRefresh={canRefresh}
                refreshingDeviceId={refreshing}
                refreshNote={refreshNote}
                onClose={() => setDetail(null)}
                onSelect={setDetail}
                onShowEndpoints={(deviceId, name, port) => setEndpoints({ deviceId, name, port })}
                onRefreshDevice={(deviceId) => setConfirm({ deviceId, name: switchName(view, deviceId) })}
              />
            </div>
          )}
        </div>
      )}

      {endpoints && (
        <div className="shrink-0 max-h-[45vh] overflow-auto">
          <PortEndpointsPanel key={`${endpoints.deviceId}:${endpoints.port}`} deviceId={endpoints.deviceId} deviceName={endpoints.name} port={endpoints.port} onClose={() => setEndpoints(null)} />
        </div>
      )}

      {confirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" data-dialog="confirm-refresh" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-xl bg-white dark:bg-slate-800 p-5 shadow-xl space-y-3">
            <h2 className="font-semibold text-gray-800 dark:text-gray-100">
              {confirm.deviceId ? `Refresh ${confirm.name ?? "this switch"}?` : "Refresh from switches?"}
            </h2>
            <p className="text-sm text-gray-600 dark:text-gray-300">
              {confirm.deviceId
                ? "This asks the switch to report its learned MAC addresses and LLDP neighbors again, using read-only commands. The graph then shows the stored data."
                : `This asks every online switch you can access${role === "SUPERADMIN" ? "" : " in your organization"} to report its learned MAC addresses and LLDP neighbors again, using read-only commands. The regular LLDP poll (every ${Math.round((overview?.timing.lldpPollIntervalMs ?? 0) / 60000)} min) keeps running as before.`}
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" data-action="cancel-refresh" onClick={() => setConfirm(null)} className="text-sm px-3.5 py-2 rounded-full border border-gray-300 dark:border-slate-600 text-gray-700 dark:text-gray-200">Cancel</button>
              <button type="button" data-action="confirm-refresh" onClick={runRefresh} className="text-sm px-3.5 py-2 rounded-full bg-blue-600 text-white hover:bg-blue-700">Refresh</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const PhysicalNetworkView = (props: React.ComponentProps<typeof Inner>) => (
  <ReactFlowProvider>
    <Inner {...props} />
  </ReactFlowProvider>
);

export default PhysicalNetworkView;
