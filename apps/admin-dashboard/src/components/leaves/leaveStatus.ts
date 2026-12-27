/** Badge classes for a leave request's status: withdrawn and cancelled stay neutral. */
export function leaveStatusBadge(status: string): string {
  if (status === "approved") return "badge badge-success";
  if (status === "rejected") return "badge badge-danger";
  if (status === "pending") return "badge badge-warning";
  return "badge";
}
