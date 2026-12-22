import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import axios, { AxiosError, type InternalAxiosRequestConfig } from "axios";
import {
  clearCustomerAccessToken,
  getCustomerAccessToken,
  setCustomerAccessToken,
} from "@/services/customerAccessToken";

const requests: InternalAxiosRequestConfig[] = [];
let refreshStatus = 200;
const originalAdapter = axios.defaults.adapter;
let orderApi: (typeof import("@/services/orderApi"))["orderApi"];

const reply = (
  config: InternalAxiosRequestConfig,
  status: number,
  data?: unknown,
) => {
  const response = {
    data: { success: status === 200, data },
    status,
    statusText: String(status),
    headers: {},
    config,
  };
  if (status === 200) return response;
  throw new AxiosError(
    "failed",
    "ERR_BAD_REQUEST",
    config,
    undefined,
    response,
  );
};

beforeAll(async () => {
  vi.stubEnv("VITE_API_BASE_URL", "https://api.example.test/api/v1");
  // The expired token is refused; the refreshed one is accepted.
  axios.defaults.adapter = async (config) => {
    requests.push(config);
    if (config.url === "/customer/auth/refresh") {
      return reply(config, refreshStatus, { accessToken: "fresh" });
    }
    return config.headers.get("Authorization") === "Bearer fresh"
      ? reply(config, 200, { order: { id: config.url } })
      : reply(config, 401);
  };
  ({ orderApi } = await import("@/services/orderApi"));
}, 30_000);

afterAll(() => {
  axios.defaults.adapter = originalAdapter;
  clearCustomerAccessToken();
  vi.unstubAllEnvs();
});

beforeEach(() => {
  requests.length = 0;
  refreshStatus = 200;
  setCustomerAccessToken("expired");
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const refreshes = () =>
  requests.filter((r) => r.url === "/customer/auth/refresh").length;

describe("a customer request answered 401", () => {
  it("refreshes once and replays every waiting request", async () => {
    await expect(
      Promise.all([orderApi.getOrder("a"), orderApi.getOrder("b")]),
    ).resolves.toEqual([
      { id: "/customers/me/orders/a" },
      { id: "/customers/me/orders/b" },
    ]);

    expect(refreshes()).toBe(1);
    expect(getCustomerAccessToken()).toBe("fresh");
  });

  it("ends the session when the refresh is refused", async () => {
    refreshStatus = 401;

    await expect(orderApi.getOrder("a")).rejects.toMatchObject({
      status: 401,
    });
    expect(getCustomerAccessToken()).toBeNull();
  });

  it("keeps the token when the refresh cannot be answered", async () => {
    refreshStatus = 503;

    await expect(orderApi.getOrder("a")).rejects.toMatchObject({
      status: 401,
    });
    expect(getCustomerAccessToken()).toBe("expired");
  });
});
