import type { Response } from "express";
import type { Device } from "@prisma/client";
import prisma from "../db/client.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandlers } from "../utils/asyncHandler.js";
import { runDeviceCommand, CommandTimeoutError } from "../services/deviceCommand.js";
import { createKeyedMutex } from "../services/topology/keyedMutex.js";
import {
  ALL_ACTIONS,
  ALL_SHOW,
  ValidationError,
  isShowSection,
  parseIpSourceBindings,
  parseStormControl,
  parseIsolation,
  parseDnsHosts,
  maskSecrets,
  parseCableDetect,
  parseRelayStatus,
  parseTimeRanges,
  parseErrdisableDetails,
  parseRateLimit,
  pickConfigLines,
  parseUsers,
} from "../commands/configExtra/index.js";
import type { SecretSpec } from "../commands/configExtra/index.js";
import type { newReq } from "../schema/types.js";

// Port Mirroring, ERPS, 802.1X, MAC-auth, RADIUS and IP Source Guard (Configuration page).
// Stateless on purpose: nothing is stored in the database — reads are live "show" output from the
// switch, writes are the documented CLI commands. Only TR-family models are supported (those are
// the commands in the TR configuration guide).
const SUPPORTED_MODELS = new Set<string>(["TR-MS2910-P"]);
// DNS commands were captured from a "Managed Ethernet Switch" too, so that model may use them.
const DNS_MODELS = new Set<string>([...SUPPORTED_MODELS, "Managed Ethernet Switch"]);
const modelAllowed = (model: string, feature: string) => (feature === "dns" ? DNS_MODELS : SUPPORTED_MODELS).has(model);
const COMMAND_TIMEOUT_MS = 20000;

// One CLI per switch: commands for the same device run one at a time.
const deviceLock = createKeyedMutex();

type AccessResult = { ok: true; device: Device } | { ok: false; status: number; message: string };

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

// GET /api/v1/device/:id/config-extra/:section  (section: mirror | erps | dot1x | macauth | radius | ipsg | extend | violation | dns)
export const getConfigExtraSection = asyncHandlers(async (req: newReq, res: Response) => {
  const access = await verifyDeviceAccess(req, String(req.params.id ?? ""));
  if (!access.ok) return res.status(access.status).json(new ApiResponse(access.status, {}, access.message));
  const { device } = access;

  const section = String(req.params.section ?? "");
  if (!isShowSection(section)) return res.status(404).json(new ApiResponse(404, {}, `Unknown section: ${section}`));

  if (!modelAllowed(device.model, section))
    return res.status(200).json(new ApiResponse(200, { supported: false, section, model: device.model }, "Not supported on this model"));
  if (device.status !== "online")
    return res.status(409).json(new ApiResponse(409, {}, `Device is ${device.status}; it must be online to read live data`));

  const commands = ALL_SHOW[section]!(req.query as Record<string, unknown>);
  const outputs: Record<string, string> = {};
  const errors: { command: string; message: string }[] = [];

  await deviceLock.run(device.id, async () => {
    for (const [key, command] of Object.entries(commands)) {
      if (!/^show\s/.test(command)) continue; // read endpoint: show commands only
      try {
        const { response } = await runDeviceCommand(device, { command, mode: "exec", logParams: { source: "config-extra", section } }, COMMAND_TIMEOUT_MS);
        if (response.status !== 0 || typeof response.data !== "string")
          errors.push({ command, message: response.message || `Switch returned status ${response.status}` });
        else outputs[key] = response.data;
      } catch (err) {
        errors.push({ command, message: err instanceof CommandTimeoutError ? "Device did not respond in time" : "Command failed" });
      }
    }
  });

  const data: Record<string, unknown> = { supported: true, section, outputs, errors };
  if (section === "ipsg") data.bindings = parseIpSourceBindings(outputs.bindings ?? "");
  if (section === "collect") for (const k of Object.keys(outputs)) outputs[k] = maskSecrets(outputs[k] ?? "");
  if (section === "timerange") { data.ranges = parseTimeRanges(outputs.config ?? ""); delete outputs.config; }
  if (section === "relay") data.relay = parseRelayStatus(outputs.status ?? "");
  if (section === "cable") data.cable = parseCableDetect(outputs.out ?? "");
  if (section === "dns") Object.assign(data, parseDnsHosts(outputs.hosts ?? ""));
  if (section === "snmp") { data.lines = pickConfigLines(outputs.config ?? "", "snmp-server"); delete outputs.config; }
  if (section === "violation") data.errdisable = parseErrdisableDetails(outputs.details ?? "");
  if (section === "users") { data.users = parseUsers(outputs.config ?? ""); delete outputs.config; }
  if (section === "extend") {
    data.storm = parseStormControl(outputs.storm ?? "");
    data.isolation = parseIsolation(outputs.isolate ?? "");
    data.rateLimit = parseRateLimit(outputs.rate ?? "");
  }
  return res.status(200).json(new ApiResponse(200, data, "Fetched"));
});

// POST /api/v1/device/:id/config-extra/:feature/:action — body = the action's fields
// e.g. POST .../mirror/source.add { session: 1, port: "gigabitEthernet0/1", direction: "rx" }
export const runConfigExtraAction = asyncHandlers(async (req: newReq, res: Response) => {
  const access = await verifyDeviceAccess(req, String(req.params.id ?? ""));
  if (!access.ok) return res.status(access.status).json(new ApiResponse(access.status, {}, access.message));
  const { device } = access;

  const key = `${String(req.params.feature)}.${String(req.params.action)}`;
  const builder = Object.prototype.hasOwnProperty.call(ALL_ACTIONS, key) ? ALL_ACTIONS[key] : undefined;
  if (!builder) return res.status(404).json(new ApiResponse(404, {}, `Unknown action: ${key}`));

  if (!modelAllowed(device.model, String(req.params.feature)))
    return res.status(400).json(new ApiResponse(400, {}, `Not supported on this device model (${device.model})`));

  let specs: SecretSpec[];
  try {
    const body = req.body && typeof req.body === "object" ? (req.body as Record<string, unknown>) : {};
    specs = builder(body);
  } catch (err) {
    if (err instanceof ValidationError) return res.status(400).json(new ApiResponse(400, {}, err.message));
    throw err;
  }

  if (device.status !== "online")
    return res.status(409).json(new ApiResponse(409, {}, `Device is ${device.status}; it must be online to configure this`));

  // Run in order; stop at the first rejection so a half-applied list is reported clearly.
  const result = await deviceLock.run(device.id, async () => {
    const requestIds: string[] = [];
    const outputs: string[] = [];
    for (const spec of specs) {
      // Secrets must not stay in CommandLog in clear text: overwrite the stored command once it has run.
      const { redacted, timeoutMs, ...toSend } = spec;
      const scrub = async (requestId: string | undefined) => {
        if (redacted && requestId) await prisma.commandLog.updateMany({ where: { requestId }, data: { command: redacted } }).catch(() => undefined);
      };
      try {
        const { requestId, response } = await runDeviceCommand(device, { ...toSend, logParams: { source: "config-extra", action: key } }, timeoutMs ?? COMMAND_TIMEOUT_MS);
        await scrub(requestId);
        requestIds.push(requestId);
        if (typeof response.data === "string" && response.data.trim()) outputs.push(response.data);
        if (response.status !== 0)
          return { ok: false as const, status: 422, requestIds, message: response.message || "Switch rejected the command", failedCommand: spec.command };
      } catch (err) {
        if (err instanceof CommandTimeoutError) { requestIds.push(err.requestId); await scrub(err.requestId); }
        return { ok: false as const, status: 504, requestIds, message: "Device did not respond in time", failedCommand: spec.command };
      }
    }
    return { ok: true as const, requestIds, outputs };
  });

  if (!result.ok)
    return res
      .status(result.status)
      .json(new ApiResponse(result.status, { requestIds: result.requestIds, failedCommand: result.failedCommand, applied: result.requestIds.length - 1 }, result.message));
  return res.status(200).json(new ApiResponse(200, { requestIds: result.requestIds, applied: specs.length, outputs: result.outputs }, "Applied"));
});
