import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import axios, { type InternalAxiosRequestConfig } from "axios";
import { WaitingStatus } from "@makanmasak/shared-types";

// The failure paths below are driven on purpose and the code logs each one.
const silencedConsole: Array<{ mockRestore: () => void }> = [];
beforeEach(() => {
  for (const method of ["log"] as const) {
    silencedConsole.push(
      vi.spyOn(console, method).mockImplementation(() => {}),
    );
  }
});
afterEach(() => {
  silencedConsole.splice(0).forEach((spy) => spy.mockRestore());
});

const ticket = {
  id: "ticket-1",
  restaurantId: "rest-1",
  customerName: "Diner",
  customerPhone: "0912345678",
  partySize: 2,
  queueNumber: 1,
  queueDisplay: "A001",
  priority: 0,
  partiesAhead: 0,
  status: WaitingStatus.WAITING,
  createdAt: 1,
  updatedAt: 1,
  waitingToken: "private-ticket-capability",
};

describe("guest waiting ticket credentials", () => {
  const requests: InternalAxiosRequestConfig[] = [];
  const originalAdapter = axios.defaults.adapter;
  let waitingListApi: typeof import("@/services/waitingListApi").waitingListApi;
  let apiClient: typeof import("@/services/api").apiClient;

  // The API client reads VITE_API_BASE_URL and copies axios defaults when it is
  // first imported, so env and adapter are set before the (heavy) import, which
  // is paid here under the hook's own budget rather than inside the test body.
  beforeAll(async () => {
    vi.stubEnv("VITE_API_BASE_URL", "https://api.test");
    axios.defaults.adapter = async (config) => {
      requests.push(config);
      return {
        status: 200,
        statusText: "OK",
        headers: {},
        config,
        data: {
          success: true,
          data: config.url?.includes("/history?") ? [ticket] : ticket,
        },
      };
    };
    vi.resetModules();
    ({ waitingListApi } = await import("@/services/waitingListApi"));
    ({ apiClient } = await import("@/services/api"));
  }, 30_000);

  afterAll(() => {
    axios.defaults.adapter = originalAdapter;
    vi.unstubAllEnvs();
  });

  beforeEach(() => {
    localStorage.clear();
    requests.length = 0;
  });

  it("stores the join credential and sends it for polling, mutation, and both preorder paths", async () => {
    await waitingListApi.join({
      restaurantId: "rest-1",
      customerName: "Diner",
      customerPhone: "0912345678",
      partySize: 2,
    });
    expect(localStorage.getItem("wl:token:ticket-1")).toBe(
      "private-ticket-capability",
    );
    await waitingListApi.getById(ticket.id);
    await waitingListApi.cancel(ticket.id, ticket.customerPhone);
    await waitingListApi.confirmArrival(ticket.id, ticket.customerPhone);
    await apiClient.post("/guest-orders", { waitingListId: ticket.id });
    await apiClient.post("/orders", { waitingListId: ticket.id });
    expect(requests[0].headers.get("X-Waiting-Ticket-Token")).toBeUndefined();
    for (const config of requests.slice(1)) {
      expect(config.headers.get("X-Waiting-Ticket-Token")).toBe(
        "private-ticket-capability",
      );
    }
    localStorage.setItem(
      "wl:lastTicket",
      JSON.stringify({
        ticketId: ticket.id,
        restaurantId: ticket.restaurantId,
        customerPhone: ticket.customerPhone,
      }),
    );
    await waitingListApi.join({
      restaurantId: "rest-1",
      customerName: "Diner",
      customerPhone: "0912345678",
      partySize: 2,
    });
    expect(requests.at(-1)?.headers.get("X-Waiting-Ticket-Token")).toBe(
      "private-ticket-capability",
    );
    localStorage.removeItem("wl:token:ticket-1");
    await waitingListApi.history("rest-1", ticket.customerPhone);
    expect(localStorage.getItem("wl:token:ticket-1")).toBe(
      "private-ticket-capability",
    );
    await waitingListApi.getById("ticket-2");
    expect(
      requests.at(-1)?.headers.get("X-Waiting-Ticket-Token"),
    ).toBeUndefined();
  });
});
