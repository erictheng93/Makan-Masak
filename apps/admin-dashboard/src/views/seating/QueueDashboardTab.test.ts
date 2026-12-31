// @vitest-environment jsdom

import { flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import QueueDashboardTab from "./QueueDashboardTab.vue";
import { queueService } from "@/services/queueService";
import { api } from "@/services/api";
import { WaitingListService } from "@/services/waitingListService";

vi.mock("@/services/queueService", () => ({
  queueService: {
    getQueue: vi.fn(),
    getQueueStatus: vi.fn(),
    callNext: vi.fn(),
    seatCustomer: vi.fn(),
  },
}));

vi.mock("@/services/waitingListService", () => ({
  WaitingListService: { expireWaiting: vi.fn() },
}));

vi.mock("@/services/api", () => ({
  api: { get: vi.fn(), post: vi.fn() },
  unwrapApiData: (response: { data: { data: unknown } }) => response.data.data,
}));

const confirmMock = vi.hoisted(() => vi.fn());
vi.mock("@makanmasak/shared/composables/useConfirmModal", () => ({
  useConfirmModal: () => ({ confirm: confirmMock }),
}));

vi.mock("@/composables/useRealtimeQueue", () => ({
  useRealtimeQueue: () => ({}),
}));

vi.mock("@/composables/useDateFormatter", () => ({
  useDateFormatter: () => ({ formatTime: () => "" }),
}));

// A platform admin at work in a selected shop: no restaurant of their own.
vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({
    restaurantId: "restaurant-1",
    user: { restaurantId: null },
  }),
}));

vi.mock("@/i18n", () => ({
  useI18n: () => ({
    t: (key: string, params?: { table?: string }) =>
      params?.table ? `${key} ${params.table}` : key,
    locale: ref("zh-TW"),
  }),
}));

vi.mock("vue-toastification", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));

describe("QueueDashboardTab", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.mocked(queueService.getQueue).mockResolvedValue([]);
    vi.mocked(queueService.getQueueStatus).mockResolvedValue({} as never);
    vi.mocked(api.get).mockResolvedValue({ data: { data: [] } } as never);
    vi.mocked(api.post).mockResolvedValue({ data: {} } as never);
    confirmMock.mockResolvedValue(true);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("stops polling once the tab is left, instead of stacking timers", async () => {
    const first = mount(QueueDashboardTab);
    await flushPromises();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(queueService.getQueue).toHaveBeenCalledTimes(2);
    first.unmount();

    // Coming back must run exactly one poll again, not the old one as well.
    const second = mount(QueueDashboardTab);
    await flushPromises();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(queueService.getQueue).toHaveBeenCalledTimes(4);
    second.unmount();

    await vi.advanceTimersByTimeAsync(90_000);
    expect(queueService.getQueue).toHaveBeenCalledTimes(4);
  });

  it("shows no table counts, and says so, when the tables did not load", async () => {
    vi.mocked(api.get).mockRejectedValueOnce(new Error("offline"));
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const wrapper = mount(QueueDashboardTab);
    await flushPromises();
    expect(wrapper.text()).not.toContain("queue.available 0");
    expect(wrapper.text()).toContain("common.loadFailed");

    await vi.advanceTimersByTimeAsync(30_000);
    expect(wrapper.text()).toContain("queue.available 0");
    expect(wrapper.text()).not.toContain("common.loadFailed");
    logged.mockRestore();
    wrapper.unmount();
  });

  it("does not call an unanswered queue an empty one", async () => {
    vi.mocked(queueService.getQueue).mockRejectedValueOnce(
      new Error("offline"),
    );
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const wrapper = mount(QueueDashboardTab);
    await flushPromises();
    expect(wrapper.text()).toContain("queue.alerts.refreshFailed");
    expect(wrapper.text()).not.toContain("queue.noCustomers");

    await wrapper.get('[data-testid="load-error-retry"]').trigger("click");
    await flushPromises();
    expect(wrapper.text()).toContain("queue.noCustomers");
    logged.mockRestore();
    wrapper.unmount();
  });

  const waiting = {
    id: "w1",
    queueNumber: 7,
    customerName: "Wang",
    customerPhone: "0911000111",
    partySize: 2,
    status: "waiting",
    priority: 0,
    specialRequests: null,
    notes: null,
    joinedAt: new Date().toISOString(),
    assignedTableId: null,
  };
  const table = (id: number, isOccupied: boolean) => ({
    id,
    number: `A${id}`,
    capacity: 4,
    isActive: true,
    isOccupied,
  });

  it("reads occupancy from the table rows and frees an occupied table", async () => {
    vi.mocked(api.get).mockResolvedValue({
      data: { data: [table(1, false), table(2, true)] },
    } as never);
    const wrapper = mount(QueueDashboardTab);
    await flushPromises();

    expect(api.get).toHaveBeenCalledWith(
      "/tables",
      expect.objectContaining({ limit: 100 }),
    );
    await wrapper.get('[data-testid="release-table-2"]').trigger("click");
    await flushPromises();
    expect(wrapper.find('[data-testid="release-table-1"]').exists()).toBe(
      false,
    );
    expect(api.post).toHaveBeenCalledWith("/tables/2/release");
    expect(wrapper.find('[data-testid="release-table-2"]').exists()).toBe(
      false,
    );
    wrapper.unmount();
  });

  it("lists called parties first, with the table that waits for them", async () => {
    vi.mocked(api.get).mockResolvedValue({
      data: { data: [table(3, false)] },
    } as never);
    vi.mocked(queueService.getQueue).mockResolvedValue([
      waiting,
      {
        ...waiting,
        id: "w2",
        customerName: "Lin",
        status: "called",
        joinedAt: new Date(Date.now() + 1000).toISOString(),
        assignedTableId: 3,
      },
    ] as never);
    const wrapper = mount(QueueDashboardTab);
    await flushPromises();

    const rows = wrapper.findAll("li").map((row) => row.text());
    expect(rows[0]).toContain("Lin");
    expect(rows[0]).toContain("queue.heldTable A3");
    expect(rows[1]).toContain("Wang");
    wrapper.unmount();
  });

  it("takes a called party that never came off the board, naming a paid pre-order", async () => {
    vi.mocked(queueService.getQueue).mockResolvedValue([
      waiting,
      { ...waiting, id: "w2", status: "called", hasPaidPreOrder: true },
    ] as never);
    const wrapper = mount(QueueDashboardTab);
    await flushPromises();
    expect(wrapper.find('[data-testid="queue-expire-w1"]').exists()).toBe(
      false,
    );

    confirmMock.mockResolvedValueOnce(false);
    await wrapper.get('[data-testid="queue-expire-w2"]').trigger("click");
    await flushPromises();
    expect(WaitingListService.expireWaiting).not.toHaveBeenCalled();
    expect(confirmMock).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining("waitingList.paidPreOrderWarning"),
      }),
    );

    await wrapper.get('[data-testid="queue-expire-w2"]').trigger("click");
    await flushPromises();
    expect(WaitingListService.expireWaiting).toHaveBeenCalledWith("w2");
    expect(wrapper.findAll("li")).toHaveLength(1);
    wrapper.unmount();
  });

  it("keeps the party's details when called, then seats them at the assigned table", async () => {
    vi.mocked(api.get).mockResolvedValue({
      data: { data: [table(3, false)] },
    } as never);
    vi.mocked(queueService.getQueue).mockResolvedValue([waiting] as never);
    vi.mocked(queueService.callNext).mockResolvedValue({
      success: true,
      // The call answer carries no phone, party size or join time.
      data: { id: "w1", status: "called", assignedTableId: 3 },
    } as never);
    vi.mocked(queueService.seatCustomer).mockResolvedValue({
      success: true,
    } as never);
    const wrapper = mount(QueueDashboardTab);
    await flushPromises();

    await wrapper.get('[data-testid="queue-call-w1"]').trigger("click");
    await flushPromises();
    expect(wrapper.text()).toContain("0911000111");

    await wrapper.get('[data-testid="queue-seat-w1"]').trigger("click");
    await flushPromises();
    expect(confirmMock).toHaveBeenCalledWith(
      expect.objectContaining({ message: "queue.seatConfirmAtTable A3" }),
    );
    expect(queueService.seatCustomer).toHaveBeenCalledWith(
      "w1",
      expect.objectContaining({ tableId: 3 }),
    );
    expect(wrapper.find('[data-testid="release-table-3"]').exists()).toBe(true);
    expect(wrapper.text()).not.toContain("Wang");
    wrapper.unmount();
  });

  it("frees a table at once, and takes it back when the server refuses", async () => {
    vi.mocked(api.get).mockResolvedValue({
      data: { data: [{ id: 3, number: "B2", isOccupied: true }] },
    } as never);
    let reject!: (error: Error) => void;
    vi.mocked(api.post).mockReturnValue(
      new Promise((_resolve, fail) => (reject = fail)),
    );
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const wrapper = mount(QueueDashboardTab);
    await flushPromises();

    await wrapper.get('[data-testid="release-table-3"]').trigger("click");
    await flushPromises();
    expect(wrapper.find('[data-testid="release-table-3"]').exists()).toBe(
      false,
    );

    reject(new Error("refused"));
    await flushPromises();
    expect(wrapper.find('[data-testid="release-table-3"]').exists()).toBe(true);
    consoleError.mockRestore();
    wrapper.unmount();
  });
});
