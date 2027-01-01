// @vitest-environment jsdom

import { flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import WaitingListTab from "./WaitingListTab.vue";
import { WaitingListService } from "@/services/waitingListService";

vi.mock("vue-toastification", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));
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
});
