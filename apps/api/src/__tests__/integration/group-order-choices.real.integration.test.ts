/**
 * What a diner chose for a dish (size, options, add-ons) survives a group
 * order: it is priced in the shared cart, and reaches the kitchen and the bill.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createRealIntegrationTestApp,
  type RealIntegrationTestApp,
} from "./helpers/real-test-app";
import { buildSeedHelpers } from "./helpers/seed-helper";
import { GroupOrdersService } from "../../features/group-orders/services/GroupOrdersService";

let testApp: RealIntegrationTestApp;
let seed: ReturnType<typeof buildSeedHelpers>;

beforeAll(async () => {
  testApp = await createRealIntegrationTestApp();
  seed = buildSeedHelpers(testApp.testDb);
});

afterAll(async () => {
  await testApp?.dispose();
});

beforeEach(async () => {
  await testApp.testDb.truncateAll();
});

const OPTIONS = {
  sizes: [
    { id: "regular", name: "中碗", priceAdjustment: 0 },
    { id: "large", name: "大碗", priceAdjustment: 20 },
  ],
  customizations: [
    {
      id: "spice",
      name: "辣度",
      type: "single",
      required: true,
      choices: [
        { id: "none", name: "不辣", priceAdjustment: 0 },
        { id: "mild", name: "小辣", priceAdjustment: 0 },
      ],
    },
  ],
  addOns: [{ id: "egg", name: "加蛋", price: 15 }],
};

const MILD = {
  id: "spice",
  optionName: "辣度",
  choiceId: "mild",
  choiceName: "小辣",
};
// The amounts a client sends are never the ones that are charged.
const LARGE_MILD_EGG = {
  size: { id: "large", name: "大碗", priceAdjustment: 0 },
  options: [MILD],
  addOns: [
    { id: "egg", name: "加蛋", unitPrice: 0, quantity: 1, totalPrice: 0 },
  ],
};

async function openGroup() {
  const restaurant = await seed.restaurant();
  const noodles = await seed.menuItem(restaurant.id, {
    name: "牛肉麵",
    priceCents: 10000,
    options: OPTIONS,
  });
  const service = new GroupOrdersService(testApp.env.DB, testApp.env.CACHE_KV);
  const created = await service.createGroupOrder(
    { restaurantId: String(restaurant.id), hostName: "Alex" } as never,
    null,
  );
  if (!created.data) throw new Error(created.error);
  const { groupOrderId, host } = created.data;
  const add = (customizations?: typeof LARGE_MILD_EGG | object) =>
    service.addCartItem(groupOrderId, {
      memberId: host.id,
      menuItemId: noodles.id,
      quantity: 2,
      customizations,
    });
  return {
    service,
    groupOrderId,
    memberId: host.id,
    restaurantId: restaurant.id,
    noodles,
    add,
  };
}

const orderedItem = () =>
  testApp.env.DB.prepare(
    "SELECT quantity, unit_price_cents, total_price_cents, customizations FROM order_items",
  ).first<{
    quantity: number;
    unit_price_cents: number;
    total_price_cents: number;
    customizations: string;
  }>();

describe("choices in a group order", () => {
  it("prices them in the cart and sends them to the kitchen", async () => {
    const { service, groupOrderId, add } = await openGroup();

    expect(await add(LARGE_MILD_EGG)).toMatchObject({
      success: true,
      data: { unitPrice: 135, totalPrice: 270 },
    });
    expect(await service.finalizeGroupOrder(groupOrderId)).toMatchObject({
      success: true,
      data: { status: "completed" },
    });

    const item = await orderedItem();
    expect(item).toMatchObject({
      quantity: 2,
      unit_price_cents: 13500,
      total_price_cents: 27000,
    });
    expect(JSON.parse(item!.customizations)).toMatchObject({
      size: { name: "大碗" },
      options: [{ choiceName: "小辣" }],
      addOns: [{ name: "加蛋", quantity: 1 }],
    });
  }, 60_000);

  it("prices the line again when its choices change", async () => {
    const { service, groupOrderId, add } = await openGroup();
    const added = await add(LARGE_MILD_EGG);

    expect(
      await service.updateCartItem(groupOrderId, added.data!.id, {
        customizations: { options: [MILD] },
      }),
    ).toMatchObject({
      success: true,
      data: { quantity: 2, unitPrice: 100, totalPrice: 200 },
    });
  }, 60_000);

  it("keeps the line's total right when its amount and choices change at once", async () => {
    const { service, groupOrderId, add } = await openGroup();
    const { id } = (await add({ options: [MILD] })).data!;

    await Promise.all([
      service.updateCartItem(groupOrderId, id, { quantity: 3 }),
      service.updateCartItem(groupOrderId, id, {
        customizations: LARGE_MILD_EGG as never,
      }),
    ]);

    expect(
      await testApp.env.DB.prepare(
        "SELECT quantity, unit_price_cents, total_price_cents FROM group_cart_items",
      ).first(),
    ).toEqual({
      quantity: 3,
      unit_price_cents: 13500,
      total_price_cents: 40500,
    });
  }, 60_000);

  it("accepts dishes one member adds at the same time", async () => {
    const { add } = await openGroup();

    const added = await Promise.all([
      add({ options: [MILD] }),
      add({ options: [MILD] }),
      add({ options: [MILD] }),
    ]);

    // Every line was in the cart; reporting a failure made the diner add it twice.
    expect(added.map(({ success }) => success)).toEqual([true, true, true]);
    expect(
      await testApp.env.DB.prepare(
        "SELECT COUNT(*) AS bills, SUM(subtotal_cents) AS subtotal FROM split_bills",
      ).first(),
    ).toEqual({ bills: 1, subtotal: 60000 });
  }, 60_000);

  it("splits the bill while another request writes the same member's share", async () => {
    const { service, groupOrderId, add } = await openGroup();
    await add({ options: [MILD] });
    await testApp.env.DB.prepare("DELETE FROM split_bills").run();

    const split = () => service.splitBill(groupOrderId, { splitType: "equal" });
    const results = await Promise.all([split(), split()]);

    expect(results.map(({ success }) => success)).toEqual([true, true]);
    expect(
      await testApp.env.DB.prepare(
        "SELECT COUNT(*) AS bills, SUM(subtotal_cents) AS subtotal FROM split_bills",
      ).first(),
    ).toEqual({ bills: 1, subtotal: 20000 });
  }, 60_000);

  it("keeps a share marked as paid when the bill is split again", async () => {
    const { service, groupOrderId, add } = await openGroup();
    await add({ options: [MILD] });
    await testApp.env.DB.prepare(
      "UPDATE split_bills SET payment_status = 'paid', settled_by = 'staff'",
    ).run();

    expect(
      await service.splitBill(groupOrderId, { splitType: "by_item" }),
    ).toMatchObject({ success: true });
    expect(
      await testApp.env.DB.prepare(
        "SELECT payment_status, settled_by, subtotal_cents FROM split_bills",
      ).first(),
    ).toEqual({
      payment_status: "paid",
      settled_by: "staff",
      subtotal_cents: 20000,
    });
  }, 60_000);

  it("keeps a share staff confirmed when the order is sent, but not when it grows", async () => {
    const { service, groupOrderId, memberId, add } = await openGroup();
    await add({ options: [MILD] });
    const share = () =>
      testApp.env.DB.prepare(
        "SELECT payment_status, settled_by, total_amount_cents FROM split_bills",
      ).first();
    const settle = async () => {
      await service.splitBill(groupOrderId, { splitType: "by_item" });
      expect(
        await service.processPayment(
          groupOrderId,
          memberId,
          { paymentMethod: "cash" } as never,
          "staff",
        ),
      ).toMatchObject({ success: true });
    };

    await settle();
    await add({ options: [MILD] });
    expect(await share()).toEqual({
      payment_status: "pending",
      settled_by: null,
      total_amount_cents: 40000,
    });

    await settle();
    expect(await service.finalizeGroupOrder(groupOrderId)).toMatchObject({
      success: true,
    });
    expect(await share()).toEqual({
      payment_status: "paid",
      settled_by: "staff",
      total_amount_cents: 40000,
    });
  }, 60_000);

  it("sends a full cart of 100 different dishes", async () => {
    const { service, groupOrderId, memberId, restaurantId } = await openGroup();
    for (let line = 0; line < 100; line++) {
      const dish = await seed.menuItem(restaurantId, { priceCents: 10000 });
      const added = await service.addCartItem(groupOrderId, {
        memberId,
        menuItemId: dish.id,
        quantity: 1,
      });
      expect(added.success).toBe(true);
    }

    expect(await service.finalizeGroupOrder(groupOrderId)).toMatchObject({
      success: true,
    });
    expect(
      await testApp.env.DB.prepare(
        "SELECT COUNT(*) AS lines, SUM(total_price_cents) AS total FROM order_items",
      ).first(),
    ).toEqual({ lines: 100, total: 1_000_000 });
  }, 60_000);

  it("refuses a dish whose required choice is missing, or an unknown choice", async () => {
    const { add } = await openGroup();
    const refused = { status: 400, code: "INVALID_CUSTOMIZATION" };

    await expect(add()).rejects.toMatchObject(refused);
    await expect(
      add({ ...LARGE_MILD_EGG, size: { id: "huge", name: "超大碗" } }),
    ).rejects.toMatchObject(refused);
  }, 60_000);

  // Otherwise the order is placed and the bill then fails to add up to it.
  it("bills the menu's price at the moment the order is sent", async () => {
    const { service, groupOrderId, noodles, add } = await openGroup();
    await add(LARGE_MILD_EGG);
    await testApp.env.DB.prepare(
      "UPDATE menu_items SET price_cents = 11000 WHERE id = ?",
    )
      .bind(noodles.id)
      .run();

    expect(await service.finalizeGroupOrder(groupOrderId)).toMatchObject({
      success: true,
    });

    expect(await orderedItem()).toMatchObject({ total_price_cents: 29000 });
    expect(
      await testApp.env.DB.prepare(
        "SELECT subtotal_cents FROM split_bills",
      ).first(),
    ).toEqual({ subtotal_cents: 29000 });
  }, 60_000);
});

describe("service charge on a group's takeaway", () => {
  it.each([
    [undefined, 0],
    [true, 2000],
  ])(
    "switch %s",
    async (serviceChargeOnTakeaway, expected) => {
      const restaurant = await seed.restaurant();
      await testApp.env.DB.prepare(
        "UPDATE restaurants SET settings = ? WHERE id = ?",
      )
        .bind(
          JSON.stringify({
            currency: "TWD",
            taxRate: 0,
            serviceChargeRate: 0.1,
            serviceChargeOnTakeaway,
          }),
          restaurant.id,
        )
        .run();
      const rice = await seed.menuItem(restaurant.id, { priceCents: 10000 });
      const service = new GroupOrdersService(
        testApp.env.DB,
        testApp.env.CACHE_KV,
      );
      const { data } = await service.createGroupOrder(
        {
          restaurantId: String(restaurant.id),
          hostName: "Alex",
          fulfillmentType: "pickup",
          pickupAt: new Date(Date.now() + 3_600_000).toISOString(),
        } as never,
        null,
      );
      await service.addCartItem(data!.groupOrderId, {
        memberId: data!.host.id,
        menuItemId: rice.id,
        quantity: 2,
      });
      expect(
        (await service.getGroupOrder(data!.groupOrderId))!.groupOrder,
      ).toMatchObject({ fulfillmentType: "pickup" });
      const share = () =>
        testApp.env.DB.prepare(
          "SELECT service_charge_cents FROM split_bills",
        ).first("service_charge_cents");

      expect(await share()).toBe(expected);
      expect(
        await service.finalizeGroupOrder(data!.groupOrderId),
      ).toMatchObject({ success: true });
      expect(await share()).toBe(expected);
    },
    60_000,
  );
});
