import { useState } from "react";
import { Link } from "react-router-dom";
import { ExternalLink } from "lucide-react";
import type { NodeStatus, OverviewLocation, OverviewOrganization, TopologyCounts } from "../../services/topologyApi";
import Pagination from "../Pagination";
import {
  linkBucket,
  locationLabelMatches,
  locationVisible,
  pageOf,
  rowMatchesFilters,
  type DeviceRow,
  type Filters,
} from "./hierarchyModel";
import type { LocationDetail } from "./useLocationDetails";
import { STATUS_DOT } from "./types";

// The centre of the Hierarchy tab: organizations, the locations of one organization, or the
// switches of one location, depending on what is selected.

const th = "px-3 py-2.5 text-left text-[11px] font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400 whitespace-nowrap";
const td = "px-3 py-2.5 align-top";
const tableBox = "overflow-x-auto rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800";
const rowCls = "border-t border-gray-100 dark:border-slate-700/60";

const Empty = ({ children }: { children: React.ReactNode }) => (
  <div className="rounded-xl border border-dashed border-gray-300 dark:border-slate-600 p-8 text-center text-sm text-gray-500 dark:text-gray-400">{children}</div>
);

// Shared page state. The page belongs to the key it was chosen under: when the rows change
// underneath (another location, a filter) the key differs and the table is on page 1 again.
function usePageState(resetKey: string) {
  const [state, setState] = useState({ key: resetKey, page: 1 });
  return [state.key === resetKey ? state.page : 1, (page: number) => setState({ key: resetKey, page })] as const;
}

const Pager = ({ total, page, onPage }: { total: number; page: number; onPage: (p: number) => void }) => {
  const p = pageOf(new Array(total), page);
  return <Pagination page={p.page} limit={p.limit} totalRecords={p.totalRecords} totalPages={p.totalPages} onPageChange={onPage} />;
};

const StatusCells = ({ c }: { c: TopologyCounts }) => (
  <>
    <td className={td}>{c.switches}</td>
    <td className={`${td} text-green-600 dark:text-green-400`}>{c.online}</td>
    <td className={`${td} text-red-600 dark:text-red-400`}>{c.offline}</td>
    <td className={td}>{c.unknownStatus}</td>
    <td className={td}>{c.unknownNeighbors}</td>
    <td className={td}>{c.learnedMacEntries.toLocaleString()}</td>
  </>
);

const statusHeads = ["Switches", "Online", "Offline", "Unknown", "Unknown neighbors", "MAC entries"];

// ── all organizations ────────────────────────────────────────────────────────────────────

export const OrganizationsTable = ({
  organizations,
  onSelect,
  neighborLabel,
}: {
  organizations: OverviewOrganization[];
  onSelect: (orgId: string) => void;
  neighborLabel: string;
}) => {
  const [page, setPage] = usePageState(String(organizations.length));
  const p = pageOf(organizations, page);
  if (organizations.length === 0) return <Empty>No organization matches the current filters.</Empty>;
  return (
    <div className="space-y-3" data-table="organizations">
      <div className={tableBox}>
        <table className="w-full text-sm text-gray-700 dark:text-gray-200">
          <thead>
            <tr>
              <th className={th}>Organization</th>
              <th className={th}>Locations</th>
              {statusHeads.map((h) => (
                <th key={h} className={th}>{h === "Unknown neighbors" ? neighborLabel : h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {p.rows.map((o) => (
              <tr key={o.id} className={`${rowCls} cursor-pointer hover:bg-gray-50 dark:hover:bg-slate-700/40`} onClick={() => onSelect(o.id)} data-row={o.id}>
                <td className={`${td} font-medium`}>
                  <button type="button" className="text-left text-blue-600 dark:text-blue-400 hover:underline" onClick={(e) => { e.stopPropagation(); onSelect(o.id); }}>
                    {o.name}
                  </button>
                </td>
                <td className={td}>{o.locations.length}</td>
                <StatusCells c={o.counts} />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager total={p.totalRecords} page={p.page} onPage={setPage} />
    </div>
  );
};

// ── the locations of one organization ────────────────────────────────────────────────────

export const LocationsTable = ({
  org,
  filters,
  details,
  onSelect,
  neighborLabel,
}: {
  org: OverviewOrganization;
  filters: Filters;
  details: Record<string, LocationDetail>;
  onSelect: (loc: OverviewLocation) => void;
  neighborLabel: string;
}) => {
  const locations = org.locations.filter((l) => locationVisible(org, l, filters, details[l.id]));
  const [page, setPage] = usePageState(`${org.id}:${locations.length}`);
  const p = pageOf(locations, page);
  if (locations.length === 0) return <Empty>No location of this organization matches the current filters.</Empty>;
  return (
    <div className="space-y-3" data-table="locations">
      <div className={tableBox}>
        <table className="w-full text-sm text-gray-700 dark:text-gray-200">
          <thead>
            <tr>
              <th className={th}>Location</th>
              {statusHeads.map((h) => (
                <th key={h} className={th}>{h === "Unknown neighbors" ? neighborLabel : h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {p.rows.map((l) => (
              <tr key={l.id} className={`${rowCls} cursor-pointer hover:bg-gray-50 dark:hover:bg-slate-700/40`} onClick={() => onSelect(l)} data-row={l.id}>
                <td className={td}>
                  <button type="button" className="text-left font-medium text-blue-600 dark:text-blue-400 hover:underline" onClick={(e) => { e.stopPropagation(); onSelect(l); }}>
                    {l.label}
                  </button>
                  <LocationNotes loc={l} />
                </td>
                <StatusCells c={l.counts} />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager total={p.totalRecords} page={p.page} onPage={setPage} />
    </div>
  );
};

export const LocationNotes = ({ loc }: { loc: OverviewLocation }) => (
  <div className="text-[11px] text-gray-500 dark:text-gray-400 space-y-0.5 mt-0.5">
    {loc.labelNote && <p>{loc.labelNote}</p>}
    {loc.addresses.sample.map((a) => (
      <p key={a} className="truncate max-w-md" title={a}>{a}</p>
    ))}
    {loc.addresses.total > loc.addresses.sample.length && <p>+ {loc.addresses.total - loc.addresses.sample.length} more address{loc.addresses.total - loc.addresses.sample.length === 1 ? "" : "es"}</p>}
  </div>
);

// ── the switches of one location ─────────────────────────────────────────────────────────

const dot = (status: string) => STATUS_DOT[(status as NodeStatus) in STATUS_DOT ? (status as NodeStatus) : "unknown"];

const linkText = (r: DeviceRow): string => {
  if (r.lldp === "not-supported") return "LLDP not supported on this model";
  if (r.links.total === 0) return "No LLDP neighbor seen";
  const stale = r.links.stale > 0 ? ` (${r.links.stale} stale)` : "";
  return `${r.links.total} link${r.links.total === 1 ? "" : "s"}${stale}`;
};

export const DevicesTable = ({
  org,
  loc,
  detail,
  filters,
  focusedDeviceId,
}: {
  org: OverviewOrganization;
  loc: OverviewLocation;
  detail: LocationDetail | undefined;
  filters: Filters;
  focusedDeviceId: string | null;
}) => {
  const q = filters.search.trim().toLowerCase();
  const labelHit = q !== "" && locationLabelMatches(org, loc, q);
  const rows = (detail?.rows ?? []).filter((r) => rowMatchesFilters(r, filters, labelHit));
  const [page, setPage] = usePageState(`${loc.id}:${rows.length}`);
  const p = pageOf(rows, page);

  return (
    <div className="space-y-3" data-table="devices">
      <div className="rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-3 text-sm">
        <p className="font-medium text-gray-800 dark:text-gray-100">{loc.label}</p>
        <LocationNotes loc={loc} />
        <p className="mt-1.5 text-[11px] text-gray-400 dark:text-gray-500">
          Switches are grouped by PIN code. That is a practical grouping, not proof that they are in the same building or site.
        </p>
      </div>
      {(!detail || detail.state === "loading") && <Empty>Loading switches...</Empty>}
      {detail?.state === "error" && <Empty><span className="text-red-500">{detail.message}</span></Empty>}
      {detail?.state === "too-large" && <Empty>{detail.message}</Empty>}
      {detail?.state === "ok" && rows.length === 0 && <Empty>No switch in this location matches the current filters.</Empty>}
      {detail?.state === "ok" && rows.length > 0 && (
        <>
          <div className={tableBox}>
            <table className="w-full text-sm text-gray-700 dark:text-gray-200">
              <thead>
                <tr>
                  {["Switch", "Model", "IP address", "Status", "LLDP", "Endpoints", "Alarms", ""].map((h) => (
                    <th key={h} className={th}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {p.rows.map((r) => (
                  <tr key={r.id} data-row={r.id} data-links={linkBucket(r)} className={`${rowCls} ${focusedDeviceId === r.id ? "bg-blue-50 dark:bg-blue-900/20" : ""}`}>
                    <td className={td}>
                      <p className="font-medium">{r.name}</p>
                      <p className="text-[11px] text-gray-500 dark:text-gray-400">{r.serialNumber}</p>
                    </td>
                    <td className={td}>{r.model}</td>
                    <td className={td}>{r.ipAddress?.split("/")[0] ?? "—"}</td>
                    <td className={td}>
                      <span className="flex items-center gap-1.5 capitalize"><span className={`w-2 h-2 rounded-full ${dot(r.status)}`} />{r.status}</span>
                    </td>
                    <td className={`${td} text-xs`}>{linkText(r)}</td>
                    <td className={td}>
                      {r.endpoints.entries.toLocaleString()}
                      {r.endpoints.entries > 0 && r.endpoints.stale && <span className="block text-[11px] text-amber-600 dark:text-amber-400">last known</span>}
                    </td>
                    <td className={td}>{r.activeAlarms}</td>
                    <td className={td}>
                      <Link to={`/devices/${r.id}`} className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline text-xs">
                        Open <ExternalLink size={12} />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager total={p.totalRecords} page={p.page} onPage={setPage} />
        </>
      )}
    </div>
  );
};
