import ApiError from "./ApiError.js";

type Caller = { role?: string; orgs?: { id?: string } | null } | undefined | null;

// Read access to organisation-wide data (details, users, devices).
// SUPERADMIN: any organisation. ADMIN: only their own. Everyone else (USER, unknown role) and an
// ADMIN without an organisation are rejected (fail closed).
export const assertOrgReadAccess = (user: Caller, orgId: string, what = "organization"): void => {
  if (!user) throw new ApiError(401, "unauthorized request");
  if (user.role === "SUPERADMIN") return;
  if (user.role === "ADMIN" && user.orgs?.id && user.orgs.id === orgId) return;
  throw new ApiError(403, `Not allowed to view this ${what}`);
};
