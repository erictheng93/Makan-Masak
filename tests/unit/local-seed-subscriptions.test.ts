import { createTestDB } from "../helpers/test-db";
import type Database from "better-sqlite3";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";

// Anchored on this file so the test works from any cwd.
const ROOT_DIR = fileURLToPath(new URL("../..", import.meta.url)).slice(0, -1);

const repoRoot = ROOT_DIR;
const demoRestaurantId = "019469a0-0099-7000-8000-000000000099";

describe("local seed subscriptions", () => {
  let db: Database.Database | undefined;

  afterEach(() => {
    db?.close();
    db = undefined;
  });

  it("provisions owner1's demo restaurant with modules used by the owner dashboard", async () => {
    db = (await createTestDB()).raw();

    const seedSql = readFileSync(
      join(repoRoot, "scripts/seed-local.sql"),
      "utf8",
    );
    db.exec(seedSql);

    const shop = db.prepare(
      "SELECT enable_shop_mode, settings FROM restaurants WHERE id = ?",
    );
    const demo = shop.get(demoRestaurantId) as {
      enable_shop_mode: number;
      settings: string;
    };
    expect(demo.enable_shop_mode).toBe(1);
    expect(JSON.parse(demo.settings)).toMatchObject({
      enableDineIn: true,
      enableTakeaway: true,
    });
    db.exec(
      readFileSync(join(repoRoot, "scripts/seed-e2e-fixtures.sql"), "utf8"),
    );
    db.exec(`
      UPDATE restaurants SET enable_shop_mode = 0;
      INSERT INTO users (id, username, password_hash, role, restaurant_id,full_name,created_at_ms,updated_at_ms)
      VALUES ('other-chef', 'chef1', 'unchanged', 2, '019469a0-0099-7000-8000-000000009002','Other Chef',1,1);
    `);
    db.exec(seedSql);
    expect(shop.get(demoRestaurantId)).toMatchObject({ enable_shop_mode: 0 });

    expect(
      db
        .prepare("SELECT password_hash FROM users WHERE id = 'other-chef'")
        .pluck()
        .get(),
    ).toBe("unchanged");

    const owner = db
      .prepare(
        "SELECT username, role, restaurant_id FROM users WHERE username = ?",
      )
      .get("owner1") as
      | { username: string; role: number; restaurant_id: string }
      | undefined;
    expect(owner).toEqual({
      username: "owner1",
      role: 1,
      restaurant_id: demoRestaurantId,
    });

    const subscription = db
      .prepare(
        `SELECT plan_tier, module_overrides, is_active
           FROM shop_subscriptions
          WHERE restaurant_id = ?`,
      )
      .get(demoRestaurantId) as
      | {
          plan_tier: string;
          module_overrides: string;
          is_active: number;
        }
      | undefined;

    expect(subscription).toBeDefined();
    expect(subscription?.is_active).toBe(1);

    const modules = JSON.parse(subscription?.module_overrides ?? "{}") as
      | Record<string, boolean>
      | undefined;
    expect(modules).toMatchObject({
      online_ordering: true,
      analytics: true,
    });
  });

  it("seeds the second vendor once when other shops already use the next IDs", async () => {
    db = (await createTestDB()).raw();
    db.exec(readFileSync(join(repoRoot, "scripts/seed-local.sql"), "utf8"));
    db.exec(`
      INSERT INTO categories (id, restaurant_id, name, created_at_ms, updated_at_ms)
      VALUES (9002, '${demoRestaurantId}', 'Other', 1, 1);
      INSERT INTO menu_items (id, restaurant_id, category_id, name, price_cents, created_at_ms, updated_at_ms)
      VALUES (9003, '${demoRestaurantId}', 9002, 'Other', 100, 1, 1);
    `);
    const fixtures = readFileSync(
      join(repoRoot, "scripts/seed-e2e-fixtures.sql"),
      "utf8",
    );
    db.exec(fixtures);
    db.exec(fixtures);
    expect(
      db
        .prepare(
          `SELECT i.name FROM menu_items i JOIN categories c
      ON c.id = i.category_id AND c.restaurant_id = i.restaurant_id
      WHERE i.restaurant_id = '019469a0-0099-7000-8000-000000009002'`,
        )
        .all(),
    ).toEqual([{ name: "E2E 測試蚵仔煎" }]);
  });
});
