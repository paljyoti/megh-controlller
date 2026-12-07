import type { Response } from "express";
import { Prisma } from "@prisma/client";
import prisma from "../db/client.js";
import ApiError from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandlers } from "../utils/asyncHandler.js";
import type { newReq } from "../schema/types.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// asyncHandlers plus Prisma error mapping, so database error text never reaches the client.
// `duplicate` is the 409 message for a unique-constraint violation.
const dbHandler = (duplicate: string, handler: (req: newReq, res: Response) => Promise<unknown>) =>
  asyncHandlers(async (req: newReq, res: Response) => {
    try {
      await handler(req, res);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError) {
        if (err.code === "P2002") throw new ApiError(409, duplicate);
        if (err.code === "P2025") throw new ApiError(404, "record not found");
      }
      if (err instanceof Error && err.name.startsWith("PrismaClient")) {
        console.error("[manageController] database error:", err);
        throw new ApiError(500, "database error");
      }
      throw err;
    }
  });

const DUPLICATE_EMAIL = "a user with this email already exists";
const DUPLICATE_ORG = "organization with this name is already present";

// Loads the target user and enforces who may manage them:
//  - SUPERADMIN: any user other than themselves
//  - ADMIN: only plain USERs inside their own organization
//  - USER: nobody
const loadManageableUser = async (req: newReq, userId: string) => {
  const actor = req.user;
  if (!actor) throw new ApiError(401, "unauthorized request");
  if (actor.role !== "SUPERADMIN" && actor.role !== "ADMIN")
    throw new ApiError(403, "Forbidden: insufficient role");

  const target = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, role: true, organizationId: true },
  });
  if (!target) throw new ApiError(404, "user not found");

  if (actor.role === "ADMIN") {
    const ownOrgId = actor.orgs?.id;
    if (!ownOrgId || target.organizationId !== ownOrgId || target.role !== "USER")
      throw new ApiError(403, "an admin can only manage users in their own organization");
  }
  return { actor, target };
};

export const updateUser = dbHandler(DUPLICATE_EMAIL, async (req: newReq, res: Response) => {
  const { actor, target } = await loadManageableUser(req, String(req.params.userId));
  const { name, email, role } = req.body ?? {};

  const data: { name?: string; email?: string; role?: "ADMIN" | "USER" } = {};

  if (name !== undefined) {
    if (typeof name !== "string" || !name.trim()) throw new ApiError(400, "name cannot be empty");
    data.name = name.trim();
  }
  // An unchanged email is not re-validated, so an older address can't block other edits.
  if (email !== undefined && email !== target.email) {
    if (typeof email !== "string" || !EMAIL_RE.test(email.trim()))
      throw new ApiError(400, "a valid email is required");
    const clean = email.trim();
    const clash = await prisma.user.findFirst({ where: { email: clean, NOT: { id: target.id } } });
    if (clash) throw new ApiError(409, DUPLICATE_EMAIL);
    data.email = clean;
  }
  if (role !== undefined && role !== target.role) {
    if (actor.role !== "SUPERADMIN") throw new ApiError(403, "only a super admin can change roles");
    if (target.role === "SUPERADMIN" || (role !== "ADMIN" && role !== "USER"))
      throw new ApiError(400, "role can only be changed between ADMIN and USER");
    if (!target.organizationId) throw new ApiError(400, "user has no organization");
    data.role = role;
  }
  if (Object.keys(data).length === 0) throw new ApiError(400, "nothing to update");

  const user = await prisma.user.update({
    where: { id: target.id },
    data,
    select: { id: true, name: true, email: true, role: true, orgs: true, dept: true, createdAt: true },
  });
  return res.status(200).json(new ApiResponse(200, { user }, "user updated"));
});

export const deleteUser = dbHandler(DUPLICATE_EMAIL, async (req: newReq, res: Response) => {
  const { actor, target } = await loadManageableUser(req, String(req.params.userId));
  if (actor.id === target.id) throw new ApiError(400, "you cannot delete your own account");
  // Devices assigned to this user are un-assigned by the schema (onDelete: SetNull).
  await prisma.user.delete({ where: { id: target.id } });
  return res.status(200).json(new ApiResponse(200, {}, "user deleted"));
});

const requireSuperAdmin = (req: newReq) => {
  if (!req.user) throw new ApiError(401, "unauthorized request");
  if (req.user.role !== "SUPERADMIN")
    throw new ApiError(403, "only super admin can manage organizations");
};

export const updateOrg = dbHandler(DUPLICATE_ORG, async (req: newReq, res: Response) => {
  requireSuperAdmin(req);
  const orgId = String(req.params.orgId);
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  if (!name) throw new ApiError(400, "name is required");

  const org = await prisma.organization.findUnique({ where: { id: orgId } });
  if (!org) throw new ApiError(404, "organization not found");
  const clash = await prisma.organization.findFirst({ where: { name, NOT: { id: orgId } } });
  if (clash) throw new ApiError(409, DUPLICATE_ORG);

  const updated = await prisma.organization.update({ where: { id: orgId }, data: { name } });
  return res.status(200).json(new ApiResponse(200, { org: updated }, "organization updated"));
});

export const deleteOrg = dbHandler(DUPLICATE_ORG, async (req: newReq, res: Response) => {
  requireSuperAdmin(req);
  const orgId = String(req.params.orgId);

  // The schema cascades org -> users/devices/departments, so only an empty organization may be
  // deleted. FOR UPDATE on the org row conflicts with the FOR KEY SHARE lock PostgreSQL takes for
  // any insert/update pointing a foreign key at it, so no child row can appear between the count
  // and the delete. ReadCommitted makes the count see rows committed while we waited for the lock.
  await prisma.$transaction(
    async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "Organization" WHERE "id" = ${orgId} FOR UPDATE`;
      if (locked.length === 0) throw new ApiError(404, "organization not found");

      const org = await tx.organization.findUnique({
        where: { id: orgId },
        select: { _count: { select: { devices: true, users: true, departments: true } } },
      });
      if (!org) throw new ApiError(404, "organization not found");

      const { devices, users, departments } = org._count;
      if (devices > 0 || users > 0 || departments > 0)
        throw new ApiError(
          409,
          `organization still has ${devices} device(s), ${users} user(s) and ${departments} department(s); remove them first`
        );

      await tx.organization.delete({ where: { id: orgId } });
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted }
  );
  return res.status(200).json(new ApiResponse(200, {}, "organization deleted"));
});
