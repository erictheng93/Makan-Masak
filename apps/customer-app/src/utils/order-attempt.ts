/**
 * One submission of one cart, surviving reloads.
 *
 * The idempotency key is stored until the server's answer is known, and every
 * later submission sends the diner's CURRENT cart under it. The server is the
 * lookup: with no order under the key it creates this cart; otherwise it
 * answers CLIENT_MUTATION_PAYLOAD_MISMATCH and creates nothing. Only then are
 * the stored earlier bodies sent again, to learn which of them landed.
 */
import { storeGuestOrderToken } from "@/utils/guest-order-tokens";

export type OrderPath = "/orders" | "/guest-orders";

interface SentItem {
  menuItemId: number;
  quantity: number;
  customizations?: unknown;
  notes?: string;
}

type OrderBody = object & { items: SentItem[]; clientMutationId?: string };

interface SentBody {
  path: OrderPath;
  body: OrderBody & Record<string, unknown>;
}

/** Everything sent under one key: any one of them may be the order. */
interface Attempt {
  key: string;
  bodies: SentBody[];
  savedAt: number;
}

export interface SubmittedOrder {
  id: string | number;
  status?: string;
}

export interface OrderAttemptResult {
  order: SubmittedOrder;
  /**
   * Set when the order that went through is an earlier attempt and the cart has
   * changed since: these are the items it holds. The current cart was not
   * ordered.
   */
  earlierItems?: SentItem[];
}

interface Response {
  order?: SubmittedOrder;
  guestToken?: string;
  replayed?: boolean;
}

// As long as a cart itself is kept.
const ATTEMPT_TTL_MS = 2 * 60 * 60 * 1000;
const storageKey = (scope: string) => `makanmakan_order_attempt:${scope}`;

function loadAttempt(scope: string): Attempt | null {
  try {
    const attempt = JSON.parse(
      localStorage.getItem(storageKey(scope)) ?? "null",
    ) as Attempt | null;
    return Array.isArray(attempt?.bodies) &&
      Date.now() - attempt.savedAt < ATTEMPT_TTL_MS
      ? attempt
      : null;
  } catch {
    return null;
  }
}

function saveAttempt(scope: string, attempt: Attempt): void {
  try {
    localStorage.setItem(storageKey(scope), JSON.stringify(attempt));
  } catch (error) {
    console.warn("Failed to save the order attempt:", error);
  }
}

const dropAttempt = (scope: string) =>
  localStorage.removeItem(storageKey(scope));

/** Key order and `undefined` members do not make two bodies different. */
function stable(value: unknown): string {
  return JSON.stringify(value ?? null, (_key, nested: unknown) =>
    nested && typeof nested === "object" && !Array.isArray(nested)
      ? Object.fromEntries(
          Object.entries(nested).sort(([a], [b]) => a.localeCompare(b)),
        )
      : nested,
  );
}

// The server ignores the scanned codes when comparing bodies.
const identity = ({ path, body }: SentBody) =>
  stable([path, { ...body, qrCode: undefined, shopQrCode: undefined }]);

const errorCode = (error: unknown) =>
  (error as { code?: unknown } | null)?.code;

/** A 4xx that says this request created nothing and will not later. */
function isDefiniteRejection(error: unknown): boolean {
  const status = (error as { status?: unknown } | null)?.status;
  return (
    typeof status === "number" &&
    status >= 400 &&
    status < 500 &&
    ![401, 408, 425, 429].includes(status)
  );
}

export async function submitOrderAttempt(options: {
  /** Identifies the cart: restaurant plus table/seat, or the shop cart. */
  scope: string;
  path: OrderPath;
  body: OrderBody;
  send: (path: OrderPath, body: never) => Promise<unknown>;
}): Promise<OrderAttemptResult> {
  const { scope, path, body, send } = options;

  const post = async (sent: SentBody) => {
    const response = (await send(sent.path, sent.body as never)) as Response &
      SubmittedOrder;
    const order = response.order ?? response;
    if (response.guestToken) {
      storeGuestOrderToken(order.id, response.guestToken);
    }
    dropAttempt(scope);
    return {
      order,
      // Cancelled since it was placed: not an order the diner still has.
      cancelled: !!response.replayed && order.status === "cancelled",
      // Served or settled: asking for the same dishes now is another round.
      finished:
        !!response.replayed &&
        ["cancelled", "delivered", "paid", "refunded"].includes(
          order.status ?? "",
        ),
    };
  };

  /** The key is taken by a different body: find which earlier one it was. */
  const findPlaced = async (
    earlier: SentBody[],
    mismatch: unknown,
  ): Promise<OrderAttemptResult> => {
    let failure: unknown;
    for (const sent of [...earlier].reverse()) {
      try {
        const { order, cancelled } = await post(sent);
        return cancelled ? submit() : { order, earlierItems: sent.body.items };
      } catch (error) {
        if (errorCode(error) !== "CLIENT_MUTATION_PAYLOAD_MISMATCH") {
          failure ??= error;
        }
      }
    }
    // Unanswered: keep the attempt and ask again on the next tap.
    if (failure) throw failure;
    dropAttempt(scope);
    throw mismatch;
  };

  const submit = async (): Promise<OrderAttemptResult> => {
    const previous = loadAttempt(scope);
    const key = previous?.key ?? crypto.randomUUID();
    const current = { path, body: { ...body, clientMutationId: key } };
    const earlier = (previous?.bodies ?? []).filter(
      (sent) => identity(sent) !== identity(current),
    );
    saveAttempt(scope, {
      key,
      bodies: [...earlier, current],
      savedAt: Date.now(),
    });

    try {
      const { order, finished } = await post(current);
      return finished ? submit() : { order };
    } catch (error) {
      const code = errorCode(error);
      if (code === "CLIENT_MUTATION_PAYLOAD_MISMATCH") {
        return findPlaced(earlier, error);
      }
      // The order exists for another caller, or is too old to hand back. A
      // first attempt that is refused outright leaves nothing to remember; a
      // later one keeps the key, as an earlier request may still be in flight.
      if (
        code === "CLIENT_MUTATION_DUPLICATE" ||
        (!previous && isDefiniteRejection(error))
      ) {
        dropAttempt(scope);
      }
      throw error;
    }
  };

  return submit();
}

/**
 * New quantities for the cart lines an earlier order already covers, so that
 * only the dishes added since are left.
 */
export function quantitiesAfterOrder(
  cartItems: ReadonlyArray<{
    id: string;
    quantity: number;
    menuItem: { id: number };
    customizations?: unknown;
    notes?: string;
  }>,
  sentItems: ReadonlyArray<SentItem>,
): Array<{ id: string; quantity: number }> {
  const line = (menuItemId: number, customizations: unknown, notes?: string) =>
    stable([menuItemId, customizations ?? null, notes || ""]);
  const ordered = new Map<string, number>();
  for (const item of sentItems) {
    const key = line(item.menuItemId, item.customizations, item.notes);
    ordered.set(key, (ordered.get(key) ?? 0) + item.quantity);
  }

  return cartItems.flatMap((item) => {
    const key = line(item.menuItem.id, item.customizations, item.notes);
    const covered = Math.min(item.quantity, ordered.get(key) ?? 0);
    if (!covered) return [];
    ordered.set(key, (ordered.get(key) ?? 0) - covered);
    return [{ id: item.id, quantity: item.quantity - covered }];
  });
}
