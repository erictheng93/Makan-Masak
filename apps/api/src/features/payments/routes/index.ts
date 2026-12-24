import { Hono } from "hono";
import type { Context } from "hono";
import { z } from "zod";
import { drizzle } from "drizzle-orm/d1";
import { and, eq } from "drizzle-orm";
import { orders, paymentTransactions } from "@makanmasak/database";
import type { Env } from "../../../types/env";
import type { AuthUser } from "../../../middleware/auth";
import { validateBody } from "../../../shared/middleware";
import { idempotencyMiddleware } from "../../../middleware/idempotency";
import { requireRole } from "../../../middleware/auth";
import { PaymentService } from "../services/PaymentService";
import { ApiError } from "../../../shared/utils/api-error";
import {
  refundPaymentTransaction,
  toExternalPaymentStatus,
} from "../services/refundPayment";
import {
  resolveOrderIdentity,
  type OrderIdentity,
} from "../../../shared/services/order-identity";
import { isCentAlignedAmount } from "../../../shared/utils/money";
import { PosTenantAccessService } from "../../pos/services/PosTenantAccessService";

const inStoreMethods = ["cash", "card", "credit_card", "debit_card"] as const;

const posLedgerFields = {
  registerId: z.uuid().optional(),
  shiftId: z.uuid().optional(),
};

function requireCompletePosLedgerBinding(
  value: { registerId?: string; shiftId?: string },
  ctx: z.RefinementCtx,
) {
  if (Boolean(value.registerId) !== Boolean(value.shiftId)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: value.registerId ? ["shiftId"] : ["registerId"],
      message: "registerId and shiftId must be provided together",
    });
  }
}

const app = new Hono<{ Bindings: Env }>();

const centAlignedAmount = (schema: z.ZodNumber) =>
  schema.refine(isCentAlignedAmount, {
    message: "amount must not have more than two decimal places",
  });

const createPaymentRequestSchema = z.lazy(() =>
  z
    .object({
      orderId: z.string().min(1),
      restaurantId: z.string().min(1),
      // Optional and only compared — the order's restaurant decides.
      country: z.enum(["TW", "MY", "VN"]).optional(),
      currency: z.enum(["TWD", "MYR", "VND"]).optional(),
      amount: centAlignedAmount(z.number().finite().positive()),
      method: z.enum(inStoreMethods),
      customerInfo: z
        .object({
          name: z.string().optional(),
          email: z.email().optional(),
          phone: z.string().optional(),
        })
        .optional(),
      metadata: z.record(z.string(), z.unknown()).optional(),
      returnUrl: z.url().optional(),
      cancelUrl: z.url().optional(),
      ...posLedgerFields,
    })
    .superRefine(requireCompletePosLedgerBinding),
);

const rootPaymentRequestSchema = z.lazy(() =>
  z
    .object({
      orderId: z.string().min(1),
      restaurantId: z.string().min(1).optional(),
      // Optional and only compared — the order's restaurant decides. These
      // defaulted to TW/TWD, and the admin cashier sends neither, so every
      // MYR restaurant's payment was recorded as TWD.
      country: z.enum(["TW", "MY", "VN"]).optional(),
      currency: z.enum(["TWD", "MYR", "VND"]).optional(),
      paymentMode: z.enum(["full", "partial"]).optional().default("full"),
      expectedTotal: centAlignedAmount(
        z.number().finite().nonnegative(),
      ).optional(),
      payments: z
        .array(
          z.object({
            method: z.enum(inStoreMethods),
            amount: centAlignedAmount(z.number().finite().nonnegative()),
          }),
        )
        .min(1)
        .max(20)
        .optional(),
      closeOrder: z.boolean().optional(),
      method: z.enum(inStoreMethods).optional(),
      amount: centAlignedAmount(z.number().finite().nonnegative()).optional(),
      gateway: z.enum([...inStoreMethods, "mixed"]).optional(),
      customerInfo: z
        .object({
          name: z.string().optional(),
          email: z.email().optional(),
          phone: z.string().optional(),
        })
        .optional(),
      metadata: z.record(z.string(), z.unknown()).optional(),
      ...posLedgerFields,
    })
    .loose()
    .superRefine((value, ctx) => {
      if (value.paymentMode === "partial" && !value.payments?.length) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["payments"],
          message: "payments are required for partial payment mode",
        });
      }

      if (value.paymentMode === "full" && value.amount === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["amount"],
          message: "amount is required for full payment mode",
        });
      }

      requireCompletePosLedgerBinding(value, ctx);
    }),
);

const refundSchema = z.lazy(() =>
  z.object({
    transactionId: z.string().min(1),
    amount: centAlignedAmount(z.number().finite().positive()).optional(),
    reason: z.string().max(500).optional(),
  }),
);

const paymentEffectId = async (_c: unknown, response: Response) => {
  const body = (await response.clone().json()) as {
    data?: { transactionId?: string; paymentId?: string; id?: string };
  };
  return (
    body.data?.transactionId ?? body.data?.paymentId ?? body.data?.id ?? null
  );
};

interface PaymentRouteInput {
  orderId: string;
  restaurantId?: string;
  country?: "TW" | "MY" | "VN";
  currency?: "TWD" | "MYR" | "VND";
  paymentMode?: "full" | "partial";
  expectedTotal?: number;
  payments?: Array<{ method: string; amount: number }>;
  closeOrder?: boolean;
  method?: string;
  amount?: number;
  gateway?: string;
  customerInfo?: unknown;
  metadata?: unknown;
  registerId?: string;
  shiftId?: string;
}

type PaymentContext = Context<{
  Bindings: Env;
  Variables: { validatedBody: PaymentRouteInput; user: AuthUser };
}>;

/**
 * Refunds and register reports trust these keys to say which till or market
 * checkout took the money, so only the server may write them.
 */
function withoutReservedMetadata(metadata: unknown) {
  if (!metadata) return metadata;
  const {
    pos: _pos,
    registerId: _registerId,
    shiftId: _shiftId,
    marketCheckoutId: _marketCheckoutId,
    marketRefundHeldCents: _marketRefundHeldCents,
    marketRefundedCents: _marketRefundedCents,
    ...rest
  } = metadata as Record<string, unknown>;
  return rest;
}

async function handlePayment(c: PaymentContext) {
  const input = c.get("validatedBody") as PaymentRouteInput;
  const resolvedOrder = await resolvePaymentOrder(c.env.DB, input);
  const orderId = resolvedOrder?.id ?? input.orderId;
  const service = new PaymentService(c.env);
  const user: AuthUser | undefined = c.get("user");
  if (!user) {
    throw new ApiError("UNAUTHORIZED", "Authentication required", 401);
  }
  const pos =
    input.registerId && input.shiftId
      ? {
          registerId: input.registerId,
          shiftId: input.shiftId,
          operatorId: user.id,
        }
      : undefined;

  if (pos) {
    await new PosTenantAccessService(c.env.DB).requireActiveRegisterAndShift(
      user,
      pos.registerId,
      pos.shiftId,
    );
  }
  const result = await service.processPayment(
    {
      orderId,
      paymentMode: input.paymentMode ?? "full",
      amount: input.amount,
      expectedTotal: input.expectedTotal ?? input.amount,
      payments: input.payments,
      closeOrder: input.closeOrder ?? true,
      method: input.method,
      gateway: input.gateway ?? input.method,
    },
    {
      actor: { kind: "staff", user },
      country: input.country,
      currency: input.currency,
      idempotencyKey: c.req.header("Idempotency-Key") ?? undefined,
      customerInfo: input.customerInfo,
      metadata: withoutReservedMetadata(input.metadata),
      ...(pos ? { pos } : {}),
    },
  );

  return c.json(
    {
      success: true,
      data: {
        id: result.data.paymentId,
        paymentId: result.data.paymentId,
        transactionId: result.data.paymentId,
        status: toExternalPaymentStatus(result.data.paymentStatus),
        metadata: {
          orderId: result.data.orderId,
          orderPublicId: resolvedOrder?.publicId ?? result.data.orderId,
          orderStatus: result.data.orderStatus,
          paymentStatus: result.data.paymentStatus,
          authorizedTotal: result.data.authorizedTotal,
          // What the till actually took, and the 5 sen rounding that got it
          // there (#405). Equal to `authorizedTotal` with a 0 adjustment for
          // every electronic method and for TWD/VND.
          collectedTotal: result.data.collectedTotal,
          roundingAdjustment: result.data.roundingAdjustment,
          country: result.data.country,
          currency: result.data.currency,
          method: input.method,
        },
      },
    },
    result.status,
  );
}

/**
 * POST /api/v1/payments/create
 *
 * Process a payment. Payment creation always requires an Idempotency-Key so
 * client retries, double-clicks, reconnects, and edge retries cannot create
 * duplicate payment effects.
 */
app.post(
  "/create",
  idempotencyMiddleware({
    scope: "payment",
    requireKey: true,
    effectId: paymentEffectId,
    releaseOnServerError: true,
  }),
  validateBody(createPaymentRequestSchema),
  handlePayment,
);

app.post(
  "/",
  idempotencyMiddleware({
    scope: "payment",
    requireKey: true,
    effectId: paymentEffectId,
    releaseOnServerError: true,
  }),
  validateBody(rootPaymentRequestSchema),
  handlePayment,
);

app.get("/status/:transactionId", async (c) => {
  const user = c.get("user") as AuthUser | undefined;
  if (!user) {
    throw new ApiError("UNAUTHORIZED", "Authentication required", 401);
  }
  const independent = c.env.DEPLOYMENT_MODE === "independent";
  const restaurantId = independent ? c.env.TENANT_ID : user.restaurantId;
  if ((independent || user.role !== 0) && !restaurantId) {
    throw new ApiError("FORBIDDEN", "Restaurant scope required", 403);
  }
  if (user.role < 0 || user.role > 4) {
    throw new ApiError("FORBIDDEN", "Staff access required", 403);
  }
  const tenantFilter =
    independent || user.role !== 0
      ? eq(orders.restaurantId, String(restaurantId))
      : undefined;
  const transactionId = c.req.param("transactionId");
  const db = drizzle(c.env.DB);
  const [transaction] = await db
    .select({
      transactionId: paymentTransactions.transactionId,
      orderId: paymentTransactions.orderId,
      status: paymentTransactions.status,
    })
    .from(paymentTransactions)
    .innerJoin(orders, eq(paymentTransactions.orderId, orders.id))
    .where(
      and(eq(paymentTransactions.transactionId, transactionId), tenantFilter),
    )
    .limit(1);

  if (transaction) {
    return c.json({
      success: true,
      data: {
        transactionId: transaction.transactionId,
        orderId: transaction.orderId,
        paymentStatus: transaction.status,
        status: toExternalPaymentStatus(transaction.status),
      },
    });
  }

  const [row] = await db
    .select({
      id: orders.id,
      paymentStatus: orders.paymentStatus,
    })
    .from(orders)
    .where(and(eq(orders.paymentTransactionId, transactionId), tenantFilter))
    .limit(1);

  if (!row) {
    throw new ApiError("TRANSACTION_NOT_FOUND", "Transaction not found", 404);
  }

  return c.json({
    success: true,
    data: {
      transactionId,
      orderId: row.id,
      orderPublicId: row.id,
      paymentStatus: row.paymentStatus,
      status: toExternalPaymentStatus(row.paymentStatus),
    },
  });
});

app.post(
  "/refund",
  requireRole([0, 1]),
  validateBody(refundSchema),
  async (c) => {
    const input = c.get("validatedBody");
    const user = c.get("user");
    const refund = await refundPaymentTransaction(c.env, input, { user });

    return c.json({
      success: true,
      data: {
        refundId: refund.refundId,
        transactionId: refund.transactionId,
        amount: refund.amount,
        status: refund.status,
        paymentStatus: refund.paymentStatus,
      },
    });
  },
);

app.get("/methods/:country", async (c) => {
  const country = c.req.param("country").toUpperCase();
  const supportedMethods = ["TW", "MY", "VN"].includes(country)
    ? [...inStoreMethods]
    : [];

  return c.json({
    success: true,
    data: {
      country,
      supportedMethods,
    },
  });
});

/**
 * Resolve the canonical UUID `orders.id` from any of the identifiers
 * the frontend may pass: UUID id, the human-readable `order_number`, or a
 * `client_mutation_id`.
 */
async function resolvePaymentOrder(
  db: Env["DB"],
  input: Pick<PaymentRouteInput, "orderId" | "restaurantId">,
): Promise<OrderIdentity | null> {
  if (input.restaurantId !== undefined) {
    return resolveOrderIdentity(db, input.orderId, {
      restaurantId: input.restaurantId,
    });
  }

  if (UUID_V7_PATTERN.test(input.orderId)) {
    return null;
  }

  throw new ApiError(
    "RESTAURANT_ID_REQUIRED",
    "restaurantId is required for non-UUID payment orderId",
    400,
  );
}

const UUID_V7_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export default app;
