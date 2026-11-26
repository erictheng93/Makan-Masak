import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
}));

vi.mock("axios", () => ({
  default: {
    create: () => ({ get: mocks.get, post: mocks.post }),
    isAxiosError: () => false,
  },
}));

import { ApiError, onboardingApi } from "./api";

describe("onboardingApi.getMarkets", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("loads every page so a city does not silently lose market choices", async () => {
    const firstPage = Array.from({ length: 100 }, (_, index) => ({
      id: `market-${index}`,
      name: `Market ${index}`,
    }));
    mocks.get
      .mockResolvedValueOnce({
        data: {
          success: true,
          data: { markets: firstPage, total: 101, page: 1, limit: 100 },
        },
      })
      .mockResolvedValueOnce({
        data: {
          success: true,
          data: {
            markets: [{ id: "market-100", name: "Market 100" }],
            total: 101,
            page: 2,
            limit: 100,
          },
        },
      });

    const result = await onboardingApi.getMarkets({
      country: "MY",
      city: "Kuala Lumpur",
    });

    expect(result).toHaveLength(101);
    expect(result.at(-1)).toEqual({
      id: "market-100",
      name: "Market 100",
    });
    expect(mocks.get).toHaveBeenNthCalledWith(1, "/markets", {
      params: {
        country: "MY",
        city: "Kuala Lumpur",
        limit: 100,
        page: 1,
      },
    });
    expect(mocks.get).toHaveBeenNthCalledWith(2, "/markets", {
      params: {
        country: "MY",
        city: "Kuala Lumpur",
        limit: 100,
        page: 2,
      },
    });
  });
});

describe("onboardingApi.getApplication", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("sends the tracking secret in the X-Onboarding-Secret header, never in the URL", async () => {
    mocks.get.mockResolvedValue({
      data: { success: true, data: { id: "app-1", status: "received" } },
    });

    await onboardingApi.getApplication("app-1", "s3cret");

    expect(mocks.get).toHaveBeenCalledOnce();
    expect(mocks.get).toHaveBeenCalledWith("/onboarding/applications/app-1", {
      headers: { "X-Onboarding-Secret": "s3cret" },
    });
  });

  it("throws an ApiError carrying the nested server error code", async () => {
    mocks.get.mockResolvedValue({
      data: {
        success: false,
        error: {
          code: "APPLICATION_SECRET_REQUIRED",
          message: "Application secret is required",
        },
      },
    });

    await expect(
      onboardingApi.getApplication("app-1", "bad"),
    ).rejects.toMatchObject({
      name: "ApiError",
      code: "APPLICATION_SECRET_REQUIRED",
      message: "Application secret is required",
    });
  });
});

describe("onboardingApi.createApplication", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const payload = {
    businessName: "Demo",
    contactName: "Lin",
    contactEmail: "lin@example.com",
    contactPhone: "0912345678",
    address: "1 Road",
    district: "Xitun",
    city: "Taichung",
    countryCode: "TW" as const,
    planId: "standard" as const,
    latitude: 24.1,
    longitude: 120.6,
  };

  it("posts the application and returns the server's data", async () => {
    mocks.post.mockResolvedValue({
      data: { success: true, data: { status: "received" } },
    });

    await expect(onboardingApi.createApplication(payload)).resolves.toEqual({
      status: "received",
    });
    expect(mocks.post).toHaveBeenCalledOnce();
    expect(mocks.post).toHaveBeenCalledWith(
      "/onboarding/applications",
      payload,
    );
  });

  it("maps the legacy flat error format to an ApiError with the same code", async () => {
    mocks.post.mockResolvedValue({
      data: { success: false, error: "bad input", code: "VALIDATION_ERROR" },
    });

    const error = await onboardingApi
      .createApplication(payload)
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      code: "VALIDATION_ERROR",
      message: "bad input",
    });
  });
});
