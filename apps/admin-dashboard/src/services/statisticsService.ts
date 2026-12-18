import {
  createVisibilityAwarePoller,
  type VisibilityAwarePoller,
} from "./visibilityAwarePoller";
// Comprehensive statistics dashboard service for real-time data management
import { ref, reactive } from "vue";
import { api } from "./api";
import { t } from "@/i18n";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";

export interface RealtimeStats {
  pending_orders: number;
  preparing_orders: number;
  ready_orders: number;
  completed_today: number;
  cancelled_today: number;
  total_today: number;
  revenue_today: number;
}

export interface KPIMetrics {
  completion_rate: number;
  avg_preparation_time: number;
  orders_per_hour: number;
  revenue_per_order: number;
  efficiency_score: number;
}

export interface SystemLoad {
  active_orders: number;
  queue_length: number;
  kitchen_capacity: number;
  load_percentage: number;
}

export interface ActiveOrder {
  id: number;
  order_number: string;
  status: string;
  total: number;
  customer_name: string;
  table_id: number;
  order_type: string;
  created_at: string;
  estimated_ready_time?: string;
  elapsed_minutes: number;
}

export interface CategoryTime {
  category_name: string;
  item_count: number;
  avg_time_minutes: number;
}

export interface HourlyCompletionRate {
  hour: string;
  total_orders: number;
  completed_orders: number;
  completion_rate: number;
}

export interface PerformanceTrend {
  date: string;
  total_orders: number;
  completed_orders: number;
  avg_prep_time: number;
  completion_rate: number;
  revenue: number;
}

export interface StatisticsDashboardData {
  realtime_stats: RealtimeStats;
  kpis: KPIMetrics;
  system_load: SystemLoad;
  active_orders: ActiveOrder[];
  avg_time_by_category: CategoryTime[];
  hourly_completion_rate: HourlyCompletionRate[];
  performance_trend: PerformanceTrend[];
}

class StatisticsService {
  // Reactive state
  public dashboardData = reactive<StatisticsDashboardData>({
    realtime_stats: {
      pending_orders: 0,
      preparing_orders: 0,
      ready_orders: 0,
      completed_today: 0,
      cancelled_today: 0,
      total_today: 0,
      revenue_today: 0,
    },
    kpis: {
      completion_rate: 0,
      avg_preparation_time: 0,
      orders_per_hour: 0,
      revenue_per_order: 0,
      efficiency_score: 0,
    },
    system_load: {
      active_orders: 0,
      queue_length: 0,
      kitchen_capacity: 20,
      load_percentage: 0,
    },
    active_orders: [],
    avg_time_by_category: [],
    hourly_completion_rate: [],
    performance_trend: [],
  });

  public isLoading = ref(false);
  public error = ref<string | null>(null);
  public lastUpdated = ref<Date | null>(null);
  public autoRefresh = ref(true);
  public refreshInterval = ref(30000); // 30 seconds

  private refreshTimer: VisibilityAwarePoller | null = null;

  constructor() {
    // Don't auto-start polling — let consuming components control lifecycle
  }

  // Main dashboard data fetching
  public async fetchDashboardData(restaurantId?: string): Promise<void> {
    if (this.isLoading.value) return;

    this.isLoading.value = true;
    this.error.value = null;

    try {
      const params = new URLSearchParams();
      if (restaurantId) {
        params.append("restaurantId", restaurantId.toString());
      }

      const response = await api.get(`/analytics/realtime-dashboard?${params}`);

      if (response.data.success) {
        Object.assign(this.dashboardData, response.data.data);
        this.lastUpdated.value = new Date();
      } else {
        // A 200 whose envelope says success:false. Rethrown in the shape the
        // resolver reads a transport failure in, so the envelope's `code` still
        // reaches the classifier below instead of being flattened to prose.
        throw Object.assign(
          new Error("realtime-dashboard returned success:false"),
          { response: { status: response.status, data: response.data } },
        );
      }
    } catch (error) {
      this.error.value = resolveUserFacingError(error, t, {
        fallbackKey: "dashboardStore.fetchDashboardFailed",
      }).message;
      console.error("Failed to fetch dashboard data:", error);
    } finally {
      this.isLoading.value = false;
    }
  }

  // Detailed performance data fetching
  // Auto refresh functionality
  public startAutoRefresh(): void {
    this.stopAutoRefresh();
    this.refreshTimer = createVisibilityAwarePoller({
      intervalMs: this.refreshInterval.value,
      onTick: () => {
        if (this.autoRefresh.value) void this.fetchDashboardData();
      },
    });
    this.refreshTimer.start();
  }
  public stopAutoRefresh(): void {
    this.refreshTimer?.stop();
    this.refreshTimer = null;
  }

  public setAutoRefresh(enabled: boolean): void {
    this.autoRefresh.value = enabled;
    if (enabled) {
      this.startAutoRefresh();
    } else {
      this.stopAutoRefresh();
    }
  }

  public setRefreshInterval(interval: number): void {
    this.refreshInterval.value = interval;
    if (this.autoRefresh.value) {
      this.startAutoRefresh();
    }
  }

  // Computed properties for derived statistics
  public get totalActiveOrders(): number {
    return (
      this.dashboardData.realtime_stats.pending_orders +
      this.dashboardData.realtime_stats.preparing_orders
    );
  }

  public get completionRateToday(): number {
    const total = this.dashboardData.realtime_stats.total_today;
    const completed = this.dashboardData.realtime_stats.completed_today;
    return total > 0 ? Math.round((completed / total) * 100) : 0;
  }

  public get averageOrderValue(): number {
    const revenue = this.dashboardData.realtime_stats.revenue_today;
    const completed = this.dashboardData.realtime_stats.completed_today;
    return completed > 0 ? Math.round((revenue / completed) * 100) / 100 : 0;
  }

  public get kitchenEfficiency(): number {
    return this.dashboardData.kpis.efficiency_score;
  }

  public get isKitchenBusy(): boolean {
    return this.dashboardData.system_load.load_percentage >= 70;
  }

  public get urgentOrders(): ActiveOrder[] {
    return this.dashboardData.active_orders
      .filter((order) => order.elapsed_minutes > 30)
      .sort((a, b) => b.elapsed_minutes - a.elapsed_minutes);
  }

  public get slowestCategories(): CategoryTime[] {
    return [...this.dashboardData.avg_time_by_category]
      .sort((a, b) => b.avg_time_minutes - a.avg_time_minutes)
      .slice(0, 5);
  }

  public get peakHours(): HourlyCompletionRate[] {
    return [...this.dashboardData.hourly_completion_rate]
      .sort((a, b) => b.total_orders - a.total_orders)
      .slice(0, 3);
  }

  public get performanceTrendDirection(): "up" | "down" | "stable" {
    const trends = this.dashboardData.performance_trend;
    if (trends.length < 2) return "stable";

    const recent = trends[0]?.completion_rate || 0;
    const previous = trends[1]?.completion_rate || 0;
    const difference = recent - previous;

    if (Math.abs(difference) < 2) return "stable";
    return difference > 0 ? "up" : "down";
  }

  // Utility methods
  public formatTime(minutes: number): string {
    if (minutes < 60) {
      return `${Math.round(minutes)}分鐘`;
    }
    const hours = Math.floor(minutes / 60);
    const mins = Math.round(minutes % 60);
    return `${hours}小時${mins}分鐘`;
  }

  public formatCurrency(amount: number): string {
    return amount.toLocaleString("zh-MY", {
      style: "currency",
      currency: "MYR",
      minimumFractionDigits: 2,
    });
  }

  public getStatusColor(status: string): string {
    const colors: Record<string, string> = {
      pending: "text-yellow-600 bg-yellow-100",
      preparing: "text-blue-600 bg-blue-100",
      ready: "text-green-600 bg-green-100",
      completed: "text-gray-600 bg-gray-100",
      cancelled: "text-red-600 bg-red-100",
    };
    return colors[status] || "text-gray-600 bg-gray-100";
  }

  public getEfficiencyColor(score: number): string {
    if (score >= 85) return "text-green-600";
    if (score >= 70) return "text-yellow-600";
    return "text-red-600";
  }

  public getLoadColor(percentage: number): string {
    if (percentage >= 80) return "bg-red-500";
    if (percentage >= 60) return "bg-yellow-500";
    return "bg-green-500";
  }

  // Export functionality
  public exportDashboardData(): string {
    return JSON.stringify(
      {
        dashboard_data: this.dashboardData,
        exported_at: new Date().toISOString(),
      },
      null,
      2,
    );
  }

  public exportCSV(): string {
    const csvData = [
      ["指標", "數值", "單位"],
      [
        "總訂單數",
        this.dashboardData.realtime_stats.total_today.toString(),
        "筆",
      ],
      [
        "已完成訂單",
        this.dashboardData.realtime_stats.completed_today.toString(),
        "筆",
      ],
      ["完成率", this.dashboardData.kpis.completion_rate.toString(), "%"],
      [
        "平均製作時間",
        this.dashboardData.kpis.avg_preparation_time.toString(),
        "分鐘",
      ],
      [
        "今日營收",
        this.dashboardData.realtime_stats.revenue_today.toString(),
        "RM",
      ],
      ["效率評分", this.dashboardData.kpis.efficiency_score.toString(), "分"],
      [
        "系統負載",
        this.dashboardData.system_load.load_percentage.toString(),
        "%",
      ],
      ["活躍訂單數", this.totalActiveOrders.toString(), "筆"],
    ];

    return csvData.map((row) => row.join(",")).join("\n");
  }

  // Cleanup
  public cleanup(): void {
    this.stopAutoRefresh();
  }
}

// Create and export singleton instance
export const statisticsService = new StatisticsService();
export default statisticsService;
