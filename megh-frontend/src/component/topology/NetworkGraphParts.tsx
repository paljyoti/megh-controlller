import { useState } from "react";
import { BaseEdge, EdgeLabelRenderer, Handle, Position, getStraightPath, type Edge, type EdgeProps, type Node, type NodeProps } from "@xyflow/react";
import { AlertTriangle, Building2, HelpCircle, MapPin, Monitor, ShieldCheck } from "lucide-react";
import { formatRate, shortPort, type NetworkEdge, type NetworkStubNode, type NetworkSwitchNode } from "../../services/topologyApi";
import { STATUS_DOT } from "./types";
import { TONE_STROKE, edgeTone, edgeWidth, formatAge, formatWhen, stubKindLabel, stubSourceNote, type EndpointNode } from "./networkGraphModel";

// React Flow node and edge types of the Physical network graph: location boxes, switches, the
// external / unknown devices advertised over LLDP, and LLDP links. Colours say how recently a link
// was seen, never that a link or a remote port is healthy.

export interface SwitchNodeData extends Record<string, unknown> {
  node: NetworkSwitchNode;
  highlighted: boolean;
  dimmed: boolean;
}
export interface StubNodeData extends Record<string, unknown> {
  node: NetworkStubNode;
  highlighted: boolean;
  dimmed: boolean;
}
export interface GroupNodeData extends Record<string, unknown> {
  label: string;
  note: string | null;
  selected: boolean;
  switches: number;
}
export interface RootNodeData extends Record<string, unknown> {
  title: string;
  subtitle: string;
}
export interface EndpointNodeData extends Record<string, unknown> {
  node: EndpointNode;
  dimmed: boolean;
  onOpenPort: (deviceId: string, deviceName: string, port: string) => void;
}
export interface TreeEdgeData extends Record<string, unknown> {
  variant: "grouping" | "mac";
}
export interface OrgNodeData extends Record<string, unknown> {
  name: string;
  locations: number;
  switches: number;
}
export interface LinkEdgeData extends Record<string, unknown> {
  edge: NetworkEdge;
  dimmed: boolean;
  lane: number;
  // Set for links between different locations/organizations: drawn around the outer margin so the
  // line never crosses a node icon or label. Same geometry, same LLDP link.
  route?: { marginX: number; slot: number } | null;
  sourceLabel: string;
  targetLabel: string;
}

export type SwitchFlowNode = Node<SwitchNodeData, "switch">;
export type StubFlowNode = Node<StubNodeData, "stub">;
export type GroupFlowNode = Node<GroupNodeData, "location">;
export type OrgFlowNode = Node<OrgNodeData, "org">;
export type RootFlowNode = Node<RootNodeData, "root">;
export type EndpointFlowNode = Node<EndpointNodeData, "endpoints">;
export type TreeFlowEdge = Edge<TreeEdgeData, "tree">;
export type LinkFlowEdge = Edge<LinkEdgeData, "link">;
export type GraphFlowNode = SwitchFlowNode | StubFlowNode | GroupFlowNode | OrgFlowNode | RootFlowNode | EndpointFlowNode;

const hidden = { opacity: 0, width: 1, height: 1, border: 0, minWidth: 0, minHeight: 0 } as const;

const statusKey = (s: string): keyof typeof STATUS_DOT => (s === "online" || s === "offline" || s === "rebooting" ? s : "unknown");

// The tree reads like a classic network diagram: an icon, its name under it, a line to each child.
// The top of the tree is the account looking at the page (Super Admin, Admin or User); it is not a
// device and has no ports or LLDP link. Organization and location nodes are grouping only: the
// lines between them show where things belong, they are not network links.

const Handles = ({ top = true, bottom = true }: { top?: boolean; bottom?: boolean }) => (
  <>
    {top && <Handle type="target" position={Position.Top} style={hidden} isConnectable={false} />}
    {bottom && <Handle type="source" position={Position.Bottom} style={hidden} isConnectable={false} />}
  </>
);

const Disc = ({ cls, children, dashed = false }: { cls: string; children: React.ReactNode; dashed?: boolean }) => (
  <span className={`w-12 h-12 rounded-full flex items-center justify-center shadow-sm ${dashed ? "border-2 border-dashed" : ""} ${cls}`}>{children}</span>
);

// Text sits on a soft backdrop so a line passing behind it never strikes through the words.
const Text = ({ children, className = "" }: { children: React.ReactNode; className?: string }) => (
  <span className={`max-w-full truncate rounded px-1 bg-[#F8FAFC]/85 dark:bg-slate-900/85 ${className}`}>{children}</span>
);

const Frame = ({ selected, highlighted, dimmed, className = "", children, ...rest }: { selected?: boolean; highlighted?: boolean; dimmed?: boolean; className?: string; children: React.ReactNode } & { [k: `data-${string}`]: string }) => (
  <div
    {...rest}
    className={`relative flex flex-col items-center text-center rounded-xl px-1 py-1.5 transition-opacity ${dimmed ? "opacity-20" : ""} ${highlighted ? "ring-4 ring-yellow-300 dark:ring-yellow-500/60" : ""} ${
      selected ? "outline outline-2 outline-offset-2 outline-blue-500" : ""
    } ${className}`}
  >
    {children}
  </div>
);

export const RootNode = ({ data }: NodeProps<RootFlowNode>) => (
  <Frame data-root="" className="w-[176px]">
    <Handles top={false} />
    <Disc cls="bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900">
      <ShieldCheck size={24} />
    </Disc>
    <Text className="mt-1 text-sm font-bold text-slate-900 dark:text-slate-50">{data.title}</Text>
    <Text className="text-[11px] text-slate-500 dark:text-slate-400">{data.subtitle}</Text>
  </Frame>
);

export const OrgNode = ({ data }: NodeProps<OrgFlowNode>) => (
  <Frame data-org={data.name} className="w-[176px]">
    <Handles />
    <Disc cls="bg-indigo-600 text-white">
      <Building2 size={22} />
    </Disc>
    <Text className="mt-1 text-sm font-bold text-slate-900 dark:text-slate-50">{data.name}</Text>
    <Text className="text-[11px] text-slate-500 dark:text-slate-400">
      {data.locations} location{data.locations === 1 ? "" : "s"} · {data.switches} switch{data.switches === 1 ? "" : "es"}
    </Text>
  </Frame>
);

export const GroupNode = ({ data }: NodeProps<GroupFlowNode>) => (
  <Frame data-group={data.label} className={`w-[176px] ${data.selected ? "" : "opacity-75"}`}>
    <Handles />
    <Disc cls="bg-sky-600 text-white">
      <MapPin size={22} />
    </Disc>
    <Text className="mt-1 text-sm font-bold text-slate-900 dark:text-slate-50">{data.label}</Text>
    <Text className="text-[11px] text-slate-500 dark:text-slate-400">
      {data.selected ? `${data.switches} switch${data.switches === 1 ? "" : "es"}` : "Outside this selection"}
      {data.note && <> · {data.note}</>}
    </Text>
  </Frame>
);

// Cisco-style switch drawing: a slim box with four arrows. The fill is the same for every switch;
// the status is written under the name (and the dot), never implied by the colour of the icon.
const SwitchIcon = () => (
  <svg viewBox="0 0 72 44" width="64" height="40" aria-hidden="true">
    <path d="M6 14 L16 4 H70 L60 14 Z" fill="#5da9e9" />
    <path d="M60 14 L70 4 V30 L60 40 Z" fill="#1b5e9b" />
    <rect x="2" y="14" width="58" height="26" rx="2" fill="#2f86d6" />
    <g stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none">
      <path d="M12 22 H28 M24 18 L28 22 L24 26" />
      <path d="M50 22 H34 M38 18 L34 22 L38 26" />
      <path d="M12 32 H28 M24 28 L28 32 L24 36" />
      <path d="M50 32 H34 M38 28 L34 32 L38 36" />
    </g>
  </svg>
);

const STATUS_TEXT: Record<string, string> = {
  online: "text-emerald-600 dark:text-emerald-400",
  offline: "text-red-600 dark:text-red-400",
  rebooting: "text-amber-600 dark:text-amber-400",
  unknown: "text-slate-500 dark:text-slate-400",
};

export const SwitchNode = ({ data, selected }: NodeProps<SwitchFlowNode>) => {
  const n = data.node;
  const st = statusKey(n.status);
  const lastKnown = n.endpoints.stale || n.status !== "online";
  return (
    <Frame data-node={n.name} data-kind="switch" selected={selected} highlighted={data.highlighted} dimmed={data.dimmed} className={`w-[168px] ${n.outsideSelection ? "opacity-70" : ""}`}>
      <Handles />
      <div className="relative">
        <SwitchIcon />
        <span className={`absolute -top-1 -right-2 w-3 h-3 rounded-full border-2 border-white dark:border-slate-900 ${STATUS_DOT[st]}`} title={`Status: ${n.status}`} />
        {n.activeAlarms > 0 && (
          <span className="absolute -top-1 -left-4 flex items-center gap-0.5 px-1 rounded bg-red-100 dark:bg-red-900/50 text-red-700 dark:text-red-300 text-[10px]" title={`${n.activeAlarms} active alarm(s)`}>
            <AlertTriangle size={9} /> {n.activeAlarms}
          </span>
        )}
      </div>
      <Text className="mt-1 text-[13px] font-bold text-slate-900 dark:text-slate-50"><span title={n.name}>{n.name}</span></Text>
      <Text className="text-[11px] text-slate-500 dark:text-slate-400">{n.model || "Model unknown"}</Text>
      <Text className="text-[11px] font-mono text-slate-400 dark:text-slate-500">{n.ipAddress ?? "No IP"}</Text>
      <Text className="text-[11px]">
        <span className={`font-semibold capitalize ${STATUS_TEXT[st]}`}>{n.status}</span>
        <span
          data-endpoints
          className="text-slate-500 dark:text-slate-400"
          title={`${n.endpoints.entries} MAC address(es) learned on this switch (from its MAC table, updated ${formatWhen(n.endpoints.updatedAt)}). A learned MAC does not prove a directly connected device.`}
        >
          {" "}· {n.endpoints.entries} MAC{n.endpoints.entries > 0 && lastKnown ? " (last known)" : ""}
        </span>
        {n.lldp === "not-supported" && <span className="text-slate-400"> · No LLDP</span>}
      </Text>
    </Frame>
  );
};

export const StubNode = ({ data, selected }: NodeProps<StubFlowNode>) => {
  const n = data.node;
  return (
    <Frame data-node={n.label} data-kind={n.kind} selected={selected} highlighted={data.highlighted} dimmed={data.dimmed} className="w-[156px]">
      <Handles />
      <Disc dashed cls="border-slate-400 dark:border-slate-500 bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400">
        <HelpCircle size={22} />
      </Disc>
      <Text className="mt-1 text-[13px] font-bold text-slate-700 dark:text-slate-200"><span title={n.label}>{n.label}</span></Text>
      <Text className="text-[10px] text-slate-500 dark:text-slate-400">
        {stubKindLabel(n.kind)} ({stubSourceNote})
      </Text>
      {n.mgmtIp && <Text className="text-[11px] font-mono text-slate-400 dark:text-slate-500">{n.mgmtIp}</Text>}
    </Frame>
  );
};

// One leaf per port with learned MAC addresses (a count from the switch's MAC table). Clicking it
// lists the MAC addresses of that port. Not a statement that a device is plugged in.
export const EndpointsNode = ({ data }: NodeProps<EndpointFlowNode>) => {
  const n = data.node;
  const body = (
    <>
      <Monitor size={30} className="text-violet-600 dark:text-violet-400" />
      <Text className="text-[12px] font-bold text-slate-900 dark:text-slate-50">
        {n.entries} MAC{n.stale ? " ·" : ""}
      </Text>
      <Text className="text-[10px] font-mono text-slate-500 dark:text-slate-400">{n.port ? shortPort(n.port) : `+${n.morePorts} ports`}</Text>
    </>
  );
  return (
    <Frame data-node={`${n.deviceName} endpoints`} data-kind="endpoints" dimmed={data.dimmed} className="w-[96px]">
      <Handles bottom={false} />
      {n.port ? (
        <button
          type="button"
          data-endpoint-port={n.port}
          className="nodrag flex flex-col items-center rounded-lg hover:bg-violet-50 dark:hover:bg-violet-900/20"
          title={`${n.entries} MAC address(es) learned on ${shortPort(n.port)} (MAC table, not a direct link)${n.stale ? " · last known" : ""} — click to list them`}
          onClick={(e) => {
            e.stopPropagation();
            data.onOpenPort(n.deviceId, n.deviceName, n.port!);
          }}
        >
          {body}
        </button>
      ) : (
        <div className="flex flex-col items-center" title={`${n.entries} more MAC address(es) on ${n.morePorts} other port(s)`}>{body}</div>
      )}
    </Frame>
  );
};

// Hierarchy line (viewer → organization → location → switch) and the dashed "MAC table" line from a
// switch to its endpoint leaves: straight, with an arrow towards the child. Neither is an LLDP link.
export const TreeEdge = ({ id, sourceX, sourceY, targetX, targetY, markerEnd, data }: EdgeProps<TreeFlowEdge>) => {
  const [path] = getStraightPath({ sourceX, sourceY, targetX, targetY });
  return <BaseEdge id={id} path={path} markerEnd={markerEnd} style={{ stroke: "#64748b", strokeWidth: 1.5, strokeDasharray: data?.variant === "mac" ? "5 4" : undefined }} />;
};

// ── Links ────────────────────────────────────────────────────────────────────────────────

const portText = (port: string | null) => (port ? shortPort(port) : "?");

const Label = ({ x, y, dimmed, children, className = "" }: { x: number; y: number; dimmed: boolean; children: React.ReactNode; className?: string }) => (
  <div
    className={`absolute pointer-events-none text-[10px] font-mono px-1 rounded ${className} ${dimmed ? "opacity-20" : ""}`}
    style={{ transform: `translate(-50%, -50%) translate(${x}px, ${y}px)` }}
  >
    {children}
  </div>
);

export const LinkEdge = ({ id, sourceX, sourceY, targetX, targetY, data, selected }: EdgeProps<LinkFlowEdge>) => {
  const [hover, setHover] = useState(false);
  const lane = data?.lane ?? 0;
  let [path, labelX, labelY] = getStraightPath({ sourceX: sourceX + lane, sourceY, targetX: targetX + lane, targetY });
  const route = data?.route ?? null;
  if (route) {
    // Out of the source (downwards), along the free gap between rows, up/down the outer margin,
    // along the gap above the target, into the target.
    const mx = route.marginX;
    const sx = sourceX + lane;
    const tx = targetX + lane;
    const y1 = sourceY + 30 + route.slot * 7;
    const y2 = targetY - 30 - route.slot * 7;
    path = `M ${sx} ${sourceY} V ${y1} H ${mx} V ${y2} H ${tx} V ${targetY}`;
    labelX = mx;
    labelY = (y1 + y2) / 2;
  }
  if (!data) return <BaseEdge id={id} path={path} />;
  const e = data.edge;
  const tone = edgeTone(e);
  const stroke = TONE_STROKE[tone];
  const width = edgeWidth(e);
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        style={{
          stroke: e.crossOrganization ? "#9333ea" : stroke.color,
          strokeWidth: selected || hover ? width + 1.5 : width,
          strokeDasharray: stroke.dash,
          strokeLinecap: tone === "last-known" ? "round" : undefined,
          opacity: data.dimmed ? 0.12 : 1,
        }}
      />
      <path
        d={path}
        fill="none"
        stroke="transparent"
        strokeWidth={18}
        data-edge-hit={e.id}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        style={{ cursor: "pointer" }}
      />
      <EdgeLabelRenderer>
        <Label x={sourceX + lane} y={sourceY + 14} dimmed={data.dimmed} className="bg-gray-100 dark:bg-slate-700 text-gray-600 dark:text-gray-300">
          {portText(e.sourcePort)}
        </Label>
        <Label x={targetX + lane} y={targetY - 14} dimmed={data.dimmed} className="bg-gray-100 dark:bg-slate-700 text-gray-600 dark:text-gray-300">
          {portText(e.targetPort)}
        </Label>
        {(e.stale || e.lastKnown || e.crossOrganization) && (
          <Label x={labelX} y={labelY} dimmed={data.dimmed} className="font-sans flex gap-1">
            {e.crossOrganization && <span className="px-1 rounded bg-purple-100 dark:bg-purple-900/40 text-purple-700 dark:text-purple-300">Other org</span>}
            {e.lastKnown && <span className="px-1 rounded bg-slate-200 dark:bg-slate-600 text-slate-700 dark:text-slate-200">Last known</span>}
            {e.stale && <span className="px-1 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300">Stale</span>}
          </Label>
        )}
        {hover && (
          <div
            data-edge-tip={e.id}
            className="absolute pointer-events-none z-50 w-64 rounded-lg border border-gray-200 dark:border-slate-600 bg-white dark:bg-slate-800 p-2.5 text-[11px] text-gray-700 dark:text-gray-200 shadow-lg"
            style={{ transform: `translate(-50%, 12px) translate(${labelX}px, ${labelY}px)` }}
          >
            <p className="font-semibold">{data.sourceLabel} ↔ {data.targetLabel}</p>
            <p>{portText(e.sourcePort)} ↔ {portText(e.targetPort)}</p>
            <p>LLDP last seen {formatAge(e.lastSeen)} ({formatWhen(e.lastSeen)})</p>
            <p>
              {stroke.name}
              {e.lastKnown ? " · a switch on this link is not online" : ""}
            </p>
            {e.localPorts.map((p) => (
              <p key={`${p.deviceId}:${p.port}`}>
                {shortPort(p.port)}: {p.status} · {formatRate(p.rxBps)} rx / {formatRate(p.txBps)} tx
              </p>
            ))}
            <p className="text-gray-500 dark:text-gray-400">Click the link for details.</p>
          </div>
        )}
      </EdgeLabelRenderer>
    </>
  );
};
