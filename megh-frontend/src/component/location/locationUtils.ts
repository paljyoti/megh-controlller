import { api } from "../../services/api";

// Shared helpers for the location dialogs (kept out of the component files for fast refresh).

export type LocationMethod = "address" | "pincode";
export interface LocationValue {
  method: LocationMethod;
  address: string;
  pincode: string;
}

export const emptyLocation = (): LocationValue => ({ method: "address", address: "", pincode: "" });

export const locationFilled = (v: LocationValue) =>
  v.method === "address" ? v.address.trim().length > 0 : v.pincode.trim().length > 0;

export const errorMessage = (err: unknown, fallback: string) =>
  (err as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;

export const saveLocation = (deviceId: string, v: LocationValue) =>
  v.method === "address"
    ? api.setDeviceLocation(deviceId, { method: "address", address: v.address.trim() })
    : api.setDeviceLocation(deviceId, { method: "pincode", pincode: v.pincode.trim() });
