// Groups devices into "locations" using ONLY the location data a device already has
// (Device.pincode / Device.address). There is no Location table.
//
// A saved location holds a PIN code OR an address, never both (deviceLocationController stores
// pincode = null for an address and address = null for a PIN), so:
//   1. a valid saved PIN code               -> group "pin:<PIN>"            (source "saved")
//   2. else a 6-digit PIN inside the address -> group "pin:<PIN>"            (source "address-text")
//        the LAST such token is used; this is a heuristic read of free text
//   3. else an address without any PIN      -> group "nopin"
//   4. else no saved location               -> group "unset"
//
// A PIN code is a practical grouping key, NOT proof that two devices are in the same building or
// site. Groups are always per organization: the same PIN in two organizations is two groups.

export const PIN_RE = /^[1-9]\d{5}$/;
const PIN_IN_TEXT = /(?<![0-9])[1-9][0-9]{5}(?![0-9])/g;

export type LocationKind = "pin" | "nopin" | "unset";
export type PinSource = "saved" | "address-text";

export interface LocationClass {
  key: string; // "pin:110001" | "nopin" | "unset"
  kind: LocationKind;
  pincode: string | null;
  pinSource: PinSource | null;
  address: string | null; // whitespace-normalised
}

export const LOCATION_KEY_RE = /^(pin:[1-9]\d{5}|nopin|unset)$/;

export const normalizeAddress = (a: string | null | undefined): string | null => {
  const t = (a ?? "").replace(/\s+/g, " ").trim();
  return t ? t : null;
};

export const classifyLocation = (d: { pincode: string | null; address: string | null }): LocationClass => {
  const address = normalizeAddress(d.address);
  const saved = d.pincode?.trim() ?? "";
  if (PIN_RE.test(saved)) return { key: `pin:${saved}`, kind: "pin", pincode: saved, pinSource: "saved", address };
  if (address) {
    const found = address.match(PIN_IN_TEXT);
    const pin = found?.[found.length - 1];
    if (pin) return { key: `pin:${pin}`, kind: "pin", pincode: pin, pinSource: "address-text", address };
    return { key: "nopin", kind: "nopin", pincode: null, pinSource: null, address };
  }
  return { key: "unset", kind: "unset", pincode: null, pinSource: null, address: null };
};

export interface LocationGroup {
  id: string; // `${organizationId}|${key}`
  organizationId: string;
  key: string;
  kind: LocationKind;
  pincode: string | null;
  label: string;
  labelNote: string | null;
  pinSources: PinSource[];
  // A few distinct addresses for the label; `total` is the real number, nothing is hidden silently.
  addresses: { sample: string[]; total: number };
  deviceIds: string[];
}

export const locationGroupId = (organizationId: string, key: string) => `${organizationId}|${key}`;

const ADDRESS_SAMPLE = 3;
const KIND_ORDER: Record<LocationKind, number> = { pin: 0, nopin: 1, unset: 2 };

export const groupByLocation = <T extends { id: string; organizationId: string; pincode: string | null; address: string | null }>(
  devices: readonly T[],
): { groups: LocationGroup[]; groupOf: Map<string, LocationGroup> } => {
  const byId = new Map<string, LocationGroup & { _addr: Map<string, string> }>();
  for (const d of devices) {
    const loc = classifyLocation(d);
    const id = locationGroupId(d.organizationId, loc.key);
    let g = byId.get(id);
    if (!g) {
      g = {
        id,
        organizationId: d.organizationId,
        key: loc.key,
        kind: loc.kind,
        pincode: loc.pincode,
        label: loc.kind === "pin" ? `PIN ${loc.pincode}` : loc.kind === "nopin" ? "Address without PIN" : "Location not set",
        labelNote: null,
        pinSources: [],
        addresses: { sample: [], total: 0 },
        deviceIds: [],
        _addr: new Map(),
      };
      byId.set(id, g);
    }
    g.deviceIds.push(d.id);
    if (loc.pinSource && !g.pinSources.includes(loc.pinSource)) g.pinSources.push(loc.pinSource);
    // The first spelling seen is kept, so a repeat that differs only in letter case cannot replace it.
    if (loc.address && !g._addr.has(loc.address.toLowerCase())) g._addr.set(loc.address.toLowerCase(), loc.address);
  }
  const groups = [...byId.values()].map(({ _addr, ...g }) => {
    const distinct = [...new Set(_addr.values())].sort((a, b) => a.localeCompare(b));
    g.addresses = { sample: distinct.slice(0, ADDRESS_SAMPLE), total: distinct.length };
    if (g.kind === "pin") {
      g.labelNote = g.pinSources.includes("address-text")
        ? "PIN taken from the address text"
        : distinct.length === 0
          ? "PIN-only location (area level)"
          : null;
    }
    return g as LocationGroup;
  });
  groups.sort(
    (a, b) =>
      a.organizationId.localeCompare(b.organizationId) ||
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
      (a.pincode ?? "").localeCompare(b.pincode ?? ""),
  );
  const groupOf = new Map<string, LocationGroup>();
  for (const g of groups) for (const id of g.deviceIds) groupOf.set(id, g);
  return { groups, groupOf };
};
