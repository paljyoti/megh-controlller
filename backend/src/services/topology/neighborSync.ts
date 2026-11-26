import type { LldpNeighborRow } from "./lldpParser.js";

/*
  Pure decision logic for syncing one switch's LLDP neighbour table into the Neighbor table.
  No database or network access here, so every rule below is unit-tested
  (tests/neighborSync.test.ts); topologyPoller.ts only performs the reads/writes this returns.

  ── Neighbour identity (Neighbor.neighborKey) ───────────────────────────────────────────────
  A local port can have several neighbours, so a row is identified by
  (deviceId, localPort, neighborKey). The key is deterministic (same input, same key, every
  poll — never random/time based) and non-null:

    1. "mac:<normalized chassis MAC>"   — strongest; what LLDP itself uses as the neighbour's id
    2. "ip:<management IP>"            — when no usable chassis MAC was reported
    3. "sn:<system name>|rp:<remote port>" — weak fallback from whichever of the two is present
    4. "none"                           — nothing identifying was reported at all

  Limitations (deliberate, documented rather than guessed):
    - Levels 3 and 4 are weak: two different neighbours reporting the same name/port (or nothing)
      on the same local port are indistinguishable. They are NOT merged silently — they are
      returned as `ambiguous`, not stored, and their port is excluded from stale cleanup so
      existing rows are kept. The poller logs a warning.
    - Two entries with the same strong key on one local port but different remote ports (one
      chassis seen twice) are kept apart by appending "|rp:<remote port>" to every entry of that
      group for that poll. If a later poll reports only one of them it falls back to the plain
      key, and the suffixed row simply ages out through the normal stale rule.
    - A neighbour whose identity improves later (e.g. gains a chassis MAC) gets a new key; its
      old row ages out the same way, so for up to one grace period it can appear twice.
    - An identical repeat of a strong key + remote port in one report is the same neighbour and
      is collapsed to one row.
    - Keys are derived from the ROW FIELDS, so the migration's SQL backfill mirrors levels 1-4 for
      existing rows (prisma/migrations/*_neighbor_key_multi_per_port) — keep the two in sync.
 */

export const NO_NEIGHBOR_IDENTITY = "none";

type IdentityFields = Pick<
  LldpNeighborRow,
  "remoteChassisId" | "remoteMgmtIp" | "remoteSystemName" | "remotePort"
>;

const clean = (v: string | null | undefined): string | null => {
  const t = v?.trim().toLowerCase();
  return t ? t : null;
};

export const neighborIdentity = (r: IdentityFields): string => {
  const chassis = clean(r.remoteChassisId);
  if (chassis) return `mac:${chassis}`;
  const ip = clean(r.remoteMgmtIp);
  if (ip) return `ip:${ip}`;
  const parts: string[] = [];
  const name = clean(r.remoteSystemName);
  if (name) parts.push(`sn:${name}`);
  const port = clean(r.remotePort);
  if (port) parts.push(`rp:${port}`);
  return parts.length ? parts.join("|") : NO_NEIGHBOR_IDENTITY;
};

const isStrong = (identity: string) => identity.startsWith("mac:") || identity.startsWith("ip:");

export type KeyedNeighbor<T extends IdentityFields & { localPort: string }> = T & { neighborKey: string };

export interface KeyAssignment<T extends IdentityFields & { localPort: string }> {
  keyed: KeyedNeighbor<T>[];
  // Rows that could not be told apart from another row on the same local port. Never stored.
  ambiguous: T[];
}

export const assignNeighborKeys = <T extends IdentityFields & { localPort: string }>(
  rows: T[],
): KeyAssignment<T> => {
  const groups = new Map<string, { identity: string; rows: T[] }>();
  for (const row of rows) {
    const identity = neighborIdentity(row);
    const gk = `${row.localPort}\u0000${identity}`;
    const g = groups.get(gk) ?? { identity, rows: [] };
    g.rows.push(row);
    groups.set(gk, g);
  }

  const keyed: KeyedNeighbor<T>[] = [];
  const ambiguous: T[] = [];
  for (const { identity, rows: group } of groups.values()) {
    if (group.length === 1) {
      keyed.push({ ...group[0]!, neighborKey: identity });
      continue;
    }
    if (!isStrong(identity)) {
      ambiguous.push(...group);
      continue;
    }
    // Same strong identity listed more than once on one port: distinct remote ports are distinct
    // neighbours; an exact repeat is one neighbour.
    const byRemotePort = new Map<string, T>();
    for (const row of group) {
      const rp = clean(row.remotePort) ?? "";
      if (!byRemotePort.has(rp)) byRemotePort.set(rp, row);
    }
    if (byRemotePort.size === 1) {
      keyed.push({ ...group[0]!, neighborKey: identity });
    } else {
      for (const [rp, row] of byRemotePort) keyed.push({ ...row, neighborKey: `${identity}|rp:${rp}` });
    }
  }
  return { keyed, ambiguous };
};

export interface ExistingNeighbor {
  id: string;
  localPort: string;
  neighborKey: string;
  lastSeen: Date;
  ttlSeconds: number | null;
}

const refOf = (localPort: string, neighborKey: string) => `${localPort}\u0000${neighborKey}`;

// A stored neighbour is dropped only if THIS successful poll did not report it AND it has been
// unseen for longer than both the floor and 3x its own advertised TTL. Each neighbour expires on
// its own: one going missing never touches another neighbour on the same port. Ports listed in
// skipPorts (ambiguous reports) are left alone entirely.
export const selectStaleNeighborIds = (
  existing: ExistingNeighbor[],
  reported: ReadonlySet<string>,
  skipPorts: ReadonlySet<string>,
  now: Date,
  minStaleMs: number,
): string[] =>
  existing
    .filter((n) => !skipPorts.has(n.localPort))
    .filter((n) => !reported.has(refOf(n.localPort, n.neighborKey)))
    .filter((n) => {
      const ageMs = now.getTime() - n.lastSeen.getTime();
      const ttlGraceMs = n.ttlSeconds ? n.ttlSeconds * 1000 * 3 : 0;
      return ageMs > Math.max(minStaleMs, ttlGraceMs);
    })
    .map((n) => n.id);

export type NeighborSyncPlan<T extends IdentityFields & { localPort: string }> =
  | { kind: "inconclusive"; staleIds: [] }
  | { kind: "sync"; keyed: KeyedNeighbor<T>[]; ambiguous: T[]; staleIds: string[] };

// Zero parsed rows is never proof the neighbour table is empty (error banner, "LLDP not enabled",
// truncated or blank text), so it plans NO writes and NO deletes. A failed or timed-out poll
// throws in the poller before this is ever reached.
export const planNeighborSync = <T extends IdentityFields & { localPort: string }>(
  rows: T[],
  existing: ExistingNeighbor[],
  now: Date,
  minStaleMs: number,
): NeighborSyncPlan<T> => {
  if (rows.length === 0) return { kind: "inconclusive", staleIds: [] };
  const { keyed, ambiguous } = assignNeighborKeys(rows);
  const reported = new Set(keyed.map((r) => refOf(r.localPort, r.neighborKey)));
  const skipPorts = new Set(ambiguous.map((r) => r.localPort));
  return {
    kind: "sync",
    keyed,
    ambiguous,
    staleIds: selectStaleNeighborIds(existing, reported, skipPorts, now, minStaleMs),
  };
};
