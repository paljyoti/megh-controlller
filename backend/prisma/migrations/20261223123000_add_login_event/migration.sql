-- CreateEnum
CREATE TYPE "public"."LoginEventStatus" AS ENUM ('SUCCESSFUL', 'FAILED');

-- CreateTable
CREATE TABLE "public"."LoginEvent" (
    "id" TEXT NOT NULL,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "public"."LoginEventStatus" NOT NULL,
    "userId" TEXT,
    "userName" TEXT,
    "email" TEXT,
    "role" "public"."Role",
    "organizationId" TEXT,
    "organizationName" TEXT,
    "ipAddress" VARCHAR(45),
    "clientInfo" TEXT,

    CONSTRAINT "LoginEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LoginEvent_occurredAt_id_idx" ON "public"."LoginEvent"("occurredAt" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "LoginEvent_organizationId_occurredAt_id_idx" ON "public"."LoginEvent"("organizationId", "occurredAt" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "LoginEvent_userId_occurredAt_idx" ON "public"."LoginEvent"("userId", "occurredAt" DESC);
