import { Search, X } from "lucide-react";
import type { TopologyOverview } from "../../services/topologyApi";
import {
  DETAIL_LOAD_CAP,
  NO_FILTERS,
  filtersActive,
  needsDeviceDetail,
  type EndpointFilter,
  type Filters,
  type LinkFilter,
  type Selection,
  type StatusFilter,
} from "./hierarchyModel";

const control =
  "text-sm border border-gray-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100 px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-60";

const Field = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <label className="flex flex-col gap-1 text-[11px] uppercase tracking-wide text-gray-500 dark:text-gray-400">
    {label}
    {children}
  </label>
);

// Organization and location here are the same thing as clicking in the tree: both set the selection.
const TopologyFilters = ({
  overview,
  selection,
  onSelection,
  filters,
  onFilters,
  detailNotice,
  showDetailNotice = true,
}: {
  overview: TopologyOverview;
  selection: Selection;
  onSelection: (s: Selection) => void;
  filters: Filters;
  onFilters: (f: Filters) => void;
  detailNotice: "none" | "loading" | "too-many";
  // The Hierarchy tab reads the devices of each location to apply device-level filters and says so.
  showDetailNotice?: boolean;
}) => {
  const orgs = overview.organizations;
  const org = orgs.find((o) => o.id === selection.organizationId) ?? null;
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => onFilters({ ...filters, [k]: v });
  const singleOrg = orgs.length === 1;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Search">
          <div className="relative">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 dark:text-gray-500" />
            <input
              data-filter="search"
              value={filters.search}
              onChange={(e) => set("search", e.target.value)}
              placeholder="Org, location, switch, IP, MAC"
              className={`${control} pl-8 w-64`}
            />
          </div>
        </Field>
        <Field label="Organization">
          <select
            data-filter="organization"
            className={control}
            disabled={singleOrg}
            value={singleOrg ? (orgs[0]?.id ?? "") : (selection.organizationId ?? "")}
            onChange={(e) => onSelection({ organizationId: e.target.value || null, locationId: null })}
          >
            {!singleOrg && <option value="">All organizations</option>}
            {orgs.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Location">
          <select
            data-filter="location"
            className={control}
            disabled={!org && !singleOrg}
            value={selection.locationId ?? ""}
            onChange={(e) =>
              onSelection({ organizationId: org?.id ?? orgs[0]?.id ?? null, locationId: e.target.value || null })
            }
          >
            <option value="">All locations</option>
            {(org ?? (singleOrg ? orgs[0] : null))?.locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label} ({l.counts.switches})
              </option>
            ))}
          </select>
        </Field>
        <Field label="Status">
          <select data-filter="status" className={control} value={filters.status} onChange={(e) => set("status", e.target.value as StatusFilter)}>
            <option value="all">Any status</option>
            <option value="online">Online</option>
            <option value="offline">Offline</option>
            <option value="unknown">Unknown</option>
          </select>
        </Field>
        <Field label="LLDP links">
          <select data-filter="links" className={control} value={filters.links} onChange={(e) => set("links", e.target.value as LinkFilter)}>
            <option value="all">Any</option>
            <option value="fresh">Has a recently seen link</option>
            <option value="stale">Only stale links</option>
            <option value="none">No LLDP link seen</option>
          </select>
        </Field>
        <Field label="Endpoints">
          <select data-filter="endpoints" className={control} value={filters.endpoints} onChange={(e) => set("endpoints", e.target.value as EndpointFilter)}>
            <option value="all">Any</option>
            <option value="with">With learned MACs</option>
          </select>
        </Field>
        {filtersActive(filters) && (
          <button
            type="button"
            data-filter="clear"
            onClick={() => onFilters(NO_FILTERS)}
            className="flex items-center gap-1 text-sm px-3 py-2 rounded-lg border border-gray-300 dark:border-slate-600 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-slate-700"
          >
            <X size={14} /> Clear filters
          </button>
        )}
      </div>
      {showDetailNotice && (needsDeviceDetail(filters) || detailNotice === "too-many") && (
        <p data-notice={detailNotice} className="text-xs text-gray-500 dark:text-gray-400">
          {detailNotice === "too-many"
            ? `This filter needs the devices of each location, and more than ${DETAIL_LOAD_CAP} locations match. Choose an organization or a location to apply it; until then only organization and location names are searched.`
            : detailNotice === "loading"
              ? "Reading the devices of the matching locations..."
              : "Device-level filters use the devices of each matching location."}
        </p>
      )}
    </div>
  );
};

export default TopologyFilters;
