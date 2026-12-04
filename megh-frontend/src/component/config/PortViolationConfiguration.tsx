import { useEffect, useState } from "react";
import { Card, Field, PageState, PortSelect, Status } from "./configExtraShared";
import { btnCls, dangerBtnCls, inputCls, useActionRunner, usePortNames, useSection } from "./configExtraHelpers";

// Port Violation = error-disable. Commands (confirmed on the switch / TR guide 15.2.6-15.2.7):
//   show errdisable details               - state of every cause + auto-recovery status and interval
//   errdisable <cause> enable|disable     - which events put a port into error-disable
//   errdisable timeout enable|disable / interval - auto recovery (shared by every cause)
//   errdisable recovery interface <port>  - recover one port
// The switch has no known command that lists the errdisabled ports, so recovery is by port name.
const SERVICE_LABELS: Record<string, string> = {
  "stp-bpdu-guard": "BPDU Guard",
  "intf-up-down": "Port Up/Down",
  "port-security-violation": "Port Security",
  "loop-detect": "Loop Detect",
  "lag-mismatch": "LAG Mismatch",
  "mac-address-table-flapping": "MAC Flapping",
  "efm-remote-failure": "EFM Remote Failure",
};
const PortViolationConfiguration = ({ deviceId }: { deviceId?: string }) => {
  const { data, loading, error, refresh } = useSection(deviceId, "violation");
  const { run, busy, error: actError, success } = useActionRunner(deviceId, refresh);
  const ports = usePortNames(deviceId);
  const [enabled, setEnabled] = useState(true);
  const [interval, setIntervalS] = useState("300");
  const [port, setPort] = useState("");
  // Show what the switch currently has (auto-recovery on/off and interval).
  const ed = data?.errdisable;
  useEffect(() => {
    if (ed?.timeoutEnabled != null) setEnabled(ed.timeoutEnabled);
    if (ed?.interval != null) setIntervalS(String(ed.interval));
  }, [ed?.timeoutEnabled, ed?.interval]);

  return (
    <PageState deviceId={deviceId} loading={loading} data={data} error={error}>
      <Status error={actError} success={success} />

      <Card title="Services">
        <p className="text-xs text-gray-400 dark:text-gray-500 mb-3">
          Events that put a port into error-disable (current state is read from the switch).
        </p>
        {ed && ed.causes.length > 0 ? (
          <div className="space-y-2">
            {ed.causes.map((c) => (
              <div key={c.name} className="flex items-center gap-3">
                <span className="w-44 text-sm text-gray-700 dark:text-gray-200">{SERVICE_LABELS[c.name] ?? c.name}</span>
                <span className={`w-20 text-xs font-semibold ${c.enabled ? "text-green-600 dark:text-green-400" : "text-gray-400"}`}>{c.enabled ? "Enabled" : "Disabled"}</span>
                <button disabled={busy || c.enabled} onClick={() => run("violation", "service", { service: c.name, enabled: true }, `${SERVICE_LABELS[c.name] ?? c.name} enabled`)} className={btnCls}>Enable</button>
                <button disabled={busy || !c.enabled} onClick={() => run("violation", "service", { service: c.name, enabled: false }, `${SERVICE_LABELS[c.name] ?? c.name} disabled`)} className={dangerBtnCls}>Disable</button>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-gray-400 dark:text-gray-500 text-sm">The switch returned no error-disable details.</p>
        )}
      </Card>

      <Card title="Auto Recovery">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-200 pb-2">
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> Auto recovery
          </label>
          <Field label="Timeout interval (s, 10-1000000)">
            <input type="number" min={10} max={1000000} value={interval} disabled={!enabled} onChange={(e) => setIntervalS(e.target.value)} className={`${inputCls} w-32 disabled:opacity-50`} />
          </Field>
          <button
            disabled={busy || (enabled && !interval)}
            onClick={() => run("violation", "recovery", { enabled, ...(enabled ? { interval: Number(interval) } : {}) }, "Auto recovery updated")}
            className={btnCls}
          >
            Apply
          </button>
        </div>
        <p className="text-xs text-gray-400 dark:text-gray-500 mt-2">Shared by all errdisable features (loop detect, port security, ...) on this switch. Default 300 s.</p>
      </Card>

      <Card title="Recover Port">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Port"><PortSelect ports={ports} value={port} onChange={setPort} /></Field>
          <button disabled={busy || !port} onClick={() => run("violation", "recoverPort", { port }, `${port} recovered`)} className={dangerBtnCls}>Recover</button>
        </div>
        <p className="text-xs text-gray-400 dark:text-gray-500 mt-2">Only works while auto recovery is enabled; otherwise shut / no shut the port.</p>
      </Card>
    </PageState>
  );
};

export default PortViolationConfiguration;
