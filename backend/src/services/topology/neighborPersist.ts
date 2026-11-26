import type { PrismaClient } from "@prisma/client";
import type { LldpNeighborRow } from "./lldpParser.js";
import { normalizeMac } from "./macTableParser.js";
import { planNeighborSync } from "./neighborSync.js";

/*
  The database side of one LLDP refresh for one switch, split out of topologyPoller.ts so it can
  be tested with an in-memory stand-in for Prisma (tests/neighborPersist.test.ts) without the
  MQTT/command stack the poller imports. The decisions themselves are made by the pure
  planNeighborSync() in neighborSync.ts; this file only reads, then writes.

  Atomicity: every upsert AND every stale-neighbour delete is sent in ONE
  prisma.$transaction([...]) call, so a refresh either applies completely or not at all — a
  failure part-way can never leave a half-updated neighbour set (e.g. new neighbours written but
  stale ones not yet removed, or the reverse).

  Concurrency: the read of the existing neighbours that feeds the plan happens BEFORE the
  transaction, so the transaction alone does not stop two overlapping refreshes of the same
  device from racing — one could mark a neighbour stale from its earlier read and then delete,
  by id, a row the other refresh has just updated. That is prevented one level up: refreshes of
  the same device are serialized by the per-device mutex in topologyPoller.ts
  (refreshDeviceLldpNeighbors), which both the background poller and the manual refresh
  endpoint go through. The mutex is in-process only; it does NOT coordinate multiple backend
  processes or replicas, so this function is not safe to run concurrently for the same device
  from more than one process.
 */

export type NeighborDb = Pick<PrismaClient, "neighbor" | "$transaction">;

export interface ManagedDeviceRef {
  id: string;
  macAddress: string | null;
  ipAddress: string | null;
}

// Matches a discovered neighbour to a managed Device by normalized chassis MAC first, then by
// management IP — NEVER by system name, which is routinely a generic string like "Switch".
export const buildManagedLookup = (devices: ManagedDeviceRef[]) => {
  const byMac = new Map<string, string>();
  const byIp = new Map<string, string>();
  for (const d of devices) {
    const mac = d.macAddress ? normalizeMac(d.macAddress) : null;
    if (mac) byMac.set(mac, d.id);
    if (d.ipAddress) byIp.set(d.ipAddress, d.id);
  }
  return (row: Pick<LldpNeighborRow, "remoteChassisId" | "remoteMgmtIp">): string | null =>
    (row.remoteChassisId ? byMac.get(row.remoteChassisId) : undefined) ??
    (row.remoteMgmtIp ? byIp.get(row.remoteMgmtIp) : undefined) ??
    null;
};

export const syncDeviceNeighbors = async (
  db: NeighborDb,
  device: { id: string; serialNumber: string },
  rows: LldpNeighborRow[],
  managedDevices: ManagedDeviceRef[],
  now: Date,
  minStaleMs: number,
  warn: (message: string) => void = console.warn,
): Promise<{ rows: number }> => {
  const existing = await db.neighbor.findMany({
    where: { deviceId: device.id },
    select: { id: true, localPort: true, neighborKey: true, lastSeen: true, ttlSeconds: true },
  });

  const plan = planNeighborSync(rows, existing, now, minStaleMs);
  // Inconclusive (nothing parsed): no writes and no deletes at all.
  if (plan.kind === "inconclusive") return { rows: 0 };

  if (plan.ambiguous.length) {
    warn(
      `[topology] ${device.serialNumber}: ${plan.ambiguous.length} LLDP neighbour(s) on port(s) ${[
        ...new Set(plan.ambiguous.map((r) => r.localPort)),
      ].join(", ")} could not be told apart (no chassis MAC / management IP) — not stored, existing rows on those ports kept`,
    );
  }

  const resolveRemoteDeviceId = buildManagedLookup(managedDevices);

  const upserts = plan.keyed.map((r) => {
    const shared = {
      remoteChassisId: r.remoteChassisId,
      remoteSystemName: r.remoteSystemName,
      remotePort: r.remotePort,
      remoteMgmtIp: r.remoteMgmtIp,
      remoteDescription: r.remoteDescription,
      remoteDeviceId: resolveRemoteDeviceId(r),
      ttlSeconds: r.ttlSeconds,
      lastSeen: now,
    };
    return db.neighbor.upsert({
      where: {
        deviceId_localPort_neighborKey: {
          deviceId: device.id,
          localPort: r.localPort,
          neighborKey: r.neighborKey,
        },
      },
      create: {
        deviceId: device.id,
        localPort: r.localPort,
        neighborKey: r.neighborKey,
        firstSeen: now,
        ...shared,
      },
      update: shared,
    });
  });

  // Stale neighbours are expired individually (see selectStaleNeighborIds); the delete rides in
  // the same transaction as the upserts.
  const deletes = plan.staleIds.length
    ? [db.neighbor.deleteMany({ where: { deviceId: device.id, id: { in: plan.staleIds } } })]
    : [];

  await db.$transaction([...upserts, ...deletes]);

  return { rows: plan.keyed.length };
};
