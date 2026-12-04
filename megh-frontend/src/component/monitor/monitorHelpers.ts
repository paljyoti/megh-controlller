import { useCallback, useEffect, useState } from "react";
import { monitorApi, type MonitorDataMap, type MonitorError, type MonitorSectionKey } from "../../services/monitorApi";

export const NA = "N/A";

export type MonitorState<T> =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "unsupported"; reason: string; model: string }
  | { status: "ok"; data: T; collectedAt: string; errors: MonitorError[] };

// Loads one Monitor section (read-only, live from the device through the backend). The request
// is not auto-repeated: each load runs the switch's show commands, so refresh is user-driven.
export function useMonitor<K extends MonitorSectionKey>(deviceId: string | undefined, section: K) {
  const [state, setState] = useState<MonitorState<MonitorDataMap[K]>>({ status: "loading" });
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!deviceId) return;
    setRefreshing(true);
    try {
      const res = await monitorApi.get(deviceId, section);
      const body = res.data.data;
      if (body.supported) {
        setState({ status: "ok", data: body.data, collectedAt: body.collectedAt, errors: body.errors });
      } else {
        setState({ status: "unsupported", reason: body.reason, model: body.model });
      }
    } catch (err) {
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setState({ status: "error", message: message || "Failed to load data from the device" });
    } finally {
      setRefreshing(false);
    }
  }, [deviceId, section]);

  useEffect(() => {
    setState({ status: "loading" });
    load();
  }, [load]);

  return { state, refreshing, reload: load };
}

// ── Formatting helpers (never invent values: anything missing is N/A) ─────────────────────
export const text = (v: string | number | null | undefined): string =>
  v === null || v === undefined || v === "" ? NA : String(v);

export const count = (v: string | null | undefined): string => {
  if (v === null || v === undefined || v === "") return NA;
  return /^\d+$/.test(v) ? BigInt(v).toLocaleString() : NA;
};

export const bytes = (v: string | null | undefined): string => {
  if (v === null || v === undefined || !/^\d+$/.test(v)) return NA;
  const n = Number(v);
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
};

export const bitsPerSec = (v: string | null | undefined): string => {
  if (v === null || v === undefined || !/^\d+$/.test(v)) return NA;
  const n = Number(v);
  if (n < 1000) return `${n} bps`;
  if (n < 1e6) return `${(n / 1e3).toFixed(1)} Kbps`;
  return `${(n / 1e6).toFixed(2)} Mbps`;
};

export const onOff = (v: boolean | null | undefined, on = "Enabled", off = "Disabled"): string =>
  v === null || v === undefined ? NA : v ? on : off;
