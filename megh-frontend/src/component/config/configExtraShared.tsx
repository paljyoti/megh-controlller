import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { api } from "../../services/api";

// Shared plumbing for the Port Mirroring / ERPS / 802.1X / MAC Auth / RADIUS / IP Source Guard
// pages. Reads are live "show" output from the switch; writes are one POST per action.

export const errMsg = (err: unknown, fallback: string) =>
  (err as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;

export const inputCls =
  "border border-gray-300 dark:border-slate-600 rounded-lg px-3 py-1.5 text-sm bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100";
export const btnCls = "px-3 py-1.5 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-60";
export const dangerBtnCls = "px-3 py-1.5 text-sm bg-red-600 text-white rounded-lg hover:bg-red-700 disabled:opacity-60";

export interface SectionData {
  supported: boolean;
  outputs: Record<string, string>;
  errors: { command: string; message: string }[];
  ranges?: { name: string; entries: string[] }[];
  relay?: { relay: string | null; verifyMac: string | null; option82: string | null };
  cable?: { interface: string; pairs: { pair: string; length: string; state: string }[] }[];
  lines?: string[];
  errdisable?: { timeoutEnabled: boolean | null; interval: number | null; causes: { name: string; enabled: boolean }[] };
  users?: { name: string; privilege: string | null }[];
  servers?: string[];
  hosts?: { name: string; ip: string; ipv6?: string; dynamic?: boolean }[];
  storm?: { port: string; broadcast: string; multicast: string; unicast: string }[];
  rateLimit?: { port: string; inLimit: string; inBurst: string; outLimit: string; outBurst: string }[];
  isolation?: { port: string; state: string }[];
  bindings?: { port: string; vlan: string; ip: string; mac: string; lease: string; type: string }[];
}

export const useSection = (deviceId: string | undefined, section: string, params?: Record<string, string | number>) => {
  const [data, setData] = useState<SectionData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const key = JSON.stringify(params ?? {});

  const refresh = useCallback(async () => {
    if (!deviceId) return;
    setLoading(true);
    setError("");
    try {
      const res = await api.getConfigExtra(deviceId, section, params);
      setData(res.data.data);
    } catch (err) {
      setError(errMsg(err, "Failed to read from the switch"));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deviceId, section, key]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return { data, loading, error, refresh };
};

export const usePortNames = (deviceId: string | undefined): string[] => {
  const [ports, setPorts] = useState<string[]>([]);
  useEffect(() => {
    if (!deviceId) return;
    api
      .getPorts(deviceId)
      .then((res) => setPorts((res.data.data.ports as { name: string }[]).map((p) => p.name)))
      .catch(() => setPorts([]));
  }, [deviceId]);
  return ports;
};

// Runs one action and reports the outcome; `onDone` is called after a success (usually refresh).
export const useActionRunner = (deviceId: string | undefined, onDone?: () => void) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const run = async (feature: string, action: string, body: Record<string, unknown>, okMessage = "Applied") => {
    if (!deviceId) return false;
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await api.runConfigExtra(deviceId, feature, action, body);
      setSuccess(okMessage);
      onDone?.();
      return true;
    } catch (err) {
      const d = (err as { response?: { data?: { data?: { failedCommand?: string } } } })?.response?.data?.data;
      setError(errMsg(err, "Switch did not accept the command") + (d?.failedCommand ? ` (${d.failedCommand})` : ""));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { run, busy, error, success };
};

export const Status = ({ error, success }: { error?: string; success?: string }) => (
  <>
    {error && <p className="text-red-500 text-sm mb-3">{error}</p>}
    {success && <p className="text-green-600 dark:text-green-400 text-sm mb-3">{success}</p>}
  </>
);

export const Card = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="mb-8">
    <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-200 mb-3">{title}</h3>
    {children}
  </div>
);

export const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="flex flex-col gap-1 text-sm text-gray-600 dark:text-gray-300">
    {label}
    {children}
  </label>
);

export const PortSelect = ({
  ports, value, onChange, placeholder = "Select port",
}: { ports: string[]; value: string; onChange: (v: string) => void; placeholder?: string }) => (
  <select value={value} onChange={(e) => onChange(e.target.value)} className={inputCls}>
    <option value="">{placeholder}</option>
    {ports.map((p) => (
      <option key={p} value={p}>{p}</option>
    ))}
  </select>
);

// Raw switch output, shown as-is when the format of a table is not parsed into columns.
export const RawOutput = ({ text }: { text?: string }) =>
  text && text.trim() ? (
    <pre className="text-xs bg-gray-50 dark:bg-slate-900 text-gray-800 dark:text-gray-200 rounded-lg p-3 overflow-x-auto whitespace-pre">{text.trim()}</pre>
  ) : (
    <p className="text-gray-400 dark:text-gray-500 text-sm">No data.</p>
  );

// Wraps a page: no device / loading / unsupported-model states in one place.
export const PageState = ({
  deviceId, loading, data, error, children,
}: { deviceId?: string; loading: boolean; data: SectionData | null; error: string; children: ReactNode }) => {
  if (!deviceId) return <p className="text-gray-400 dark:text-gray-500 text-sm">No device selected</p>;
  if (loading && !data) return <p className="text-gray-400 dark:text-gray-500 text-sm">Loading...</p>;
  if (data && data.supported === false)
    return <p className="text-gray-400 dark:text-gray-500 text-sm">This feature is not supported on this device model.</p>;
  return (
    <div>
      {error && <p className="text-red-500 text-sm mb-3">{error}</p>}
      {data?.errors?.length ? (
        <p className="text-amber-600 dark:text-amber-400 text-xs mb-3">
          Some read commands failed: {data.errors.map((e) => `${e.command} (${e.message})`).join("; ")}
        </p>
      ) : null}
      {children}
    </div>
  );
};

// Port-or-range target shared by the per-port forms.
export const targetBody = (port: string, range: string): Record<string, unknown> =>
  range.trim() ? { rangeSpec: range.trim() } : { port };
