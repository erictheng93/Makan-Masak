import { drizzle } from "drizzle-orm/d1";
import { and, eq, lte, or, sql } from "drizzle-orm";
import { ephemeralKv } from "@makanmasak/database";

/**
 * The slice of the Workers KV API the write-heavy callers use, so a caller
 * moves from KV to D1 by swapping the object it is handed.
 */
export interface EphemeralStore {
  get(key: string): Promise<string | null>;
  get<T>(key: string, type: "json"): Promise<T | null>;
  put(
    key: string,
    value: string,
    options: { expirationTtl: number },
  ): Promise<void>;
  delete(key: string, expectedValue?: string): Promise<void>;
}

/** Drizzle's D1 and better-sqlite3 drivers both satisfy this. */
type EphemeralDb = Pick<
  ReturnType<typeof drizzle>,
  "select" | "insert" | "update" | "delete"
>;

/**
 * Key/value state backed by the `ephemeral_kv` D1 table. See the schema file
 * for why this is not Workers KV. Unlike KV it is strongly consistent and has
 * no 60-second minimum TTL.
 */
export class D1EphemeralStore implements EphemeralStore {
  constructor(
    private readonly db: EphemeralDb,
    private readonly now: () => number = Date.now,
  ) {}

  get(key: string): Promise<string | null>;
  get<T>(key: string, type: "json"): Promise<T | null>;
  async get(key: string, type?: "json"): Promise<unknown> {
    const [row] = await this.db
      .select({ value: ephemeralKv.value, expiresAt: ephemeralKv.expiresAt })
      .from(ephemeralKv)
      .where(eq(ephemeralKv.key, key))
      .limit(1);
    if (!row || row.expiresAt.getTime() <= this.now()) return null;
    return type === "json" ? JSON.parse(row.value) : row.value;
  }

  async put(
    key: string,
    value: string,
    options: { expirationTtl: number },
  ): Promise<void> {
    const expiresAt = new Date(this.now() + options.expirationTtl * 1000);
    await this.db
      .insert(ephemeralKv)
      .values({ key, value, expiresAt })
      .onConflictDoUpdate({
        target: ephemeralKv.key,
        set: { value, expiresAt },
      });
  }

  /**
   * Count one attempt unless `limit` is already reached. One statement, so
   * parallel callers cannot all pass on the same read. An expired counter
   * restarts at 1. A refused attempt changes nothing, so it does not extend
   * the window. Returns the new count, or null when refused.
   */
  async increment(
    key: string,
    options: { limit: number; expirationTtl: number },
  ): Promise<number | null> {
    const now = this.now();
    const expiresAt = new Date(now + options.expirationTtl * 1000);
    const expired = lte(ephemeralKv.expiresAt, new Date(now));
    const count = sql`CAST(${ephemeralKv.value} AS INTEGER)`;
    const [row] = await this.db
      .insert(ephemeralKv)
      .values({ key, value: "1", expiresAt })
      .onConflictDoUpdate({
        target: ephemeralKv.key,
        set: {
          value: sql`CASE WHEN ${expired} THEN '1' ELSE CAST(${count} + 1 AS TEXT) END`,
          expiresAt,
        },
        setWhere: or(expired, sql`${count} < ${options.limit}`),
      })
      .returning({ value: ephemeralKv.value });
    return row ? Number(row.value) : null;
  }

  /**
   * `increment` for a window that is fixed when the first attempt is counted:
   * later attempts do not move the expiry, and the caller learns when it is.
   * One statement when allowed; a refusal reads the expiry afterwards.
   */
  async hit(
    key: string,
    options: { limit: number; expirationTtl: number },
  ): Promise<{ count: number | null; expiresAt: number }> {
    const now = this.now();
    const expiresAt = new Date(now + options.expirationTtl * 1000);
    const expired = lte(ephemeralKv.expiresAt, new Date(now));
    const count = sql`CAST(${ephemeralKv.value} AS INTEGER)`;
    const [row] = await this.db
      .insert(ephemeralKv)
      .values({ key, value: "1", expiresAt })
      .onConflictDoUpdate({
        target: ephemeralKv.key,
        set: {
          value: sql`CASE WHEN ${expired} THEN '1' ELSE CAST(${count} + 1 AS TEXT) END`,
          expiresAt: sql`CASE WHEN ${expired} THEN ${expiresAt.getTime()} ELSE ${ephemeralKv.expiresAt} END`,
        },
        setWhere: or(expired, sql`${count} < ${options.limit}`),
      })
      .returning({
        value: ephemeralKv.value,
        expiresAt: ephemeralKv.expiresAt,
      });
    if (row) {
      return { count: Number(row.value), expiresAt: row.expiresAt.getTime() };
    }
    const [current] = await this.db
      .select({ expiresAt: ephemeralKv.expiresAt })
      .from(ephemeralKv)
      .where(eq(ephemeralKv.key, key))
      .limit(1);
    return {
      count: null,
      expiresAt: current?.expiresAt.getTime() ?? expiresAt.getTime(),
    };
  }

  /** Give back one counted attempt, in one statement. */
  async release(key: string): Promise<void> {
    const count = sql`CAST(${ephemeralKv.value} AS INTEGER)`;
    await this.db
      .update(ephemeralKv)
      .set({ value: sql`CAST(${count} - 1 AS TEXT)` })
      .where(and(eq(ephemeralKv.key, key), sql`${count} > 0`));
  }

  async delete(key: string, expectedValue?: string): Promise<void> {
    // A later order can reuse an expired slot before cleanup runs.
    await this.db
      .delete(ephemeralKv)
      .where(
        and(
          eq(ephemeralKv.key, key),
          expectedValue === undefined
            ? undefined
            : eq(ephemeralKv.value, expectedValue),
        ),
      );
  }

  /**
   * Read and delete in one statement. For one-time values: a get followed by a
   * delete lets two concurrent requests both read the value.
   */
  async take(key: string): Promise<string | null> {
    const [row] = await this.db
      .delete(ephemeralKv)
      .where(eq(ephemeralKv.key, key))
      .returning({
        value: ephemeralKv.value,
        expiresAt: ephemeralKv.expiresAt,
      });
    if (!row || row.expiresAt.getTime() <= this.now()) return null;
    return row.value;
  }

  /** For the daily cleanup cron; readers already ignore expired rows. */
  async deleteExpired(): Promise<void> {
    await this.db
      .delete(ephemeralKv)
      .where(lte(ephemeralKv.expiresAt, new Date(this.now())));
  }
}

export function ephemeralStore(env: { DB: D1Database }): D1EphemeralStore {
  return new D1EphemeralStore(drizzle(env.DB));
}
