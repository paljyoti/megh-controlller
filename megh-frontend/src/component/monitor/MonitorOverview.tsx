import type { TelemetryData } from "../../types/device";
import DeviceInfoTab from "../DeviceInfoTab";
import { Panel, DataTable, NA, bytes, count, text, useMonitor } from "./MonitorShared";

const isPhysicalPort = (name: string) => /^(ten)?gigabitEthernet/i.test(name);

// System gauges come from MQTT telemetry (the switch's own CLI has no verified CPU/memory/
// temperature command). The port table is read live from the switch; if the live read is not
// available for this model, the last telemetry snapshot is shown instead, clearly labelled.
const MonitorOverview = ({ telemetry, deviceId }: { telemetry: TelemetryData | null; deviceId?: string }) => {
  const hook = useMonitor(deviceId, "ports");
  const live = hook.state.status === "ok";
  const telemetryPorts = (telemetry?.interfaceStats ?? []).filter((s) => isPhysicalPort(s.port));

  return (
    <div className="space-y-6">
      <section>
        <h3 className="mb-3 text-base font-semibold text-gray-800 dark:text-gray-100">System Monitoring</h3>
        {telemetry ? (
          <DeviceInfoTab telemetry={telemetry} />
        ) : (
          <div className="rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-6 text-sm text-gray-500 dark:text-gray-400">
            CPU, memory and temperature: {NA} (no telemetry received from this device yet).
          </div>
        )}
        {telemetry?.timestamp && (
          <p className="mt-2 text-xs text-gray-400 dark:text-gray-500">
            Telemetry snapshot: {new Date(telemetry.timestamp).toLocaleString()}
          </p>
        )}
      </section>

      <section>
        <Panel title="Port Information" hook={hook}>
          {(d) => (
            <DataTable
              headers={["Port", "Link", "Reason", "Type", "Speed", "Duplex", "Flow Ctrl", "Autoneg", "Port Channel", "RX Bytes", "TX Bytes", "RX Packets", "TX Packets"]}
              rows={d.ports.map((p) => [
                p.port, text(p.status), text(p.reason), text(p.mediaType), text(p.speed), text(p.duplex),
                text(p.flowControl), text(p.autoneg), text(p.portChannel),
                bytes(p.counters?.octetsRx), bytes(p.counters?.octetsTx),
                count(p.counters?.packetsRx), count(p.counters?.packetsTx),
              ])}
              empty="The switch reported no physical ports"
            />
          )}
        </Panel>

        {!live && hook.state.status !== "loading" && (
          <div className="mt-4 space-y-2">
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Live port data is unavailable, so the last telemetry snapshot is shown instead (not live).
            </p>
            <DataTable
              headers={["Port", "Link", "RX Bytes", "TX Bytes", "RX Packets", "TX Packets"]}
              rows={telemetryPorts.map((s) => [s.port, text(s.status), bytes(s.rxBytes), bytes(s.txBytes), count(s.rxPackets), count(s.txPackets)])}
              empty="No port data available"
            />
          </div>
        )}
      </section>
    </div>
  );
};

export default MonitorOverview;
