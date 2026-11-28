import { RawOutput } from "./MonitorShared";
import type { DetailState } from "./useDetailRequests";

// The explicit "load from switch" button and the status of its request.

export const LoadButton = ({ label, disabled, onClick }: { label: string; disabled: boolean; onClick: () => void }) => (
  <button
    type="button"
    data-load={label}
    disabled={disabled}
    onClick={onClick}
    className="whitespace-nowrap rounded-lg border border-blue-600 px-2.5 py-1 text-xs font-medium text-blue-600 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-blue-400 dark:text-blue-400 dark:hover:bg-slate-700"
  >
    {label}
  </button>
);

export const RequestStatus = ({ state }: { state: DetailState<unknown> | undefined }) => {
  if (!state) return null;
  if (state.status === "loading") return <p className="text-xs text-gray-500 dark:text-gray-400">Loading from device...</p>;
  if (state.status === "error") return <p className="text-xs text-red-500">{state.message}</p>;
  return (
    <div className="space-y-1">
      <p className="text-xs text-gray-400 dark:text-gray-500">Read from device · {new Date(state.collectedAt).toLocaleString()}</p>
      {state.errors.map((e) => (
        <p key={e.command} className="text-xs text-amber-700 dark:text-amber-300">
          <span className="font-mono">{e.command}</span>: {e.message}
        </p>
      ))}
    </div>
  );
};

export const RawBlock = ({ title, text }: { title: string; text: string }) => (
  <RawOutput title={title} lines={text.split("\n")} empty="" />
);
