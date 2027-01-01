// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { WaitingStatus } from "@makanmasak/shared-types";
import MyWaitingTicketView from "@/views/waiting-list/MyWaitingTicketView.vue";
import { waitingListApi } from "@/services/waitingListApi";

const { confirm } = vi.hoisted(() => ({ confirm: vi.fn() }));

vi.mock("@/composables/useI18n", () => ({
  useI18n: () => ({
    t: (key: string) => key,
    tWithParams: (key: string, params: unknown) =>
      `${key}:${JSON.stringify(params)}`,
  }),
}));
vi.mock("@makanmasak/shared/composables/useConfirmModal", () => ({
  useConfirmModal: () => ({ confirm }),
}));
vi.mock("@/services/waitingListApi", () => ({
  waitingListApi: {
    getById: vi.fn(),
    cancel: vi.fn(),
    confirmArrival: vi.fn(),
  },
}));
vi.mock("vue-router", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/services/menuApi", () => ({
  menuApi: {
    getRestaurant: vi.fn(async () => ({
      name: "Demo Noodles",
      timezone: "Asia/Taipei",
    })),
  },
}));

function buildTicket(overrides = {}) {
  return {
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
    ...overrides,
  };
}

async function openTicket(hasPaidPreOrder: boolean) {
  vi.mocked(waitingListApi.getById).mockResolvedValue(
    buildTicket({ hasPaidPreOrder }),
  );
  vi.mocked(waitingListApi.cancel).mockResolvedValue(
    buildTicket({ hasPaidPreOrder, status: WaitingStatus.CANCELLED }),
  );
  const wrapper = mount(MyWaitingTicketView, {
    props: { restaurantId: "rest-1", ticketId: "ticket-1" },
    global: { stubs: { RouterLink: true } },
  });
  await flushPromises();
  return wrapper;
}

const NOTICE = '[data-testid="paid-preorder-notice"]';

describe("cancelling a waiting ticket", () => {
  beforeEach(() => vi.clearAllMocks());

  it("keeps the ticket when the diner backs out of the paid pre-order warning", async () => {
    confirm.mockResolvedValue(false);
    const wrapper = await openTicket(true);
    await wrapper.get('[data-testid="cancel-ticket-button"]').trigger("click");
    await flushPromises();

    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        message: "waitingList.ticket.paidPreOrderNotice",
      }),
    );
    expect(waitingListApi.cancel).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it("keeps telling the diner about the paid food after cancelling", async () => {
    confirm.mockResolvedValue(true);
    const wrapper = await openTicket(true);
    expect(wrapper.find(NOTICE).exists()).toBe(false);
    await wrapper.get('[data-testid="cancel-ticket-button"]').trigger("click");
    await flushPromises();

    expect(waitingListApi.cancel).toHaveBeenCalledWith(
      "ticket-1",
      "0912345678",
    );
    expect(wrapper.find(NOTICE).exists()).toBe(true);
    wrapper.unmount();
  });

  it("asks before cancelling and names what is lost", async () => {
    confirm.mockResolvedValue(false);
    const wrapper = await openTicket(false);
    await wrapper.get('[data-testid="cancel-ticket-button"]').trigger("click");
    await flushPromises();

    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        message: "waitingList.ticket.cancelMessage",
      }),
    );
    expect(waitingListApi.cancel).not.toHaveBeenCalled();
    wrapper.unmount();
  });
});

describe("what the ticket says", () => {
  beforeEach(() => vi.clearAllMocks());

  async function show(overrides: Record<string, unknown>) {
    vi.mocked(waitingListApi.getById).mockResolvedValue(
      buildTicket(overrides) as never,
    );
    const wrapper = mount(MyWaitingTicketView, {
      props: { restaurantId: "rest-1", ticketId: "ticket-1" },
    });
    await flushPromises();
    return wrapper;
  }

  it("tells a called party which table and until when, in shop time", async () => {
    const wrapper = await show({
      status: WaitingStatus.CALLED,
      table: { id: 1, number: "A7", capacity: 4 },
      timeoutAt: Date.parse("2026-09-18T11:35:00.000Z"),
    });
    const called = wrapper.get('[data-testid="called-notice"]').text();
    expect(called).toContain("waitingList.ticket.calledTitle");
    expect(called).toContain('"table":"A7"');
    expect(called).toContain('"time":"19:35"');
    expect(
      wrapper.find('[data-testid="confirm-arrival-button"]').exists(),
    ).toBe(true);
    wrapper.unmount();
  });

  it.each(["seated", "cancelled", "expired", "no_show"])(
    "says what a %s ticket means and offers a new number",
    async (status) => {
      const wrapper = await show({ status });
      expect(wrapper.text()).toContain(`waitingList.ticket.ended.${status}`);
      expect(wrapper.find('[data-testid="rejoin-queue-button"]').exists()).toBe(
        true,
      );
      expect(wrapper.find('[data-testid="parties-ahead"]').exists()).toBe(
        false,
      );
      wrapper.unmount();
    },
  );
});

describe("confirming arrival", () => {
  it("does not report a failure once the server has confirmed", async () => {
    vi.clearAllMocks();
    vi.mocked(waitingListApi.getById)
      .mockResolvedValueOnce(buildTicket({ status: WaitingStatus.CALLED }))
      .mockRejectedValue(new Error("offline"));
    vi.mocked(waitingListApi.confirmArrival).mockResolvedValue(
      buildTicket({ status: WaitingStatus.CONFIRMED }),
    );
    const wrapper = mount(MyWaitingTicketView, {
      props: { restaurantId: "rest-1", ticketId: "ticket-1" },
      global: { stubs: { RouterLink: true } },
    });
    await flushPromises();

    await wrapper
      .get('[data-testid="confirm-arrival-button"]')
      .trigger("click");
    await flushPromises();

    expect(waitingListApi.confirmArrival).toHaveBeenCalledOnce();
    expect(wrapper.text()).toContain("waitingList.ticket.confirmedHint");
    expect(wrapper.text()).not.toContain("waitingList.errors.confirmFailed");
    wrapper.unmount();
  });
});
