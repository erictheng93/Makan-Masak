// @vitest-environment jsdom

import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SchedulingView from "./SchedulingView.vue";

// SchedulingView sat in the tree with zero importers until #314 mounted it at
// /dashboard/employees/scheduling/advanced. Resolving the route only proves the
// router knows the path — it never evaluates the component. These tests mount it
// for real so the five advanced tabs (and the three components this view is the
// only importer of) are exercised by CI instead of by a store owner clicking the
// new link in production.

vi.mock("@/i18n", async () => {
  const { ref } = await import("vue");
  return {
    // useDateFormatter reads `locale`, so a t-only stub makes the swap-request
    // tab throw on render rather than exercising it.
    useI18n: () => ({ t: (key: string) => key, locale: ref("zh-TW") }),
  };
});

vi.mock("@/composables/useEmployeeList", async () => {
  const { ref } = await import("vue");
  return {
    useEmployeeList: () => ({
      users: ref([{ id: "user-2", username: "amy", isActive: true }]),
      fetchUsers: vi.fn(),
    }),
  };
});

vi.mock("vue-toastification", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));

vi.mock("@makanmasak/shared/composables/useConfirmModal", () => ({
  useConfirmModal: () => ({ confirm: vi.fn().mockResolvedValue(true) }),
}));

vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({
    restaurantId: "restaurant-1",
    user: { id: "manager-1" },
  }),
}));

const getSchedules = vi.fn();
const getShiftTemplates = vi.fn();
const getConflicts = vi.fn();
const getSwapRequests = vi.fn();
const getClockedInEmployees = vi.fn();
const rejectSwapRequest = vi.fn();
const approveSwapRequest = vi.fn();
const resolveConflict = vi.fn();
const deleteSchedule = vi.fn();

vi.mock("@/services/schedulingService", () => ({
  schedulingService: {
    getSchedules: (...args: unknown[]) => getSchedules(...args),
    getShiftTemplates: (...args: unknown[]) => getShiftTemplates(...args),
    getConflicts: (...args: unknown[]) => getConflicts(...args),
    getSwapRequests: (...args: unknown[]) => getSwapRequests(...args),
    getClockedInEmployees: (...args: unknown[]) =>
      getClockedInEmployees(...args),
    createSchedule: vi.fn(),
    updateSchedule: vi.fn(),
    deleteSchedule: (...args: unknown[]) => deleteSchedule(...args),
    createShiftTemplate: vi.fn(),
    updateShiftTemplate: vi.fn(),
    deleteShiftTemplate: vi.fn(),
    approveSwapRequest: (...args: unknown[]) => approveSwapRequest(...args),
    rejectSwapRequest: (...args: unknown[]) => rejectSwapRequest(...args),
    resolveConflict: (...args: unknown[]) => resolveConflict(...args),
  },
}));

function buildSchedule(overrides: Record<string, unknown> = {}) {
  return {
    id: "schedule-1",
    restaurantId: "restaurant-1",
    userId: "user-1",
    employeeName: "陳小明",
    shiftDate: "2026-09-02",
    startTime: "09:00",
    endTime: "17:00",
    status: "scheduled",
    ...overrides,
  };
}

function buildSwapRequest(overrides: Record<string, unknown> = {}) {
  return {
    id: "swap-1",
    restaurantId: "restaurant-1",
    requesterId: "user-1",
    requesterName: "陳小明",
    scheduleId: "schedule-1",
    status: "pending",
    reason: "家中有事",
    createdAt: "2026-09-01T00:00:00.000Z",
    ...overrides,
  };
}

function buildConflict(overrides: Record<string, unknown> = {}) {
  return {
    id: "conflict-1",
    restaurantId: "restaurant-1",
    conflictType: "overlap",
    severity: "error",
    status: "unresolved",
    description: "班次重疊",
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  getSchedules.mockResolvedValue({ data: [buildSchedule()] });
  getShiftTemplates.mockResolvedValue([]);
  getConflicts.mockResolvedValue({ data: [buildConflict()] });
  getSwapRequests.mockResolvedValue({ data: [buildSwapRequest()] });
  getClockedInEmployees.mockResolvedValue([]);
});

describe("SchedulingView", () => {
  it("mounts and loads every advanced-scheduling section", async () => {
    const wrapper = mount(SchedulingView);
    await flushPromises();

    expect(wrapper.text()).toContain("scheduling.managementTitle");
    expect(getSchedules).toHaveBeenCalledOnce();
    expect(getSchedules).toHaveBeenCalledWith(
      expect.objectContaining({ restaurantId: "restaurant-1" }),
    );
    expect(getShiftTemplates).toHaveBeenCalledWith("restaurant-1");
    expect(getConflicts).toHaveBeenCalledOnce();
    // One read per status, so the approved and rejected filters have rows.
    expect(getSwapRequests).toHaveBeenCalledTimes(4);
    expect(getSwapRequests).toHaveBeenCalledWith(
      expect.objectContaining({ status: "approved" }),
    );
    expect(getClockedInEmployees).toHaveBeenCalledOnce();
  });

  it("offers the tabs SchedulingTab does not have", async () => {
    const wrapper = mount(SchedulingView);
    await flushPromises();

    const tabLabels = wrapper
      .findAll("nav button")
      .map((button) => button.text());

    // 清單檢視、排班衝突、換班申請 are the three #314 said were unreachable.
    expect(tabLabels.join(" ")).toContain("scheduling.list");
    expect(tabLabels.join(" ")).toContain("scheduling.conflictWarnings");
    expect(tabLabels.join(" ")).toContain("swapRequests.title");
  });

  it("keeps the scheduling tab strip keyboard-focusable", async () => {
    const wrapper = mount(SchedulingView);
    await flushPromises();

    const tabs = wrapper.get('nav[aria-label="scheduling.managementTitle"]');

    expect(tabs.attributes("tabindex")).toBe("0");
  });

  it("renders the swap-request tab, whose component this view is the only importer of", async () => {
    const wrapper = mount(SchedulingView);
    await flushPromises();

    const swapTab = wrapper
      .findAll("nav button")
      .find((button) => button.text().includes("swapRequests.title"));
    expect(swapTab).toBeDefined();

    await swapTab!.trigger("click");
    await flushPromises();

    expect(wrapper.text()).toContain("陳小明");
  });
});

it("asks who takes an open swap request before approving it", async () => {
  vi.spyOn(console, "error").mockImplementationOnce(() => {});
  approveSwapRequest.mockRejectedValueOnce(new Error("busy"));
  approveSwapRequest.mockResolvedValue({});
  getSwapRequests.mockResolvedValue({
    data: [
      buildSwapRequest({
        requestType: "cover",
        requesterEmployeeId: "user-1",
        targetEmployeeId: null,
      }),
    ],
  });
  const wrapper = mount(SchedulingView, {
    global: { stubs: { teleport: true } },
  });
  await flushPromises();
  await wrapper
    .findAll("nav button")
    .find((button) => button.text().includes("swapRequests.title"))!
    .trigger("click");
  await wrapper
    .findAll("button")
    .find((button) => button.text() === "swapRequests.approve")!
    .trigger("click");
  await flushPromises();

  expect(approveSwapRequest).not.toHaveBeenCalled();
  await wrapper.get("#swap-replacement").setValue("user-2");
  const submit = async () => {
    wrapper
      .get("#swap-replacement")
      .element.closest("form")!
      .dispatchEvent(new Event("submit"));
    await flushPromises();
  };
  await submit();
  // Refused: the dialog stays, so somebody else can be picked.
  expect(wrapper.find("#swap-replacement").exists()).toBe(true);
  await submit();
  expect(approveSwapRequest).toHaveBeenCalledWith("swap-1", "user-2");
  expect(wrapper.find("#swap-replacement").exists()).toBe(false);
});

// "No conflicts" and "nobody is working" must not be how a failed request reads.
it.each([
  ["conflicts", getConflicts],
  ["swap requests", getSwapRequests],
  ["who is clocked in", getClockedInEmployees],
])("says so when the %s did not load, and asks again", async (_, call) => {
  vi.spyOn(console, "error").mockImplementationOnce(() => {});
  call.mockRejectedValueOnce(new Error("offline"));
  const wrapper = mount(SchedulingView);
  await flushPromises();
  await wrapper.get('[role="alert"] button').trigger("click");
  await flushPromises();
  expect(call).toHaveBeenCalledTimes(call === getSwapRequests ? 8 : 2);
  expect(call).toHaveBeenLastCalledWith(expect.anything());
  expect(wrapper.find('[role="alert"]').exists()).toBe(false);
});

it("leaves the count and the names open when nobody knows who is working", async () => {
  vi.spyOn(console, "error").mockImplementationOnce(() => {});
  getClockedInEmployees.mockRejectedValueOnce(new Error("offline"));
  const wrapper = mount(SchedulingView);
  await flushPromises();
  expect(wrapper.text()).not.toContain("scheduling.noEmployeesWorking");
  expect(wrapper.text()).not.toContain("scheduling.peopleCount");
  expect(wrapper.text()).toContain("common.loadFailed");
});

it.each([
  ["scheduling.calendar", getSchedules],
  ["scheduling.list", getSchedules],
  ["shiftTemplates.title", getShiftTemplates],
  ["scheduling.conflictWarnings", getConflicts],
  ["swapRequests.title", getSwapRequests],
])(
  "says the %s tab did not load instead of calling it empty",
  async (tab, call) => {
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    call.mockRejectedValueOnce(new Error("offline"));
    const wrapper = await openTab(tab);
    expect(wrapper.text()).toContain("common.loadFailed");
  },
);

async function openTab(label: string) {
  const wrapper = mount(SchedulingView, {
    global: { stubs: { teleport: true } },
  });
  await flushPromises();
  await wrapper
    .findAll("nav button")
    .find((button) => button.text().includes(label))!
    .trigger("click");
  return wrapper;
}

describe("SchedulingView actions", () => {
  it("opens the template form from the templates tab", async () => {
    const wrapper = await openTab("shiftTemplates.title");

    await wrapper.get('[data-testid="add-first-template"]').trigger("click");

    expect(wrapper.find('[role="dialog"]').exists()).toBe(true);
  });

  it.each([
    [
      "swapRequests.title",
      "swapRequests.reject",
      rejectSwapRequest,
      ["swap-1", "manager-1", "沒有人手"],
    ],
    [
      "scheduling.conflictWarnings",
      "schedulingConflicts.markResolved",
      resolveConflict,
      ["conflict-1", "manager-1", "沒有人手"],
    ],
  ])(
    "%s asks for the note in a dialog of its own",
    async (tab, action, call, args) => {
      const wrapper = await openTab(tab);
      await wrapper
        .findAll("button")
        .find((button) => button.text() === action)!
        .trigger("click");

      await wrapper.get("#scheduling-note").setValue("沒有人手");
      await wrapper.get('[role="dialog"] form, form').trigger("submit");
      await flushPromises();

      expect(call).toHaveBeenCalledWith(...args);
    },
  );
});

it("hides a deleted shift before the server answers, and brings it back", async () => {
  vi.spyOn(console, "error").mockImplementationOnce(() => {});
  let fail!: (e: Error) => void;
  deleteSchedule.mockReturnValue(new Promise((_, reject) => (fail = reject)));
  const wrapper = mount(SchedulingView);
  await flushPromises();
  const list = () =>
    wrapper.findComponent({ name: "SchedulingList" }).props("schedules");
  await wrapper
    .findAll("nav button")
    .find((button) => button.text().includes("scheduling.list"))!
    .trigger("click");

  wrapper
    .findComponent({ name: "SchedulingList" })
    .vm.$emit("delete", buildSchedule());
  await flushPromises();
  expect(list()).toHaveLength(0);

  fail(new Error("offline"));
  await flushPromises();
  expect(list()).toHaveLength(1);
});

it("keeps the list on screen while refreshing", async () => {
  const wrapper = mount(SchedulingView);
  await flushPromises();
  getClockedInEmployees.mockReturnValue(new Promise(() => {}));
  getSchedules.mockReturnValue(new Promise(() => {}));
  await wrapper
    .findAll("button")
    .find((button) => button.text() === "common.refresh")!
    .trigger("click");

  expect(wrapper.find(".ui-skeleton").exists()).toBe(false);
});
