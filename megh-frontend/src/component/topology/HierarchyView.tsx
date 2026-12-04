import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronRight, Network, RefreshCw } from "lucide-react";
import { topologyApi, type OverviewLocation, type OverviewOrganization, type TopologyOverview } from "../../services/topologyApi";
import TopologyKpis from "./TopologyKpis";
import TopologyFilters from "./TopologyFilters";
import OrgTree from "./OrgTree";
import { DevicesTable, LocationsTable, OrganizationsTable } from "./HierarchyTables";
import { useLocationDetails, type LocationRef } from "./useLocationDetails";
import {
  DETAIL_LOAD_CAP,
  NO_SELECTION,
  detailCandidates,
  kpiScope,
  needsDeviceDetail,
  neighborKpiLabel,
  orgVisible,
  resolveSelection,
  type Filters,
  type Selection,
} from "./hierarchyModel";

// Hierarchy tab: organization > location > switch, from stored discovery data. Nothing here sends
// a command to a switch; "Reload" only fetches the stored data again.

const AUTO_REFRESH_MS = 60 * 1000;

const refOf = (org: OverviewOrganization, loc: OverviewLocation): LocationRef => ({ id: loc.id, organizationId: org.id, key: loc.key });

const toggled = (set: ReadonlySet<string>, id: string, on?: boolean): Set<string> => {
  const next = new Set(set);
  if (on ?? !next.has(id)) next.add(id);
  else next.delete(id);
  return next;
};

const HierarchyView = ({
  selection,
  onSelectionChange,
  filters,
  onFiltersChange,
  onOpenNetwork,
}: {
  selection: Selection;
  onSelectionChange: (s: Selection) => void;
  filters: Filters;
  onFiltersChange: (f: Filters) => void;
  onOpenNetwork: () => void;
}) => {
  const [overview, setOverview] = useState<TopologyOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloading, setReloading] = useState(false);
  const [error, setError] = useState("");
  const [expandedOrgs, setExpandedOrgs] = useState<Set<string>>(new Set());
  const [expandedLocs, setExpandedLocs] = useState<Set<string>>(new Set());
  const [focusedDeviceId, setFocusedDeviceId] = useState<string | null>(null);
  const { details, ensure, refresh, reset } = useLocationDetails();

  const load = useCallback(async (opts: { auto: boolean }) => {
    try {
      const res = await topologyApi.getOverview();
      setOverview(res.data.data);
      setError("");
      if (opts.auto) refresh(); // keep the opened locations current
    } catch (err) {
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(message || "Failed to load the topology overview");
    } finally {
      setLoading(false);
      setReloading(false);
    }
  }, [refresh]);

  useEffect(() => {
    load({ auto: false });
    const t = setInterval(() => load({ auto: true }), AUTO_REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  const handleReload = () => {
    setReloading(true);
    reset();
    load({ auto: false });
  };

  const { org: selOrg, loc: selLoc } = resolveSelection(overview, selection);

  // A selection that no longer exists (an organization or location disappeared) falls back to "all".
  useEffect(() => {
    if (overview && selection.organizationId && !selOrg) onSelectionChange(NO_SELECTION);
    else if (overview && selection.locationId && !selLoc) onSelectionChange({ organizationId: selection.organizationId, locationId: null });
  }, [overview, selection, selOrg, selLoc, onSelectionChange]);

  // Read the switches of every opened or selected location.
  useEffect(() => {
    if (!overview) return;
    for (const org of overview.organizations)
      for (const loc of org.locations) if (expandedLocs.has(loc.id) || selection.locationId === loc.id) ensure(refOf(org, loc));
  }, [overview, expandedLocs, selection.locationId, ensure]);

  // Filters on switches (and a switch-name search) need the switches of the matching locations.
  const candidates = useMemo(
    () => (overview && needsDeviceDetail(filters) ? detailCandidates(overview, selection, filters) : []),
    [overview, selection, filters],
  );
  const tooMany = candidates.length > DETAIL_LOAD_CAP;
  useEffect(() => {
    if (tooMany) return;
    for (const c of candidates) ensure(refOf(c.org, c.loc));
  }, [candidates, tooMany, ensure]);

  const wantsDetail = overview !== null && needsDeviceDetail(filters);
  const detailNotice: "none" | "loading" | "too-many" = !wantsDetail
    ? "none"
    : tooMany
      ? "too-many"
      : candidates.some((c) => !details[c.loc.id] || details[c.loc.id]?.state === "loading")
        ? "loading"
        : "none";
  // While more locations match than can be read, the device-level part of the filters is not
  // applied (the search only looks at names) and the notice above says so.
  const effectiveFilters: Filters = tooMany ? { ...filters, links: "all", endpoints: "all", labelsOnly: true } : filters;

  const select = (next: Selection, deviceId: string | null = null) => {
    onSelectionChange(next);
    setFocusedDeviceId(deviceId);
    if (next.organizationId) setExpandedOrgs((s) => toggled(s, next.organizationId!, true));
    if (next.locationId) setExpandedLocs((s) => toggled(s, next.locationId!, true));
  };

  const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  if (loading) return <div className="p-6 text-gray-400 dark:text-gray-500">Loading...</div>;

  const role = overview?.viewer.role ?? "";
  const neighborLabel = neighborKpiLabel(role);
  const globalLabel = role === "SUPERADMIN" ? "Global network" : "Your network";

  return (
    <div className="p-6 space-y-4" data-view="hierarchy">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold flex items-center gap-2 text-gray-800 dark:text-gray-100">
            <Network size={22} /> Network hierarchy
          </h1>
          {overview && (
            <p className="text-gray-500 dark:text-gray-400 text-sm">
              {overview.totals.switches} switch{overview.totals.switches === 1 ? "" : "es"} · {overview.totals.locations} location
              {overview.totals.locations === 1 ? "" : "s"} · stored discovery data as of {fmtTime(overview.generatedAt)} · LLDP is polled every{" "}
              {Math.round(overview.timing.lldpPollIntervalMs / 60000)} min
            </p>
          )}
        </div>
        <button
          type="button"
          data-action="reload"
          onClick={handleReload}
          disabled={reloading}
          title="Fetch the stored data again. Nothing is sent to the switches."
          className="flex items-center gap-1.5 text-sm px-3.5 py-2 rounded-full border border-gray-300 dark:border-slate-600 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-slate-700 disabled:opacity-60"
        >
          <RefreshCw size={15} className={reloading ? "animate-spin" : ""} /> Reload
        </button>
      </div>

      {error && <p className="text-red-500 text-sm" data-error>{error}</p>}

      {overview && overview.organizations.length === 0 && !error && (
        <div data-empty className="rounded-xl border border-dashed border-gray-300 dark:border-slate-600 p-10 text-center text-sm text-gray-500 dark:text-gray-400">
          No organization with registered devices is visible to your account yet.
        </div>
      )}

      {overview && overview.organizations.length > 0 && (
        <>
          <TopologyKpis scope={kpiScope(overview, selOrg, selLoc)} role={role} />

          <TopologyFilters
            overview={overview}
            selection={selection}
            onSelection={(s) => select(s)}
            filters={filters}
            onFilters={onFiltersChange}
            detailNotice={detailNotice}
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
          <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1 text-sm text-gray-500 dark:text-gray-400" data-breadcrumb>
            <button type="button" className="hover:underline" onClick={() => select(NO_SELECTION)}>{globalLabel}</button>
            {selOrg && (
              <>
                <ChevronRight size={14} />
                <button type="button" className="hover:underline" onClick={() => select({ organizationId: selOrg.id, locationId: null })}>{selOrg.name}</button>
              </>
            )}
            {selOrg && selLoc && (
              <>
                <ChevronRight size={14} />
                <span className="text-gray-700 dark:text-gray-200 font-medium">{selLoc.label}</span>
              </>
            )}
          </nav>
          <button
            type="button"
            data-action="open-network"
            disabled={!selOrg && overview.organizations.length > 1}
            onClick={onOpenNetwork}
            title={!selOrg && overview.organizations.length > 1 ? "Choose an organization first" : "Draw the LLDP links of this selection"}
            className="flex items-center gap-1.5 text-sm px-3.5 py-1.5 rounded-full border border-blue-300 dark:border-blue-700 text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-900/20 disabled:opacity-50"
          >
            <Network size={15} /> View physical network
          </button>
          </div>

          <div className="grid gap-4 lg:grid-cols-[19rem_1fr]">
            <aside className="rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-2 max-h-[70vh] overflow-auto" aria-label="Organizations">
              <OrgTree
                overview={overview}
                filters={effectiveFilters}
                selection={selection}
                expandedOrgs={expandedOrgs}
                expandedLocs={expandedLocs}
                details={details}
                focusedDeviceId={focusedDeviceId}
                onToggleOrg={(id) => setExpandedOrgs((s) => toggled(s, id))}
                onToggleLoc={(id) => setExpandedLocs((s) => toggled(s, id))}
                onSelectOrg={(id) => select({ organizationId: id, locationId: null })}
                onSelectLoc={(o, l) => select({ organizationId: o.id, locationId: l.id })}
                onSelectDevice={(o, l, deviceId) => select({ organizationId: o.id, locationId: l.id }, deviceId)}
              />
            </aside>

            <section className="min-w-0" aria-label="Selection">
              {selOrg && selLoc ? (
                <DevicesTable org={selOrg} loc={selLoc} detail={details[selLoc.id]} filters={effectiveFilters} focusedDeviceId={focusedDeviceId} />
              ) : selOrg ? (
                <LocationsTable
                  org={selOrg}
                  filters={effectiveFilters}
                  details={details}
                  neighborLabel={neighborLabel}
                  onSelect={(l) => select({ organizationId: selOrg.id, locationId: l.id })}
                />
              ) : (
                <OrganizationsTable
                  organizations={overview.organizations.filter((o) => orgVisible(o, effectiveFilters, (id) => details[id]))}
                  neighborLabel={neighborLabel}
                  onSelect={(id) => select({ organizationId: id, locationId: null })}
                />
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
};

export default HierarchyView;
