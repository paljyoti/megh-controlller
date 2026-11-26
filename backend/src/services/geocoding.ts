// Address / PIN-code -> coordinates. Provider is configurable (GEOCODER_BASE_URL) and speaks the
// Nominatim `/search` API, so any Nominatim-compatible server can replace the public one.
//
// Public Nominatim usage policy (https://operations.osmfoundation.org/policies/nominatim/):
// max 1 request/second, an identifying User-Agent, no bulk geocoding. Device locations are set
// by hand, one at a time, so that is respected here by serialising calls with a minimum gap.
// Only the address text or PIN code is ever sent — never device, organisation or user data.

export type GeocodeErrorCode = "NOT_FOUND" | "UNAVAILABLE" | "INVALID_INPUT";

export class GeocodeError extends Error {
  code: GeocodeErrorCode;
  constructor(code: GeocodeErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

export interface GeocodeResult {
  latitude: number;
  longitude: number;
  displayName: string;
}

export interface GeocoderOptions {
  baseUrl?: string;
  userAgent?: string;
  timeoutMs?: number;
  minIntervalMs?: number;
  fetchImpl?: typeof fetch;
}

// India bounding box — a PIN code result outside it is a wrong match, not a valid location.
const INDIA = { latMin: 6, latMax: 38, lonMin: 68, lonMax: 98 };

export const isValidPincode = (v: string) => /^[1-9][0-9]{5}$/.test(v);

// Replaces C0/C1 control characters (including NUL, tabs and newlines) with a space and collapses
// runs of whitespace. Letters in any script, punctuation and zero-width joiners are kept.
export const cleanAddress = (v: string) =>
  v.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").replace(/\s+/g, " ").trim();

export const createGeocoder = (opts: GeocoderOptions = {}) => {
  const baseUrl = (opts.baseUrl ?? "https://nominatim.openstreetmap.org").replace(/\/+$/, "");
  const userAgent = opts.userAgent ?? "MeghController/1.0 (device-location)";
  const timeoutMs = opts.timeoutMs ?? 8000;
  const minIntervalMs = opts.minIntervalMs ?? 1100;
  const doFetch = opts.fetchImpl ?? fetch;

  // Serialise requests and keep >= minIntervalMs between the starts of consecutive calls.
  let chain: Promise<unknown> = Promise.resolve();
  let lastStart = 0;
  const throttled = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = chain.then(async () => {
      const wait = lastStart + minIntervalMs - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      lastStart = Date.now();
      return fn();
    });
    chain = run.catch(() => undefined);
    return run;
  };

  const search = async (params: Record<string, string>): Promise<GeocodeResult> =>
    throttled(async () => {
      const url = `${baseUrl}/search?${new URLSearchParams({ format: "jsonv2", limit: "1", ...params })}`;
      let res: Response;
      try {
        res = await doFetch(url, {
          headers: { "User-Agent": userAgent, Accept: "application/json" },
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch {
        throw new GeocodeError("UNAVAILABLE", "Location service is unreachable. Try again later.");
      }
      if (!res.ok) throw new GeocodeError("UNAVAILABLE", `Location service error (HTTP ${res.status}).`);
      let body: unknown;
      try {
        body = await res.json();
      } catch {
        throw new GeocodeError("UNAVAILABLE", "Location service returned an invalid response.");
      }
      const first = Array.isArray(body) ? (body[0] as Record<string, unknown> | undefined) : undefined;
      const latitude = Number(first?.lat);
      const longitude = Number(first?.lon);
      if (!first || !Number.isFinite(latitude) || !Number.isFinite(longitude))
        throw new GeocodeError("NOT_FOUND", "No location found. Check the address or PIN code and try again.");
      return { latitude, longitude, displayName: String(first.display_name ?? "") };
    });

  return {
    async geocodeAddress(address: string): Promise<GeocodeResult> {
      const q = cleanAddress(address);
      if (q.length < 5 || q.length > 300)
        throw new GeocodeError("INVALID_INPUT", "Address must be between 5 and 300 characters.");
      return search({ q });
    },
    async geocodePincode(pincode: string): Promise<GeocodeResult> {
      if (!isValidPincode(pincode))
        throw new GeocodeError("INVALID_INPUT", "PIN code must be 6 digits and cannot start with 0.");
      const r = await search({ postalcode: pincode, country: "India", countrycodes: "in" });
      if (r.latitude < INDIA.latMin || r.latitude > INDIA.latMax || r.longitude < INDIA.lonMin || r.longitude > INDIA.lonMax)
        throw new GeocodeError("NOT_FOUND", "No location found for this PIN code in India.");
      return r;
    },
  };
};

// Process-wide instance used by the controller. Env vars are optional; defaults are the public
// Nominatim server. Set GEOCODER_USER_AGENT to something that identifies your deployment.
export const geocoder = createGeocoder({
  ...(process.env.GEOCODER_BASE_URL ? { baseUrl: process.env.GEOCODER_BASE_URL } : {}),
  ...(process.env.GEOCODER_USER_AGENT ? { userAgent: process.env.GEOCODER_USER_AGENT } : {}),
});
