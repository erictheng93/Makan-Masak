// @vitest-environment jsdom

import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import LeavesTab from "./LeavesTab.vue";
import { leavesService } from "@/services/leavesService";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
const confirm = vi.hoisted(() => vi.fn());

vi.mock("@/i18n", async () => {
  const { ref } = await import("vue");
  const t = (key: string) => key;
  return { useI18n: () => ({ t, locale: ref("zh-TW") }), t };
});
vi.mock("vue-toastification", () => ({ useToast: () => toast }));
vi.mock("@makanmasak/shared/composables/useConfirmModal", () => ({
  useConfirmModal: () => ({ confirm }),
}));
vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({ restaurantId: "r1", user: { id: "u1" } }),
}));
vi.mock("@/composables/useEmployeeList", async () => {
  const { ref } = await import("vue");
  return {
    useEmployeeList: () => ({ users: ref([]), fetchUsers: vi.fn() }),
  };
});
vi.mock("@/services/api", () => ({ api: { post: vi.fn() } }));
vi.mock("@/services/schedulingService", () => ({
  schedulingService: {
    getSchedules: vi.fn().mockResolvedValue({ data: [] }),
  },
}));
vi.mock("@/services/leavesService", () => ({
  notifyLeaveRequestsChanged: vi.fn(),
  leavesService: {
    getLeaveTypes: vi.fn(),
    getRequests: vi.fn(),
    getRestaurantBalances: vi.fn(),
    approveRequest: vi.fn(),
    rejectRequest: vi.fn(),
    createRequest: vi.fn(),
    createLeaveType: vi.fn(),
    deleteLeaveType: vi.fn(),
  },
}));

const request = {
  id: 7,
  employeeId: "u2",
  leaveTypeId: 1,
  startDate: "2026-06-08",
  endDate: "2026-06-08",
  totalDays: 1,
  status: "pending",
  createdAt: "2026-06-01T00:00:00.000Z",
};

async function mountTab() {
  const wrapper = mount(LeavesTab, {
    global: { stubs: { teleport: true } },
  });
  await flushPromises();
  return wrapper;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(leavesService.getLeaveTypes).mockResolvedValue([
    { id: 1, code: "ANNUAL", name: "Annual", accrualType: "yearly" },
  ] as never);
  vi.mocked(leavesService.getRequests).mockImplementation(
    async (_id, params) =>
      (params?.status === "approved" ? [] : [request]) as never,
  );
  vi.mocked(leavesService.getRestaurantBalances).mockResolvedValue([]);
});

describe("LeavesTab", () => {
  it("says why an approval failed and keeps the queue on screen", async () => {
    vi.mocked(leavesService.approveRequest).mockRejectedValue(new Error("x"));
    const wrapper = await mountTab();

    await wrapper.get('[data-testid="leave-approve"]').trigger("click");
    await flushPromises();

    expect(toast.error).toHaveBeenCalledOnce();
    expect(toast.error).toHaveBeenCalledWith(expect.any(String));
    expect(wrapper.find('[data-testid="leave-approve"]').exists()).toBe(true);
  });

  it("does not approve twice while the first call is running", async () => {
    vi.mocked(leavesService.approveRequest).mockReturnValue(
      new Promise(() => {}),
    );
    const wrapper = await mountTab();

    const approve = wrapper.get('[data-testid="leave-approve"]');
    await approve.trigger("click");
    await approve.trigger("click");

    expect(leavesService.approveRequest).toHaveBeenCalledOnce();
    expect(approve.attributes("disabled")).toBeDefined();
  });

  it("refreshes balances behind the queue after a decision", async () => {
    vi.mocked(leavesService.approveRequest).mockResolvedValue(undefined);
    const wrapper = await mountTab();

    await wrapper.get('[data-testid="leave-approve"]').trigger("click");
    await flushPromises();

    expect(leavesService.getRestaurantBalances).toHaveBeenCalledTimes(2);
    expect(leavesService.getLeaveTypes).toHaveBeenCalledOnce();
  });

  it("hides a deleted leave type at once and brings it back on failure", async () => {
    confirm.mockResolvedValueOnce(true);
    let fail!: (e: Error) => void;
    vi.mocked(leavesService.deleteLeaveType).mockReturnValue(
      new Promise((_, reject) => (fail = reject)),
    );
    const wrapper = await mountTab();
    await wrapper.get('[data-testid="leaves-tab-types"]').trigger("click");
    const row = () => wrapper.find('[data-testid="leave-type-delete-1"]');

    await row().trigger("click");
    await flushPromises();
    expect(row().exists()).toBe(false);

    fail(new Error("offline"));
    await flushPromises();
    expect(row().exists()).toBe(true);
    expect(toast.error).toHaveBeenCalledOnce();
  });

  it("asks before deleting a leave type", async () => {
    confirm.mockResolvedValueOnce(false);
    const wrapper = await mountTab();
    await wrapper.get('[data-testid="leaves-tab-types"]').trigger("click");

    await wrapper.get('[data-testid="leave-type-delete-1"]').trigger("click");
    await flushPromises();
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({ message: "leaves.manage.deleteConfirm" }),
    );
    expect(leavesService.deleteLeaveType).not.toHaveBeenCalled();

    confirm.mockResolvedValueOnce(true);
    await wrapper.get('[data-testid="leave-type-delete-1"]').trigger("click");
    await flushPromises();
    expect(leavesService.deleteLeaveType).toHaveBeenCalledWith(1);
  });
});

describe("LeavesTab leave types", () => {
  it("leads a shop without types to the type form and lists the new one at once", async () => {
    vi.mocked(leavesService.getLeaveTypes).mockResolvedValueOnce([]);
    const wrapper = await mountTab();
    await wrapper.get('[data-testid="leaves-go-create-type"]').trigger("click");

    // The re-read never answers: the row must come from the reply.
    vi.mocked(leavesService.getLeaveTypes).mockReturnValue(
      new Promise(() => {}),
    );
    vi.mocked(leavesService.createLeaveType).mockResolvedValue({
      id: 9,
      code: "SICK",
      name: "Sick",
      accrualType: "yearly",
    } as never);
    await wrapper.get('[data-testid="leave-type-code"]').setValue("sick");
    await wrapper.get('[data-testid="leave-type-name"]').setValue("Sick");
    await wrapper.get('[data-testid="leave-type-save"]').trigger("submit");
    await flushPromises();

    expect(wrapper.findAll('[data-testid="leave-type-row"]')).toHaveLength(1);
    expect(toast.success).toHaveBeenCalledWith("leaves.manage.typeCreated");
  });
});
