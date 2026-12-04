import { useEffect, useState } from "react";
import { api } from "../../services/api";
import { Panel, DataTable, KeyValueGrid } from "./MonitorShared";
import { NA, text, useMonitor } from "./monitorHelpers";

interface StoredPort {
  name: string;
  loopDetectEnabled: boolean;
  loopDetectAction: string;
  loopDetectVlans: string | null;
}

// LIVE: global LOOP-DETECT state from "show loop-detect". The switch's per-port loop-detect state
// has no verified read command, so the per-port table below is the controller's stored
// configuration (what was last set through MEGH) and is labelled as such, not as live state.
const MonitorLoopDetectState = ({ deviceId }: { deviceId?: string }) => {
  const hook = useMonitor(deviceId, "loopdetect");
  const [stored, setStored] = useState<StoredPort[] | null>(null);
  const [storedError, setStoredError] = useState("");

  useEffect(() => {
    if (!deviceId) return;
    let cancelled = false;
    api
      .getPorts(deviceId)
      .then((res) => {
        if (!cancelled)
          setStored((res.data.data.ports as StoredPort[]).filter((p) => /^(ten)?gigabitEthernet/i.test(p.name)));
      })
      .catch(() => !cancelled && setStoredError("Failed to load stored port configuration"));
    return () => {
      cancelled = true;
    };
  }, [deviceId]);

  return (
    <div className="space-y-6">
      <Panel title="LoopDetect State" hook={hook}>
        {(d) => (
          <KeyValueGrid
            items={[
              ["Loop-detect state", text(d.global.state)],
              ["Interval", d.global.interval === null ? NA : `${d.global.interval} s`],
              ["Trap", text(d.global.trap)],
            ]}
          />
        )}
      </Panel>

      <section className="space-y-2">
        <h4 className="text-sm font-semibold text-gray-800 dark:text-gray-100">Per-port configuration (controller-stored, not live)</h4>
        <p className="text-xs text-gray-500 dark:text-gray-400">
          Values last set through MEGH. They may differ from the switch if it was changed elsewhere.
        </p>
        {storedError && <p className="text-sm text-red-500">{storedError}</p>}
        <DataTable
          headers={["Port", "Loop-Detect", "Action", "VLANs"]}
          rows={(stored ?? []).map((p) => [p.name, p.loopDetectEnabled ? "Enabled" : "Disabled", text(p.loopDetectAction), text(p.loopDetectVlans)])}
          empty={stored === null ? "Loading..." : "No port data available"}
        />
      </section>
    </div>
  );
};

export default MonitorLoopDetectState;
