import { Building2, ChevronDown, ChevronRight, MapPin, Server } from "lucide-react";
import type { NodeStatus, OverviewLocation, OverviewOrganization, TopologyOverview } from "../../services/topologyApi";
import {
  locationLabelMatches,
  locationVisible,
  orgVisible,
  rowMatchesFilters,
  type Filters,
  type Selection,
} from "./hierarchyModel";
import type { LocationDetail } from "./useLocationDetails";
import { STATUS_DOT } from "./types";

// Left panel: organization > location > switch, expandable. Clicking a name selects it (the same
// selection the filters and the tables use); the chevron only expands or collapses.

const dotFor = (status: string) => STATUS_DOT[(status as NodeStatus) in STATUS_DOT ? (status as NodeStatus) : "unknown"];

const Counts = ({ c }: { c: { switches: number; online: number; offline: number } }) => (
  <span className="ml-auto flex items-center gap-1.5 text-[11px] text-gray-500 dark:text-gray-400 shrink-0">
    <span title="switches">{c.switches}</span>
    {c.online > 0 && <span className="flex items-center gap-0.5" title="online"><span className="w-1.5 h-1.5 rounded-full bg-green-500" />{c.online}</span>}
    {c.offline > 0 && <span className="flex items-center gap-0.5" title="offline"><span className="w-1.5 h-1.5 rounded-full bg-red-500" />{c.offline}</span>}
  </span>
);

const Chevron = ({ open, onClick, label }: { open: boolean; onClick: () => void; label: string }) => (
  <button
    type="button"
    aria-expanded={open}
    aria-label={`${open ? "Collapse" : "Expand"} ${label}`}
    onClick={onClick}
    className="p-0.5 rounded text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 shrink-0"
  >
    {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
  </button>
);

const row = (selected: boolean) =>
  `flex items-center gap-1.5 rounded-md px-1.5 py-1 text-sm ${
    selected ? "bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300" : "text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-slate-700/50"
  }`;

const OrgTree = ({
  overview,
  filters,
  selection,
  expandedOrgs,
  expandedLocs,
  details,
  focusedDeviceId,
  onToggleOrg,
  onToggleLoc,
  onSelectOrg,
  onSelectLoc,
  onSelectDevice,
}: {
  overview: TopologyOverview;
  filters: Filters;
  selection: Selection;
  expandedOrgs: ReadonlySet<string>;
  expandedLocs: ReadonlySet<string>;
  details: Record<string, LocationDetail>;
  focusedDeviceId: string | null;
  onToggleOrg: (orgId: string) => void;
  onToggleLoc: (locId: string) => void;
  onSelectOrg: (orgId: string) => void;
  onSelectLoc: (org: OverviewOrganization, loc: OverviewLocation) => void;
  onSelectDevice: (org: OverviewOrganization, loc: OverviewLocation, deviceId: string) => void;
}) => {
  const q = filters.search.trim().toLowerCase();
  const orgs = overview.organizations.filter((o) => orgVisible(o, filters, (id) => details[id]));

  if (orgs.length === 0)
    return <p className="p-3 text-sm text-gray-400 dark:text-gray-500">Nothing matches the current filters.</p>;

  return (
    <ul className="space-y-0.5" role="tree" data-tree>
      {orgs.map((org) => {
        const orgOpen = expandedOrgs.has(org.id);
        const locs = org.locations.filter((l) => locationVisible(org, l, filters, details[l.id]));
        return (
          <li key={org.id} role="treeitem" aria-expanded={orgOpen} data-org={org.id}>
            <div className={row(selection.organizationId === org.id && !selection.locationId)}>
              <Chevron open={orgOpen} onClick={() => onToggleOrg(org.id)} label={org.name} />
              <Building2 size={14} className="shrink-0 text-purple-500" />
              <button type="button" onClick={() => onSelectOrg(org.id)} className="truncate text-left font-medium" title={org.name}>
                {org.name}
              </button>
              <Counts c={org.counts} />
            </div>
            {orgOpen && (
              <ul className="ml-4 border-l border-gray-200 dark:border-slate-700 pl-2 space-y-0.5" role="group">
                {locs.map((loc) => {
                  const locOpen = expandedLocs.has(loc.id);
                  const detail = details[loc.id];
                  const labelHit = q !== "" && locationLabelMatches(org, loc, q);
                  const devices = (detail?.rows ?? []).filter((r) => rowMatchesFilters(r, filters, labelHit));
                  return (
                    <li key={loc.id} role="treeitem" aria-expanded={locOpen} data-location={loc.id}>
                      <div className={row(selection.locationId === loc.id)}>
                        <Chevron open={locOpen} onClick={() => onToggleLoc(loc.id)} label={loc.label} />
                        <MapPin size={13} className="shrink-0 text-indigo-500" />
                        <button type="button" onClick={() => onSelectLoc(org, loc)} className="truncate text-left" title={loc.label}>
                          {loc.label}
                        </button>
                        <Counts c={loc.counts} />
                      </div>
                      {locOpen && (
                        <ul className="ml-4 border-l border-gray-200 dark:border-slate-700 pl-2 space-y-0.5" role="group">
                          {(!detail || detail.state === "loading") && <li className="px-2 py-1 text-xs text-gray-400">Loading switches...</li>}
                          {detail?.state === "error" && <li className="px-2 py-1 text-xs text-red-500">{detail.message}</li>}
                          {detail?.state === "too-large" && <li className="px-2 py-1 text-xs text-amber-600 dark:text-amber-400">{detail.message}</li>}
                          {detail?.state === "ok" && devices.length === 0 && <li className="px-2 py-1 text-xs text-gray-400">No switch matches.</li>}
                          {devices.map((d) => (
                            <li key={d.id} data-device={d.id}>
                              <button
                                type="button"
                                onClick={() => onSelectDevice(org, loc, d.id)}
                                className={`${row(focusedDeviceId === d.id)} w-full text-left`}
                                title={`${d.name} · ${d.status}`}
                              >
                                <Server size={12} className="shrink-0 text-gray-400" />
                                <span className="truncate">{d.name}</span>
                                <span className={`ml-auto w-2 h-2 rounded-full shrink-0 ${dotFor(d.status)}`} />
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
};

export default OrgTree;
