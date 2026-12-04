import { useState } from "react";
import type { LldpData, PortRow } from "../../services/monitorApi";
import type { TelemetryData } from "../../types/device";
import { Panel, KeyValueGrid } from "./MonitorShared";
import { bytes, count, text, useMonitor } from "./monitorHelpers";
import PortFaceplate from "./PortFaceplate";
import PortConfigSummary from "./PortConfigSummary";
import { LoadButton, RawBlock, RequestStatus } from "./DetailControls";
import { useDetailRequests, type DetailRequests } from "./useDetailRequests";
import { canLoadDetail, describePortDetail } from "./portDetail";
import {
  NOT_REPORTED, UNAVAILABLE, aggregateLacpLabel, aggregateLacpStatus, describePortConfig, findMembership, portKey,
  type PortConfigSource,
} from "./portConfig";
import { STATE_LABEL, agGroupFrom, mediaFrom, parsePortName, stateFrom, type PanelPort } from "./portLayout";

// Switch port status for Monitor → Overview. Live data comes from "show interface brief" (state,
// media, speed, duplex, aggregation group) and the "portconfig" section (aggregator type, VLAN
// membership). Port mode, VLAN defaults, LACP state and SVI addresses are read only when the user
// presses the matching button; selecting a port sends nothing. The platform's saved port settings
// are NOT used here: they are database values with defaults, not what the switch currently runs.

type TelemetryPort = TelemetryData["interfaceStats"][number];
type Neighbor = LldpData["neighbors"][number];

const identity = (name: string): [string, string][] => [
  ["Port number", text(parsePortName(name)?.port)],
  ["Interface name", name],
];

const fromLive = (p: PortRow, config: PortConfigSource): PanelPort => {
  const state = stateFrom(p.status, p.reason);
  const { agGroup, rows: configRows } = describePortConfig(p.name, agGroupFrom(p.portChannel), config);
  return {
    name: p.name,
    media: mediaFrom(p.mediaType),
    state,
    agGroup,
    trunk: null,
    l3: null,
    details: [
      ...identity(p.name),
      ["Name on switch", p.port],
      // The switch reports no separate admin column: only AD (shut down) or an up link is certain.
      ["Administrative status", state === "shutdown" ? "Shutdown (AD)" : state === "up" ? "Enabled" : "Not reported separately"],
      ["Operational status", text(p.status)],
      ["Port state", STATE_LABEL[state]],
      ["Switch reason code", text(p.reason)],
      ...(state === "error-down"
        ? ([["Error-down reason", "ED (ErrDisabled); the cause is not in this data"]] as [string, string][])
        : []),
      ["Media type", text(p.mediaType)],
      ["Speed", text(p.speed)],
      ["Duplex", text(p.duplex)],
      ["Flow control", text(p.flowControl)],
      ["Autoneg", text(p.autoneg)],
      ...configRows,
      ["RX bytes", bytes(p.counters?.octetsRx)],
      ["TX bytes", bytes(p.counters?.octetsTx)],
      ["RX packets", count(p.counters?.packetsRx)],
      ["TX packets", count(p.counters?.packetsTx)],
    ],
  };
};

// The telemetry snapshot has link status and counters only: no media, reason or aggregation.
const fromTelemetry = (s: TelemetryPort): PanelPort => ({
  name: s.port,
  media: null,
  state: stateFrom(s.status, null),
  agGroup: null,
  trunk: null,
  l3: null,
  details: [
    ...identity(s.port),
    ["Administrative status", UNAVAILABLE],
    ["Operational status", text(s.status)],
    ["Media type", UNAVAILABLE],
    ["Speed", UNAVAILABLE],
    ["Duplex", UNAVAILABLE],
    ["AG membership", UNAVAILABLE],
    ["VLAN membership", UNAVAILABLE],
    ["Port mode", NOT_REPORTED],
    ["Trunk configuration", NOT_REPORTED],
    ["L3 configuration", NOT_REPORTED],
    ["MAC address", text(s.macAddress)],
    ["RX bytes", bytes(s.rxBytes)],
    ["TX bytes", bytes(s.txBytes)],
    ["RX packets", count(s.rxPackets)],
    ["TX packets", count(s.txPackets)],
  ],
});

// Adds what the buttons have read: "Load interface details" gives a port's rows and Trunk / L3
// tags; "Check LACP" gives the partner status of the port's channel (not of the port itself).
const withDetail = (port: PanelPort, details: DetailRequests, config: PortConfigSource): PanelPort => {
  const state = details.get("portdetail", port.name);
  const loaded = describePortDetail(port.name, state?.status === "ok" ? state.data : null);
  const replaced = new Map(loaded.rows);
  if (port.agGroup) {
    replaced.set(
      aggregateLacpLabel(port.agGroup),
      aggregateLacpStatus(
        `po${port.agGroup}`,
        findMembership(config, port.name)?.group.type,
        details.get("lacp", port.agGroup),
      ),
    );
  }
  const rows = port.details
    .filter(([k]) => k !== "Configured VLANs")
    .flatMap(([k, v]): [string, string][] => {
      if (k === "Administrative status" && loaded.adminStatus) return [[k, loaded.adminStatus]];
      if (k === "Default VLAN") return [[k, replaced.get(k)!], ["Configured VLANs", replaced.get("Configured VLANs")!]];
      return [[k, replaced.get(k) ?? v]];
    });
  return { ...port, trunk: loaded.trunk, l3: loaded.l3, details: rows };
};

const PortStatusView = ({
  ports,
  neighbors,
  details,
  busy = false,
}: {
  ports: PanelPort[];
  neighbors: Neighbor[] | null;
  details?: DetailRequests; // only for live ports
  busy?: boolean;
}) => {
  const [selected, setSelected] = useState<string | null>(null);
  const neighborsOf = (name: string) => (neighbors ?? []).filter((n) => portKey(n.localPort) === portKey(name));
  const selectedPort = ports.find((p) => p.name === selected) ?? null;
  const detailState = selectedPort ? details?.get("portdetail", selectedPort.name) : undefined;
  const detailRaw =
    selectedPort && detailState?.status === "ok" ? describePortDetail(selectedPort.name, detailState.data).raw : [];

  return (
    <div className="space-y-4">
      <PortFaceplate
        ports={ports}
        selected={selected}
        onSelect={setSelected}
        neighborCount={(name) => neighborsOf(name).length}
        showNeighbors={neighbors !== null}
        classificationOnDemand={!!details}
      />

      {selectedPort ? (
        <div className="space-y-3" data-port-details>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-gray-800 dark:text-gray-100">{selectedPort.name}</h4>
            {details && canLoadDetail(selectedPort.name) && (
              <LoadButton
                label="Load interface details"
                disabled={busy}
                onClick={() => details.load("portdetail", selectedPort.name)}
              />
            )}
          </div>
          <RequestStatus state={detailState} />
          <KeyValueGrid
            items={[
              ...selectedPort.details,
              ...neighborsOf(selectedPort.name).map(
                (n, i): [string, string] => [
                  `Neighbor ${i + 1}`,
                  [n.remoteSystemName, n.remoteMgmtIp, n.remotePort, n.remoteChassisId].filter(Boolean).join(" · ") || text(null),
                ],
              ),
            ]}
          />
          {detailRaw.map((r) => (
            <RawBlock key={r.title} title={r.title} text={r.text} />
          ))}
        </div>
      ) : (
        <p className="text-center text-xs text-gray-400 dark:text-gray-500">Click a port to see its details.</p>
      )}
    </div>
  );
};

const PortStatusPanel = ({ deviceId, telemetryPorts }: { deviceId?: string; telemetryPorts: TelemetryPort[] }) => {
  const [showNeighbors, setShowNeighbors] = useState(false);
  const portsHook = useMonitor(deviceId, "ports");
  const configHook = useMonitor(deviceId, "portconfig");
  const details = useDetailRequests(deviceId); // sends nothing until a button is pressed
  // LLDP is read from the switch only while "Show connected devices" is on (no id = no request).
  const lldpHook = useMonitor(showNeighbors ? deviceId : undefined, "lldp");

  const neighbors = showNeighbors && lldpHook.state.status === "ok" ? lldpHook.state.data.neighbors : null;
  // While any switch command is pending, Refresh and the toggle stay disabled so nothing piles up.
  const busy = portsHook.refreshing || configHook.refreshing || lldpHook.refreshing || details.pending;
  // Used only with live ports, never mixed into the old telemetry snapshot.
  const config: PortConfigSource =
    configHook.state.status === "ok" ? configHook.state.data : configHook.state.status === "loading" ? "loading" : null;
  const configProblems =
    configHook.state.status === "error"
      ? [configHook.state.message]
      : configHook.state.status === "ok"
        ? [
            ...configHook.state.errors.map((e) => `${e.command}: ${e.message}`),
            ...(configHook.state.data.portChannel?.recognized === false ? ["show port-channel: output format not recognised"] : []),
            ...(configHook.state.data.vlan?.recognized === false ? ["show vlan all: output format not recognised"] : []),
          ]
        : [];

  const refreshAll = () => {
    details.clear();
    portsHook.reload();
    configHook.reload();
    if (showNeighbors) lldpHook.reload();
  };

  const note = (message: string) => <p className="text-xs text-gray-500 dark:text-gray-400">{message}</p>;
  const live = portsHook.state.status === "ok";

  return (
    <div className="space-y-4">
      <label className="flex w-fit cursor-pointer items-center gap-2 text-sm text-gray-600 dark:text-gray-300 has-[:disabled]:cursor-wait has-[:disabled]:opacity-60">
        <input
          type="checkbox"
          className="peer sr-only"
          checked={showNeighbors}
          disabled={lldpHook.refreshing || details.pending}
          onChange={(e) => setShowNeighbors(e.target.checked)}
        />
        <span className="relative h-5 w-9 rounded-full bg-gray-300 transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-4 after:w-4 after:rounded-full after:bg-white after:transition-transform peer-checked:bg-blue-600 peer-checked:after:translate-x-4 peer-focus-visible:ring-2 peer-focus-visible:ring-blue-500 dark:bg-slate-600" />
        Show connected devices
      </label>

      <Panel title="Port Status" hook={{ state: portsHook.state, refreshing: busy, reload: refreshAll }}>
        {(d) =>
          d.ports.length > 0 ? (
            <>
              <PortStatusView
                ports={d.ports.map((p) => withDetail(fromLive(p, config), details, config))}
                neighbors={neighbors}
                details={details}
                busy={busy}
              />
              {configProblems.length > 0 && (
                <div className="rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 p-3 text-xs text-amber-800 dark:text-amber-300">
                  Port channel or VLAN data could not be read, so those fields show as unavailable:
                  <ul className="mt-1 list-disc pl-5">
                    {configProblems.map((m) => (
                      <li key={m}>{m}</li>
                    ))}
                  </ul>
                </div>
              )}
              <PortConfigSummary ports={d} source={config} details={details} busy={busy} />
            </>
          ) : (
            note("The switch reported no physical ports")
          )
        }
      </Panel>

      {!live && portsHook.state.status !== "loading" && (
        <div className="space-y-3">
          {note(
            "Live port data is unavailable, so the last telemetry snapshot is shown instead (not live). It only has link up/down: shutdown, error-down, media type and aggregation cannot be shown.",
          )}
          {telemetryPorts.length > 0 ? (
            <PortStatusView ports={telemetryPorts.map(fromTelemetry)} neighbors={neighbors} />
          ) : (
            note("No port data available")
          )}
        </div>
      )}

      {showNeighbors && lldpHook.state.status === "loading" && note("Loading connected devices...")}
      {showNeighbors && (lldpHook.state.status === "error" || lldpHook.state.status === "unsupported") &&
        note("Connected device information (LLDP) is not available for this device.")}
      {neighbors && neighbors.length === 0 && note("The switch reports no LLDP neighbors that could be read.")}
    </div>
  );
};

export default PortStatusPanel;
