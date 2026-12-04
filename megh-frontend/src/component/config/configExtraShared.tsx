import type { ReactNode } from "react";
import { inputCls, type SectionData } from "./configExtraHelpers";

// Components shared by the Port Mirroring / ERPS / 802.1X / MAC Auth / RADIUS / IP Source Guard pages.
// Helpers, hooks and class constants live in configExtraHelpers.ts.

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
