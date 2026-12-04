import type { PrismaClient } from "@prisma/client";
import { getDeviceCapabilities } from "../../commands/deviceCommands.js";
import { buildPagination, cleanSearch, parsePagination, type PaginationMeta } from "../../utils/pagination.js";
import {
  CLASSIFICATION,
  buildEndpointContext,
  classifyEndpoint,
  macSearchFragment,
  type ClassifiedEndpoint,
} from "./endpointInventory.js";
import { LOCATION_KEY_RE, groupByLocation, type LocationGroup } from "./locationGroups.js";
import {
  buildNetworkLinks,
  stubIdentity,
  visibleRemoteId,
  type LinkDevice,
  type LinkNeighbor,
  type NetworkEdge,
  type PortStatusInfo,
  type StubNode,
} from "./networkLinks.js";
import { isSuperAdmin, networkScopeWhere, type ScopeUser } from "./topologyScope.js";
import { LLDP_POLL_INTERVAL_MS, STALE_AFTER_MS, isMacStale, lldpStaleAfterMs } from "./topologyTiming.js";

// Read-side service of the organization / location topology views. It reads the tables the
// pollers already fill (Device, Neighbor, MacEntry, Telemetry) and never sends a command to a
// switch. The database is passed in so the logic can be tested without a database or MQTT.

export type NetworkDb = Pick<PrismaClient, "device" | "neighbor" | "macEntry" | "telemetry">;
export type Viewer = ScopeUser;

export class NetworkInputError extends Error {}
export class NetworkNotFoundError extends Error {}

// A bigger selection is not drawn partially: the response says a location must be chosen.
export const MAX_SWITCHES_PER_VIEW = 300;
const TELEMETRY_CONCURRENCY = 10;

// ── Authorized devices ───────────────────────────────────────────────────────────────────

interface AuthorizedDevice {
  id: string;
  name: string;
  serialNumber: string;
  model: string;
  status: string;
  ipAddress: string | null;
  macAddress: string | null;
  softwareVersion: string | null;
  organizationId: string;
  organizationName: string;
  pincode: string | null;
  address: string | null;
  activeAlarms: number;
}

const loadAuthorizedDevices = async (db: NetworkDb, viewer: Viewer): Promise<AuthorizedDevice[]> => {
  const rows = await db.device.findMany({
    where: networkScopeWhere(viewer),
    select: {
      id: true,
      name: true,
      serialNumber: true,
      model: true,
      status: true,
      ipAddress: true,
      macAddress: true,
      softwareVersion: true,
      organizationId: true,
      pincode: true,
      address: true,
      orgs: { select: { id: true, name: true } },
      _count: { select: { alarms: { where: { status: "active" } } } },
    },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
  const devices: AuthorizedDevice[] = [];
  for (const r of rows) {
    if (!r.organizationId) continue; // never part of an organization hierarchy
    devices.push({
      id: r.id,
      name: r.name,
      serialNumber: r.serialNumber,
      model: r.model,
      status: r.status,
      ipAddress: r.ipAddress,
      macAddress: r.macAddress,
      softwareVersion: r.softwareVersion,
      organizationId: r.organizationId,
      organizationName: r.orgs?.name ?? "",
      pincode: r.pincode,
      address: r.address,
      activeAlarms: r._count.alarms,
    });
  }
  return devices;
};

// online / offline are reported as such; every other status (unknown, rebooting, ...) is "unknown".
const countStatus = (c: Counts, status: string) => {
  if (status === "online") c.online++;
  else if (status === "offline") c.offline++;
  else c.unknownStatus++;
};

const timing = () => ({
  lldpPollIntervalMs: LLDP_POLL_INTERVAL_MS,
  // staleAfter = max(this, the neighbour's advertised TTL); see topologyTiming.ts
  lldpStaleFloorMs: lldpStaleAfterMs(null),
  macStaleAfterMs: STALE_AFTER_MS,
});

// ── Overview: organization -> location -> device counts ──────────────────────────────────

export interface Counts {
  switches: number;
  online: number;
  offline: number;
  unknownStatus: number;
  unknownNeighbors: number;
  learnedMacEntries: number;
}

const emptyCounts = (): Counts => ({ switches: 0, online: 0, offline: 0, unknownStatus: 0, unknownNeighbors: 0, learnedMacEntries: 0 });

export interface OverviewLocation {
  id: string;
  key: string;
  kind: LocationGroup["kind"];
  pincode: string | null;
  label: string;
  labelNote: string | null;
  pinSources: LocationGroup["pinSources"];
  addresses: LocationGroup["addresses"];
  counts: Counts;
}

export interface OverviewOrganization {
  id: string;
  name: string;
  counts: Counts;
  locations: OverviewLocation[];
}

export interface Overview {
  generatedAt: string;
  viewer: { role: string };
  timing: ReturnType<typeof timing>;
  totals: Counts & { organizations: number; locations: number };
  organizations: OverviewOrganization[];
}

export const buildOverview = async (db: NetworkDb, viewer: Viewer, now = new Date()): Promise<Overview> => {
  const devices = await loadAuthorizedDevices(db, viewer);
  const ids = devices.map((d) => d.id);
  const devicesById = new Map(devices.map((d) => [d.id, d]));

  const [neighbors, macCounts] = ids.length
    ? await Promise.all([
        db.neighbor.findMany({ where: { deviceId: { in: ids } }, select: { deviceId: true, neighborKey: true, remoteDeviceId: true } }),
        db.macEntry.groupBy({ by: ["deviceId"], where: { deviceId: { in: ids } }, _count: { _all: true } }),
      ])
    : [[], []];

  const macByDevice = new Map(macCounts.map((m) => [m.deviceId, m._count._all]));
  const stubIdsByDevice = new Map<string, Set<string>>();
  for (const n of neighbors) {
    if (visibleRemoteId(n as LinkNeighbor, devicesById) || n.remoteDeviceId === n.deviceId) continue;
    const set = stubIdsByDevice.get(n.deviceId) ?? new Set<string>();
    set.add(stubIdentity(n));
    stubIdsByDevice.set(n.deviceId, set);
  }

  const orgs = new Map<string, { id: string; name: string; devices: AuthorizedDevice[] }>();
  for (const d of devices) {
    const o = orgs.get(d.organizationId) ?? { id: d.organizationId, name: d.organizationName, devices: [] };
    o.devices.push(d);
    orgs.set(d.organizationId, o);
  }

  const fill = (counts: Counts, members: AuthorizedDevice[]) => {
    const stubs = new Set<string>();
    for (const d of members) {
      counts.switches++;
      countStatus(counts, d.status);
      counts.learnedMacEntries += macByDevice.get(d.id) ?? 0;
      for (const s of stubIdsByDevice.get(d.id) ?? []) stubs.add(s);
    }
    counts.unknownNeighbors = stubs.size;
  };

  const organizations: OverviewOrganization[] = [];
  const allStubs = new Set<string>();
  for (const o of [...orgs.values()].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))) {
    const { groups } = groupByLocation(o.devices);
    const counts = emptyCounts();
    fill(counts, o.devices);
    const locations = groups.map((g): OverviewLocation => {
      const members = g.deviceIds.map((id) => devicesById.get(id)!);
      const c = emptyCounts();
      fill(c, members);
      return {
        id: g.id,
        key: g.key,
        kind: g.kind,
        pincode: g.pincode,
        label: g.label,
        labelNote: g.labelNote,
        pinSources: g.pinSources,
        addresses: g.addresses,
        counts: c,
      };
    });
    organizations.push({ id: o.id, name: o.name, counts, locations });
    for (const d of o.devices) for (const s of stubIdsByDevice.get(d.id) ?? []) allStubs.add(s);
  }

  const totals = { ...emptyCounts(), organizations: organizations.length, locations: organizations.reduce((n, o) => n + o.locations.length, 0) };
  fill(totals, devices);
  return { generatedAt: now.toISOString(), viewer: { role: viewer.role }, timing: timing(), totals, organizations };
};

// ── Network: switches, links and per-port endpoint counts of one selection ──────────────

export interface NetworkFilters {
  organizationId?: string;
  locationKey?: string;
}

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

// Only plain strings count; ?organizationId=a&organizationId=b is rejected, not coerced.
export const parseNetworkFilters = (query: Record<string, unknown>): NetworkFilters => {
  const one = (name: string): string | undefined => {
    const v = query[name];
    if (v === undefined || v === "") return undefined;
    if (typeof v !== "string") throw new NetworkInputError(`${name} must be a single value`);
    return v;
  };
  const organizationId = one("organizationId");
  const locationKey = one("locationKey");
  if (organizationId !== undefined && !ID_RE.test(organizationId)) throw new NetworkInputError("organizationId is not valid");
  if (locationKey !== undefined && !LOCATION_KEY_RE.test(locationKey)) throw new NetworkInputError("locationKey is not valid");
  if (locationKey !== undefined && organizationId === undefined)
    throw new NetworkInputError("organizationId is required together with locationKey");
  return { ...(organizationId !== undefined ? { organizationId } : {}), ...(locationKey !== undefined ? { locationKey } : {}) };
};

export interface SwitchNode {
  kind: "switch";
  id: string;
  deviceId: string;
  name: string;
  serialNumber: string;
  model: string;
  status: string;
  ipAddress: string | null;
  macAddress: string | null;
  softwareVersion: string | null;
  organization: { id: string; name: string };
  groupId: string;
  locationKey: string;
  outsideSelection: boolean;
  lldp: "supported" | "not-supported";
  activeAlarms: number;
  endpoints: { entries: number; updatedAt: string | null; stale: boolean };
}

export interface PortInfoRow {
  deviceId: string;
  port: string;
  endpointEntries: number;
  endpointsUpdatedAt: string | null;
  endpointsStale: boolean;
  // Known for switches in the selection; null for a switch only shown as the far end of a link.
  lldpNeighbors: number | null;
}

export interface NetworkView {
  generatedAt: string;
  viewer: { role: string };
  scope: { organizationId: string | null; locationKey: string | null };
  timing: ReturnType<typeof timing>;
  limits: { maxSwitches: number };
  selection: { switches: number };
  requiresLocationSelection: boolean;
  groups: (Omit<LocationGroup, "deviceIds"> & { organizationName: string; selected: boolean })[];
  nodes: (SwitchNode | (StubNode & { kind: "external" | "unknown" }))[];
  edges: NetworkEdge[];
  ports: PortInfoRow[];
  counts: Counts;
}

// Latest port status plus a byte rate between the last two samples, only for the ports that carry
// a link. Telemetry arrives about once an hour, so `telemetryAt` is always reported with it.
const loadPortInfo = async (db: NetworkDb, wanted: Map<string, Set<string>>): Promise<Map<string, PortStatusInfo>> => {
  const info = new Map<string, PortStatusInfo>();
  const entries = [...wanted.entries()];
  for (let i = 0; i < entries.length; i += TELEMETRY_CONCURRENCY) {
    await Promise.all(
      entries.slice(i, i + TELEMETRY_CONCURRENCY).map(async ([deviceId, ports]) => {
        const samples = await db.telemetry.findMany({
          where: { deviceId },
          orderBy: { createdAt: "desc" },
          take: 2,
          select: {
            createdAt: true,
            interfaceStats: {
              where: { port: { in: [...ports] } },
              select: { port: true, status: true, rxBytes: true, txBytes: true },
            },
          },
        });
        const latest = samples[0];
        if (!latest) return;
        const previous = samples[1];
        const dt = previous ? (latest.createdAt.getTime() - previous.createdAt.getTime()) / 1000 : 0;
        const prev = new Map(previous?.interfaceStats.map((s) => [s.port, s]) ?? []);
        for (const s of latest.interfaceStats) {
          const p = prev.get(s.port);
          let rxBps: number | null = null;
          let txBps: number | null = null;
          if (p && dt > 0) {
            const drx = Number(s.rxBytes) - Number(p.rxBytes);
            const dtx = Number(s.txBytes) - Number(p.txBytes);
            rxBps = drx >= 0 ? drx / dt : null; // a negative delta is a counter reset
            txBps = dtx >= 0 ? dtx / dt : null;
          }
          info.set(`${deviceId}\u0000${s.port}`, {
            status: s.status === "up" ? "up" : s.status === "down" ? "down" : "unknown",
            telemetryAt: latest.createdAt,
            rxBps,
            txBps,
          });
        }
      }),
    );
  }
  return info;
};

export const buildNetwork = async (
  db: NetworkDb,
  viewer: Viewer,
  filters: NetworkFilters,
  now = new Date(),
): Promise<NetworkView> => {
  const devices = await loadAuthorizedDevices(db, viewer);
  const devicesById = new Map(devices.map((d) => [d.id, d]));
  const { groups, groupOf } = groupByLocation(devices);

  const selected = devices.filter((d) => {
    if (filters.organizationId && d.organizationId !== filters.organizationId) return false;
    if (filters.locationKey && groupOf.get(d.id)?.key !== filters.locationKey) return false;
    return true;
  });
  const selectionIds = new Set(selected.map((d) => d.id));

  const counts = emptyCounts();
  const base = {
    generatedAt: now.toISOString(),
    viewer: { role: viewer.role },
    scope: { organizationId: filters.organizationId ?? null, locationKey: filters.locationKey ?? null },
    timing: timing(),
    limits: { maxSwitches: MAX_SWITCHES_PER_VIEW },
    selection: { switches: selected.length },
  };
  const orgName = new Map(devices.map((d) => [d.organizationId, d.organizationName]));
  const groupOut = (visible: Set<string>) =>
    groups
      .filter((g) => g.deviceIds.some((id) => visible.has(id)))
      .map(({ deviceIds: _ids, ...g }) => ({
        ...g,
        organizationName: orgName.get(g.organizationId) ?? "",
        selected: _ids.some((id) => selectionIds.has(id)),
      }));

  const macByDevice = new Map<string, number>();
  const finish = (view: Omit<NetworkView, "counts">): NetworkView => {
    for (const d of selected) {
      counts.switches++;
      countStatus(counts, d.status);
      counts.learnedMacEntries += macByDevice.get(d.id) ?? 0;
    }
    counts.unknownNeighbors = view.nodes.filter((n) => n.kind !== "switch").length;
    return { ...view, counts };
  };

  if (selected.length === 0) {
    return finish({ ...base, requiresLocationSelection: false, groups: [], nodes: [], edges: [], ports: [] });
  }
  if (selected.length > MAX_SWITCHES_PER_VIEW) {
    return finish({ ...base, requiresLocationSelection: true, groups: groupOut(selectionIds), nodes: [], edges: [], ports: [] });
  }

  const authorizedIds = devices.map((d) => d.id);
  const neighborRows = await db.neighbor.findMany({
    where: {
      deviceId: { in: authorizedIds },
      OR: [{ deviceId: { in: [...selectionIds] } }, { remoteDeviceId: { in: [...selectionIds] } }],
    },
    select: {
      deviceId: true,
      localPort: true,
      neighborKey: true,
      remoteChassisId: true,
      remoteSystemName: true,
      remotePort: true,
      remoteMgmtIp: true,
      remoteDeviceId: true,
      ttlSeconds: true,
      firstSeen: true,
      lastSeen: true,
    },
    orderBy: [{ deviceId: "asc" }, { localPort: "asc" }, { neighborKey: "asc" }],
  });

  const wanted = new Map<string, Set<string>>();
  for (const n of neighborRows) {
    const set = wanted.get(n.deviceId) ?? new Set<string>();
    set.add(n.localPort);
    wanted.set(n.deviceId, set);
  }
  const portInfo = await loadPortInfo(db, wanted);

  const linkDevices = new Map<string, LinkDevice>(
    devices.map((d) => [d.id, { id: d.id, name: d.name, status: d.status, organizationId: d.organizationId }]),
  );
  const links = buildNetworkLinks({
    viewerIsSuperAdmin: isSuperAdmin(viewer),
    devicesById: linkDevices,
    selectionIds,
    neighbors: neighborRows,
    portInfo: (deviceId, port) => portInfo.get(`${deviceId}\u0000${port}`) ?? null,
    now,
    pollIntervalMs: LLDP_POLL_INTERVAL_MS,
  });

  const shownIds = new Set<string>([...selectionIds, ...links.switchIds]);
  const shownList = [...shownIds];
  const perPort = await db.macEntry.groupBy({
    by: ["deviceId", "port"],
    where: { deviceId: { in: shownList } },
    _count: { _all: true },
    _max: { lastSeen: true },
  });

  const entriesByDevice = new Map<string, { entries: number; updatedAt: Date | null }>();
  const lldpByPort = new Map<string, number>();
  for (const n of neighborRows) {
    if (selectionIds.has(n.deviceId)) lldpByPort.set(`${n.deviceId}\u0000${n.localPort}`, (lldpByPort.get(`${n.deviceId}\u0000${n.localPort}`) ?? 0) + 1);
  }
  const ports: PortInfoRow[] = [];
  for (const p of perPort) {
    const last = p._max.lastSeen;
    const e = entriesByDevice.get(p.deviceId) ?? { entries: 0, updatedAt: null };
    e.entries += p._count._all;
    if (last && (!e.updatedAt || last < e.updatedAt)) e.updatedAt = last; // the OLDEST snapshot bounds freshness
    entriesByDevice.set(p.deviceId, e);
    macByDevice.set(p.deviceId, e.entries);
    ports.push({
      deviceId: p.deviceId,
      port: p.port,
      endpointEntries: p._count._all,
      endpointsUpdatedAt: last ? last.toISOString() : null,
      endpointsStale: last ? isMacStale(last, now) : false,
      lldpNeighbors: selectionIds.has(p.deviceId) ? (lldpByPort.get(`${p.deviceId}\u0000${p.port}`) ?? 0) : null,
    });
  }
  ports.sort((a, b) => a.deviceId.localeCompare(b.deviceId) || a.port.localeCompare(b.port));

  const switchNodes: SwitchNode[] = shownList
    .map((id) => devicesById.get(id)!)
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
    .map((d) => {
      const g = groupOf.get(d.id)!;
      const e = entriesByDevice.get(d.id);
      return {
        kind: "switch",
        id: d.id,
        deviceId: d.id,
        name: d.name,
        serialNumber: d.serialNumber,
        model: d.model,
        status: d.status,
        ipAddress: d.ipAddress,
        macAddress: d.macAddress,
        softwareVersion: d.softwareVersion,
        organization: { id: d.organizationId, name: d.organizationName },
        groupId: g.id,
        locationKey: g.key,
        outsideSelection: !selectionIds.has(d.id),
        lldp: getDeviceCapabilities(d.model).lldp ? "supported" : "not-supported",
        activeAlarms: d.activeAlarms,
        endpoints: {
          entries: e?.entries ?? 0,
          updatedAt: e?.updatedAt ? e.updatedAt.toISOString() : null,
          stale: e?.updatedAt ? isMacStale(e.updatedAt, now) : false,
        },
      };
    });

  return finish({
    ...base,
    requiresLocationSelection: false,
    groups: groupOut(shownIds),
    nodes: [...switchNodes, ...links.stubs],
    edges: links.edges,
    ports,
  });
};

// ── Endpoints learned on one port (paginated) ────────────────────────────────────────────

const PORT_RE = /^[A-Za-z][A-Za-z0-9/._-]{0,63}$/;

export interface PortEndpointsView {
  device: { id: string; name: string; serialNumber: string; status: string };
  port: { name: string; lldpNeighborCount: number; note: string };
  summary: {
    entries: number;
    distinctMacs: number;
    vlans: { vlanId: number; entries: number }[];
    updatedAt: string | null;
    stale: boolean;
  };
  data: ClassifiedEndpoint[];
  pagination: PaginationMeta;
}

export const listPortEndpoints = async (
  db: NetworkDb,
  viewer: Viewer,
  request: { deviceId: string; query: Record<string, unknown> },
  now = new Date(),
): Promise<PortEndpointsView> => {
  const { query } = request;
  const port = query.port;
  if (typeof port !== "string" || !PORT_RE.test(port)) throw new NetworkInputError("port is required");
  let vlanId: number | undefined;
  if (query.vlan !== undefined && query.vlan !== "") {
    if (typeof query.vlan !== "string" || !/^[1-9]\d{0,3}$/.test(query.vlan) || Number(query.vlan) > 4094)
      throw new NetworkInputError("vlan must be 1-4094");
    vlanId = Number(query.vlan);
  }
  const fragment = macSearchFragment(cleanSearch(query.search, 64));
  const { page, limit, skip } = parsePagination(query);

  const devices = await loadAuthorizedDevices(db, viewer);
  const device = devices.find((d) => d.id === request.deviceId || d.serialNumber === request.deviceId);
  if (!device) throw new NetworkNotFoundError("Device not found");

  const portWhere = { deviceId: device.id, port };
  const where = { ...portWhere, ...(vlanId !== undefined ? { vlanId } : {}), ...(fragment && fragment !== "invalid" ? { mac: { contains: fragment } } : {}) };

  const [vlanRows, macRows, lldpNeighborCount] = await Promise.all([
    db.macEntry.groupBy({ by: ["vlanId"], where: portWhere, _count: { _all: true }, _max: { lastSeen: true } }),
    db.macEntry.groupBy({ by: ["mac"], where: portWhere }),
    db.neighbor.count({ where: { deviceId: device.id, localPort: port } }),
  ]);
  const entries = vlanRows.reduce((n, v) => n + v._count._all, 0);
  const updated = vlanRows.reduce<Date | null>((min, v) => (v._max.lastSeen && (!min || v._max.lastSeen < min) ? v._max.lastSeen : min), null);

  const noMatch = fragment === "invalid";
  const [total, rows] = noMatch
    ? [0, []]
    : await Promise.all([
        db.macEntry.count({ where }),
        db.macEntry.findMany({
          where,
          orderBy: [{ vlanId: "asc" }, { mac: "asc" }, { id: "asc" }],
          skip,
          take: limit,
          select: { mac: true, vlanId: true, type: true, learnedAt: true, firstSeen: true, lastSeen: true },
        }),
      ]);

  // On how many switches the viewer may see each MAC of this page was learned.
  const seen = new Map<string, Set<string>>();
  if (rows.length) {
    const seenRows = await db.macEntry.groupBy({
      by: ["mac", "deviceId"],
      where: { mac: { in: [...new Set(rows.map((r) => r.mac))] }, deviceId: { in: devices.map((d) => d.id) } },
    });
    for (const s of seenRows) seen.set(s.mac, (seen.get(s.mac) ?? new Set()).add(s.deviceId));
  }

  // Registered-device matches come only from devices the viewer may see.
  const ctx = buildEndpointContext(devices.map((d) => ({ id: d.id, name: d.name, macAddress: d.macAddress })));
  return {
    device: { id: device.id, name: device.name, serialNumber: device.serialNumber, status: device.status },
    port: {
      name: port,
      lldpNeighborCount,
      note:
        lldpNeighborCount > 0
          ? "This port has an LLDP neighbour. MAC addresses learned here can belong to devices behind that neighbour; they are not direct connections."
          : "A MAC table entry shows where a MAC address was learned, not how the device is connected.",
    },
    summary: {
      entries,
      distinctMacs: macRows.length,
      vlans: vlanRows.map((v) => ({ vlanId: v.vlanId, entries: v._count._all })).sort((a, b) => a.vlanId - b.vlanId),
      updatedAt: updated ? updated.toISOString() : null,
      stale: updated ? isMacStale(updated, now) : false,
    },
    data: rows.map((r) => classifyEndpoint(r, ctx, now, seen.get(r.mac)?.size ?? 1)),
    pagination: buildPagination(page, limit, total),
  };
};

export { CLASSIFICATION };
