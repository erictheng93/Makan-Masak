import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  quantitiesAfterOrder,
  submitOrderAttempt,
  type OrderPath,
} from "@/utils/order-attempt";

const SCOPE = "restaurant-1:4:";
const one = { restaurantId: "restaurant-1", items: [item(1, 1)] };
const two = { restaurantId: "restaurant-1", items: [item(1, 1), item(2, 1)] };

function item(menuItemId: number, quantity: number) {
  return { menuItemId, quantity };
}

const three = { restaurantId: "restaurant-1", items: [item(3, 1)] };
const STORED = `makanmakan_order_attempt:${SCOPE}`;
type Keyed = { clientMutationId: string };

const networkError = () => new Error("Network Error");
const apiError = (status: number, code: string) =>
  Object.assign(new Error(code), { status, code });

const send = vi.fn();

function submit(body: typeof one, path: OrderPath = "/guest-orders") {
  return submitOrderAttempt({ scope: SCOPE, path, body, send });
}

const sentKey = (call: number) => send.mock.calls[call][1].clientMutationId;

describe("submitOrderAttempt", () => {
  beforeEach(() => {
    localStorage.clear();
    send.mockReset();
  });

  // The server's side of the contract: one order per key, replayed to an
  // identical body, refused (nothing created) for any other.
  function server() {
    const orders = new Map<string, { id: string; body: string }>();
    const placed: Array<typeof one> = [];
    let status = "pending";
    const handle = (path: OrderPath, body: typeof one & Keyed) => {
      const { clientMutationId, ...rest } = body;
      const sent = JSON.stringify([path, rest]);
      const existing = orders.get(clientMutationId);
      if (!existing) {
        const id = `order-${placed.push(rest)}`;
        orders.set(clientMutationId, { id, body: sent });
        return { order: { id, status } };
      }
      if (existing.body !== sent) {
        throw apiError(409, "CLIENT_MUTATION_PAYLOAD_MISMATCH");
      }
      return { order: { id: existing.id, status }, replayed: true };
    };
    return {
      placed,
      cancelAll: () => (status = "cancelled"),
      finishAll: (as: string) => (status = as),
      /** The request arrives and the answer is lost. */
      landThenTimeOut: () =>
        send.mockImplementationOnce(async (path, body) => {
          handle(path, body);
          throw networkError();
        }),
      neverArrives: () => send.mockRejectedValueOnce(networkError()),
      answer: () => send.mockImplementation(async (p, b) => handle(p, b)),
    };
  }

  it("accepts the replay of an unchanged resubmission after a reload", async () => {
    const api = server();
    api.answer();
    api.landThenTimeOut();
    await expect(submit(one)).rejects.toThrow("Network Error");

    await expect(submit(one)).resolves.toEqual({
      order: { id: "order-1", status: "pending" },
    });

    expect(api.placed).toHaveLength(1);
    expect(localStorage.getItem(STORED)).toBeNull();
  });

  it("orders only the current cart when the first attempt never arrived", async () => {
    const api = server();
    api.answer();
    api.neverArrives();
    await expect(submit(one)).rejects.toThrow();

    await expect(submit(two)).resolves.toEqual({
      order: { id: "order-1", status: "pending" },
    });

    expect(api.placed).toEqual([two]);
    expect(sentKey(1)).toBe(sentKey(0));
  });

  it("reports the earlier order when the first attempt landed", async () => {
    const api = server();
    api.answer();
    api.landThenTimeOut();
    await expect(submit(one)).rejects.toThrow();

    await expect(submit(two)).resolves.toEqual({
      order: { id: "order-1", status: "pending" },
      earlierItems: one.items,
    });

    expect(api.placed).toEqual([one]);
  });

  it.each([0, 1])(
    "finds the order after two edits and two timeouts (landed: %s)",
    async (landed) => {
      const api = server();
      api.answer();
      for (const [index, body] of [one, two].entries()) {
        if (index === landed) api.landThenTimeOut();
        else if (index < landed) api.neverArrives();
        else
          send.mockImplementationOnce(async () => {
            throw networkError();
          });
        await expect(submit(body)).rejects.toThrow("Network Error");
      }

      await expect(submit(three)).resolves.toMatchObject({
        order: { id: "order-1" },
        earlierItems: [one, two][landed]?.items,
      });
      expect(api.placed).toEqual([[one, two][landed]]);
    },
  );

  it("keeps asking while the lookup of the earlier body goes unanswered", async () => {
    const api = server();
    api.answer();
    api.landThenTimeOut();
    await expect(submit(one)).rejects.toThrow();

    send
      .mockRejectedValueOnce(apiError(409, "CLIENT_MUTATION_PAYLOAD_MISMATCH"))
      .mockRejectedValueOnce(networkError());
    await expect(submit(two)).rejects.toThrow("Network Error");

    await expect(submit(two)).resolves.toMatchObject({
      earlierItems: one.items,
    });
    expect(api.placed).toEqual([one]);
  });

  // Signing in or out moves the cart to the other endpoint, under a caller the
  // server will not hand the first order to.
  it.each([
    ["signed in", "/guest-orders", "/orders"],
    ["signed out", "/orders", "/guest-orders"],
  ] as const)(
    "sends only the current request after the diner %s",
    async (_, before, after) => {
      send.mockRejectedValueOnce(networkError());
      await expect(submit(one, before)).rejects.toThrow();

      const taken = apiError(409, "CLIENT_MUTATION_DUPLICATE");
      send.mockRejectedValueOnce(taken);
      await expect(submit(two, after)).rejects.toBe(taken);

      expect(send).toHaveBeenCalledTimes(2);
      expect(send.mock.calls[1][0]).toBe(after);
      expect(sentKey(1)).toBe(sentKey(0));
      expect(localStorage.getItem(STORED)).toBeNull();
    },
  );

  it("uses a new key after a first attempt is refused outright", async () => {
    send
      .mockRejectedValueOnce(apiError(409, "MENU_ITEM_UNAVAILABLE"))
      .mockResolvedValueOnce({ order: { id: "b" } });
    await expect(submit(one)).rejects.toThrow();
    await submit(two);

    expect(sentKey(1)).not.toBe(sentKey(0));
  });

  it("keeps the key when a retry is refused: the first may still be in flight", async () => {
    send
      .mockRejectedValueOnce(networkError())
      .mockRejectedValueOnce(apiError(409, "MENU_ITEM_UNAVAILABLE"))
      .mockResolvedValueOnce({ order: { id: "b" } });
    await expect(submit(one)).rejects.toThrow();
    await expect(submit(two)).rejects.toThrow();
    await submit(one);

    expect(sentKey(2)).toBe(sentKey(0));
  });

  it.each([
    ["unchanged", one],
    ["changed", two],
  ])(
    "places the current cart when the replayed order was cancelled (%s cart)",
    async (_, body) => {
      const api = server();
      api.answer();
      api.landThenTimeOut();
      await expect(submit(one)).rejects.toThrow();
      api.cancelAll();

      await expect(submit(body)).resolves.toMatchObject({
        order: { id: "order-2" },
      });

      expect(api.placed).toEqual([one, body]);
    },
  );

  it.each(["delivered", "paid"])(
    "orders another round of the same dishes once the first is %s",
    async (finished) => {
      const api = server();
      api.answer();
      api.landThenTimeOut();
      await expect(submit(one)).rejects.toThrow();
      api.finishAll(finished);

      await expect(submit(one)).resolves.toMatchObject({
        order: { id: "order-2" },
      });

      expect(api.placed).toEqual([one, one]);
    },
  );

  it("still takes a served order's dishes off a changed cart", async () => {
    const api = server();
    api.answer();
    api.landThenTimeOut();
    await expect(submit(one)).rejects.toThrow();
    api.finishAll("delivered");

    await expect(submit(two)).resolves.toMatchObject({
      order: { id: "order-1" },
      earlierItems: one.items,
    });

    expect(api.placed).toEqual([one]);
  });
});

describe("quantitiesAfterOrder", () => {
  it("leaves only the dishes added since", () => {
    const line = (id: number, quantity: number, notes?: string) => ({
      id: `${id}${notes ?? ""}`,
      menuItem: { id },
      quantity,
      notes,
    });

    expect(
      quantitiesAfterOrder(
        [line(1, 3), line(2, 1), line(1, 1, "spicy")],
        [item(1, 2), item(9, 1)],
      ),
    ).toEqual([{ id: "1", quantity: 1 }]);
  });
});
