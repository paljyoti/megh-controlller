import { Clock } from "lucide-react";

// Shown for Monitor features that have no verified read API or documented response format yet.
// Nothing here talks to the device — it only records what the docs say and what is missing.
const MonitorPending = ({
  title,
  command,
  gap,
}: {
  title: string;
  /** CLI command(s) named in the switch documentation, if any. */
  command?: string;
  /** What is missing before this feature can be implemented. */
  gap: string;
}) => (
  <div>
    <h3 className="text-base font-semibold text-gray-800 dark:text-gray-100">{title}</h3>
    <div className="mt-4 rounded-xl border border-dashed border-gray-300 dark:border-slate-600 p-6 text-sm text-gray-600 dark:text-gray-300">
      <div className="flex items-center gap-2 font-medium text-amber-600 dark:text-amber-400">
        <Clock size={16} />
        Pending
      </div>
      <dl className="mt-3 space-y-2">
        <div>
          <dt className="text-xs uppercase tracking-wide text-gray-400 dark:text-gray-500">Documented command</dt>
          <dd className="mt-0.5 font-mono text-xs">{command ?? "None found in the available switch documentation"}</dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-wide text-gray-400 dark:text-gray-500">Missing dependency</dt>
          <dd className="mt-0.5">{gap}</dd>
        </div>
      </dl>
    </div>
  </div>
);

export default MonitorPending;
