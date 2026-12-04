import { useCallback, useEffect, useRef, useState } from "react";
import { topologyApi } from "../../services/topologyApi";
import { buildDeviceRows, type DeviceRow } from "./hierarchyModel";

// Devices of locations, read on demand from GET /topology/network (one request per location, at
// most a few at a time) and cached until reset. Reads stored data only: nothing is sent to a switch.

export interface LocationDetail {
  state: "loading" | "ok" | "error" | "too-large";
  rows: DeviceRow[];
  switches: number; // size of the selection (known even when it is too large to list)
  message: string | null;
}

export interface LocationRef {
  id: string; // `${organizationId}|${key}`
  organizationId: string;
  key: string;
}

const CONCURRENCY = 3;

export function useLocationDetails() {
  const [details, setDetails] = useState<Record<string, LocationDetail>>({});
  const store = useRef<Record<string, LocationDetail>>({});
  const queue = useRef<LocationRef[]>([]);
  const refs = useRef<Record<string, LocationRef>>({});
  const queued = useRef(new Set<string>());
  const active = useRef(0);
  const generation = useRef(0); // a reset makes answers that are still on the way irrelevant
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // Built once: the queue worker calls itself when a request ends, so it is created in one piece
  // from the refs and the (stable) state setter rather than as a callback that refers to itself.
  const [{ pump, publish }] = useState(() => {
    const publishNow = () => {
      if (alive.current) setDetails({ ...store.current });
    };
    const run = (): void => {
      while (active.current < CONCURRENCY && queue.current.length > 0) {
        const loc = queue.current.shift()!;
        queued.current.delete(loc.id);
        const gen = generation.current;
        active.current++;
        topologyApi
          .getNetwork({ organizationId: loc.organizationId, locationKey: loc.key })
          .then((res) => {
            if (gen !== generation.current) return;
            const view = res.data.data;
            store.current[loc.id] = view.requiresLocationSelection
              ? {
                  state: "too-large",
                  rows: [],
                  switches: view.selection.switches,
                  message: `${view.selection.switches} switches are too many to list here (limit ${view.limits.maxSwitches}).`,
                }
              : { state: "ok", rows: buildDeviceRows(view), switches: view.selection.switches, message: null };
          })
          .catch((err: unknown) => {
            if (gen !== generation.current) return;
            const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
            store.current[loc.id] = { state: "error", rows: [], switches: 0, message: message || "Failed to load devices" };
          })
          .finally(() => {
            active.current--;
            if (gen === generation.current) publishNow();
            run();
          });
      }
    };
    return { pump: run, publish: publishNow };
  });

  // Load a location unless it is already loaded, loading or queued.
  const ensure = useCallback(
    (loc: LocationRef) => {
      if (store.current[loc.id]) return;
      refs.current[loc.id] = loc;
      store.current[loc.id] = { state: "loading", rows: [], switches: 0, message: null };
      queued.current.add(loc.id);
      queue.current.push(loc);
      publish();
      pump();
    },
    [pump, publish],
  );

  // Read every loaded location again. The rows already shown stay until the new ones arrive, so
  // the tables do not flash "Loading" on the periodic refresh.
  const refresh = useCallback(() => {
    for (const loc of Object.values(refs.current)) {
      if (queued.current.has(loc.id)) continue;
      queued.current.add(loc.id);
      queue.current.push(loc);
    }
    pump();
  }, [pump]);

  // Forget everything (Reload, or the data changed).
  const reset = useCallback(() => {
    generation.current++;
    store.current = {};
    refs.current = {};
    queued.current = new Set();
    queue.current = [];
    // `active` is left alone: requests already on the way still finish and release their slot.
    publish();
  }, [publish]);

  return { details, ensure, refresh, reset };
}
