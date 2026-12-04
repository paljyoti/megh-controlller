import { useState } from "react";
import { X } from "lucide-react";
import { topologyApi, shortPort, type PortEndpointsResponse } from "../../services/topologyApi";
import { useDebouncedValue, usePaginatedQuery } from "../../hooks/usePaginatedQuery";
import Pagination from "../Pagination";
import { formatAge, formatWhen } from "./networkGraphModel";

// Bottom panel of the Physical network: the MAC addresses learned on one port, one page at a time
// (GET /topology/device/:id/endpoints). A MAC entry shows where an address was learned; it is not
// a link, so nothing here draws or implies a connection.

type Meta = Pick<PortEndpointsResponse, "port" | "summary">;

const control =
  "text-sm border border-gray-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100 px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-500";

const PortEndpointsPanel = ({
  deviceId,
  deviceName,
  port,
  onClose,
}: {
  deviceId: string;
  deviceName: string;
  port: string;
  onClose: () => void;
}) => {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [vlan, setVlan] = useState("");
  const [search, setSearch] = useState("");
  const debounced = useDebouncedValue(search.trim(), 350);

  const q = usePaginatedQuery<PortEndpointsResponse["data"][number]>({
    initialLimit: 10,
    filters: { vlan, search: debounced },
    fetcher: (params) =>
      topologyApi.getPortEndpoints(deviceId, { ...params, port }).then((res) => {
        setMeta({ port: res.data.data.port, summary: res.data.data.summary });
        return { data: res.data.data.data, pagination: res.data.data.pagination };
      }),
  });

  return (
    <section
      data-panel="endpoints"
      aria-label="Endpoints on the port"
      className="rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4 space-y-3"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-gray-800 dark:text-gray-100">
            Endpoints learned on {shortPort(port)} of {deviceName}
          </h2>
          {meta && (
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {meta.summary.entries} entr{meta.summary.entries === 1 ? "y" : "ies"} · {meta.summary.distinctMacs} distinct MAC
              {meta.summary.distinctMacs === 1 ? "" : "s"} · updated {formatAge(meta.summary.updatedAt)}
              {meta.summary.stale && " · last known (older than the freshness limit)"}
            </p>
          )}
        </div>
        <button type="button" data-action="close-endpoints" onClick={onClose} aria-label="Close endpoints" className="p-1 rounded hover:bg-gray-100 dark:hover:bg-slate-700 text-gray-500">
          <X size={16} />
        </button>
      </div>

      {meta && <p className="text-xs text-gray-500 dark:text-gray-400" data-endpoint-note>{meta.port.note}</p>}

      <div className="flex flex-wrap items-center gap-2">
        <select data-filter="endpoint-vlan" className={control} value={vlan} onChange={(e) => setVlan(e.target.value)} aria-label="VLAN">
          <option value="">All VLANs</option>
          {meta?.summary.vlans.map((v) => (
            <option key={v.vlanId} value={v.vlanId}>
              VLAN {v.vlanId} ({v.entries})
            </option>
          ))}
        </select>
        <input data-filter="endpoint-search" className={`${control} w-56`} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search MAC" aria-label="Search MAC" />
      </div>

      {q.error && <p className="text-sm text-red-500">{q.error}</p>}

      <div className="overflow-x-auto">
        <table className="w-full text-sm" data-table="endpoints">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wide text-gray-500 dark:text-gray-400">
              <th className="py-1.5 pr-3">MAC</th>
              <th className="py-1.5 pr-3">VLAN</th>
              <th className="py-1.5 pr-3">Classification</th>
              <th className="py-1.5 pr-3">Last seen</th>
              <th className="py-1.5">Seen on</th>
            </tr>
          </thead>
          <tbody>
            {q.rows.map((r) => (
              <tr key={`${r.mac}:${r.vlanId}`} className="border-t border-gray-100 dark:border-slate-700 text-gray-700 dark:text-gray-200" data-row="endpoint">
                <td className="py-1.5 pr-3 font-mono text-xs">{r.mac}</td>
                <td className="py-1.5 pr-3">{r.vlanId ?? "—"}</td>
                <td className="py-1.5 pr-3">
                  {r.classificationLabel}
                  {r.registeredDevice && <span className="text-gray-500 dark:text-gray-400"> — {r.registeredDevice.name}</span>}
                </td>
                <td className="py-1.5 pr-3 whitespace-nowrap" title={formatWhen(r.lastSeen)}>
                  {formatAge(r.lastSeen)}
                  {r.stale && <span className="ml-1 text-[10px] px-1 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300">stale</span>}
                </td>
                <td className="py-1.5">{r.seenOnSwitches} switch{r.seenOnSwitches === 1 ? "" : "es"}</td>
              </tr>
            ))}
            {!q.loading && q.rows.length === 0 && !q.error && (
              <tr>
                <td colSpan={5} className="py-4 text-center text-gray-500 dark:text-gray-400">
                  No learned MAC addresses match.
                </td>
              </tr>
            )}
            {q.loading && (
              <tr>
                <td colSpan={5} className="py-4 text-center text-gray-400">
                  Loading...
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <Pagination
        page={q.pagination.page}
        limit={q.pagination.limit}
        totalRecords={q.pagination.totalRecords}
        totalPages={q.pagination.totalPages}
        onPageChange={q.setPage}
        onLimitChange={q.setLimit}
        disabled={q.loading}
      />
    </section>
  );
};

export default PortEndpointsPanel;
