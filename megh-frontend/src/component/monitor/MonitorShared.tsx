import { useCallback, useEffect, useState, type ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import { monitorApi, type MonitorDataMap, type MonitorError, type MonitorSectionKey } from "../../services/monitorApi";

export const NA = "N/A";

export type MonitorState<T> =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "unsupported"; reason: string; model: string }
  | { status: "ok"; data: T; collectedAt: string; errors: MonitorError[] };

// Loads one Monitor section (read-only, live from the device through the backend). The request
// is not auto-repeated: each load runs the switch's show commands, so refresh is user-driven.
export function useMonitor<K extends MonitorSectionKey>(deviceId: string | undefined, section: K) {
  const [state, setState] = useState<MonitorState<MonitorDataMap[K]>>({ status: "loading" });
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!deviceId) return;
    setRefreshing(true);
    try {
      const res = await monitorApi.get(deviceId, section);
      const body = res.data.data;
      if (body.supported) {
        setState({ status: "ok", data: body.data, collectedAt: body.collectedAt, errors: body.errors });
      } else {
        setState({ status: "unsupported", reason: body.reason, model: body.model });
      }
    } catch (err) {
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setState({ status: "error", message: message || "Failed to load data from the device" });
    } finally {
      setRefreshing(false);
    }
  }, [deviceId, section]);

  useEffect(() => {
    setState({ status: "loading" });
    load();
  }, [load]);

  return { state, refreshing, reload: load };
}

// ── Formatting helpers (never invent values: anything missing is N/A) ─────────────────────
export const text = (v: string | number | null | undefined): string =>
  v === null || v === undefined || v === "" ? NA : String(v);

export const count = (v: string | null | undefined): string => {
  if (v === null || v === undefined || v === "") return NA;
  return /^\d+$/.test(v) ? BigInt(v).toLocaleString() : NA;
};

export const bytes = (v: string | null | undefined): string => {
  if (v === null || v === undefined || !/^\d+$/.test(v)) return NA;
  const n = Number(v);
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
};

export const bitsPerSec = (v: string | null | undefined): string => {
  if (v === null || v === undefined || !/^\d+$/.test(v)) return NA;
  const n = Number(v);
  if (n < 1000) return `${n} bps`;
  if (n < 1e6) return `${(n / 1e3).toFixed(1)} Kbps`;
  return `${(n / 1e6).toFixed(2)} Mbps`;
};

export const onOff = (v: boolean | null | undefined, on = "Enabled", off = "Disabled"): string =>
  v === null || v === undefined ? NA : v ? on : off;

// ── Layout pieces ────────────────────────────────────────────────────────────────────────
const box = "rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800";

export const SectionCard = ({ children }: { children: ReactNode }) => <div className={box}>{children}</div>;

export function Panel<T>({
  title,
  hook,
  note,
  children,
}: {
  title: string;
  hook: { state: MonitorState<T>; refreshing: boolean; reload: () => void };
  note?: string;
  children: (data: T) => ReactNode;
}) {
  const { state, refreshing, reload } = hook;
  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-gray-800 dark:text-gray-100">{title}</h3>
          {state.status === "ok" && (
            <p className="mt-0.5 text-xs text-gray-400 dark:text-gray-500">
              Live from device · {new Date(state.collectedAt).toLocaleString()}
            </p>
          )}
        </div>
        <button
          onClick={reload}
          disabled={refreshing}
          className="flex shrink-0 items-center gap-1.5 text-sm text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 disabled:opacity-50"
        >
          <RefreshCw size={14} className={refreshing ? "animate-spin" : ""} />
          Refresh
        </button>
      </div>

      {note && <p className="text-xs text-gray-500 dark:text-gray-400">{note}</p>}

      {state.status === "loading" && <p className="text-sm text-gray-500 dark:text-gray-400">Loading from device...</p>}
      {state.status === "error" && <p className="text-sm text-red-500">{state.message}</p>}
      {state.status === "unsupported" && (
        <div className="rounded-xl border border-dashed border-gray-300 dark:border-slate-600 p-6 text-sm text-gray-500 dark:text-gray-400">
          Not supported: {state.reason}.
        </div>
      )}
      {state.status === "ok" && (
        <>
          {state.errors.length > 0 && (
            <div className="rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 p-3 text-xs text-amber-800 dark:text-amber-300">
              Some device commands failed, so parts of this view may be missing:
              <ul className="mt-1 list-disc pl-5">
                {state.errors.map((e) => (
                  <li key={e.command}>
                    <span className="font-mono">{e.command}</span>: {e.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {children(state.data)}
        </>
      )}
    </div>
  );
}

export const KeyValueGrid = ({ items }: { items: [string, string][] }) => (
  <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
    {items.map(([k, v]) => (
      <div key={k} className={`${box} p-3`}>
        <div className="text-xs text-gray-500 dark:text-gray-400">{k}</div>
        <div className="mt-1 break-words font-semibold text-gray-800 dark:text-gray-100">{v}</div>
      </div>
    ))}
  </div>
);

export const DataTable = ({
  headers,
  rows,
  empty,
}: {
  headers: string[];
  rows: (string | number)[][];
  empty: string;
}) => (
  <div className={`overflow-x-auto ${box}`}>
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-gray-200 dark:border-slate-700 text-left text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">
          {headers.map((h) => (
            <th key={h} className="whitespace-nowrap px-4 py-3 font-medium">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="text-gray-700 dark:text-gray-200">
        {rows.length === 0 ? (
          <tr>
            <td colSpan={headers.length} className="px-4 py-6 text-center text-gray-400 dark:text-gray-500">
              {empty}
            </td>
          </tr>
        ) : (
          rows.map((r, i) => (
            <tr key={i} className="border-b border-gray-100 dark:border-slate-700/60 last:border-0">
              {r.map((c, j) => (
                <td key={j} className={`px-4 py-2.5 ${j === 0 ? "whitespace-nowrap font-medium" : ""}`}>
                  {c}
                </td>
              ))}
            </tr>
          ))
        )}
      </tbody>
    </table>
  </div>
);

// For device output whose row format has not been verified: shown verbatim, clearly labelled.
export const RawOutput = ({ title, lines, empty }: { title: string; lines: string[]; empty: string }) => (
  <div>
    <div className="mb-1 text-xs font-medium text-gray-500 dark:text-gray-400">
      {title} <span className="font-normal">(raw device output, not parsed)</span>
    </div>
    {lines.length === 0 ? (
      <p className="text-sm text-gray-400 dark:text-gray-500">{empty}</p>
    ) : (
      <pre className={`${box} overflow-x-auto p-3 text-xs text-gray-700 dark:text-gray-200`}>{lines.join("\n")}</pre>
    )}
  </div>
);
