// @vitest-environment jsdom

import { flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import WaitingListTab from "./WaitingListTab.vue";
import { WaitingListService } from "@/services/waitingListService";

const toast = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
}));
vi.mock("vue-toastification", () => ({ useToast: () => toast }));
vi.mock("@/i18n", () => ({
  useI18n: () => ({ t: (key: string) => key, locale: ref("zh-TW") }),
}));
vi.mock("@makanmasak/shared/composables/useConfirmModal", () => ({
  useConfirmModal: () => ({ confirm: vi.fn().mockResolvedValue(true) }),
}));
vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({ restaurantId: "restaurant-1" }),
}));
vi.mock("@/services/api", () => ({ api: { get: vi.fn() } }));
vi.mock("@/services/websocketService", () => ({
  useWebSocketService: () => ({
    connect: vi.fn().mockResolvedValue(undefined),
    subscribe: vi.fn(() => "sub"),
    unsubscribe: vi.fn(),
  }),
}));
vi.mock("@/services/waitingListService", () => ({
  WaitingListService: {
    listWaitingList: vi.fn(),
    getQueueStatus: vi.fn(),
    markSeated: vi.fn(),
    batchCall: vi.fn(),
    joinWaitingList: vi.fn(),
  },
}));

const entry = (status: string) => ({
  id: "entry-1",
  queueNumber: 7,
  customerName: "林小姐",
  customerPhone: "0911000111",
  partySize: 2,
  status,
  createdAt: "2026-12-01T10:00:00.000Z",
});

describe("WaitingListTab", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("seats once per tap burst and an older list does not undo it", async () => {
    vi.mocked(WaitingListService.listWaitingList).mockResolvedValue({
      data: [entry("called")],
    } as never);
    let seated!: () => void;
    vi.mocked(WaitingListService.markSeated).mockReturnValue(
      new Promise((resolve) => (seated = () => resolve({} as never))),
    );
    const wrapper = mount(WaitingListTab);
    await flushPromises();

    let answerStale!: (value: never) => void;
    vi.mocked(WaitingListService.listWaitingList)
      .mockReturnValueOnce(new Promise((resolve) => (answerStale = resolve)))
      .mockResolvedValue({ data: [entry("seated")] } as never);
    await wrapper.get('[aria-label="common.refresh"]').trigger("click");

    const seat = wrapper
      .findAll("button")
      .find((b) => b.text() === "waitingList.seat")!;
    await seat.trigger("click");
    await seat.trigger("click");
    expect(seat.attributes("disabled")).toBeDefined();
    expect(WaitingListService.markSeated).toHaveBeenCalledOnce();

    seated();
    await flushPromises();
    answerStale({ data: [entry("called")] } as never);
    await flushPromises();

    expect(wrapper.get("tbody").text()).toContain("seated");
    expect(wrapper.get("tbody").text()).not.toContain("called");
    wrapper.unmount();
  });

  it("never reports success when the batch call reached nobody", async () => {
    vi.mocked(WaitingListService.listWaitingList).mockResolvedValue({
      data: [entry("waiting")],
    } as never);
    vi.mocked(WaitingListService.batchCall).mockResolvedValue({
      success: true,
      data: [
        { id: "entry-1", success: false, reason: "NO_TABLE", partySize: 12 },
      ],
    } as never);
    const wrapper = mount(WaitingListTab);
    await flushPromises();

    await wrapper
      .findAll("button")
      .find((b) => b.text() === "waitingList.callNext")!
      .trigger("click");
    await flushPromises();

    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.warning).toHaveBeenCalledExactlyOnceWith(
      "waitingList.noTableFor",
    );
    wrapper.unmount();
  });

  it("keeps the form open when the phone already holds a ticket", async () => {
    vi.mocked(WaitingListService.listWaitingList).mockResolvedValue({
      data: [],
    } as never);
    vi.mocked(WaitingListService.joinWaitingList).mockResolvedValue({
      success: true,
      data: { ...entry("waiting"), queueDisplay: "A007", alreadyJoined: true },
    } as never);
    const wrapper = mount(WaitingListTab, {
      global: { stubs: { teleport: true } },
    });
    await flushPromises();
    await wrapper.get('[data-testid="waiting-add"]').trigger("click");
    await wrapper.get("#waiting-name").setValue("另一位");
    await wrapper.get("#waiting-phone").setValue("0911000111");

    await wrapper
      .findAll("form")
      .find((form) => form.find("#waiting-name").exists())!
      .trigger("submit");
    await flushPromises();

    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.warning).toHaveBeenCalledExactlyOnceWith(
      "waitingList.alreadyJoined",
    );
    expect(wrapper.find("#waiting-name").exists()).toBe(true);
    wrapper.unmount();
  });
});
