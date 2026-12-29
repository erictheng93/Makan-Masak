import { isTransientD1Error } from "@makanmasak/utils";

/**
 * Retry for transient D1 failures.
 *
 * Which messages count as transient lives in `isTransientD1Error`, shared with
 * the local-dev read retry: this file used to keep its own list, and it missed
 * the bare "internal error; reference = ..." D1 returns on a platform blip. D1
 * already retries read-only queries twice, so this is the layer above that,
 * for unattended paths where one blip would otherwise page a human.
 *
 * Only wrap idempotent work. A retry after "Network connection lost" may run a
 * write that already landed, so anything that creates rows or moves money
 * must not go through here.
 */

/** Walks `cause`: Drizzle wraps the D1 error as "Failed query: ...". */
export function isRetryableD1Error(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; current != null && depth < 5; depth++) {
    if (isTransientD1Error(current)) return true;
    current = current instanceof Error ? current.cause : undefined;
  }
  return false;
}

export interface D1RetryOptions {
  retries?: number;
  baseDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Defaults wait ~3.75s on average (7.5s at most): cron has time to spare. */
export async function withD1Retry<T>(
  operation: () => PromiseLike<T>,
  { retries = 4, baseDelayMs = 500, sleep = defaultSleep }: D1RetryOptions = {},
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await operation();
    } catch (error) {
      if (attempt >= retries || !isRetryableD1Error(error)) throw error;
      // Exponential backoff with full jitter, as Cloudflare recommends.
      await sleep(Math.random() * baseDelayMs * 2 ** attempt);
    }
  }
}
