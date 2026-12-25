import { useI18n } from "@/i18n";

const ROLE_KEYS: Record<number, string> = {
  1: "users.roles.owner",
  2: "users.roles.chef",
  3: "users.roles.service",
  4: "users.roles.cashier",
};

const STATUS_KEYS: Record<string, string> = {
  active: "users.status.active",
  inactive: "users.status.inactive",
  suspended: "users.status.suspended",
};

// i18n-dependent helpers — need composable wrapper
export function useEmployeeDisplay() {
  const { t } = useI18n();

  const roleText = (role: number): string => {
    const key = ROLE_KEYS[role];
    return key ? t(key) : t("users.roles.unknown");
  };

  const statusText = (status: string): string => {
    const key = STATUS_KEYS[status];
    return key ? t(key) : status;
  };

  return {
    roleText,
    statusText,
  };
}
