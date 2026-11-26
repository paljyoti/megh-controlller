-- Allow several LLDP neighbours on one local port: identity becomes (deviceId, localPort, neighborKey).
-- Existing rows are preserved untouched (ids, timestamps, TTL); only the new key column is added.
-- The key rules mirror services/topology/neighborSync.ts#neighborIdentity — keep them in sync.
-- The old unique index guarantees at most one row per (deviceId, localPort), so the backfilled
-- keys cannot collide and the new unique index below cannot fail on existing data.

-- AlterTable: nullable first so existing rows can be backfilled
ALTER TABLE "public"."Neighbor" ADD COLUMN "neighborKey" TEXT;

-- Backfill: chassis MAC, else management IP, else system name / remote port, else 'none'
UPDATE "public"."Neighbor"
SET "neighborKey" = CASE
  WHEN NULLIF(btrim("remoteChassisId"), '') IS NOT NULL THEN 'mac:' || lower(btrim("remoteChassisId"))
  WHEN NULLIF(btrim("remoteMgmtIp"), '') IS NOT NULL THEN 'ip:' || lower(btrim("remoteMgmtIp"))
  WHEN NULLIF(btrim("remoteSystemName"), '') IS NOT NULL OR NULLIF(btrim("remotePort"), '') IS NOT NULL THEN
    concat_ws(
      '|',
      CASE WHEN NULLIF(btrim("remoteSystemName"), '') IS NOT NULL THEN 'sn:' || lower(btrim("remoteSystemName")) END,
      CASE WHEN NULLIF(btrim("remotePort"), '') IS NOT NULL THEN 'rp:' || lower(btrim("remotePort")) END
    )
  ELSE 'none'
END;

-- Every row now has a key
ALTER TABLE "public"."Neighbor" ALTER COLUMN "neighborKey" SET NOT NULL;

-- DropIndex
DROP INDEX "public"."Neighbor_deviceId_localPort_key";

-- CreateIndex
CREATE UNIQUE INDEX "Neighbor_deviceId_localPort_neighborKey_key" ON "public"."Neighbor"("deviceId", "localPort", "neighborKey");
