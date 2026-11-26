import { api } from "../../services/api";

// Shared helpers for the location dialogs (kept out of the component files for fast refresh).

export type LocationMethod = "address" | "pincode";
export interface LocationValue {
  method: LocationMethod;
  address: string;
  pincode: string;
}

export const emptyLocation = (): LocationValue => ({ method: "address", address: "", pincode: "" });

// Same rule as cleanAddress in backend/src/services/geocoding.ts: control characters become a
// space and whitespace is collapsed; letters in any script and punctuation are kept.
export const sanitizeAddress = (v: string) =>
  // eslint-disable-next-line no-control-regex
  v.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").replace(/\s+/g, " ").trim();

export const locationFilled = (v: LocationValue) =>
  v.method === "address" ? sanitizeAddress(v.address).length > 0 : v.pincode.trim().length > 0;

export const errorMessage = (err: unknown, fallback: string) =>
  (err as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;

const locationBody = (v: LocationValue) =>
  v.method === "address"
    ? { method: "address" as const, address: sanitizeAddress(v.address) }
    : { method: "pincode" as const, pincode: v.pincode.trim() };

// A looked-up place waiting for the user's confirmation. Nothing is saved at this stage.
export interface ResolvedLocation {
  name: string;
  latitude: number;
  longitude: number;
}

// Looks the location up without saving it, so it can be shown for confirmation.
export const findLocation = async (deviceId: string, v: LocationValue): Promise<ResolvedLocation> => {
  const res = await api.setDeviceLocation(deviceId, { ...locationBody(v), preview: true });
  const { displayName, location } = res.data.data;
  return { name: displayName || "", latitude: location.latitude, longitude: location.longitude };
};

// Saves only the confirmed lookup: the server refuses (409) if it now resolves somewhere else.
export const saveLocation = (deviceId: string, v: LocationValue, confirmed: ResolvedLocation) =>
  api.setDeviceLocation(deviceId, {
    ...locationBody(v),
    expected: { latitude: confirmed.latitude, longitude: confirmed.longitude },
  });
