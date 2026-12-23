import { Prisma, type LoginEvent } from "@prisma/client";
import type { Response } from "express";
import { z } from "zod";
import prisma from "../db/client.js";
import type { newReq } from "../schema/types.js";
import ApiError from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandlers } from "../utils/asyncHandler.js";
import { buildPagination, cleanSearch, parsePagination } from "../utils/pagination.js";

const filtersSchema = z.object({
  status: z.enum(["SUCCESSFUL", "FAILED"]).optional(),
  from: z.iso.datetime({ offset: true }).optional(),
  before: z.iso.datetime({ offset: true }).optional(),
});

type LoginHistoryRow = Pick<LoginEvent,
  "id" | "occurredAt" | "status" | "userName" | "email" | "role" | "organizationName" | "ipAddress" | "clientInfo"
>;

export const getLoginHistory = asyncHandlers(async (req: newReq, res: Response) => {
  const user = req.user;
  if (!user) throw new ApiError(401, "unauthorized request");

  const orgId = user.orgs?.id;
  if (user.role !== "SUPERADMIN" && (user.role !== "ADMIN" || !orgId)) {
    throw new ApiError(403, "Not allowed to view login history");
  }

  const { page, limit, skip } = parsePagination(req.query);
  const search = cleanSearch(req.query.search);
  const filters = filtersSchema.safeParse(req.query);
  if (!filters.success) throw new ApiError(400, "Invalid login history status or date filter");
  const { status, from, before } = filters.data;
  const start = from ? new Date(from) : undefined;
  const end = before ? new Date(before) : undefined;
  if (start && end && start >= end) throw new ApiError(400, "Start date must be before the end date");

  const conditions: Prisma.Sql[] = [];
  if (user.role === "ADMIN") {
    // Require both event-time organization and current membership. Moves and deletions
    // cannot grant one organization access to another organization's historical logins.
    conditions.push(Prisma.sql`e."organizationId" = ${orgId} AND EXISTS (
      SELECT 1 FROM "User" u WHERE u."id" = e."userId" AND u."organizationId" = ${orgId}
    )`);
  }
  if (search) {
    conditions.push(Prisma.sql`(strpos(lower(e."userName"), lower(${search})) > 0
      OR strpos(lower(e."email"), lower(${search})) > 0)`);
  }
  if (status) conditions.push(Prisma.sql`e."status" = ${status}::"LoginEventStatus"`);
  if (start) conditions.push(Prisma.sql`e."occurredAt" >= ${start}`);
  if (end) conditions.push(Prisma.sql`e."occurredAt" < ${end}`);
  const where = conditions.length ? Prisma.sql`WHERE ${Prisma.join(conditions, " AND ")}` : Prisma.empty;

  const [rows, counts] = await prisma.$transaction([
    prisma.$queryRaw<LoginHistoryRow[]>`
      SELECT e."id", e."occurredAt", e."status", e."userName", e."email", e."role",
             e."organizationName", e."ipAddress", e."clientInfo"
      FROM "LoginEvent" e ${where}
      ORDER BY e."occurredAt" DESC, e."id" DESC
      LIMIT ${limit} OFFSET ${skip}`,
    prisma.$queryRaw<{ total: bigint }[]>`SELECT COUNT(*) AS total FROM "LoginEvent" e ${where}`,
  ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead }).catch(() => {
    console.error("[login history] Failed to query login events");
    throw new ApiError(500, "Unable to load login history");
  });

  const pagination = buildPagination(page, limit, Number(counts[0]?.total ?? 0n));
  return res
    .set("Cache-Control", "no-store")
    .status(200)
    .json(new ApiResponse(200, { data: rows, pagination }, "Login history fetched"));
});
