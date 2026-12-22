/**
 * Answering a repeated submission with the order it already created.
 *
 * A diner whose request timed out cannot tell whether the order went through.
 * The order's own batch writes a record under its client mutation id, naming
 * who submitted it and what they sent, so only that caller gets it back.
 */

import type { Order } from "@makanmasak/shared-types";
import type { Env } from "../../../shared/types";
import { conflict } from "../../../shared/utils/api-error";
import { ephemeralStore } from "../../../shared/utils/ephemeral-store";

// The lifetime of a guest token; after it, a repeat is a plain duplicate.
export const ORDER_REPLAY_TTL_MS = 4 * 60 * 60 * 1000;

export interface OrderReplayContext {
  key: string;
  restaurantId: string;
  /** `customer:{id}`, `user:{id}`, `device:{id}` or `token:{guest token}`. */
  caller: string;
  payloadHash: string;
}

export interface OrderReplayRecord {
  orderId: string;
  caller: string;
  payloadHash: string;
  guestToken?: string;
  tokenExpiresAt?: string;
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, entry: unknown) =>
    entry && typeof entry === "object" && !Array.isArray(entry)
      ? Object.fromEntries(
          Object.entries(entry).sort(([a], [b]) => a.localeCompare(b)),
        )
      : entry,
  );
}

export async function orderReplayContext(
  data: { restaurantId: string; clientMutationId?: string },
  caller: string | null,
): Promise<OrderReplayContext | null> {
  if (!data.clientMutationId || !caller) return null;

  // The QR strings only prove where the diner is standing; rescanning a
  // sticker does not make it a different order.
  const payload: Record<string, unknown> = { ...data };
  delete payload.qrCode;
  delete payload.shopQrCode;
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(canonicalJson(payload)),
  );

  return {
    key: `order_mutation:${data.restaurantId}:${data.clientMutationId}`,
    restaurantId: data.restaurantId,
    caller,
    payloadHash: Array.from(new Uint8Array(digest), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join(""),
  };
}

export function orderReplayRecord(
  replay: OrderReplayContext,
  guest: { guestToken?: string; tokenExpiresAt?: string } = {},
) {
  return {
    key: replay.key,
    value: {
      caller: replay.caller,
      payloadHash: replay.payloadHash,
      ...guest,
    },
    expiresAt: new Date(Date.now() + ORDER_REPLAY_TTL_MS),
  };
}

/**
 * The order this caller already created under this key, or null. Someone
 * else's key is null too, so it reveals nothing about their order.
 */
export async function findReplayedOrder(
  env: Env,
  orders: { getOrder(id: string): Promise<Order | null> },
  replay: OrderReplayContext | null,
): Promise<{ order: Order; record: OrderReplayRecord } | null> {
  if (!replay) return null;

  const record = await ephemeralStore(env).get<OrderReplayRecord>(
    replay.key,
    "json",
  );
  if (!record || record.caller !== replay.caller) return null;
  if (record.payloadHash !== replay.payloadHash) {
    throw conflict(
      "This client mutation id was already used for a different order",
      "CLIENT_MUTATION_PAYLOAD_MISMATCH",
    );
  }

  const order = await orders.getOrder(record.orderId);
  if (!order || String(order.restaurantId) !== replay.restaurantId) return null;
  return { order, record };
}
