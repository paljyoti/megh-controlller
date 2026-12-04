import type { TelemetryData } from "../../types/device";
import DeviceInfoTab from "../DeviceInfoTab";
import { NA } from "./monitorHelpers";
import PortStatusPanel from "./PortStatusPanel";

const isPhysicalPort = (name: string) => /^(ten)?gigabitEthernet/i.test(name);

// System gauges come from MQTT telemetry (the switch's own CLI has no verified CPU/memory/
// temperature command). Port status is read live from the switch (see PortStatusPanel); if the
// live read is not available for this model, the last telemetry snapshot is shown, clearly labelled.
const MonitorOverview = ({ telemetry, deviceId }: { telemetry: TelemetryData | null; deviceId?: string }) => {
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
        <PortStatusPanel deviceId={deviceId} telemetryPorts={telemetryPorts} />
      </section>
    </div>
  );
};

export default MonitorOverview;
