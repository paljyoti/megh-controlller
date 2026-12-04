import type { Prisma } from "@prisma/client";

// Which devices a signed-in user may see in topology. Pure (no database access) so the rule can
// be tested on its own. Shared by topologyController.ts and the network views so they cannot
// disagree:
//   SUPERADMIN  every device that has been assigned to an organization
//   ADMIN       every device of their own organization (no per-user assignment filter)
//   USER        only the devices assigned to them
//   anything else, or an ADMIN without an organization: nothing (fail closed)

export interface ScopeUser {
  id: string;
  role: string;
  orgs?: { id: string } | null;
}

// Matches no device. Used for every case that is not explicitly allowed.
export const EMPTY_DEVICE_SCOPE: Prisma.DeviceWhereInput = { id: { in: [] } };

export const deviceWhereForUser = (user: ScopeUser): Prisma.DeviceWhereInput => {
  switch (user.role) {
    case "SUPERADMIN":
      return { organizationId: { not: null } };
    case "ADMIN": {
      const orgId = user.orgs?.id;
      return orgId ? { organizationId: orgId } : { ...EMPTY_DEVICE_SCOPE };
    }
    case "USER":
      return user.id ? { assignedToId: user.id } : { ...EMPTY_DEVICE_SCOPE };
    default:
      return { ...EMPTY_DEVICE_SCOPE };
  }
};

// Scope for the organization / location views. Never wider than deviceWhereForUser: devices that
// are not assigned to an organization are not part of an organization hierarchy, and an
// unrecognised role sees nothing instead of everything.
export const networkScopeWhere = (user: ScopeUser): Prisma.DeviceWhereInput => {
  if (user.role !== "SUPERADMIN" && user.role !== "ADMIN" && user.role !== "USER") return { ...EMPTY_DEVICE_SCOPE };
  return { AND: [deviceWhereForUser(user), { organizationId: { not: null } }] };
};

export const isSuperAdmin = (user: ScopeUser): boolean => user.role === "SUPERADMIN";
