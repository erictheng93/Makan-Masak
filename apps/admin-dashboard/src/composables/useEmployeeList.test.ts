// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";

// users.id is a TEXT UUID v7 (#331). These fixtures are deliberately
// UUID-shaped rather than "1"/"2": a numeric-looking string survives
// Number()/parseInt intact, so it would not catch the bug this guards.
const CHEF = "019469a1-0001-7000-8000-000000000001";
const OWNER = "019469a1-0002-7000-8000-000000000002";
const CASHIER = "019469a1-0003-7000-8000-000000000003";

vi.mock("@/i18n", () => ({
  t: (key: string) => key,
  useI18n: () => ({ t: (key: string) => key }),
}));

vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({ restaurantId: "restaurant-1" }),
}));

const apiGet = vi.fn();
const apiPost = vi.fn();
const apiPut = vi.fn();
const apiPatch = vi.fn();
const apiDelete = vi.fn();
vi.mock("@/services/api", () => ({
  api: {
    get: (...args: unknown[]) => apiGet(...args),
    post: (...args: unknown[]) => apiPost(...args),
    put: (...args: unknown[]) => apiPut(...args),
    patch: (...args: unknown[]) => apiPatch(...args),
    delete: (...args: unknown[]) => apiDelete(...args),
  },
}));

const getClockedInEmployees = vi.fn();
vi.mock("@/services/schedulingService", () => ({
  schedulingService: {
    getClockedInEmployees: (...args: unknown[]) =>
      getClockedInEmployees(...args),
    getSchedules: vi.fn(),
  },
}));

import { schedulingService } from "@/services/schedulingService";
import { useEmployeeList } from "./useEmployeeList";

const apiUser = (id: string, username: string) => ({
  id,
  username,
  fullName: username,
  role: 2,
  isActive: true,
  createdAt: "2026-09-05T00:00:00.000Z",
});

describe("useEmployeeList status lookup", () => {
  beforeEach(async () => {
    apiGet.mockReset();
    apiPost.mockReset();
    apiPut.mockReset();
    apiPatch.mockReset();
    apiDelete.mockReset();
    getClockedInEmployees.mockReset();

    // Module-level state is shared across callers, so every test reseeds it.
    apiGet.mockImplementation((url: string) => {
      if (url.startsWith("/users")) {
        return Promise.resolve({
          data: {
            success: true,
            data: [
              apiUser(CHEF, "chef"),
              apiUser(OWNER, "owner"),
              apiUser(CASHIER, "cashier"),
            ],
          },
        });
      }
      // /leaves/:id/requests
      return Promise.resolve({
        data: {
          data: [
            {
              employeeId: CASHIER,
              leaveType: { name: "Annual" },
              endDate: "2026-09-06",
            },
          ],
        },
      });
    });

    getClockedInEmployees.mockResolvedValue([
      {
        id: 41,
        employeeId: CHEF,
        clockInTime: "2026-09-05T01:00:00.000Z",
      },
    ]);

    const list = useEmployeeList();
    await list.fetchUsers();
    await list.fetchClockedIn();
    await list.fetchTodayLeaves();
  });

  it("flags today as unknown until all three of its reads answer", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const list = useEmployeeList();
    vi.mocked(schedulingService.getSchedules).mockResolvedValue({
      data: [],
      pagination: { total: 0 },
    } as never);
    getClockedInEmployees.mockRejectedValueOnce(new Error("offline"));
    await list.fetchAll();
    expect(list.todayFailed.value).toBe(true);

    // Another of the three answering does not make up for it.
    await list.fetchTodaySchedules();
    expect(list.todayFailed.value).toBe(true);

    await list.fetchClockedIn();
    expect(list.todayFailed.value).toBe(false);
    logged.mockRestore();
  });

  it("matches a clocked-in schedule to its user by UUID id", () => {
    const { usersWithStatus } = useEmployeeList();
    const byId = new Map(usersWithStatus.value.map((u) => [u.id, u]));

    expect(byId.get(CHEF)?.clockInStatus).toEqual({
      isClockedIn: true,
      clockInTime: "2026-09-05T01:00:00.000Z",
      scheduleId: 41,
    });
    expect(byId.get(OWNER)?.clockInStatus).toEqual({ isClockedIn: false });
  });

  it("matches an approved leave request to its user by UUID id", () => {
    const { usersWithStatus } = useEmployeeList();
    const byId = new Map(usersWithStatus.value.map((u) => [u.id, u]));

    expect(byId.get(CASHIER)?.leaveStatus).toEqual({
      isOnLeave: true,
      leaveType: "Annual",
      endDate: "2026-09-06",
    });
    expect(byId.get(CHEF)?.leaveStatus).toEqual({ isOnLeave: false });
  });

  it("keeps ids as strings, so Number()-ing either side cannot match", () => {
    const { users, clockedInList } = useEmployeeList();

    // The regression guard: the moment anything coerces one side of the
    // lookup to a number, Number(uuid) is NaN and parseInt(uuid) is a
    // truncated integer — either way the map lookup silently misses and the
    // UI just reports "nobody on shift".
    expect(typeof users.value[0].id).toBe("string");
    expect(typeof clockedInList.value[0].employeeId).toBe("string");
    expect(Number(CHEF)).toBeNaN();
    expect(parseInt(CHEF, 10)).not.toBe(CHEF);
  });

  it("verifies the clocked-in fetch was scoped to the restaurant", () => {
    expect(getClockedInEmployees).toHaveBeenCalledWith("restaurant-1");
  });

  it("updates profile, role, and active state through their distinct endpoints", async () => {
    const list = useEmployeeList();
    const employee = list.users.value.find((user) => user.id === CHEF)!;

    await list.updateUser(employee, {
      username: employee.username,
      password: "",
      fullName: "Updated Chef",
      email: "updated-chef@example.test",
      role: 4,
      status: "inactive",
    });

    expect(apiPut).toHaveBeenCalledWith(`/users/${CHEF}`, {
      fullName: "Updated Chef",
      email: "updated-chef@example.test",
    });
    expect(apiPut).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ role: expect.anything() }),
    );
    expect(apiPatch).toHaveBeenCalledWith(`/users/${CHEF}/role`, { role: 4 });
    expect(apiPatch).toHaveBeenCalledWith(`/users/${CHEF}/status`, {
      isActive: false,
    });
  });

  const listFetches = () =>
    apiGet.mock.calls.filter(
      ([url]) => url === "/users?restaurantId=restaurant-1",
    );

  it("patches the edited row from the form without re-reading the roster", async () => {
    const list = useEmployeeList();
    const employee = list.users.value.find((user) => user.id === CHEF)!;
    const before = listFetches().length;

    await list.updateUser(employee, {
      username: employee.username,
      password: "",
      fullName: "Updated Chef",
      email: " new@example.test ",
      role: 4,
      status: "inactive",
    });

    expect(list.users.value.find((u) => u.id === CHEF)).toEqual(
      expect.objectContaining({
        fullName: "Updated Chef",
        email: "new@example.test",
        role: 4,
        status: "inactive",
        isActive: false,
      }),
    );
    expect(listFetches()).toHaveLength(before);
  });

  it("flips the status locally and reverts it when the request fails", async () => {
    const list = useEmployeeList();
    const before = listFetches().length;
    let reject!: (e: unknown) => void;
    apiPatch.mockReturnValue(new Promise((_, r) => (reject = r)));

    const pending = list.setUserActive(CHEF, false);
    expect(list.users.value.find((u) => u.id === CHEF)?.status).toBe(
      "inactive",
    );

    reject(new Error("boom"));
    await expect(pending).rejects.toThrow("boom");
    expect(list.users.value.find((u) => u.id === CHEF)?.status).toBe("active");
    expect(apiPatch).toHaveBeenCalledOnce();
    expect(apiPatch).toHaveBeenCalledWith(`/users/${CHEF}/status`, {
      isActive: false,
    });
    expect(listFetches()).toHaveLength(before);
  });

  it("drops a removed employee locally without re-reading the roster", async () => {
    const list = useEmployeeList();
    const before = listFetches().length;
    apiDelete.mockResolvedValue({ data: { success: true } });

    // A defined result is what lets the view announce the removal.
    await expect(list.archiveUser(CHEF)).resolves.toBe(true);

    expect(apiDelete).toHaveBeenCalledWith(`/users/${CHEF}`);
    expect(list.users.value.map((u) => u.id)).not.toContain(CHEF);
    expect(listFetches()).toHaveLength(before);
  });

  it("shows the created employee from the reply, without waiting", async () => {
    const list = useEmployeeList();
    apiPost.mockResolvedValue({
      data: { success: true, data: apiUser("new-id", "newbie") },
    });
    apiGet.mockReturnValue(new Promise(() => {}));

    await list.createUser({
      username: "newbie",
      password: "not-a-real-password",
      fullName: "newbie",
      email: "",
      role: 2,
      status: "active",
    });

    expect(list.users.value.map((u) => u.id)).toContain("new-id");
  });

  it("omits a blank email instead of sending an empty string", async () => {
    apiPost.mockResolvedValue({ data: { success: true } });
    const list = useEmployeeList();

    await list.createUser({
      username: "newbie",
      password: "QaTemp@2026xyz",
      fullName: "New Hire",
      email: "  ",
      role: 3,
      status: "active",
    });

    const call = apiPost.mock.calls.find(([url]) => url === "/users");
    expect(call?.[1]).toEqual(
      expect.objectContaining({ username: "newbie", role: 3 }),
    );
    expect(call?.[1].email).toBeUndefined();
  });

  const wageForm = (hourlyRate?: number | "") => ({
    username: "newbie",
    password: "not-a-real-password",
    fullName: "New Hire",
    email: "",
    role: 3,
    status: "active" as const,
    ...(hourlyRate === undefined ? {} : { hourlyRate }),
  });

  it.each<[number | "", number | null]>([
    [185, 18500],
    [0, 0],
    ["", null],
  ])("sends hourlyRate %j as %j cents on create", async (input, cents) => {
    apiPost.mockResolvedValue({ data: { success: true } });
    await useEmployeeList().createUser(wageForm(input));

    const call = apiPost.mock.calls.find(([url]) => url === "/users");
    expect(call?.[1]).toEqual(
      expect.objectContaining({ hourlyRateCents: cents }),
    );
  });

  it("never sends a wage when the form did not carry one", async () => {
    apiPost.mockResolvedValue({ data: { success: true } });
    await useEmployeeList().createUser(wageForm());

    const call = apiPost.mock.calls.find(([url]) => url === "/users");
    expect(call?.[1]).not.toHaveProperty("hourlyRateCents");
  });

  it("sends the wage on update and keeps it on the patched row", async () => {
    apiPut.mockResolvedValue({ data: { success: true } });
    const list = useEmployeeList();
    const employee = list.users.value.find((user) => user.id === CHEF)!;

    await list.updateUser(employee, {
      ...wageForm(200),
      role: employee.role,
      status: "active",
    });

    expect(apiPut).toHaveBeenCalledWith(
      `/users/${CHEF}`,
      expect.objectContaining({ hourlyRateCents: 20000 }),
    );
    expect(list.users.value.find((u) => u.id === CHEF)?.hourlyRateCents).toBe(
      20000,
    );
  });
});

describe("useEmployeeList.fetchArchivedUsers", () => {
  it("keeps its failure apart from the current roster's, and forgets it on success", async () => {
    const list = useEmployeeList();
    apiGet.mockRejectedValueOnce(new Error("offline"));
    await list.fetchArchivedUsers();
    expect(list.archivedError.value).toBeTruthy();
    expect(list.error.value).toBeNull();

    apiGet.mockResolvedValueOnce({ data: { success: true, data: [] } });
    await list.fetchArchivedUsers();
    expect(list.archivedError.value).toBeNull();
  });
});

describe("useEmployeeList.fetchAll", () => {
  it("starts every request before any of them resolves", async () => {
    const gate = new Promise<never>(() => {});
    const getSchedules = vi.mocked(schedulingService.getSchedules);
    apiGet.mockReset();
    apiGet.mockReturnValue(gate);
    getClockedInEmployees.mockReset();
    getClockedInEmployees.mockReturnValue(gate);
    getSchedules.mockReset();
    getSchedules.mockReturnValue(gate);

    void useEmployeeList().fetchAll();

    expect(apiGet).toHaveBeenCalledWith(
      expect.stringContaining("/users?restaurantId="),
    );
    expect(apiGet).toHaveBeenCalledWith(
      "/leaves/restaurant-1/requests",
      expect.objectContaining({ status: "approved" }),
    );
    expect(getClockedInEmployees).toHaveBeenCalledOnce();
    expect(getSchedules).toHaveBeenCalledOnce();
  });
});

describe("useEmployeeList.updateUser partial results", () => {
  it("keeps the stored email when blanked, and keeps the saved name when the role fails", async () => {
    apiGet.mockResolvedValue({
      data: {
        success: true,
        data: [{ ...apiUser(CHEF, "chef"), email: "chef@example.test" }],
      },
    });
    apiPut.mockReset().mockResolvedValue({});
    apiPatch.mockReset().mockRejectedValue(new Error("offline"));
    const list = useEmployeeList();
    await list.fetchUsers();

    await expect(
      list.updateUser(list.users.value[0], {
        username: "chef",
        password: "",
        fullName: "New Name",
        email: "",
        role: 4,
        status: "active",
      }),
    ).rejects.toThrow("offline");

    expect(list.users.value[0]).toMatchObject({
      fullName: "New Name",
      email: "chef@example.test",
      role: 2,
    });
  });
});
