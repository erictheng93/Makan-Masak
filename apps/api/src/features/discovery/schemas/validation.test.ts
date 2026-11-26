import { describe, expect, it } from "vitest";
import {
  dishCategoryQuerySchema,
  dishSearchQuerySchema,
  restaurantBrowseQuerySchema,
  serviceSearchQuerySchema,
} from "./validation";

describe("discovery query validation", () => {
  it("accepts catalog type filters for market product search", () => {
    expect(
      dishSearchQuerySchema.parse({
        marketId: "market-1",
        catalogType: "product",
      }),
    ).toMatchObject({
      marketId: "market-1",
      catalogType: "product",
    });

    expect(
      dishCategoryQuerySchema.parse({
        marketId: "market-1",
        catalogType: "menu_item",
      }),
    ).toMatchObject({
      marketId: "market-1",
      catalogType: "menu_item",
    });
  });

  it("rejects non-catalog result types on dish search", () => {
    expect(() =>
      dishSearchQuerySchema.parse({
        marketId: "market-1",
        catalogType: "service",
      }),
    ).toThrow();
  });

  it("accepts open status sorting for market catalog and service search", () => {
    expect(
      dishSearchQuerySchema.parse({
        marketId: "market-1",
        sortBy: "open_now",
      }),
    ).toMatchObject({
      marketId: "market-1",
      sortBy: "open_now",
    });

    expect(
      serviceSearchQuerySchema.parse({
        marketId: "market-1",
        sortBy: "open_now",
      }),
    ).toMatchObject({
      marketId: "market-1",
      sortBy: "open_now",
    });
  });

  it("accepts distance sorting when GPS coordinates are provided", () => {
    expect(
      dishSearchQuerySchema.parse({
        marketId: "market-1",
        lat: 24.1764,
        lng: 120.6466,
        sortBy: "distance",
      }),
    ).toMatchObject({
      marketId: "market-1",
      sortBy: "distance",
    });

    expect(
      serviceSearchQuerySchema.parse({
        marketId: "market-1",
        lat: 24.1764,
        lng: 120.6466,
        sortBy: "distance",
      }),
    ).toMatchObject({
      marketId: "market-1",
      sortBy: "distance",
    });

    expect(
      restaurantBrowseQuerySchema.parse({
        marketId: "market-1",
        lat: 24.1764,
        lng: 120.6466,
        sortBy: "distance",
      }),
    ).toMatchObject({
      marketId: "market-1",
      sortBy: "distance",
    });
  });

  it("rejects distance sorting without GPS coordinates", () => {
    expect(() =>
      dishSearchQuerySchema.parse({
        marketId: "market-1",
        sortBy: "distance",
      }),
    ).toThrow();

    expect(() =>
      serviceSearchQuerySchema.parse({
        marketId: "market-1",
        sortBy: "distance",
      }),
    ).toThrow();

    expect(() =>
      restaurantBrowseQuerySchema.parse({
        marketId: "market-1",
        sortBy: "distance",
      }),
    ).toThrow();
  });

  it("rejects dish and service search with no search scope", () => {
    // Without q, a market, a place, or GPS the query would scan every shop.
    expect(dishSearchQuerySchema.safeParse({ takeaway: true }).success).toBe(
      false,
    );
    expect(serviceSearchQuerySchema.safeParse({ openNow: true }).success).toBe(
      false,
    );
    expect(dishSearchQuerySchema.safeParse({ city: "Taipei" }).success).toBe(
      true,
    );
    expect(
      serviceSearchQuerySchema.safeParse({ serviceType: "booking" }).success,
    ).toBe(true);
  });

  // Bug: z.coerce.boolean() is Boolean(value), so the query-string "false"
  // parses as true. The customer FilterPanel toggles a filter off by sending
  // `takeaway=false`, which still filters to takeaway-only shops.
  it.fails("parses the query-string flag false as false", () => {
    expect(
      dishSearchQuerySchema.parse({ city: "Taipei", takeaway: "false" }),
    ).toMatchObject({ takeaway: false });
  });
});
