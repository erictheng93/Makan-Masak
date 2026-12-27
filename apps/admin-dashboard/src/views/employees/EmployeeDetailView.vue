<template>
  <div class="ui-page">
    <RouterLink
      to="/dashboard/employees"
      class="ui-link -mb-3 inline-flex w-fit items-center gap-1 text-sm"
    >
      <ChevronLeft class="h-4 w-4" aria-hidden="true" />
      {{ t("employees.detail.back") }}
    </RouterLink>

    <header class="ui-page-heading">
      <h1 class="[overflow-wrap:anywhere]">
        {{ employee?.fullName || employee?.username || t("employees.title") }}
      </h1>
      <p v-if="employee" class="[overflow-wrap:anywhere]">
        @{{ employee.username }} · {{ roleText(employee.role) }} ·
        {{ statusText(employee.status) }}
      </p>
    </header>

    <div
      v-if="error"
      role="alert"
      class="ui-panel flex flex-wrap items-center justify-between gap-3 p-4"
    >
      <p class="text-sm text-ios-red">{{ error }}</p>
      <button type="button" class="btn-secondary" @click="fetchAll">
        {{ t("common.retry") }}
      </button>
    </div>

    <template v-else>
      <nav class="ui-tabs">
        <RouterLink
          v-for="tab in subTabs"
          :key="tab.path"
          :to="tab.path"
          :aria-current="route.path === tab.path ? 'page' : undefined"
        >
          {{ tab.label }}
        </RouterLink>
      </nav>

      <div
        v-if="employeeLoading && !employee"
        class="ui-skeleton h-40"
        role="status"
        :aria-label="t('common.loading')"
      />
      <router-view
        v-else
        :employee="employee"
        :schedules="schedules"
        :leave-balances="leaveBalances"
        :leave-requests="leaveRequests"
        :schedules-loading="schedulesLoading"
        :leaves-loading="leavesLoading"
        @retry="fetchAll"
      />
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useRoute } from "vue-router";
import { useI18n } from "@/i18n";
import { useEmployeeData } from "@/composables/useEmployeeData";
import { useEmployeeDisplay } from "@/composables/useEmployeeDisplay";
import { ChevronLeft } from "lucide-vue-next";

const route = useRoute();
const { t } = useI18n();

const employeeId = () => {
  const id = route.params.id;
  return typeof id === "string" && id ? id : undefined;
};

const {
  employee,
  schedules,
  leaveBalances,
  leaveRequests,
  employeeLoading,
  schedulesLoading,
  leavesLoading,
  fetchAll,
  error,
} = useEmployeeData(employeeId);

const { roleText, statusText } = useEmployeeDisplay();

const subTabs = computed(() => {
  const base = `/dashboard/employees/${route.params.id}`;
  return [
    { path: base, label: t("employees.detail.tabs.profile") },
    { path: `${base}/schedule`, label: t("employees.detail.tabs.schedule") },
    { path: `${base}/leave`, label: t("employees.detail.tabs.leave") },
  ];
});
</script>
