import { reactive } from "vue";

/** Reads give up re-asking after this many, so steady writes cannot starve them. */
const MAX_READS = 3;

/**
 * What a list with per-row write buttons needs, so an optimistic row stays put:
 *
 * - `run(key, action)` lets one action per key through at a time; a second tap
 *   resolves to `undefined`. `isPending(key)` disables that row's buttons.
 * - `track(request)` wraps the write request itself.
 * - `read(request)` wraps the list request. A response asked for before a write
 *   finished may still hold the old row, so it is thrown away and asked again.
 *
 * Only wrap the API call in `track`: a `read` inside it would wait for itself.
 */
export function useRowWrites<K extends string | number>() {
  const pending = reactive(new Set<K>()) as Set<K>;
  const inFlight = new Set<Promise<unknown>>();
  let writes = 0;

  const isPending = (key: K) => pending.has(key);

  const run = async <T>(
    key: K,
    action: () => Promise<T>,
  ): Promise<T | undefined> => {
    if (pending.has(key)) return undefined;
    pending.add(key);
    try {
      return await action();
    } finally {
      pending.delete(key);
    }
  };

  const track = async <T>(request: () => Promise<T>): Promise<T> => {
    writes++;
    const sent = request();
    inFlight.add(sent);
    try {
      return await sent;
    } finally {
      inFlight.delete(sent);
    }
  };

  const read = async <T>(request: () => Promise<T>): Promise<T> => {
    for (let attempt = 1; ; attempt++) {
      // Checked again after each wait: another write may have started meanwhile.
      while (inFlight.size > 0) await Promise.allSettled(inFlight);
      const before = writes;
      const result = await request();
      if (before === writes || attempt === MAX_READS) return result;
    }
  };

  return { isPending, run, track, read };
}
