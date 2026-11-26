/*
  A tiny in-process, per-key mutex: calls with the SAME key run strictly one after another (FIFO);
  calls with DIFFERENT keys never wait on each other. Used so only one LLDP refresh per switch is
  in flight at a time (see topologyPoller.ts), whether it was started by the background poller or
  by the manual refresh endpoint.

  How it works: for each key the map holds the "tail" promise of the queue — it resolves when the
  most recently queued caller has finished. A new caller chains behind the current tail, becomes
  the new tail, waits for the previous tail, runs, then resolves its own link.

  Safety properties:
    - A link only ever RESOLVES, never rejects, so a failing operation cannot poison the chain and
      there are no unhandled rejections from the internal promises. The operation's own error is
      still returned to its caller (the returned promise rejects normally).
    - The link is released in `finally`, so success, a thrown error, a timeout rejection, or a
      database failure all free the lock for the next caller.
    - Cleanup: a caller deletes the key only if the map's tail is still ITS OWN link. If anyone
      queued behind it, the tail is theirs, so the entry stays until the last waiter finishes —
      the entry can never be removed while a caller is waiting, and when the queue drains the key
      is removed so the map does not grow with the number of devices ever seen.

  Limits: this is per Node process. It does not coordinate multiple backend instances.
 */

export interface KeyedMutex {
  run<T>(key: string, operation: () => Promise<T>): Promise<T>;
  // Number of keys that currently have a running or queued operation (for tests/diagnostics).
  pendingKeys(): number;
}

export const createKeyedMutex = (): KeyedMutex => {
  const tails = new Map<string, Promise<void>>();

  return {
    async run<T>(key: string, operation: () => Promise<T>): Promise<T> {
      const previous = tails.get(key) ?? Promise.resolve();
      let release!: () => void;
      const mine = new Promise<void>((resolve) => {
        release = resolve;
      });
      const tail = previous.then(() => mine);
      tails.set(key, tail);

      await previous; // never rejects: every link only resolves
      try {
        return await operation();
      } finally {
        release();
        if (tails.get(key) === tail) tails.delete(key);
      }
    },
    pendingKeys: () => tails.size,
  };
};
