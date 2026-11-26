import type { Response } from "express";
import type { Prisma } from "@prisma/client";
import prisma from "../db/client.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import ApiError from "../utils/ApiError.js";
import { asyncHandlers } from "../utils/asyncHandler.js";
import type { newReq } from "../schema/types.js";
import { buildPagination, cleanSearch, parsePagination, parseSort } from "../utils/pagination.js";

// GET /api/v1/user/paginated?page&limit&search&role&sortBy&sortOrder
// Same visibility rules as UserController.getAllUser (which stays unchanged).
export const getUsersPaginated = asyncHandlers(async (req: newReq, res: Response) => {
  if (!req.user) throw new ApiError(401, "unauthorized request");
  if (req.user.role === "USER") throw new ApiError(403, "Users cannot view user list");

  const { page, limit, skip } = parsePagination(req.query);
  const search = cleanSearch(req.query.search);
  const role = cleanSearch(req.query.role, 20).toUpperCase();

  const and: Prisma.UserWhereInput[] = [];
  if (req.user.role === "ADMIN") and.push({ organizationId: req.user.orgs?.id ?? null });
  if (search) {
    and.push({
      OR: [
        { name: { contains: search, mode: "insensitive" } },
        { email: { contains: search, mode: "insensitive" } },
      ],
    });
  }
  if (role === "SUPERADMIN" || role === "ADMIN" || role === "USER") and.push({ role });
  const where: Prisma.UserWhereInput = and.length ? { AND: and } : {};

  const [rows, totalRecords] = await Promise.all([
    prisma.user.findMany({
      where,
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        orgs: { select: { id: true, name: true } },
        dept: { select: { id: true, name: true } },
        createdAt: true,
      },
      orderBy: parseSort(req.query, ["name", "email", "role", "createdAt"], {
        field: "createdAt",
        order: "desc",
      }) as Prisma.UserOrderByWithRelationInput[],
      skip,
      take: limit,
    }),
    prisma.user.count({ where }),
  ]);

  return res
    .status(200)
    .json(new ApiResponse(200, { data: rows, pagination: buildPagination(page, limit, totalRecords) }, "Users fetched"));
});

// GET /api/v1/orgs/paginated?page&limit&search&sortBy&sortOrder
// SUPERADMIN only, like organisationController.getAllOrgs (which stays unchanged).
export const getOrgsPaginated = asyncHandlers(async (req: newReq, res: Response) => {
  if (req.user?.role !== "SUPERADMIN") throw new ApiError(403, "Only SUPERADMIN can list all organizations");

  const { page, limit, skip } = parsePagination(req.query);
  const search = cleanSearch(req.query.search);
  const where: Prisma.OrganizationWhereInput = search ? { name: { contains: search, mode: "insensitive" } } : {};

  const [rows, totalRecords] = await Promise.all([
    prisma.organization.findMany({
      where,
      select: {
        id: true,
        name: true,
        createdAt: true,
        _count: { select: { devices: true, users: true } },
      },
      orderBy: parseSort(req.query, ["name", "createdAt"], { field: "name", order: "asc" }) as Prisma.OrganizationOrderByWithRelationInput[],
      skip,
      take: limit,
    }),
    prisma.organization.count({ where }),
  ]);

  return res
    .status(200)
    .json(new ApiResponse(200, { data: rows, pagination: buildPagination(page, limit, totalRecords) }, "Organizations fetched"));
});

// ─── Organization Details page ───────────────────────────────────────────────────────────────
// Same access rule as organisationController.getOrgDetails (which stays unchanged): an ADMIN can
// only open their own organisation.
const resolveOrgId = (req: newReq): string => {
  if (!req.user) throw new ApiError(401, "unauthorized request");
  const orgId = req.params.orgId;
  if (!orgId) throw new ApiError(400, "Organization ID required");
  if (req.user.role === "ADMIN" && req.user.orgs?.id !== orgId)
    throw new ApiError(403, "Cannot view another organization");
  return orgId;
};

// GET /api/v1/orgs/:orgId/devices-paginated?page&limit&sortBy&sortOrder
// Besides the page of devices it returns the org header data and whole-org device totals, so the
// page no longer needs getOrgDetails (which loads every device and user of the organisation).
export const getOrgDevicesPaginated = asyncHandlers(async (req: newReq, res: Response) => {
  const orgId = resolveOrgId(req);
  const { page, limit, skip } = parsePagination(req.query);
  const where: Prisma.DeviceWhereInput = { organizationId: orgId };

  const [org, rows, totalRecords, online] = await Promise.all([
    prisma.organization.findUnique({
      where: { id: orgId },
      select: { id: true, name: true, createdAt: true, _count: { select: { devices: true, users: true } } },
    }),
    prisma.device.findMany({
      where,
      include: { assignedTo: { select: { id: true, name: true, email: true } } },
      orderBy: parseSort(req.query, ["name", "serialNumber", "model", "ipAddress", "status", "createdAt"], {
        field: "createdAt",
        order: "desc",
      }) as Prisma.DeviceOrderByWithRelationInput[],
      skip,
      take: limit,
    }),
    prisma.device.count({ where }),
    prisma.device.count({ where: { organizationId: orgId, status: "online" } }),
  ]);
  if (!org) throw new ApiError(404, "Organization not found");

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        data: rows,
        pagination: buildPagination(page, limit, totalRecords),
        org,
        summary: { total: totalRecords, online, offline: totalRecords - online },
      },
      "Organization devices fetched"
    )
  );
});

// GET /api/v1/orgs/:orgId/users-paginated?page&limit&sortBy&sortOrder
export const getOrgUsersPaginated = asyncHandlers(async (req: newReq, res: Response) => {
  const orgId = resolveOrgId(req);
  const { page, limit, skip } = parsePagination(req.query);
  const where: Prisma.UserWhereInput = { organizationId: orgId };

  const [rows, totalRecords] = await Promise.all([
    prisma.user.findMany({
      where,
      select: { id: true, name: true, email: true, role: true },
      orderBy: parseSort(req.query, ["name", "email", "role", "createdAt"], {
        field: "name",
        order: "asc",
      }) as Prisma.UserOrderByWithRelationInput[],
      skip,
      take: limit,
    }),
    prisma.user.count({ where }),
  ]);

  return res
    .status(200)
    .json(new ApiResponse(200, { data: rows, pagination: buildPagination(page, limit, totalRecords) }, "Organization users fetched"));
});
