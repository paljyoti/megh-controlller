import type { Response } from "express";
import type { Prisma } from "@prisma/client";
import prisma from "../db/client.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import ApiError from "../utils/ApiError.js";
import { asyncHandlers } from "../utils/asyncHandler.js";
import type { newReq } from "../schema/types.js";
import { buildPagination, cleanSearch, parsePagination, parseSort } from "../utils/pagination.js";
import { GeocodeError, cleanAddress, geocoder, isValidPincode } from "../services/geocoding.js";

// Same device scoping as deviceController.getAllDevices ("My Devices"): onboarded devices only;
// ADMIN -> own organisation; USER -> devices assigned to them.
const myDevicesWhere = (req: newReq): Prisma.DeviceWhereInput => {
  if (!req.user) throw new ApiError(401, "unauthorized request");
  if (req.user.role === "ADMIN") return { organizationId: req.user.orgs?.id ?? null };
  if (req.user.role === "USER") return { assignedToId: req.user.id };
  return { organizationId: { not: null } };
};

const SORTABLE = ["name", "serialNumber", "ipAddress", "model", "status", "createdAt"] as const;

// GET /api/v1/device-location/list?page&limit&search&status&organizationId&sortBy&sortOrder
// Paginated "My Devices". Existing GET /api/v1/device is untouched.
export const listMyDevices = asyncHandlers(async (req: newReq, res: Response) => {
  const { page, limit, skip } = parsePagination(req.query);
  const search = cleanSearch(req.query.search);
  const status = cleanSearch(req.query.status, 20).toLowerCase();
  const organizationId = cleanSearch(req.query.organizationId);

  const scope = myDevicesWhere(req);
  const organizationScope: Prisma.DeviceWhereInput = { AND: [scope, { organizationId }] };
  const and: Prisma.DeviceWhereInput[] = organizationId ? [organizationScope] : [scope];
  if (search) {
    and.push({
      OR: [
        { name: { contains: search, mode: "insensitive" } },
        { serialNumber: { contains: search, mode: "insensitive" } },
        { ipAddress: { contains: search } },
      ],
    });
  }
  if (status && status !== "all") and.push({ status: { equals: status, mode: "insensitive" } });
  const where: Prisma.DeviceWhereInput = { AND: and };

  const [rows, totalRecords, organizationDevice] = await Promise.all([
    prisma.device.findMany({
      where,
      include: {
        orgs: { select: { id: true, name: true } },
        assignedTo: { select: { id: true, name: true, email: true } },
      },
      orderBy: parseSort(req.query, SORTABLE, { field: "createdAt", order: "desc" }) as Prisma.DeviceOrderByWithRelationInput[],
      skip,
      take: limit,
    }),
    prisma.device.count({ where }),
    organizationId
      ? prisma.device.findFirst({
          where: organizationScope,
          select: { orgs: { select: { id: true, name: true } } },
        })
      : null,
  ]);

  return res
    .status(200)
    .json(new ApiResponse(200, {
      data: rows,
      pagination: buildPagination(page, limit, totalRecords),
      ...(organizationId ? { organization: organizationDevice?.orgs ?? null } : {}),
    }, "Devices fetched"));
});

const MAP_LIMIT = 5000;

// GET /api/v1/device-location/map — devices (within the caller's scope) that have coordinates.
export const getMapDevices = asyncHandlers(async (req: newReq, res: Response) => {
  const scope = myDevicesWhere(req);
  const located: Prisma.DeviceWhereInput = { AND: [scope, { latitude: { not: null } }, { longitude: { not: null } }] };

  const [devices, totalDevices] = await Promise.all([
    prisma.device.findMany({
      where: located,
      select: {
        id: true,
        name: true,
        serialNumber: true,
        ipAddress: true,
        status: true,
        latitude: true,
        longitude: true,
        address: true,
        pincode: true,
        locationSource: true,
        locationAccuracy: true,
        orgs: { select: { id: true, name: true } },
      },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      take: MAP_LIMIT,
    }),
    prisma.device.count({ where: scope }),
  ]);

  // Last Seen = newest real telemetry record per device (one grouped query, no N+1).
  const lastSeen = devices.length
    ? await prisma.telemetry.groupBy({
        by: ["deviceId"],
        where: { deviceId: { in: devices.map((d) => d.id) } },
        _max: { createdAt: true },
      })
    : [];
  const lastSeenById = new Map(lastSeen.map((r) => [r.deviceId, r._max.createdAt]));

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        devices: devices.map((d) => ({ ...d, lastSeen: lastSeenById.get(d.id) ?? null })),
        withLocation: devices.length,
        withoutLocation: Math.max(0, totalDevices - devices.length),
      },
      "Map devices fetched"
    )
  );
});

// Writes: ADMIN and SUPERADMIN only; an ADMIN may only touch devices of their own organisation.
const loadWritableDevice = async (req: newReq) => {
  if (!req.user) throw new ApiError(401, "unauthorized request");
  if (req.user.role === "USER") throw new ApiError(403, "Users cannot edit device location");
  const id = req.params.id;
  if (!id) throw new ApiError(400, "Missing route parameter: id");
  const device = await prisma.device.findUnique({ where: { id }, select: { id: true, organizationId: true } });
  if (!device) throw new ApiError(404, "Device not found");
  if (req.user.role === "ADMIN" && (!req.user.orgs?.id || device.organizationId !== req.user.orgs.id))
    throw new ApiError(403, "Device belongs to another organization");
  return device;
};

const locationSelect = {
  id: true,
  latitude: true,
  longitude: true,
  address: true,
  pincode: true,
  locationSource: true,
  locationAccuracy: true,
} as const;

// PUT /api/v1/device-location/:id   body: { method: "address", address } | { method: "pincode", pincode }
// Optional: `preview: true` looks the location up and returns it WITHOUT saving, so the user can
// confirm the resolved place. `expected: { latitude, longitude }` (the previewed point) makes the
// save fail with 409 if the lookup now resolves somewhere else, so only a confirmed point is stored.
export const setDeviceLocation = asyncHandlers(async (req: newReq, res: Response) => {
  const device = await loadWritableDevice(req);
  const body = (req.body ?? {}) as {
    method?: unknown;
    address?: unknown;
    pincode?: unknown;
    preview?: unknown;
    expected?: unknown;
  };

  let data: Prisma.DeviceUpdateInput;
  let displayName = "";
  try {
    if (body.method === "address") {
      if (typeof body.address !== "string") throw new ApiError(400, "address is required");
      const r = await geocoder.geocodeAddress(body.address);
      displayName = r.displayName;
      data = {
        latitude: r.latitude,
        longitude: r.longitude,
        address: cleanAddress(body.address),
        pincode: null,
        locationSource: "address",
        locationAccuracy: "exact",
      };
    } else if (body.method === "pincode") {
      const pin = typeof body.pincode === "string" ? body.pincode.trim() : "";
      if (!isValidPincode(pin)) throw new ApiError(400, "PIN code must be 6 digits and cannot start with 0");
      const r = await geocoder.geocodePincode(pin);
      displayName = r.displayName;
      data = {
        latitude: r.latitude,
        longitude: r.longitude,
        address: null,
        pincode: pin,
        locationSource: "pincode",
        locationAccuracy: "approximate",
      };
    } else {
      throw new ApiError(400, 'method must be "address" or "pincode"');
    }
  } catch (err) {
    if (err instanceof GeocodeError) {
      const status = err.code === "UNAVAILABLE" ? 502 : err.code === "NOT_FOUND" ? 422 : 400;
      throw new ApiError(status, err.message);
    }
    throw err;
  }

  if (body.preview === true) {
    return res
      .status(200)
      .json(new ApiResponse(200, { preview: true, location: data, displayName }, "Location found — not saved yet"));
  }

  if (body.expected !== undefined) {
    const expected = (body.expected ?? {}) as { latitude?: unknown; longitude?: unknown };
    const same = (a: unknown, b: unknown) => typeof a === "number" && Math.abs(a - Number(b)) < 1e-6;
    if (!same(expected.latitude, data.latitude) || !same(expected.longitude, data.longitude))
      throw new ApiError(409, "The location lookup returned a different result. Find the location again and confirm it.");
  }

  const updated = await prisma.device.update({ where: { id: device.id }, data, select: locationSelect });
  return res.status(200).json(new ApiResponse(200, { location: updated, displayName }, "Location saved"));
});

// DELETE /api/v1/device-location/:id — clears the stored location (device then leaves the map).
export const clearDeviceLocation = asyncHandlers(async (req: newReq, res: Response) => {
  const device = await loadWritableDevice(req);
  const updated = await prisma.device.update({
    where: { id: device.id },
    data: { latitude: null, longitude: null, address: null, pincode: null, locationSource: null, locationAccuracy: null },
    select: locationSelect,
  });
  return res.status(200).json(new ApiResponse(200, { location: updated }, "Location cleared"));
});
