import { macOui, macToColon, normalizeMac } from "./macTableParser.js";
import { isMacStale } from "./topologyTiming.js";

// Classification of the MAC addresses learned on a switch port ("endpoints"). Pure logic.
//
// What a MAC table entry proves: this MAC was learned on this port, in this VLAN, at some time.
// It does NOT prove a direct connection: on a port that faces another switch the MACs belong to
// everything behind that switch. Nothing here ever creates a physical link.

export const CLASSIFICATION = {
  registered: "registered-device",
  unknown: "unknown-endpoint",
} as const;
export type EndpointClassification = (typeof CLASSIFICATION)[keyof typeof CLASSIFICATION];

export const LABEL_REGISTERED = "Registered device (system MAC match)";
export const LABEL_UNKNOWN = "Unknown endpoint";
// A vendor prefix shared with a managed switch is only a hint. It is never reported as "a switch".
export const LABEL_UNKNOWN_OUI = "Unknown endpoint (OUI matches a managed switch)";

export interface ManagedDeviceRef {
  id: string;
  name: string;
  macAddress: string | null;
}

export interface EndpointContext {
  // normalised dotted MAC -> the managed device, or "ambiguous" when two managed devices claim it
  byMac: ReadonlyMap<string, { id: string; name: string } | "ambiguous">;
  ouis: ReadonlySet<string>;
}

// Build it ONLY from devices the viewer is allowed to see, so a MAC belonging to a device the
// viewer cannot see is reported as an unknown endpoint and nothing about that device leaks.
export const buildEndpointContext = (devices: readonly ManagedDeviceRef[]): EndpointContext => {
  const byMac = new Map<string, { id: string; name: string } | "ambiguous">();
  const ouis = new Set<string>();
  for (const d of devices) {
    const mac = d.macAddress ? normalizeMac(d.macAddress) : null;
    if (!mac) continue;
    ouis.add(macOui(mac));
    byMac.set(mac, byMac.has(mac) ? "ambiguous" : { id: d.id, name: d.name });
  }
  return { byMac, ouis };
};

export interface EndpointRow {
  mac: string; // as stored, dotted
  vlanId: number;
  type: string;
  learnedAt: string | null;
  firstSeen: Date;
  lastSeen: Date;
}

export interface ClassifiedEndpoint {
  mac: string; // colon form
  vlanId: number;
  type: string;
  learnedAt: string | null;
  firstSeen: string;
  lastSeen: string;
  stale: boolean;
  classification: EndpointClassification;
  classificationLabel: string;
  registeredDevice: { id: string; name: string } | null;
  ouiMatchesManagedSwitch: boolean;
  seenOnSwitches: number;
}

export const classifyEndpoint = (
  row: EndpointRow,
  ctx: EndpointContext,
  now: Date,
  seenOnSwitches = 1,
): ClassifiedEndpoint => {
  const mac = normalizeMac(row.mac);
  const match = mac ? ctx.byMac.get(mac) : undefined;
  const registeredDevice = match && match !== "ambiguous" ? match : null;
  const ouiMatchesManagedSwitch = !registeredDevice && !!mac && ctx.ouis.has(macOui(mac));
  return {
    mac: mac ? macToColon(mac) : row.mac,
    vlanId: row.vlanId,
    type: row.type,
    learnedAt: row.learnedAt,
    firstSeen: row.firstSeen.toISOString(),
    lastSeen: row.lastSeen.toISOString(),
    stale: isMacStale(row.lastSeen, now),
    classification: registeredDevice ? CLASSIFICATION.registered : CLASSIFICATION.unknown,
    classificationLabel: registeredDevice ? LABEL_REGISTERED : ouiMatchesManagedSwitch ? LABEL_UNKNOWN_OUI : LABEL_UNKNOWN,
    registeredDevice: registeredDevice ? { id: registeredDevice.id, name: registeredDevice.name } : null,
    ouiMatchesManagedSwitch,
    seenOnSwitches,
  };
};

// MAC search accepts the address as the switch prints it (aabb.ccdd.eeff) or with ":" / "-"
// separators. Entries are stored dotted, so the input is rewritten to the dotted form; a fragment
// matches from the start of the address (an OUI or the first bytes) or inside one dotted group.
// Returns null for "no filter" and "invalid" for text that can never be part of a MAC.
export const macSearchFragment = (input: string): string | null | "invalid" => {
  const s = input.trim().toLowerCase();
  if (!s) return null;
  if (!/^[0-9a-f.:-]+$/.test(s)) return "invalid";
  const hex = s.replace(/[.:-]/g, "");
  if (!hex) return "invalid";
  if (hex.length > 12) return "invalid";
  return hex.match(/.{1,4}/g)!.join(".");
};
