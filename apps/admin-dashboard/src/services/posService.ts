import type { UserId } from "@/types/api-user";
import { api, apiClient, unwrapApiData } from "./api";

// 型別定義
/** 伺服器端判定的代理狀態，UI 不重算 —— 定義只留一份。 */
export type PrintAgentStatus =
  | "online"
  | "no_printer"
  | "offline"
  | "never_seen";

export interface PrintAgent {
  id: string;
  restaurantId: string;
  /** null = 全店代理（廚房出單機），不綁單一收銀機。 */
  registerId: string | null;
  registerName: string | null;
  label: string;
  status: PrintAgentStatus;
  printersTotal: number | null;
  printersOnline: number | null;
  lastSeenAt?: string;
  createdAt: string;
}

export interface CashRegister {
  id: string;
  name: string;
  status: "active" | "inactive" | "maintenance";
  currentBalance: number;
  location: string;
  createdAt: string;
  updatedAt: string;
}

export interface CashShift {
  id: string;
  registerId: string;
  operatorId: UserId;
  startedAt: string;
  endedAt?: string;
  startAmount: number;
  endAmount?: number;
  expectedAmount: number;
  actualAmount?: number;
  differenceAmount: number;
  totalSales: number;
  totalRefunds: number;
  cashSales: number;
  cardSales: number;
  digitalSales: number;
  totalTransactions: number;
  status: "active" | "closed" | "suspended";
}

export interface CashMovement {
  id: string;
  registerId: string;
  type: "cash_in" | "cash_out" | "drawer_count" | "refund";
  amount: number;
  description: string;
  operatorId: UserId;
  createdAt: string;
}

export interface Receipt {
  id: string;
  orderId: string;
  registerId: string;
  receiptNumber: string;
  items: Array<Record<string, unknown>>;
  totalAmount: number;
  paymentMethod: string;
  createdAt: string;
}

export type Promotion = import("@makanmasak/shared-types").Coupon;
export type PromotionInput = Omit<
  Promotion,
  | "id"
  | "createdAt"
  | "usedCount"
  | "maxDiscountAmount"
  | "usageLimit"
  | "usageLimitPerUser"
  | "discountType"
> & {
  restaurantId?: string;
  discountType: "percentage" | "fixed" | "";
  maxDiscountAmount?: number | null;
  usageLimit?: number | null;
  usageLimitPerUser?: number | null;
};

export type MarketCheckoutPosPaymentMethod = "cash" | "card" | "digital_wallet";

export interface MarketCheckoutPosPaymentResult {
  checkout: {
    id: string;
    paymentStatus?: string;
  };
  payment: {
    status: string;
    method: string;
    totalAmountCents: number;
    paidAmountCents?: number;
  };
}

// 現金櫃管理
export const posService = {
  // 現金櫃
  async getRegisters(): Promise<CashRegister[]> {
    const response = await apiClient.get("/pos/registers");
    return unwrapApiData<CashRegister[]>(response);
  },

  async createRegister(
    data: Omit<CashRegister, "id" | "createdAt" | "updatedAt">,
  ): Promise<CashRegister> {
    const response = await apiClient.post("/pos/registers", data);
    return unwrapApiData<CashRegister>(response);
  },

  async updateRegister(
    id: string,
    data: Partial<CashRegister>,
  ): Promise<CashRegister> {
    const response = await apiClient.put(`/pos/registers/${id}`, data);
    return unwrapApiData<CashRegister>(response);
  },

  async activateRegister(id: string): Promise<void> {
    await apiClient.post(`/pos/registers/${id}/activate`);
  },

  async deactivateRegister(id: string): Promise<void> {
    await apiClient.post(`/pos/registers/${id}/deactivate`);
  },

  // 班次管理
  async startShift(data: {
    registerId: string;
    startAmount: number;
    operatorId: UserId;
    notes?: string;
  }): Promise<CashShift> {
    const response = await apiClient.post("/pos/shifts/start", data);
    return unwrapApiData<CashShift>(response);
  },

  async endShift(
    shiftId: string,
    data: {
      actualAmount: number;
      closingNotes?: string;
    },
  ): Promise<CashShift> {
    const response = await apiClient.post(`/pos/shifts/${shiftId}/end`, data);
    return unwrapApiData<CashShift>(response);
  },

  async getCurrentShift(registerId: string): Promise<CashShift | null> {
    try {
      const response = await apiClient.get(`/pos/shifts/current/${registerId}`);
      return unwrapApiData<CashShift | null>(response);
    } catch {
      return null;
    }
  },

  // 現金異動
  async getCashMovements(
    shiftId: string,
    params?: { page?: number; limit?: number; type?: CashMovement["type"] },
  ): Promise<CashMovement[]> {
    const response = await apiClient.get(
      `/pos/shifts/${shiftId}/cash-movements`,
      { params },
    );
    const { movements } = unwrapApiData<{
      movements: Array<
        Omit<CashMovement, "amount" | "operatorId"> & {
          amountCents: number;
          recordedBy: UserId;
        }
      >;
    }>(response);
    return movements.map(({ amountCents, recordedBy, ...movement }) => ({
      ...movement,
      amount: ["refund", "cash_out", "payout", "deposit"].includes(
        movement.type,
      )
        ? -Math.abs(amountCents) / 100
        : amountCents / 100,
      operatorId: recordedBy,
    }));
  },

  // 列印代理
  async getPrintAgents(restaurantId?: string): Promise<PrintAgent[]> {
    const response = await apiClient.get("/pos/print-agents", {
      params: { restaurantId },
    });
    return unwrapApiData<PrintAgent[]>(response);
  },

  async issuePrintAgent(
    data: {
      label: string;
      registerId?: string;
    },
    restaurantId?: string,
  ): Promise<PrintAgent & { key: string }> {
    const response = await apiClient.post("/pos/print-agents", data, {
      params: { restaurantId },
    });
    return unwrapApiData<PrintAgent & { key: string }>(response);
  },

  async revokePrintAgent(
    agentId: string,
    restaurantId?: string,
  ): Promise<void> {
    await apiClient.delete(`/pos/print-agents/${agentId}`, {
      params: { restaurantId },
    });
  },

  // 收據管理
  async printReceipt(data: {
    orderId: string;
    registerId: string;
    items: Array<Record<string, unknown>>;
    totalAmount: number;
    paymentMethod: string;
  }): Promise<Receipt> {
    const response = await apiClient.post("/pos/receipts/print", data);
    return unwrapApiData<Receipt>(response);
  },

  async getReceipts(
    registerId: string,
    params?: {
      startDate?: string;
      endDate?: string;
    },
  ): Promise<Receipt[]> {
    const response = await apiClient.get(
      `/pos/registers/${registerId}/receipts`,
      { params },
    );
    return unwrapApiData<Receipt[]>(response);
  },

  // 退款處理
  async processRefund(data: {
    orderId: string;
    registerId: string;
    amount: number;
    reason: string;
    operatorId: UserId;
    notes?: string;
  }): Promise<unknown> {
    const response = await apiClient.post("/pos/refunds/create", data);
    return unwrapApiData<unknown>(response);
  },

  // 促銷管理
  async getPromotions(
    page = 1,
    restaurantId?: string,
  ): Promise<{
    promotions: Promotion[];
    pagination: { page: number; pages: number };
  }> {
    const response = await apiClient.get("/pos/promotions", {
      params: { page, restaurantId },
    });
    return unwrapApiData<{
      promotions: Promotion[];
      pagination: { page: number; pages: number };
    }>(response);
  },

  async createPromotion(data: PromotionInput): Promise<Promotion> {
    const response = await apiClient.post("/pos/promotions", data);
    return unwrapApiData<Promotion>(response);
  },

  async updatePromotion(
    id: string,
    data: Partial<PromotionInput>,
  ): Promise<Promotion> {
    const response = await apiClient.put(`/pos/promotions/${id}`, data);
    return unwrapApiData<Promotion>(response);
  },

  async deletePromotion(id: string): Promise<void> {
    await apiClient.delete(`/pos/promotions/${id}`);
  },

  // 統計和報表
  async getDailyStats(
    registerId: string,
    date?: string,
    restaurantId?: string,
  ) {
    const response = await apiClient.get("/pos/reports/daily", {
      params: { date, restaurantId, registerId },
    });
    const report = unwrapApiData<{
      shifts: Array<{ id: string }>;
      summary: {
        totalSales: number;
        totalOrders: number;
        totalRefundAmount: number;
        avgOrderValue: number;
      };
    }>(response);
    return {
      ...report.summary,
      totalRefunds: report.summary.totalRefundAmount,
      latestShiftId: report.shifts.at(-1)?.id,
    };
  },

  async getShiftReport(shiftId: string): Promise<{
    shift: CashShift;
    sales: number;
    orders: number;
    refunds: number;
    cashMovements: CashMovement[];
    receipts: Receipt[];
  }> {
    const response = await apiClient.get(`/pos/shifts/${shiftId}/report`);
    return unwrapApiData<{
      shift: CashShift;
      sales: number;
      orders: number;
      refunds: number;
      cashMovements: CashMovement[];
      receipts: Receipt[];
    }>(response);
  },

  // One checkout per mounted view. Only an unchanged retry can replay a key.
  createOrderPayment() {
    let pending: { request: string; key: string } | undefined;
    return async (input: {
      orderId: string;
      restaurantId?: string;
      registerId: string;
      shiftId: string;
      amount: number;
      expectedTotal: number;
      method: string;
    }) => {
      const request = JSON.stringify(input);
      if (pending?.request !== request) {
        pending = { request, key: crypto.randomUUID() };
      }
      const response = await api.post(
        "/payments",
        { ...input, paymentMode: "full", closeOrder: true },
        { headers: { "Idempotency-Key": pending.key } },
      );
      if (response.data.success) pending = undefined;
      return response;
    };
  },

  async payMarketCheckout(data: {
    checkoutId: string;
    registerId: string;
    shiftId?: string;
    paymentMethod: MarketCheckoutPosPaymentMethod;
  }): Promise<MarketCheckoutPosPaymentResult> {
    const { checkoutId, ...body } = data;
    const response = await apiClient.post(
      `/pos/market-checkouts/${checkoutId}/pay`,
      body,
    );
    return unwrapApiData<MarketCheckoutPosPaymentResult>(response);
  },
};

export default posService;
