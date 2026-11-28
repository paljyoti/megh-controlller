import type { Response } from "express";
import type { Device } from "@prisma/client";
import prisma from "../db/client.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandlers } from "../utils/asyncHandler.js";
import { runDeviceCommand } from "../services/deviceCommand.js";
import { MONITOR_SECTIONS, MONITOR_VERIFIED_MODELS, isMonitorSection } from "../services/monitor/monitorSections.js";
import { isDetailSection, resolveDetailSection, type DetailSectionDef } from "../services/monitor/monitorDetailSections.js";
import { createKeyedMutex } from "../services/topology/keyedMutex.js";
import type { newReq } from "../schema/types.js";

const COMMAND_TIMEOUT_MS = 20000;

// A switch has one CLI; concurrent show commands (several browser tabs, auto-refresh, the
// topology poller) risk interleaving. Monitor reads for the SAME device therefore run one
// section at a time, and the commands inside a section run one after another. Different
// devices never wait on each other. (Per backend process; see keyedMutex.ts.)
const monitorLock = createKeyedMutex();

type AccessResult = { ok: true; device: Device } | { ok: false; status: number; message: string };

// Same device/organisation scoping as the other per-device controllers (SUPERADMIN: any device;
// ADMIN: own organisation; other users: only devices assigned to them).
const verifyDeviceAccess = async (req: newReq, deviceId: string): Promise<AccessResult> => {
  const device = await prisma.device.findFirst({ where: { OR: [{ id: deviceId }, { serialNumber: deviceId }] } });
  if (!device) return { ok: false, status: 404, message: "Device not found" };
  if (!req.user) return { ok: false, status: 401, message: "unauthorized request" };
  if (req.user.role === "SUPERADMIN") return { ok: true, device };
  if (req.user.role === "ADMIN") {
    if (device.organizationId !== req.user.orgs?.id)
      return { ok: false, status: 403, message: "Access denied: device not in your organization" };
    return { ok: true, device };
  }
  if (device.assignedToId !== req.user.id)
    return { ok: false, status: 403, message: "Access denied: device not assigned to you" };
  return { ok: true, device };
};

// GET /api/v1/device/:id/monitor/:section
// On-demand detail sections also take one validated query parameter (?port= / ?group= / ?vlan=).
// READ-ONLY: runs the section's documented "show" commands over the existing MQTT request/
// response pipeline and returns parsed LIVE device output. Nothing is written to the device
// or to the database (apart from the standard CommandLog row every command leaves).
export const getMonitorSection = asyncHandlers(async (req: newReq, res: Response) => {
  const access = await verifyDeviceAccess(req, String(req.params.id ?? ""));
  if (!access.ok) return res.status(access.status).json(new ApiResponse(access.status, {}, access.message));
  const { device } = access;

  const section = String(req.params.section ?? "");
  let def: DetailSectionDef;
  if (isMonitorSection(section)) {
    def = MONITOR_SECTIONS[section];
  } else if (isDetailSection(section)) {
    const resolved = resolveDetailSection(section, req.query as Record<string, unknown>);
    if (!resolved.ok) return res.status(400).json(new ApiResponse(400, {}, resolved.message));
    def = resolved.def;
  } else {
    return res.status(404).json(new ApiResponse(404, {}, `Unknown monitor section: ${section}`));
  }

  if (!MONITOR_VERIFIED_MODELS.has(device.model)) {
    return res.status(200).json(
      new ApiResponse(
        200,
        { supported: false, section, model: device.model, reason: `Monitor output formats are not verified for model "${device.model}"` },
        "Monitor section not supported on this model",
      ),
    );
  }

  if (device.status !== "online")
    return res.status(409).json(new ApiResponse(409, {}, `Device is ${device.status}; it must be online to read live data`));

  const entries = Object.entries(def.commands);

  const settled = await monitorLock.run(device.id, async () => {
    const results: PromiseSettledResult<Awaited<ReturnType<typeof runDeviceCommand>>>[] = [];
    for (const [, command] of entries) {
      // Defence in depth: Monitor is read-only, so only "show" commands may ever be sent.
      if (!/^show\s/.test(command)) {
        results.push({ status: "rejected", reason: new Error(`refusing non-show command: ${command}`) });
        continue;
      }
      try {
        results.push({
          status: "fulfilled",
          value: await runDeviceCommand(device, { command, mode: "exec", logParams: { source: "monitor", section } }, COMMAND_TIMEOUT_MS),
        });
      } catch (err) {
        results.push({ status: "rejected", reason: err });
      }
    }
    return results;
  });

  const outputs: Record<string, string> = {};
  const errors: { command: string; message: string }[] = [];
  settled.forEach((r, i) => {
    const [key, command] = entries[i] as [string, string];
    if (r.status === "rejected") {
      errors.push({ command, message: r.reason instanceof Error ? r.reason.message : "Command failed" });
    } else if (r.value.response.status !== 0 || typeof r.value.response.data !== "string") {
      errors.push({ command, message: r.value.response.message || `Switch returned status ${r.value.response.status}` });
    } else {
      outputs[key] = r.value.response.data;
    }
  });

  // Every command failed: nothing live to show.
  if (errors.length === entries.length)
    return res.status(502).json(new ApiResponse(502, { errors }, "Device did not return any data"));

  return res.status(200).json(
    new ApiResponse(
      200,
      { supported: true, section, model: device.model, collectedAt: new Date().toISOString(), data: def.build(outputs), errors },
      "Monitor data fetched from device",
    ),
  );
});
