import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { api } from "../../services/api";
import type { TelemetryData } from "../../types/device";
import DeviceInfoTab from "../DeviceInfoTab";
import { NA } from "./monitorHelpers";
import SwitchFrontPanel from "./SwitchFrontPanel";

// The device reports its time as a unix epoch string ("1733900540"), which `new Date(string)`
// cannot read. Seconds and milliseconds are both accepted; anything missing or not a plausible
// date (before 2000) shows as "--".
const snapshotTime = (raw: string | number | null | undefined): string => {
  const text = raw === null || raw === undefined ? "" : String(raw).trim();
  if (!text) return "--";
  const ms = /^\d+(\.\d+)?$/.test(text) ? (Number(text) < 1e11 ? Number(text) * 1000 : Number(text)) : Date.parse(text);
  return Number.isFinite(ms) && ms >= Date.UTC(2000, 0, 1) ? new Date(ms).toLocaleString("en-US") : "--";
};

// System gauges come from MQTT telemetry (the switch's own CLI has no verified CPU/memory/
// temperature command). Port status is shown by the Switch Front Panel, read live from the switch.
// Refresh re-reads the telemetry snapshot (the same endpoint the page loads it from) and asks the
// front panel to re-read the switch, so one button updates the whole view.
const MonitorOverview = ({ telemetry, deviceId }: { telemetry: TelemetryData | null; deviceId?: string }) => {
  const [latest, setLatest] = useState<TelemetryData | null>(null);
  const [telemetryBusy, setTelemetryBusy] = useState(false);
  const [panelBusy, setPanelBusy] = useState(false);
  const [refreshSignal, setRefreshSignal] = useState(0);

  const shown = latest ?? telemetry;
  const busy = telemetryBusy || panelBusy;

  const refresh = async () => {
    if (busy) return;
    setRefreshSignal((n) => n + 1);
    if (!deviceId) return;
    setTelemetryBusy(true);
    try {
      const res = await api.getDeviceTelemetry(deviceId);
      setLatest(res.data.data.telemetry);
    } catch {
      // No newer snapshot (or it could not be read): keep what is on screen.
    } finally {
      setTelemetryBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <section>
        <div className="mb-2 flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-gray-800 dark:text-gray-100">System Monitoring</h3>
            {shown && (
              <p className="mt-0.5 text-xs text-gray-400 dark:text-gray-500">Telemetry snapshot: {snapshotTime(shown.timestamp)}</p>
            )}
          </div>
          <button
            onClick={refresh}
            disabled={busy}
            className="flex shrink-0 items-center gap-1.5 text-sm text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 disabled:opacity-50"
          >
            <RefreshCw size={14} className={busy ? "animate-spin" : ""} />
            Refresh
          </button>
        </div>
        {shown ? (
          <DeviceInfoTab telemetry={shown} />
        ) : (
          <div className="rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4 text-sm text-gray-500 dark:text-gray-400">
            CPU, memory and temperature: {NA} (no telemetry received from this device yet).
          </div>
        )}
      </section>

      <section>
        <SwitchFrontPanel deviceId={deviceId} refreshSignal={refreshSignal} onBusyChange={setPanelBusy} />
      </section>
    </div>
  );
};

export default MonitorOverview;
