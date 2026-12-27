import { fetchAllPages } from "@/utils/fetchAllPages";
import { toLocalDateStr } from "@/utils/dateUtils";
import type { UserId } from "@/types/api-user";
import { ref, watch } from "vue";
import { api, unwrapApiList, unwrapApiPayload } from "@/services/api";
import { schedulingService } from "@/services/schedulingService";
import { useAuthStore } from "@/stores/auth";
import type { Employee, LeaveBalance, LeaveRequest } from "@/types/employee";
import type { EmployeeSchedule } from "@/types/scheduling";
import { t } from "@/i18n";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";
import { mapApiUser, type ApiUser } from "@/types/api-user";

export function useEmployeeData(employeeId: () => UserId | undefined) {
  const authStore = useAuthStore();

  const employee = ref<Employee | null>(null);
  // undefined: did not load. An empty list says there is nothing.
  const schedules = ref<EmployeeSchedule[] | undefined>([]);
  const leaveBalances = ref<LeaveBalance[] | undefined>([]);
  const leaveRequests = ref<LeaveRequest[] | undefined>([]);

  const employeeLoading = ref(false);
  const schedulesLoading = ref(false);
  const leavesLoading = ref(false);
  const error = ref<string | null>(null);

  const fetchEmployee = async (id: UserId) => {
    employeeLoading.value = true;
    error.value = null;
    try {
      const response = await api.get<ApiUser>(`/users/${id}`);
      employee.value = mapApiUser(unwrapApiPayload<ApiUser>(response.data));
    } catch (e: unknown) {
      error.value = resolveUserFacingError(e, t, {
        fallbackKey: "errors.loadEmployeeFailed",
      }).message;
      console.error("Failed to fetch employee:", e);
    } finally {
      employeeLoading.value = false;
    }
  };

  const fetchSchedules = async (id: UserId) => {
    const restaurantId = authStore.restaurantId;
    if (!restaurantId) return;
    schedulesLoading.value = true;
    try {
      // Fetch upcoming + recent schedules (past 7 days, next 30 days)
      const now = new Date();
      const startDate = new Date(now);
      startDate.setDate(startDate.getDate() - 7);
      const endDate = new Date(now);
      endDate.setDate(endDate.getDate() + 30);

      const result = await schedulingService.getSchedules({
        restaurantId,
        employeeId: id,
        startDate: toLocalDateStr(startDate),
        endDate: toLocalDateStr(endDate),
        limit: 50,
      });
      schedules.value = unwrapApiList<EmployeeSchedule>(result);
    } catch (e) {
      console.error("Failed to fetch schedules:", e);
      schedules.value = undefined;
    } finally {
      schedulesLoading.value = false;
    }
  };

  const fetchLeaveData = async (id: UserId) => {
    const restaurantId = authStore.restaurantId;
    if (!restaurantId) return;
    leavesLoading.value = true;
    try {
      const [balancesRes, requestsRes] = await Promise.all([
        api.get("/leaves/balances", {
          employeeId: id,
          year: new Date().getFullYear(),
        }),
        fetchAllPages(async (page, limit) => {
          const response = await api.get(`/leaves/${restaurantId}/requests`, {
            employeeId: id,
            page,
            limit,
          });
          const data = response.data?.data || response.data || [];
          return Array.isArray(data) ? (data as LeaveRequest[]) : [];
        }),
      ]);

      const balancesData = balancesRes.data?.data || balancesRes.data || [];
      leaveBalances.value = Array.isArray(balancesData) ? balancesData : [];

      leaveRequests.value = requestsRes;
    } catch (e) {
      console.error("Failed to fetch leave data:", e);
      leaveBalances.value = undefined;
      leaveRequests.value = undefined;
    } finally {
      leavesLoading.value = false;
    }
  };

  const fetchAll = async () => {
    const id = employeeId();
    if (!id) return;

    // Critical path: employee details
    await fetchEmployee(id);

    // Fire-and-forget: secondary data
    fetchSchedules(id);
    fetchLeaveData(id);
  };

  // Auto-fetch when employeeId changes
  watch(
    employeeId,
    (newId) => {
      if (newId) fetchAll();
    },
    { immediate: true },
  );

  return {
    employee,
    schedules,
    leaveBalances,
    leaveRequests,
    employeeLoading,
    schedulesLoading,
    leavesLoading,
    error,
    fetchAll,
    fetchEmployee,
    fetchSchedules,
    fetchLeaveData,
  };
}
