import { useState } from "react";
import { History, Search } from "lucide-react";
import { Navigate } from "react-router-dom";
import Pagination from "../component/Pagination";
import { useDebouncedValue, usePaginatedQuery } from "../hooks/usePaginatedQuery";
import type { PagedResponse } from "../hooks/usePaginatedQuery";
import { api, getUser } from "../services/api";

interface LoginEvent {
  id: string;
  userName: string | null;
  email: string | null;
  role: string | null;
  organizationName: string | null;
  occurredAt: string;
  status: "SUCCESSFUL" | "FAILED";
  ipAddress: string | null;
  clientInfo: string | null;
}

const columns = ["User Name", "Email", "Role", "Organization", "Login Date", "Login Time", "Status", "IP Address", "Browser / Device"];
const control = "w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-slate-600 dark:bg-slate-800 dark:text-gray-100";
const fieldLabel = "text-xs font-medium text-gray-600 dark:text-gray-300";
const cell = "whitespace-nowrap px-4 py-3";

// Date inputs and displayed timestamps use the browser's time zone. Moving the end date
// by one local calendar day includes all of that day, even across a daylight saving change.
const dayBoundary = (value: string, nextDay = false) => {
  if (!value) return "";
  const date = new Date(`${value}T00:00:00`);
  if (!Number.isFinite(date.getTime())) return "";
  if (nextDay) date.setDate(date.getDate() + 1);
  return date.toISOString();
};

function LoginHistoryTable() {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const debouncedSearch = useDebouncedValue(search.trim());
  const q = usePaginatedQuery<LoginEvent>({
    fetcher: (params) => api.getLoginHistory(params).then((res) => res.data.data as PagedResponse<LoginEvent>),
    filters: {
      search: debouncedSearch,
      status,
      from: dayBoundary(startDate),
      before: dayBoundary(endDate, true),
    },
  });

  return (
    <div className="space-y-5 p-3 sm:p-5">
      <h1 className="flex items-center gap-2 text-xl font-semibold md:text-2xl">
        <History size={24} /> Login History
      </h1>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(12rem,1fr)_repeat(3,minmax(8rem,auto))]">
        <label className="space-y-1">
          <span className={fieldLabel}>Search</span>
          <span className="relative block">
            <Search size={16} className="pointer-events-none absolute left-3 top-2.5 text-gray-400" />
            <input type="search" className={`${control} pl-9`} placeholder="User name or email"
              value={search} onChange={(e) => setSearch(e.target.value)} />
          </span>
        </label>
        <label className="space-y-1">
          <span className={fieldLabel}>Login status</span>
          <select className={control} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            <option value="SUCCESSFUL">Successful</option>
            <option value="FAILED">Failed</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className={fieldLabel}>Start date</span>
          <input type="date" className={control} max={endDate || undefined}
            value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </label>
        <label className="space-y-1">
          <span className={fieldLabel}>End date</span>
          <input type="date" className={control} min={startDate || undefined}
            value={endDate} onChange={(e) => setEndDate(e.target.value)} />
        </label>
      </div>

      <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-800">
        <table className="w-full text-left text-sm" aria-busy={q.loading}>
          <thead className="bg-gray-50 text-gray-600 dark:bg-slate-700 dark:text-gray-200">
            <tr>{columns.map((column) => <th key={column} scope="col" className={cell}>{column}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-gray-200 dark:divide-slate-700">
            {q.loading || q.error || q.rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-4 py-8 text-center text-gray-500 dark:text-gray-400">
                  {q.loading ? "Loading login history…" : q.error ? (
                    <div role="alert" className="text-red-700 dark:text-red-300">
                      {q.error}{" "}
                      <button type="button" className="font-medium underline" onClick={q.refetch}>Retry</button>
                    </div>
                  ) : "No login events found."}
                </td>
              </tr>
            ) : q.rows.map((event) => {
              const date = new Date(event.occurredAt);
              const successful = event.status === "SUCCESSFUL";
              return (
                <tr key={event.id} className="hover:bg-gray-50 dark:hover:bg-slate-700/60">
                  <td className={`${cell} font-medium`}>{event.userName ?? "—"}</td>
                  <td className={cell}>{event.email ?? "—"}</td>
                  <td className={cell}>{event.role ?? "—"}</td>
                  <td className={cell}>{event.organizationName ?? "—"}</td>
                  <td className={cell}>{date.toLocaleDateString()}</td>
                  <td className={cell}><time dateTime={event.occurredAt}>{date.toLocaleTimeString()}</time></td>
                  <td className={cell}>
                    <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${successful
                      ? "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200"
                      : "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200"}`}>
                      {successful ? "Successful" : "Failed"}
                    </span>
                  </td>
                  <td className={cell}>{event.ipAddress ?? "—"}</td>
                  <td className={cell}>{event.clientInfo ?? "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <Pagination page={q.pagination.page} limit={q.limit} totalRecords={q.pagination.totalRecords}
        totalPages={q.pagination.totalPages} onPageChange={q.setPage} onLimitChange={q.setLimit} disabled={q.loading} />
    </div>
  );
}

export default function LoginHistory() {
  const role = getUser()?.role;
  return role === "SUPERADMIN" || role === "ADMIN" ? <LoginHistoryTable /> : <Navigate to="/dashboard" replace />;
}
