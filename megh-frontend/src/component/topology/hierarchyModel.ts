import type {
  NetworkView,
  OverviewLocation,
  OverviewOrganization,
  TopologyCounts,
  TopologyOverview,
} from "../../services/topologyApi";

// Pure logic of the Hierarchy tab (no React, no network): selection, KPI scope, device rows and
// the filters. The counts come from GET /topology/overview; the devices of a location are read
// lazily from GET /topology/network when that location is opened.

export type StatusFilter = "all" | "online" | "offline" | "unknown";
export type LinkFilter = "all" | "fresh" | "stale" | "none";
export type EndpointFilter = "all" | "with";

export interface Filters {
  search: string;
  status: StatusFilter;
  links: LinkFilter;
  endpoints: EndpointFilter;
  // Set by the view (not by the user) when too many locations match to read their switches: the
  // search then only looks at organization and location names, and device-level filters are off.
  labelsOnly: boolean;
}

export const NO_FILTERS: Filters = { search: "", status: "all", links: "all", endpoints: "all", labelsOnly: false };

export const filtersActive = (f: Filters): boolean =>
  f.search.trim() !== "" || f.status !== "all" || f.links !== "all" || f.endpoints !== "all";

// organizationId / locationId are ids from the overview (a location id is `${orgId}|${key}`).
export interface Selection {
  organizationId: string | null;
  locationId: string | null;
}

export const NO_SELECTION: Selection = { organizationId: null, locationId: null };

export const statusBucket = (status: string): "online" | "offline" | "unknown" =>
  status === "online" ? "online" : status === "offline" ? "offline" : "unknown";

// ── Devices of a location ───────────────────────────────────────────────────────────────

export interface DeviceRow {
  id: string;
  name: string;
  serialNumber: string;
  model: string;
  status: string;
  ipAddress: string | null;
  macAddress: string | null;
  lldp: "supported" | "not-supported";
  activeAlarms: number;
  endpoints: { entries: number; updatedAt: string | null; stale: boolean };
  // LLDP links this switch is part of, and how many of them were not re-observed in time.
  links: { total: number; fresh: number; stale: number };
}

// The switches that belong to the selection (not the far ends of links into other locations).
export const buildDeviceRows = (view: NetworkView): DeviceRow[] => {
  const links = new Map<string, { total: number; fresh: number; stale: number }>();
  const bump = (id: string, stale: boolean) => {
    const l = links.get(id) ?? { total: 0, fresh: 0, stale: 0 };
    l.total++;
    if (stale) l.stale++;
    else l.fresh++;
    links.set(id, l);
  };
  for (const e of view.edges) {
    bump(e.source, e.stale);
    if (e.targetKind === "switch") bump(e.target, e.stale);
  }
  const rows: DeviceRow[] = [];
  for (const n of view.nodes) {
    if (n.kind !== "switch" || n.outsideSelection) continue;
    rows.push({
      id: n.deviceId,
      name: n.name,
      serialNumber: n.serialNumber,
      model: n.model,
      status: n.status,
      ipAddress: n.ipAddress,
      macAddress: n.macAddress,
      lldp: n.lldp,
      activeAlarms: n.activeAlarms,
      endpoints: n.endpoints,
      links: links.get(n.deviceId) ?? { total: 0, fresh: 0, stale: 0 },
    });
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
};

export const linkBucket = (r: DeviceRow): "fresh" | "stale" | "none" =>
  r.links.total === 0 ? "none" : r.links.fresh > 0 ? "fresh" : "stale";

// ── Filters ──────────────────────────────────────────────────────────────────────────────

const has = (value: string | null | undefined, q: string) => (value ?? "").toLowerCase().includes(q);

export const deviceMatchesText = (r: DeviceRow, q: string): boolean =>
  has(r.name, q) || has(r.serialNumber, q) || has(r.ipAddress, q) || has(r.macAddress, q) || has(r.model, q);

export const locationLabelMatches = (org: OverviewOrganization, loc: OverviewLocation, q: string): boolean =>
  has(org.name, q) ||
  has(loc.label, q) ||
  has(loc.labelNote, q) ||
  has(loc.pincode, q) ||
  loc.addresses.sample.some((a) => has(a, q));

// Device-level filters (and a device-name search) need the devices of the location, which are
// loaded on demand. A single character only searches the labels.
export const needsDeviceDetail = (f: Filters): boolean =>
  !f.labelsOnly && (f.links !== "all" || f.endpoints !== "all" || f.search.trim().length >= 2);

export const countFor = (counts: TopologyCounts, status: Exclude<StatusFilter, "all">): number =>
  status === "online" ? counts.online : status === "offline" ? counts.offline : counts.unknownStatus;

export const rowMatchesFilters = (r: DeviceRow, f: Filters, labelMatched: boolean): boolean => {
  if (f.status !== "all" && statusBucket(r.status) !== f.status) return false;
  if (f.links !== "all" && linkBucket(r) !== f.links) return false;
  if (f.endpoints === "with" && r.endpoints.entries === 0) return false;
  const q = f.search.trim().toLowerCase();
  if (q && !labelMatched && (f.labelsOnly || !deviceMatchesText(r, q))) return false;
  return true;
};

export interface DetailLike {
  state: "loading" | "ok" | "error" | "too-large";
  rows: DeviceRow[];
}

// Is this location shown under the current filters? Counts decide the status filter; the other
// filters look at the devices once they are loaded. While they load, the location stays visible;
// if they cannot be loaded, the location is not hidden on a guess.
export const locationVisible = (
  org: OverviewOrganization,
  loc: OverviewLocation,
  f: Filters,
  detail: DetailLike | undefined,
): boolean => {
  if (f.status !== "all" && countFor(loc.counts, f.status) === 0) return false;
  const q = f.search.trim().toLowerCase();
  const labelHit = q !== "" && locationLabelMatches(org, loc, q);
  if (!needsDeviceDetail(f)) return q === "" || labelHit;
  if (!detail || detail.state !== "ok") return true;
  return detail.rows.some((r) => rowMatchesFilters(r, f, labelHit));
};

export const orgVisible = (
  org: OverviewOrganization,
  f: Filters,
  detailOf: (locationId: string) => DetailLike | undefined,
): boolean => org.locations.some((l) => locationVisible(org, l, f, detailOf(l.id)));

// Locations whose devices have to be read to apply the current filters.
export const DETAIL_LOAD_CAP = 20;

export const detailCandidates = (
  overview: TopologyOverview,
  selection: Selection,
  f: Filters,
): { org: OverviewOrganization; loc: OverviewLocation }[] => {
  const out: { org: OverviewOrganization; loc: OverviewLocation }[] = [];
  for (const org of overview.organizations) {
    if (selection.organizationId && org.id !== selection.organizationId) continue;
    for (const loc of org.locations) {
      if (selection.locationId && loc.id !== selection.locationId) continue;
      if (f.status !== "all" && countFor(loc.counts, f.status) === 0) continue;
      if (loc.counts.switches === 0) continue;
      out.push({ org, loc });
    }
  }
  return out;
};

// ── Selection and KPI scope ──────────────────────────────────────────────────────────────

export const resolveSelection = (
  overview: TopologyOverview | null,
  selection: Selection,
): { org: OverviewOrganization | null; loc: OverviewLocation | null } => {
  const org = overview?.organizations.find((o) => o.id === selection.organizationId) ?? null;
  const loc = org?.locations.find((l) => l.id === selection.locationId) ?? null;
  return { org, loc };
};

export interface KpiScope {
  organizations: number;
  locations: number;
  counts: TopologyCounts;
  label: string;
}

export const kpiScope = (
  overview: TopologyOverview,
  org: OverviewOrganization | null,
  loc: OverviewLocation | null,
): KpiScope => {
  if (org && loc) return { organizations: 1, locations: 1, counts: loc.counts, label: `${org.name} › ${loc.label}` };
  if (org) return { organizations: 1, locations: org.locations.length, counts: org.counts, label: org.name };
  const { organizations, locations, ...counts } = overview.totals;
  return { organizations, locations, counts, label: overview.viewer.role === "SUPERADMIN" ? "All organizations" : "Your network" };
};

// A user who is not a SUPERADMIN cannot tell an unmanaged device from another organization's
// device, so the same number is labelled for both.
export const neighborKpiLabel = (role: string): string =>
  role === "SUPERADMIN" ? "Unknown neighbors" : "External / unknown neighbors";

// ── Client-side paging of the tables ─────────────────────────────────────────────────────

export const TABLE_PAGE_SIZE = 25;

export const pageOf = <T>(items: readonly T[], page: number, limit = TABLE_PAGE_SIZE) => {
  const totalPages = Math.max(1, Math.ceil(items.length / limit));
  const p = Math.min(Math.max(1, page), totalPages);
  return { rows: items.slice((p - 1) * limit, p * limit), page: p, limit, totalRecords: items.length, totalPages };
};
