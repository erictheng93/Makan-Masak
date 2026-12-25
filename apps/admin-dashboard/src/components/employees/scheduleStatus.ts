/** Badge classes and translation key for a shift's status. */
const STATUS: Record<string, [badge: string, key: string]> = {
  scheduled: ["badge badge-info", "employees.activity.scheduled"],
  confirmed: ["badge badge-info", "employees.activity.confirmed"],
  completed: ["badge badge-success", "employees.activity.completed"],
  cancelled: ["badge", "employees.activity.cancelled"],
  no_show: ["badge badge-danger", "employees.schedule.noShow"],
};

export const scheduleStatusBadge = (status: string) =>
  STATUS[status]?.[0] ?? "badge";

export const scheduleStatusText = (
  status: string,
  t: (key: string) => string,
) => (STATUS[status] ? t(STATUS[status][1]) : status);
