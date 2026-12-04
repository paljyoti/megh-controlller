import { Link } from "react-router-dom";
import { RefreshCw, X } from "lucide-react";
import { formatRate, shortPort, type NetworkEdge, type NetworkStubNode, type NetworkSwitchNode, type NetworkView } from "../../services/topologyApi";
import { TONE_STROKE, edgeTone, formatAge, formatWhen, stubKindLabel, stubSourceNote } from "./networkGraphModel";

// Right panel of the Physical network: a switch (details, LLDP neighbours with their evidence,
// ports), an external / unknown device, or one link. Remote port status is never shown: only the
// local ports of the switches we poll report one.

export type DetailSelection = { type: "node" | "edge"; id: string };

const Row = ({ k, v }: { k: string; v: React.ReactNode }) => (
  <div className="flex justify-between gap-3 py-0.5">
    <dt className="text-gray-500 dark:text-gray-400 shrink-0">{k}</dt>
    <dd className="text-gray-800 dark:text-gray-100 text-right break-all">{v}</dd>
  </div>
);

const H = ({ children }: { children: React.ReactNode }) => (
  <h3 className="mt-4 mb-1 text-[11px] uppercase tracking-wide text-gray-500 dark:text-gray-400">{children}</h3>
);

const OBSERVED: Record<NetworkEdge["observedBy"], string> = {
  both: "Reported by both switches",
  "one-way": "Reported by one switch only",
  unverified: "Reported by both switches, ports could not be compared",
};

const PORT_MATCH: Record<NetworkEdge["portMatch"], string> = {
  mirrored: "The two reports name the same pair of ports.",
  unverified: "Port names are not comparable between the two reports, so they are shown as one link.",
  "single-direction": "Only one end reported this link, so the far port comes from that report alone.",
};

const Pill = ({ children, cls }: { children: React.ReactNode; cls: string }) => (
  <span className={`text-[10px] px-1.5 py-0.5 rounded ${cls}`}>{children}</span>
);

const TonePills = ({ edge }: { edge: NetworkEdge }) => (
  <>
    {edge.lastKnown && <Pill cls="bg-slate-200 dark:bg-slate-600 text-slate-700 dark:text-slate-200">Last known</Pill>}
    {edge.stale && <Pill cls="bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300">Stale</Pill>}
    {edge.crossOrganization && <Pill cls="bg-purple-100 dark:bg-purple-900/40 text-purple-700 dark:text-purple-300">Other organization</Pill>}
  </>
);

const NetworkDetailsPanel = ({
  view,
  selection,
  canRefresh,
  refreshingDeviceId,
  refreshNote,
  onClose,
  onSelect,
  onShowEndpoints,
  onRefreshDevice,
}: {
  view: NetworkView;
  selection: DetailSelection;
  canRefresh: boolean;
  refreshingDeviceId: string | null;
  refreshNote: string | null;
  onClose: () => void;
  onSelect: (s: DetailSelection) => void;
  onShowEndpoints: (deviceId: string, deviceName: string, port: string) => void;
  onRefreshDevice: (deviceId: string) => void;
}) => {
  const nodes = new Map(view.nodes.map((n) => [n.id, n]));
  const nameOf = (id: string) => {
    const n = nodes.get(id);
    return n ? (n.kind === "switch" ? n.name : n.label) : id;
  };
  const deviceName = (deviceId: string) => {
    const n = view.nodes.find((x): x is NetworkSwitchNode => x.kind === "switch" && x.deviceId === deviceId);
    return n?.name ?? deviceId;
  };

  const shell = (title: string, subtitle: string, body: React.ReactNode) => (
    <aside data-panel="details" aria-label="Details" className="rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4 text-sm overflow-auto h-full">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="font-semibold text-gray-800 dark:text-gray-100 break-words">{title}</h2>
          <p className="text-xs text-gray-500 dark:text-gray-400">{subtitle}</p>
        </div>
        <button type="button" data-action="close-details" onClick={onClose} aria-label="Close details" className="p-1 rounded hover:bg-gray-100 dark:hover:bg-slate-700 text-gray-500">
          <X size={16} />
        </button>
      </div>
      {body}
    </aside>
  );

  const edgeLine = (e: NetworkEdge, selfId: string) => {
    const far = e.source === selfId ? e.target : e.source;
    const localPort = e.source === selfId ? e.sourcePort : e.targetPort;
    const farPort = e.source === selfId ? e.targetPort : e.sourcePort;
    return (
      <li key={e.id} className="py-1.5 border-t border-gray-100 dark:border-slate-700 first:border-t-0">
        <button type="button" data-action="select-edge" className="text-left w-full" onClick={() => onSelect({ type: "edge", id: e.id })}>
          <span className="font-medium text-gray-800 dark:text-gray-100">{nameOf(far)}</span>
          <span className="block text-xs text-gray-500 dark:text-gray-400">
            {localPort ? shortPort(localPort) : "?"} ↔ {farPort ? shortPort(farPort) : "?"} · {OBSERVED[e.observedBy]}
          </span>
          <span className="block text-xs text-gray-500 dark:text-gray-400">LLDP last seen {formatAge(e.lastSeen)}</span>
          <span className="flex gap-1 mt-0.5"><TonePills edge={e} /></span>
        </button>
      </li>
    );
  };

  if (selection.type === "edge") {
    const e = view.edges.find((x) => x.id === selection.id);
    if (!e) return shell("Link", "This link is no longer in the data.", null);
    const staleAfterMs = Math.max(view.timing.lldpStaleFloorMs, (e.ttlSeconds ?? 0) * 1000);
    return shell(
      `${nameOf(e.source)} ↔ ${nameOf(e.target)}`,
      `${shortPort(e.sourcePort)} ↔ ${e.targetPort ? shortPort(e.targetPort) : "?"}`,
      <div data-details="edge">
        <div className="flex flex-wrap gap-1 mt-2">
          <Pill cls="bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300">{TONE_STROKE[edgeTone(e)].name}</Pill>
          <TonePills edge={e} />
        </div>
        <p className="mt-2 text-xs text-gray-600 dark:text-gray-300">
          {OBSERVED[e.observedBy]}. {PORT_MATCH[e.portMatch]}
        </p>
        <H>LLDP</H>
        <dl>
          <Row k="Last seen" v={`${formatAge(e.lastSeen)} (${formatWhen(e.lastSeen)})`} />
          <Row k="Advertised hold time" v={e.ttlSeconds !== null ? `${e.ttlSeconds} s` : "—"} />
          <Row k="Counted as stale after" v={`${Math.round(staleAfterMs / 60000)} min`} />
          <Row k="Far end" v={e.targetKind === "switch" ? "Registered switch" : `${stubKindLabel(e.targetKind)} (${stubSourceNote})`} />
        </dl>
        {e.lastKnown && <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">A switch on this link is not online, so this is the last connection that was seen, not a current one.</p>}
        <H>Reports ({e.observations.length})</H>
        <ul className="text-xs">
          {e.observations.map((o) => (
            <li key={`${o.deviceId}:${o.localPort}`} className="py-1 border-t border-gray-100 dark:border-slate-700 first:border-t-0">
              {deviceName(o.deviceId)} reports {shortPort(o.localPort)} ↔ {o.remotePort ? shortPort(o.remotePort) : "?"}, seen {formatAge(o.lastSeen)}
              {o.stale ? " (stale)" : ""}
            </li>
          ))}
        </ul>
        <H>Local port status</H>
        {e.localPorts.length === 0 ? (
          <p className="text-xs text-gray-500 dark:text-gray-400">No telemetry for the local port.</p>
        ) : (
          <ul className="text-xs space-y-1">
            {e.localPorts.map((p) => (
              <li key={`${p.deviceId}:${p.port}`}>
                {deviceName(p.deviceId)} {shortPort(p.port)}: {p.status} · {formatRate(p.rxBps)} rx / {formatRate(p.txBps)} tx · telemetry {p.telemetryAt ? formatAge(p.telemetryAt) : "not available"}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-1 text-[11px] text-gray-500 dark:text-gray-400">Status of the far port is not known; only switches we poll report port status.</p>
      </div>,
    );
  }

  const n = nodes.get(selection.id);
  if (!n) return shell("Node", "This node is no longer in the data.", null);

  if (n.kind !== "switch") {
    const stub: NetworkStubNode = n;
    const links = view.edges.filter((e) => e.target === stub.id || e.source === stub.id);
    return shell(
      stub.label,
      `${stubKindLabel(stub.kind)} (${stubSourceNote})`,
      <div data-details="stub">
        <dl className="mt-2">
          <Row k="System name" v={stub.systemName ?? "—"} />
          <Row k="Chassis ID" v={stub.chassisId ?? "—"} />
          <Row k="Management IP" v={stub.mgmtIp ?? "—"} />
          <Row k="Last advertised" v={`${formatAge(stub.lastSeen)} (${formatWhen(stub.lastSeen)})`} />
          <Row k="Seen by" v={stub.seenBy.map(deviceName).join(", ") || "—"} />
        </dl>
        <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
          Only what the device advertised over LLDP is shown. It is not a switch managed here, or its record is not visible to your account.
        </p>
        <H>Links ({links.length})</H>
        <ul>{links.map((e) => edgeLine(e, stub.id))}</ul>
      </div>,
    );
  }

  const sw = n;
  const links = view.edges.filter((e) => e.source === sw.id || e.target === sw.id);
  const ports = view.ports.filter((p) => p.deviceId === sw.deviceId);
  const group = view.groups.find((g) => g.id === sw.groupId);
  return shell(
    sw.name,
    `${sw.model || "Model unknown"}${sw.outsideSelection ? " · outside this selection" : ""}`,
    <div data-details="switch">
      <dl className="mt-2">
        <Row k="Status" v={<span className="capitalize">{sw.status}</span>} />
        <Row k="Serial" v={sw.serialNumber} />
        <Row k="IP address" v={sw.ipAddress ?? "—"} />
        <Row k="MAC address" v={sw.macAddress ?? "—"} />
        <Row k="Software" v={sw.softwareVersion ?? "—"} />
        <Row k="Organization" v={sw.organization.name} />
        <Row k="Location" v={group?.label ?? "—"} />
        <Row k="LLDP" v={sw.lldp === "supported" ? "Polled" : "Not polled for this model"} />
        <Row k="Active alarms" v={sw.activeAlarms} />
        <Row
          k="MAC entries"
          v={`${sw.endpoints.entries} · updated ${formatAge(sw.endpoints.updatedAt)}${sw.endpoints.stale || sw.status !== "online" ? " (last known)" : ""}`}
        />
      </dl>
      <div className="mt-3 flex flex-wrap gap-2">
        <Link to={`/devices/${sw.deviceId}`} data-action="open-device" className="text-xs px-3 py-1.5 rounded-full border border-gray-300 dark:border-slate-600 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-slate-700">
          Open device page
        </Link>
        {canRefresh && (
          <button
            type="button"
            data-action="refresh-switch"
            disabled={refreshingDeviceId !== null}
            onClick={() => onRefreshDevice(sw.deviceId)}
            className="text-xs px-3 py-1.5 rounded-full border border-gray-300 dark:border-slate-600 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-slate-700 disabled:opacity-60 flex items-center gap-1"
          >
            <RefreshCw size={12} className={refreshingDeviceId === sw.deviceId ? "animate-spin" : ""} /> Refresh this switch
          </button>
        )}
      </div>
      {refreshNote && <p className="mt-1 text-xs text-gray-500 dark:text-gray-400" data-refresh-note>{refreshNote}</p>}

      <H>LLDP neighbors ({links.length})</H>
      {links.length === 0 ? (
        <p className="text-xs text-gray-500 dark:text-gray-400">
          {sw.lldp === "supported" ? "No LLDP neighbor has been seen for this switch." : "This model is not polled for LLDP."}
        </p>
      ) : (
        <ul>{links.map((e) => edgeLine(e, sw.id))}</ul>
      )}

      <H>Ports with LLDP or learned MACs ({ports.length})</H>
      {ports.length === 0 ? (
        <p className="text-xs text-gray-500 dark:text-gray-400">No MAC entries or LLDP neighbors recorded on any port.</p>
      ) : (
        <table className="w-full text-xs" data-table="ports">
          <thead>
            <tr className="text-left text-[10px] uppercase tracking-wide text-gray-500 dark:text-gray-400">
              <th className="py-1">Port</th>
              <th className="py-1">LLDP</th>
              <th className="py-1">MACs</th>
            </tr>
          </thead>
          <tbody>
            {ports.map((p) => (
              <tr key={p.port} className="border-t border-gray-100 dark:border-slate-700 text-gray-700 dark:text-gray-200">
                <td className="py-1">{shortPort(p.port)}</td>
                <td className="py-1">{p.lldpNeighbors === null ? "—" : p.lldpNeighbors}</td>
                <td className="py-1">
                  {p.endpointEntries > 0 ? (
                    <button type="button" data-action="show-endpoints" className="text-blue-600 dark:text-blue-400 hover:underline" onClick={() => onShowEndpoints(sw.deviceId, sw.name, p.port)}>
                      {p.endpointEntries}
                      {p.endpointsStale ? " (last known)" : ""}
                    </button>
                  ) : (
                    0
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>,
  );
};

export default NetworkDetailsPanel;
