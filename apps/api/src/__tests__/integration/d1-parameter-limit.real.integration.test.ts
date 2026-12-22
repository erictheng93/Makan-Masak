/**
 * Writes that outgrow D1's 100 bound parameters per statement, against
 * miniflare's D1, which enforces the limit where better-sqlite3 does not.
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import {
  ingredientDefinitions,
  menuItemIngredients,
  restaurantFaqs,
  reviews,
} from "@makanmasak/database";
import {
  createTestDatabase,
  type TestDatabase,
} from "@makanmasak/database/testing";
import type { Env } from "../../types/env";
import { IngredientService } from "../../features/ingredients/services/IngredientService";
import { RecipeService } from "../../features/ingredients/services/RecipeService";
import { RestaurantsService } from "../../features/restaurants/services/RestaurantsService";
import { ReviewService } from "../../features/reviews/services/ReviewService";
import { buildSeedHelpers } from "./helpers/seed-helper";

let testDb: TestDatabase;
let seed: ReturnType<typeof buildSeedHelpers>;
let restaurantId: string;

beforeAll(async () => {
  testDb = await createTestDatabase();
  seed = buildSeedHelpers(testDb);
});

afterAll(async () => {
  await testDb?.dispose();
});

beforeEach(async () => {
  await testDb.truncateAll();
  restaurantId = (await seed.restaurant()).id;
});

const faqs = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    question: `Q${i}`,
    answer: `A${i}`,
  }));

function saveFaqs(count: number) {
  const env = { DB: testDb.bindings.DB } as Env;
  return new RestaurantsService(env.DB, env).updateContactProfile(
    restaurantId,
    { messagingChannels: {}, faqs: faqs(count) },
  );
}

async function ingredients(count: number) {
  return new IngredientService(testDb.bindings.DB).bulkImport(
    restaurantId,
    Array.from({ length: count }, (_, i) => ({ name: `I${i}`, unit: "g" })),
  );
}

describe("writes larger than one D1 statement", () => {
  it("saves 50 FAQs", async () => {
    const profile = await saveFaqs(50);

    expect(profile?.faqs).toHaveLength(50);
  });

  it("keeps the old FAQs when the new ones cannot be written", async () => {
    await saveFaqs(3);
    await testDb.db
      .prepare(
        `CREATE TRIGGER fail_faq BEFORE INSERT ON restaurant_faqs
         BEGIN SELECT RAISE(ABORT, 'insert failed'); END`,
      )
      .run();

    try {
      await expect(saveFaqs(20)).rejects.toThrow();
      expect(await testDb.drizzle.select().from(restaurantFaqs)).toHaveLength(
        3,
      );
    } finally {
      await testDb.db.prepare("DROP TRIGGER fail_faq").run();
    }
  });

  it("imports 500 ingredients", async () => {
    await expect(ingredients(500)).resolves.toEqual({ imported: 500 });

    expect(
      await testDb.drizzle.select().from(ingredientDefinitions),
    ).toHaveLength(500);
  });

  it("saves a recipe with 120 ingredients", async () => {
    await ingredients(120);
    const rows = await testDb.drizzle.select().from(ingredientDefinitions);
    const item = await seed.menuItem(restaurantId);

    await new RecipeService(testDb.bindings.DB).setRecipe(
      restaurantId,
      item.id,
      rows.map((row) => ({
        ingredientId: row.id,
        quantityPerServing: 1,
        unit: "g",
      })),
    );

    expect(
      await testDb.drizzle.select().from(menuItemIngredients),
    ).toHaveLength(120);
  });

  it("stores a review that rates 50 dishes", async () => {
    const items = [];
    for (let i = 0; i < 50; i += 1) {
      const item = await seed.menuItem(restaurantId);
      items.push({ menuItemId: item.id, rating: 5 });
    }
    const order = await seed.order(restaurantId, { status: "delivered" });

    await new ReviewService(testDb.bindings.DB).submitOrderReview(
      {
        id: order.id,
        restaurantId,
        status: "delivered",
        customerId: null,
      },
      { rating: 5, content: null, customerId: null, items },
    );

    expect(await testDb.drizzle.select().from(reviews)).toHaveLength(51);
  });
});
