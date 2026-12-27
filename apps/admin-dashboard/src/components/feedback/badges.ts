/** Badge classes for feedback status and priority, shared by list and details. */
const badge = (tone?: string) => (tone ? `badge badge-${tone}` : "badge");

export const statusBadge = (status: string) =>
  badge({ open: "info", in_progress: "warning", resolved: "success" }[status]);

export const priorityBadge = (priority: string) =>
  badge({ high: "warning", urgent: "danger" }[priority]);
