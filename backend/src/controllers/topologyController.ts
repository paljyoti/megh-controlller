import type { Response } from "express";
import type { Prisma } from "@prisma/client";
import prisma from "../db/client.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import ApiError from "../utils/ApiError.js";
import { asyncHandlers } from "../utils/asyncHandler.js";
import type { newReq } from "../schema/types.js";
import { buildTopology } from "../services/topology/topologyGraph.js";
import { refreshDeviceMacTable, refreshDeviceLldpNeighbors } from "../services/topology/topologyPoller.js";
import { getDeviceCapabilities } from "../commands/deviceCommands.js";
import { CommandTimeoutError } from "../services/deviceCommand.js";
import { macToColon } from "../services/topology/macTableParser.js";
import { deviceWhereForUser as scopeWhereForUser } from "../services/topology/topologyScope.js";
import {
  NetworkInputError,
  NetworkNotFoundError,
  buildNetwork,
  buildOverview,
  listPortEndpoints,
  parseNetworkFilters,
  type Viewer,
} from "../services/topology/networkView.js";

// Same device-scoping rule as deviceController / alarmController: SUPERADMIN sees everything,
// ADMIN sees their org's devices, USER sees only devices assigned to them. The rule itself now
// lives in services/topology/topologyScope.ts (unchanged) so the network views share it.
const deviceWhereForUser = (req: newReq): Prisma.DeviceWhereInput => {
  if (!req.user) throw new ApiError(401, "unauthorized request");
  return scopeWhereForUser(req.user);
};

const viewerOf = (req: newReq): Viewer => {
  if (!req.user) throw new ApiError(401, "unauthorized request");
  return { id: req.user.id, role: req.user.role, orgs: req.user.orgs ? { id: req.user.orgs.id } : null };
};

// Bad input is the caller's mistake (400); an unknown or not-visible device is a 404.
const asApiError = async <T>(work: () => Promise<T>): Promise<T> => {
  try {
    return await work();
  } catch (err) {
    if (err instanceof NetworkInputError) throw new ApiError(400, err.message);
    if (err instanceof NetworkNotFoundError) throw new ApiError(404, err.message);
    throw err;
  }
};

const findScopedDevice = async (req: newReq, id: string) => {
  const device = await prisma.device.findFirst({
    where: { AND: [{ OR: [{ id }, { serialNumber: id }] }, deviceWhereForUser(req)] },
  });
  if (!device) throw new ApiError(404, "Device not found");
  return device;
};

// GET /api/v1/topology
export const getTopology = asyncHandlers(async (req: newReq, res: Response) => {
  const graph = await buildTopology(deviceWhereForUser(req));
  return res.status(200).json(new ApiResponse(200, graph, "Topology fetched"));
});

// POST /api/v1/topology/refresh          — re-poll every online switch in scope now
// POST /api/v1/topology/refresh?device=… — just that one
// Sends only the read-only "show mac-address-table"; waits for the switches so the caller
// gets a fresh graph on the next GET.
export const refreshTopology = asyncHandlers(async (req: newReq, res: Response) => {
  const single = typeof req.query.device === "string" ? req.query.device : null;
  const devices = single
    ? [await findScopedDevice(req, single)]
    : await prisma.device.findMany({
        where: { AND: [deviceWhereForUser(req), { status: "online" }] },
      });

  const results: {
    deviceId: string;
    name: string;
    ok: boolean;
    rows?: number;
    error?: string;
    lldpOk?: boolean;
    lldpRows?: number;
    lldpError?: string;
  }[] = [];
  for (const d of devices) {
    const result: (typeof results)[number] = { deviceId: d.id, name: d.name, ok: false };
    try {
      const { rows } = await refreshDeviceMacTable(d);
      result.ok = true;
      result.rows = rows;
    } catch (err) {
      result.error = err instanceof CommandTimeoutError ? "Device did not respond" : (err as Error).message;
    }

    if (getDeviceCapabilities(d.model).lldp) {
      try {
        const { rows } = await refreshDeviceLldpNeighbors(d);
        result.lldpOk = true;
        result.lldpRows = rows;
      } catch (err) {
        result.lldpError = err instanceof CommandTimeoutError ? "Device did not respond" : (err as Error).message;
      }
    }

    results.push(result);
  }
  return res.status(200).json(new ApiResponse(200, { results }, "Topology refresh completed"));
});

// GET /api/v1/topology/overview — organization -> location -> device counts for the viewer.
// Reads the database only; nothing is sent to a switch.
export const getTopologyOverview = asyncHandlers(async (req: newReq, res: Response) => {
  const data = await asApiError(() => buildOverview(prisma, viewerOf(req)));
  return res.status(200).json(new ApiResponse(200, data, "Topology overview fetched"));
});

// GET /api/v1/topology/network?organizationId=&locationKey= — switches, LLDP links and per-port
// endpoint counts of one organization / location. Reads the database only.
export const getNetworkTopology = asyncHandlers(async (req: newReq, res: Response) => {
  const data = await asApiError(() =>
    buildNetwork(prisma, viewerOf(req), parseNetworkFilters(req.query as Record<string, unknown>)),
  );
  return res.status(200).json(new ApiResponse(200, data, "Network topology fetched"));
});

// GET /api/v1/topology/device/:id/endpoints?port=&page=&limit=&vlan=&search= — the MAC addresses
// learned on one port, paginated. Reads the database only.
export const getPortEndpoints = asyncHandlers(async (req: newReq, res: Response) => {
  const id = req.params.id;
  if (!id) throw new ApiError(400, "Missing route parameter: id");
  const data = await asApiError(() =>
    listPortEndpoints(prisma, viewerOf(req), { deviceId: id, query: req.query as Record<string, unknown> }),
  );
  return res.status(200).json(new ApiResponse(200, data, "Port endpoints fetched"));
});

// GET /api/v1/topology/device/:id/mac-table — the raw learned-MAC list for one switch,
// grouped per port. Also what the "Mac Address Table" tab on the device page can show.
export const getDeviceMacTable = asyncHandlers(async (req: newReq, res: Response) => {
  const id = req.params.id;
  if (!id) throw new ApiError(400, "Missing route parameter: id");
  const device = await findScopedDevice(req, id);

  const entries = await prisma.macEntry.findMany({
    where: { deviceId: device.id },
    orderBy: [{ port: "asc" }, { vlanId: "asc" }, { mac: "asc" }],
  });

  const ports: Record<string, number> = {};
  for (const e of entries) ports[e.port] = (ports[e.port] ?? 0) + 1;

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        device: { id: device.id, name: device.name, serialNumber: device.serialNumber },
        total: entries.length,
        ports,
        updatedAt: entries.reduce<Date | null>(
          (min, e) => (min === null || e.lastSeen < min ? e.lastSeen : min),
          null,
        ),
        entries: entries.map((e) => ({
          id: e.id,
          port: e.port,
          mac: macToColon(e.mac),
          vlanId: e.vlanId,
          type: e.type,
          learnedAt: e.learnedAt,
          firstSeen: e.firstSeen,
          lastSeen: e.lastSeen,
        })),
      },
      "MAC table fetched",
    ),
  );
});
