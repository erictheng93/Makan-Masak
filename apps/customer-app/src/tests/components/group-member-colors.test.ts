import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import GroupCartPanel from "@/components/group/GroupCartPanel.vue";
import type {
  GroupCartItem,
  GroupMember,
  GroupSplitBill,
} from "@/composables/useGroupOrder";

vi.mock("vue-i18n", () => ({
  useI18n: () => ({ t: (key: string) => key }),
}));

vi.mock("@/composables/useCurrency", () => ({
  useCurrency: () => ({
    formatAmount: (value: number) => `$${value}`,
    formatPrice: (value: number) => `$${value}`,
  }),
}));

function buildMember(
  id: string,
  joinedAt: number,
  overrides: Partial<GroupMember> = {},
): GroupMember {
  return {
    id,
    name: id.toUpperCase(),
    isHost: false,
    isOnline: true,
    joinedAt,
    lastActivity: joinedAt,
    ...overrides,
  };
}

function buildItem(addedBy: string): GroupCartItem {
  return {
    id: `item-${addedBy}`,
    menuItemId: "1",
    menuItemName: "滷肉飯",
    menuItemPrice: 100,
    quantity: 1,
    addedBy,
    addedByName: addedBy,
    addedAt: 0,
  } as GroupCartItem;
}

function mountPanel(members: GroupMember[], splitBills: GroupSplitBill[] = []) {
  return mount(GroupCartPanel, {
    props: {
      cartItems: members.map((m) => buildItem(m.id)),
      members,
      currentUserId: "nobody",
      splitBillConfig: { mode: "by_item" },
      totalAmount: 0,
      mySubtotal: 0,
      myServiceCharge: 0,
      myTax: 0,
      myShare: 0,
      feeMode: "proportional",
      isHost: false,
      orderStatus: "active",
      splitBills,
      mySplitBill: undefined,
    } as never,
  });
}

const colorOf = (wrapper: ReturnType<typeof mountPanel>, memberId: string) =>
  wrapper
    .get(`[data-testid="member-tag-${memberId}"]`)
    .attributes("data-member-color");

describe("member colours in the shared cart", () => {
  it("gives the host blue and labels them, whatever order the list is in", () => {
    // The server lists the host last (ORDER BY role DESC).
    const wrapper = mountPanel([
      buildMember("g1", 2),
      buildMember("host", 1, { isHost: true }),
    ]);

    expect(colorOf(wrapper, "host")).toBe("blue");
    expect(wrapper.get('[data-testid="member-tag-host"]').text()).toContain(
      "group.hostBadge",
    );
    expect(colorOf(wrapper, "g1")).toBe("green");
  });

  it("never gives two of the first five people the same colour", () => {
    const wrapper = mountPanel([
      buildMember("host", 0, { isHost: true }),
      // Deliberately out of join order: colours follow joining, not the list.
      buildMember("g3", 30),
      buildMember("g1", 10),
      buildMember("g4", 40),
      buildMember("g2", 20),
    ]);

    const colors = ["host", "g1", "g2", "g3", "g4"].map((id) =>
      colorOf(wrapper, id),
    );
    expect(colors).toEqual(["blue", "green", "orange", "teal", "red"]);
    expect(new Set(colors).size).toBe(5);
  });

  it("repeats colours from the sixth person, keeping the name to tell them apart", () => {
    const members = [
      buildMember("host", 0, { isHost: true }),
      ...[1, 2, 3, 4, 5].map((n) => buildMember(`g${n}`, n)),
    ];
    const wrapper = mountPanel(members);

    expect(colorOf(wrapper, "g5")).toBe("blue");
    expect(wrapper.get('[data-testid="member-tag-g5"]').text()).toContain("G5");
  });

  it("uses the same colour for a member's share once the bill is split", () => {
    const members = [
      buildMember("host", 0, { isHost: true }),
      buildMember("g1", 1),
    ];
    const wrapper = mountPanel(members, [
      {
        id: "bill-g1",
        memberId: "g1",
        subtotal: 100,
        serviceCharge: 0,
        taxAmount: 0,
        totalAmount: 100,
        isSettled: false,
        settledBy: null,
      } as GroupSplitBill,
    ]);

    expect(
      wrapper
        .get('[data-testid="bill-tag-g1"]')
        .attributes("data-member-color"),
    ).toBe(colorOf(wrapper, "g1"));
  });
});
