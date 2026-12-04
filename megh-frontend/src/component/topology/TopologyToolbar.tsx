import { Search, X } from "lucide-react";
import type { OverviewOrganization, TopologyOverview } from "../../services/topologyApi";
import { NO_FILTERS, filtersActive, type Filters, type Selection, type StatusFilter } from "./hierarchyModel";

// One compact row above the graph: organization, location, status, search, and the actions
// (passed in as children). Organization and location set the same Selection as the Hierarchy view.

const control =
  "h-9 text-sm border border-gray-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100 px-2.5 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-60";

const TopologyToolbar = ({
  overview,
  organizationId,
  selection,
  onSelection,
  filters,
  onFilters,
  children,
}: {
  overview: TopologyOverview;
  // The organization that is drawn; null means all authorized organizations (a single one is implied).
  organizationId: string | null;
  selection: Selection;
  onSelection: (s: Selection) => void;
  filters: Filters;
  onFilters: (f: Filters) => void;
  children?: React.ReactNode;
}) => {
  const orgs = overview.organizations;
  const org: OverviewOrganization | null = orgs.find((o) => o.id === organizationId) ?? null;
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => onFilters({ ...filters, [k]: v });

  return (
    <div className="flex flex-wrap items-center gap-2" data-toolbar>
      <select
        data-filter="organization"
        aria-label="Organization"
        title="Organization"
        className={`${control} max-w-[11rem]`}
        disabled={orgs.length <= 1}
        value={orgs.length <= 1 ? (orgs[0]?.id ?? "") : (organizationId ?? "")}
        onChange={(e) => onSelection({ organizationId: e.target.value || null, locationId: null })}
      >
        {orgs.length > 1 && <option value="">All organizations</option>}
        {orgs.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
      <select
        data-filter="location"
        aria-label="Location"
        title="Location"
        className={`${control} max-w-[12rem]`}
        disabled={!org}
        value={selection.locationId ?? ""}
        onChange={(e) => onSelection({ organizationId: org?.id ?? null, locationId: e.target.value || null })}
      >
        <option value="">All locations</option>
        {org?.locations.map((l) => (
          <option key={l.id} value={l.id}>
            {l.label} ({l.counts.switches})
          </option>
        ))}
      </select>
      <select
        data-filter="status"
        aria-label="Switch status"
        title="Switch status"
        className={control}
        value={filters.status}
        onChange={(e) => set("status", e.target.value as StatusFilter)}
      >
        <option value="all">Any status</option>
        <option value="online">Online</option>
        <option value="offline">Offline</option>
        <option value="unknown">Unknown</option>
      </select>
      <div className="relative">
        <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 dark:text-gray-500" />
        <input
          data-filter="search"
          aria-label="Search"
          value={filters.search}
          onChange={(e) => set("search", e.target.value)}
          placeholder="Switch name, IP or MAC"
          className={`${control} pl-8 w-52`}
        />
      </div>
      {filtersActive(filters) && (
        <button
          type="button"
          data-filter="clear"
          onClick={() => onFilters(NO_FILTERS)}
          className="h-9 flex items-center gap-1 text-sm px-2.5 rounded-lg border border-gray-300 dark:border-slate-600 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-slate-700"
        >
          <X size={14} /> Clear
        </button>
      )}
      <div className="ml-auto flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
};

export default TopologyToolbar;
