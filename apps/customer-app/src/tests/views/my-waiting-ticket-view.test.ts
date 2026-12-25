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
    tWithParams: (key: string) => key,
  }),
}));
vi.mock("@makanmasak/shared/composables/useConfirmModal", () => ({
  useConfirmModal: () => ({ confirm }),
}));
vi.mock("@/services/waitingListApi", () => ({
  waitingListApi: { getById: vi.fn(), cancel: vi.fn() },
}));
vi.mock("vue-router", () => ({ useRouter: () => ({ push: vi.fn() }) }));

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

  it("cancels straight away without a paid pre-order", async () => {
    const wrapper = await openTicket(false);
    await wrapper.get('[data-testid="cancel-ticket-button"]').trigger("click");
    await flushPromises();

    expect(confirm).not.toHaveBeenCalled();
    expect(waitingListApi.cancel).toHaveBeenCalledOnce();
    expect(wrapper.find(NOTICE).exists()).toBe(false);
    wrapper.unmount();
  });
});
