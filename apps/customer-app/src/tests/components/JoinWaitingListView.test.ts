import { beforeEach, describe, it, expect, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import JoinWaitingListView from "@/views/waiting-list/JoinWaitingListView.vue";
import { waitingListApi } from "@/services/waitingListApi";
import customerPushService from "@/utils/push-notifications";
import { defineComponent, h } from "vue";
import {
  useWaitingTicket,
  WAITING_LIST_LAST_TICKET_KEY,
} from "@/composables/useWaitingTicket";
import { WaitingStatus } from "@makanmasak/shared-types";

vi.mock("@/composables/useI18n", () => ({
  useI18n: () => ({
    t: (key: string) => key,
    tWithParams: (key: string, params: Record<string, unknown>) =>
      `${key}:${JSON.stringify(params)}`,
  }),
}));

vi.mock("@/services/waitingListApi", () => ({
  waitingListApi: {
    join: vi.fn(),
    lookup: vi.fn(),
    history: vi.fn(),
    getById: vi.fn(),
    getQueueStatus: vi.fn(),
    estimateWait: vi.fn(),
    cancel: vi.fn(),
    confirmArrival: vi.fn(),
  },
}));

vi.mock("@/services/menuApi", () => ({
  menuApi: {
    getRestaurant: vi.fn(async () => ({ name: "Demo Noodles" })),
  },
}));

// Enrollment is member-only; guests are covered in web-push-unavailable.test.ts.
vi.mock("@/services/customerAccessToken", () => ({
  hasCustomerAccessToken: () => true,
}));

vi.mock("@/utils/push-notifications", () => ({
  default: {
    requestPermission: vi.fn(),
    subscribe: vi.fn(),
  },
}));

const routerMocks = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
}));

vi.mock("vue-router", () => ({
  useRouter: () => ({
    push: routerMocks.push,
    replace: routerMocks.replace,
  }),
}));

function buildTicket(overrides = {}) {
  return {
    id: "ticket-1",
    restaurantId: "restaurant-1",
    customerName: "Push Customer",
    customerPhone: "0912345678",
    partySize: 2,
    queueNumber: 1,
    queueLetter: "A",
    queueDisplay: "A001",
    priority: 0,
    status: WaitingStatus.WAITING,
    createdAt: 1,
    updatedAt: 1,
    partiesAhead: 0,
    ...overrides,
  };
}

async function joinQueue() {
  const wrapper = mount(JoinWaitingListView, {
    props: { restaurantId: "restaurant-1" },
    global: {
      stubs: {
        QueueListIcon: true,
      },
    },
  });

  await wrapper.find('[data-testid="customer-name-input"]').setValue("Push");
  await wrapper
    .find('[data-testid="customer-phone-input"]')
    .setValue("0912345678");
  await wrapper.find("form").trigger("submit.prevent");
  return wrapper;
}

describe("JoinWaitingListView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("shows ownership denial without an unhandled background polling rejection", async () => {
    vi.mocked(waitingListApi.getById).mockRejectedValue(
      new Error("Ticket ownership required"),
    );
    const wrapper = mount(
      defineComponent({
        setup() {
          const { error } = useWaitingTicket("ticket-1");
          return () => h("p", error.value?.message);
        },
      }),
    );
    await flushPromises();
    expect(wrapper.text()).toBe("Ticket ownership required");
    wrapper.unmount();
  });

  it.each([
    ["queue snapshot", "getQueueStatus"],
    ["wait estimate", "estimateWait"],
  ] as const)(
    "shows the unavailable state once when the %s is refused",
    async (_name, failing) => {
      if (failing === "estimateWait") {
        vi.mocked(waitingListApi.getQueueStatus).mockResolvedValueOnce({
          totalWaiting: 1,
        } as never);
      }
      vi.mocked(waitingListApi[failing]).mockRejectedValueOnce({
        code: "MODULE_NOT_ENABLED",
        status: 403,
      });
      const wrapper = mount(JoinWaitingListView, {
        props: { restaurantId: "restaurant-1" },
        global: { stubs: { QueueListIcon: true } },
      });
      await flushPromises();

      expect(wrapper.get('[data-testid="module-unavailable"]').text()).toBe(
        "toast.orderSubmitModuleWaitingList",
      );
      expect(wrapper.find("form").exists()).toBe(false);
      expect(wrapper.text()).not.toContain("waitingList.errors.estimateFailed");
      expect(wrapper.find('[data-testid="queue-summary"]').exists()).toBe(
        false,
      );
    },
  );

  it("keeps a verified no-ticket response on the lookup form", async () => {
    vi.mocked(waitingListApi.lookup).mockRejectedValue({ status: 404 });
    const wrapper = mount(JoinWaitingListView, {
      props: { restaurantId: "restaurant-1" },
      global: { stubs: { QueueListIcon: true } },
    });
    await wrapper
      .find('[data-testid="customer-phone-input"]')
      .setValue("0912345678");
    await wrapper.find('[data-testid="lookup-button"]').trigger("click");
    await vi.waitFor(() =>
      expect(wrapper.text()).toContain("waitingList.errors.lookupFailed"),
    );
    expect(routerMocks.push).not.toHaveBeenCalled();
  });

  /**
   * Production 2026-09-18: POST /waiting-list answered 201 with ticket A001,
   * and the page stayed on the form with every button disabled, because the
   * join awaited Notification.requestPermission() before routing and the
   * prompt had not been answered. The ticket was not even persisted, so a
   * reload showed the empty form again.
   */
  it("shows and remembers the ticket while the notification prompt is still unanswered", async () => {
    vi.mocked(waitingListApi.getQueueStatus).mockResolvedValue({
      restaurantId: "restaurant-1",
      totalWaiting: 0,
      averageWaitMinutes: 5,
      availableTables: 1,
      byTableType: [],
    });
    vi.mocked(waitingListApi.estimateWait).mockResolvedValue({
      estimatedWaitMinutes: 5,
      partiesAhead: 0,
      availableTables: 1,
      confidence: 1,
    });
    vi.mocked(waitingListApi.join).mockResolvedValue(buildTicket());
    vi.mocked(customerPushService.requestPermission).mockReturnValue(
      new Promise<NotificationPermission>(() => {}),
    );

    await joinQueue();

    await vi.waitFor(() => {
      expect(routerMocks.push).toHaveBeenCalledWith(
        "/r/restaurant-1/wait-list/ticket-1",
      );
    });
    expect(customerPushService.subscribe).not.toHaveBeenCalled();
    expect(
      JSON.parse(localStorage.getItem(WAITING_LIST_LAST_TICKET_KEY) ?? "null"),
    ).toEqual(expect.objectContaining({ ticketId: "ticket-1" }));
  });

  it("enrolls push notifications after a successful waiting-list join", async () => {
    vi.mocked(waitingListApi.getQueueStatus).mockResolvedValue({
      restaurantId: "restaurant-1",
      totalWaiting: 0,
      averageWaitMinutes: 5,
      availableTables: 1,
      byTableType: [],
    });
    vi.mocked(waitingListApi.estimateWait).mockResolvedValue({
      estimatedWaitMinutes: 5,
      partiesAhead: 0,
      availableTables: 1,
      confidence: 1,
    });
    vi.mocked(waitingListApi.join).mockResolvedValue(buildTicket());
    vi.mocked(customerPushService.requestPermission).mockResolvedValue(
      "granted",
    );
    vi.mocked(customerPushService.subscribe).mockResolvedValue({
      endpoint: "https://push.example.test/sub",
      keys: {
        p256dh: "p256dh",
        auth: "auth",
      },
    });

    await joinQueue();
    await vi.waitFor(() => {
      expect(waitingListApi.join).toHaveBeenCalledWith(
        expect.objectContaining({
          restaurantId: "restaurant-1",
          customerName: "Push",
          customerPhone: "0912345678",
        }),
      );
    });

    await vi.waitFor(() => {
      expect(customerPushService.requestPermission).toHaveBeenCalledTimes(1);
      expect(customerPushService.subscribe).toHaveBeenCalledTimes(1);
    });
    expect(routerMocks.push).toHaveBeenCalledWith(
      "/r/restaurant-1/wait-list/ticket-1",
    );
  });

  it("says so when joining is rate limited", async () => {
    vi.mocked(waitingListApi.join).mockRejectedValueOnce({
      code: "WAITING_LIST_RATE_LIMITED",
      status: 429,
    });

    const wrapper = await joinQueue();
    await flushPromises();

    expect(wrapper.text()).toContain("waitingList.errors.rateLimited");
    expect(routerMocks.push).not.toHaveBeenCalled();
  });

  it("names the shop on the bar", async () => {
    const wrapper = mount(JoinWaitingListView, {
      props: { restaurantId: "restaurant-1" },
    });
    await flushPromises();
    expect(wrapper.text()).toContain("Demo Noodles");
  });

  it("marks each wrong field, goes to the first one and sends nothing", async () => {
    const wrapper = mount(JoinWaitingListView, {
      props: { restaurantId: "restaurant-1" },
      attachTo: document.body,
    });
    try {
      await wrapper.get('[data-testid="customer-phone-input"]').setValue("123");
      await wrapper.get("form").trigger("submit");
      await flushPromises();

      const name = wrapper.get('[data-testid="customer-name-input"]');
      expect(name.attributes("aria-invalid")).toBe("true");
      expect(
        wrapper
          .get('[data-testid="customer-phone-input"]')
          .attributes("aria-invalid"),
      ).toBe("true");
      expect(document.activeElement).toBe(name.element);
      expect(wrapper.text()).toContain("waitingList.errors.nameRequired");
      expect(wrapper.text()).toContain("waitingList.errors.invalidPhone");
      expect(waitingListApi.join).not.toHaveBeenCalled();
    } finally {
      wrapper.unmount();
    }
  });

  it("takes the party size in one tap and keeps notes folded until asked", async () => {
    vi.mocked(waitingListApi.join).mockResolvedValue(buildTicket());
    const wrapper = mount(JoinWaitingListView, {
      props: { restaurantId: "restaurant-1" },
    });
    expect(wrapper.find('[data-testid="notes-input"]').exists()).toBe(false);
    await wrapper.get('[data-testid="party-size-3"]').trigger("click");
    await wrapper.get('[data-testid="notes-toggle"]').trigger("click");
    await wrapper.get('[data-testid="notes-input"]').setValue("Booster seat");
    await wrapper.get('[data-testid="customer-name-input"]').setValue("Ada");
    await wrapper
      .get('[data-testid="customer-phone-input"]')
      .setValue("0912-345 678");
    await wrapper.get("form").trigger("submit");
    await flushPromises();

    expect(waitingListApi.join).toHaveBeenCalledWith(
      expect.objectContaining({
        partySize: 3,
        customerPhone: "0912345678",
        notes: "Booster seat",
      }),
    );
  });
});
