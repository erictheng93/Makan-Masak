import { describe, expect, it } from "vitest";
import {
  dishCategoryQuerySchema,
  dishSearchQuerySchema,
  restaurantBrowseQuerySchema,
  serviceSearchQuerySchema,
  serviceTypeFacetQuerySchema,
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

  it.each([
    ["false", false],
    ["0", false],
    ["", false],
    ["true", true],
    ["1", true],
    [true, true],
    [false, false],
  ] as const)("parses discovery query flags %j as %s", (value, expected) => {
    const query = {
      city: "Taipei",
      takeaway: value,
      delivery: value,
      openNow: value,
    };
    const flags = { takeaway: expected, delivery: expected };
    expect(dishCategoryQuerySchema.parse(query)).toMatchObject(flags);
    for (const schema of [
      dishSearchQuerySchema,
      restaurantBrowseQuerySchema,
      serviceSearchQuerySchema,
      serviceTypeFacetQuerySchema,
    ]) {
      expect(schema.parse(query)).toMatchObject({
        ...flags,
        openNow: expected,
      });
    }
  });

  it("rejects malformed boolean filters", () => {
    expect(
      restaurantBrowseQuerySchema.safeParse({ openNow: "sometimes" }).success,
    ).toBe(false);
  });
});
