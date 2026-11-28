// Runs the on-demand Monitor detail requests. Nothing here runs by itself: a request is sent only
// when load() is called from a button, and only one can be pending per device. The pending state
// lives in detailStore, so it is still there after switching tabs and coming back.
import { useCallback, useSyncExternalStore } from "react";
import { getUser } from "../../services/api";
import { monitorApi, type MonitorDetailMap } from "../../services/monitorApi";
import { createDetailStore, type DetailState } from "./detailStore";

export type { DetailState };
export type DetailSection = keyof MonitorDetailMap;

const PARAM: Record<DetailSection, string> = { portdetail: "port", lacp: "group", svi: "vlan" };

const store = createDetailStore();

export function useDetailRequests(deviceId: string | undefined) {
  // Per signed-in user as well as per device, so one login never sees another's request.
  const key = `${getUser()?.id ?? ""}|${deviceId ?? ""}`;
  const subscribe = useCallback((notify: () => void) => store.subscribe(key, notify), [key]);
  const { results, pending } = useSyncExternalStore(subscribe, () => store.getSnapshot(key));

  const load = useCallback(
    async (section: DetailSection, value: string) => {
      if (!deviceId) return;
      await store.run(key, `${section}:${value}`, async () => {
        try {
          const body = (await monitorApi.getDetail(deviceId, section, { [PARAM[section]]: value })).data.data;
          return body.supported
            ? { status: "ok", data: body.data, collectedAt: body.collectedAt, errors: body.errors }
            : { status: "error", message: `Not supported: ${body.reason}` };
        } catch (err) {
          const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
          return { status: "error", message: message || "Failed to load data from the device" };
        }
      });
    },
    [deviceId, key],
  );

  const get = <K extends DetailSection>(section: K, value: string) =>
    results[`${section}:${value}`] as DetailState<MonitorDetailMap[K]> | undefined;

  // Used by Refresh, so older details are not shown next to newer port data.
  const clear = useCallback(() => store.clear(key), [key]);

  return { get, load, clear, pending };
}

export type DetailRequests = ReturnType<typeof useDetailRequests>;
