import { api } from "@/services/api";

interface ShiftReport {
  shift: { id: string };
  summary: {
    totalSales: number;
    totalRefunds: number;
    expectedCashAmount: number;
  };
  breakdown: { cashSales: number; cardSales: number; digitalSales: number };
  orderStats: { totalOrders: number; avgOrderValue: number };
}

export async function loadShiftReport(id: string): Promise<ShiftReport> {
  const response = await api.get<{ reportData: ShiftReport }>(
    `/pos/shifts/${id}/report`,
  );
  const report = response.data.data?.reportData;
  if (
    !response.data.success ||
    report?.shift?.id !== id ||
    !report.summary ||
    !report.breakdown ||
    !report.orderStats
  )
    throw new Error("Invalid shift report");
  return report;
}
