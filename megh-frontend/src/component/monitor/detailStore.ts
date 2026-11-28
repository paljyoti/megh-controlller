// State of the on-demand Monitor detail requests, kept OUTSIDE the React tree. The Overview panel
// is unmounted when another tab is opened; a request that is still pending must keep its buttons
// disabled when the user comes back. Pure module (no React, no network), one entry per key.
//
// What survives leaving the panel: only the pending request (and its "loading" row). Finished
// results are dropped once nobody is looking, so old details do not reappear later. A request that
// finishes while the panel is closed is dropped too.
import type { MonitorError } from "../../services/monitorApi";

export type DetailState<T> =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ok"; data: T; collectedAt: string; errors: MonitorError[] };

export interface DetailSnapshot {
  results: Readonly<Record<string, DetailState<unknown>>>;
  pending: boolean;
}

const EMPTY: DetailSnapshot = { results: {}, pending: false };

export const createDetailStore = () => {
  const snapshots = new Map<string, DetailSnapshot>();
  const listeners = new Map<string, Set<() => void>>();

  const getSnapshot = (key: string): DetailSnapshot => snapshots.get(key) ?? EMPTY;

  const set = (key: string, next: DetailSnapshot) => {
    if (!next.pending && Object.keys(next.results).length === 0) snapshots.delete(key);
    else snapshots.set(key, next);
    listeners.get(key)?.forEach((notify) => notify());
  };

  // Keep only what is still in progress.
  const dropFinished = (key: string) => {
    const current = getSnapshot(key);
    const results = Object.fromEntries(Object.entries(current.results).filter(([, s]) => s.status === "loading"));
    if (Object.keys(results).length !== Object.keys(current.results).length) set(key, { ...current, results });
  };

  const subscribe = (key: string, notify: () => void) => {
    const watchers = listeners.get(key) ?? new Set<() => void>();
    watchers.add(notify);
    listeners.set(key, watchers);
    return () => {
      watchers.delete(notify);
      if (watchers.size === 0) {
        listeners.delete(key);
        dropFinished(key);
      }
    };
  };

  // Runs one request. Returns false without calling it if one is already pending for this key.
  // `request` resolves to the finished state; a rejection is turned into an error state.
  const run = async (key: string, id: string, request: () => Promise<DetailState<unknown>>): Promise<boolean> => {
    if (getSnapshot(key).pending) return false;
    set(key, { pending: true, results: { ...getSnapshot(key).results, [id]: { status: "loading" } } });
    let finished: DetailState<unknown>;
    try {
      finished = await request();
    } catch {
      finished = { status: "error", message: "Failed to load data from the device" };
    }
    set(key, { pending: false, results: { ...getSnapshot(key).results, [id]: finished } });
    if (!listeners.has(key)) dropFinished(key);
    return true;
  };

  // Forgets finished results (Refresh). A pending request is never forgotten.
  const clear = (key: string) => dropFinished(key);

  return { getSnapshot, subscribe, run, clear };
};
