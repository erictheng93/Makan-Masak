import {
  describe,
  expect,
  it,
  vi,
  beforeEach,
  beforeAll,
  afterEach,
} from "vitest";
import { mount, RouterLinkStub, flushPromises } from "@vue/test-utils";

const push = vi.hoisted(() => vi.fn());
const groupApi = vi.hoisted(() => ({
  get: vi.fn(),
}));

const groupOrderMock = vi.hoisted(() => ({
  groupOrder: { value: null as Record<string, unknown> | null },
  isLoading: { value: false },
  error: { value: null as string | null },
  isConnected: { value: false },
  recoveryCode: { value: null as string | null },
  isHost: { value: true },
  myItems: { value: [] as unknown[] },
  totalAmount: { value: 0 },
  myShare: { value: 0 },
  onlineMembers: { value: [] as unknown[] },
  loadGroupOrder: vi.fn(),
  joinGroupOrder: vi.fn(),
  connectToGroupOrder: vi.fn(),
  disconnectRealtime: vi.fn(),
  updateCartItem: vi.fn(),
  removeFromCart: vi.fn(),
  submitOrder: vi.fn(),
  getOrderTrackingToken: vi.fn(),
  setSplitBillMode: vi.fn(),
  setAutoSubmitOnExpiry: vi.fn(),
  autoSubmitOnExpiry: { value: false },
  setFeeMode: vi.fn(),
  setChargeRates: vi.fn(),
  currency: { value: "TWD" },
  mySubtotal: { value: 10 },
  myServiceCharge: { value: 1 },
  myTax: { value: 0.5 },
  splitBills: { value: [] as unknown[] },
  mySplitBill: { value: undefined as unknown },
  isSettling: { value: false },
  settledCount: { value: 0 },
  settleMyShare: vi.fn(),
  sessionExpired: { value: false },
  currentMemberId: { value: "m-1" },
  // Mirrors the composable. A hand-written mock that omits a member the view
  // calls fails as "not a function" at render, which reads like a view bug
  // rather than a stale mock.
  getShareLink: vi.fn(() => "https://example.test/group/SHARE123"),
  renameMe: vi.fn(),
  removeMember: vi.fn(),
  removedFromGroup: { value: false },
}));

vi.mock("vue-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("vue-router")>();

  return {
    ...actual,
    useRouter: () => ({ push }),
    useRoute: () => ({ params: {} }),
  };
});

vi.mock("@/services/api", () => ({ apiClient: groupApi }));

const confirmDialog = vi.hoisted(() => vi.fn());
vi.mock("@makanmasak/shared/composables/useConfirmModal", () => ({
  useConfirmModal: () => ({ confirm: confirmDialog }),
}));

vi.mock("@/composables/useGroupOrder", () => ({
  useGroupOrder: () => groupOrderMock,
}));

vi.mock("@/composables/useI18n", () => ({
  useI18n: () => ({
    t: (key: string) => key,
    tWithParams: (key: string, params: Record<string, unknown>) =>
      `${key}:${JSON.stringify(params)}`,
    currentLanguage: { value: "zh-TW" },
  }),
}));

vi.mock("@/composables/useCurrency", () => ({
  useCurrency: () => ({
    formatAmount: (value: number) => `$${value}`,
    formatPrice: (value: number) => `$${value}`,
  }),
}));

vi.mock("vue-i18n", async (importOriginal) => {
  const actual = await importOriginal<typeof import("vue-i18n")>();

  return {
    ...actual,
    useI18n: () => ({ t: (key: string) => key }),
  };
});

import GroupOrderJoinView from "@/views/GroupOrderJoinView.vue";
import {
  readActiveGroupOrder,
  readMemberCredentials,
  saveHostCredentials,
  saveMemberCredentials,
} from "@/utils/groupOrderSession";
import GroupOrderView from "@/views/GroupOrderView.vue";
import GroupCartPanel from "@/components/group/GroupCartPanel.vue";
import menuApi from "@/services/menuApi";

const mountOptions = {
  global: { stubs: { RouterLink: RouterLinkStub } },
};

function previewPayload(overrides: Record<string, unknown> = {}) {
  return {
    groupOrderId: "go-1",
    restaurantId: "rest-1",
    hostName: "Alex",
    memberCount: 2,
    fulfillmentType: "dine_in",
    expiresAt: new Date("2026-06-07T00:45:00.000Z").toISOString(),
    status: "active",
    ...overrides,
  };
}

function loadedGroupOrder(status = "active") {
  return {
    id: "go-1",
    restaurantId: "rest-1",
    shareCode: "ABC12345",
    hostId: "m-1",
    hostName: "Alex",
    status,
    members: [{ id: "m-1", name: "Alex", isHost: true, isOnline: true }],
    cartItems: [],
    splitBillConfig: { mode: "by_item" },
    feeMode: "proportional",
    createdAt: 0,
    updatedAt: 0,
  };
}

describe("GroupOrderJoinView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    groupOrderMock.groupOrder.value = null;
    groupOrderMock.error.value = null;
  });

  function mountJoin(shareCode = "ABC12345") {
    return mount(GroupOrderJoinView, {
      ...mountOptions,
      props: { shareCode },
    });
  }

  it("joins straight away under a numbered name when the link is opened", async () => {
    groupApi.get.mockResolvedValueOnce(previewPayload());
    groupOrderMock.joinGroupOrder.mockResolvedValueOnce({
      groupOrderId: "go-1",
      restaurantId: "rest-1",
    });

    mountJoin();
    await flushPromises();

    expect(groupApi.get).toHaveBeenCalledWith("/orders/group/join/ABC12345");
    // Two people are already in, so this phone becomes member 3.
    expect(groupOrderMock.joinGroupOrder).toHaveBeenCalledOnce();
    expect(groupOrderMock.joinGroupOrder).toHaveBeenCalledWith(
      "ABC12345",
      'groupJoin.defaultMemberName:{"n":3}',
    );
    expect(push).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "GroupOrder",
        params: { groupOrderId: "go-1" },
      }),
    );
  });

  it("names the restaurant so an invitee knows where the order goes", async () => {
    groupApi.get.mockResolvedValueOnce(
      previewPayload({ restaurantName: "阿明麵館" }),
    );
    groupOrderMock.joinGroupOrder.mockReturnValueOnce(new Promise(() => {}));

    const wrapper = mountJoin();
    await flushPromises();

    expect(wrapper.find('[data-testid="join-restaurant-name"]').text()).toBe(
      "阿明麵館",
    );
    expect(wrapper.find('[data-testid="join-entering"]').exists()).toBe(true);
  });

  it("sends a member who joined a table group straight to that table's menu", async () => {
    groupApi.get.mockResolvedValueOnce(previewPayload());
    groupOrderMock.joinGroupOrder.mockResolvedValueOnce({
      groupOrderId: "go-1",
      restaurantId: "rest-1",
      tableId: "7",
    });

    mountJoin();
    await flushPromises();

    expect(push).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "RestaurantMenu",
        params: { restaurantId: "rest-1", tableId: 7 },
      }),
    );
  });

  it("tries the next number when two people scan at the same moment", async () => {
    groupApi.get.mockResolvedValueOnce(previewPayload());
    groupOrderMock.joinGroupOrder
      .mockImplementationOnce(async () => {
        groupOrderMock.error.value = "groupJoin.nameTaken";
        return null;
      })
      .mockResolvedValueOnce({ groupOrderId: "go-1", restaurantId: "rest-1" });

    mountJoin();
    await flushPromises();

    expect(groupOrderMock.joinGroupOrder).toHaveBeenCalledTimes(2);
    expect(groupOrderMock.joinGroupOrder).toHaveBeenLastCalledWith(
      "ABC12345",
      'groupJoin.defaultMemberName:{"n":4}',
    );
    expect(push).toHaveBeenCalledOnce();
  });

  it("takes a phone that already joined back in without joining twice", async () => {
    saveMemberCredentials({
      groupOrderId: "go-1",
      memberId: "m-2",
      memberToken: "token-2",
    });
    groupApi.get
      .mockResolvedValueOnce(previewPayload({ tableId: "7" }))
      .mockResolvedValueOnce({ members: [{ id: "m-1" }, { id: "m-2" }] });

    mountJoin();
    await flushPromises();

    expect(groupApi.get).toHaveBeenLastCalledWith("/orders/group/go-1");
    expect(groupOrderMock.joinGroupOrder).not.toHaveBeenCalled();
    expect(readActiveGroupOrder("rest-1", "7")?.groupOrderId).toBe("go-1");
    expect(push).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "RestaurantMenu",
        params: { restaurantId: "rest-1", tableId: 7 },
      }),
    );
  });

  it("joins afresh when this phone was removed from the group", async () => {
    saveMemberCredentials({
      groupOrderId: "go-1",
      memberId: "m-2",
      memberToken: "dead-token",
    });
    groupApi.get
      .mockResolvedValueOnce(previewPayload())
      .mockResolvedValueOnce({ members: [{ id: "m-1" }] });
    groupOrderMock.joinGroupOrder.mockResolvedValueOnce({
      groupOrderId: "go-1",
      restaurantId: "rest-1",
    });

    mountJoin();
    await flushPromises();

    expect(groupOrderMock.joinGroupOrder).toHaveBeenCalledOnce();
    expect(readMemberCredentials("go-1")).toBeNull();
  });

  it("takes the host back in when they scan their own invite", async () => {
    saveHostCredentials({
      groupOrderId: "go-1",
      memberToken: "host-token",
      recoveryCode: "rc",
    });
    groupApi.get.mockResolvedValueOnce(previewPayload());

    mountJoin();
    await flushPromises();

    expect(groupOrderMock.joinGroupOrder).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "GroupOrder",
        params: { groupOrderId: "go-1" },
      }),
    );
  });

  it("falls back to the name form when joining automatically fails", async () => {
    groupApi.get.mockResolvedValueOnce(previewPayload());
    groupOrderMock.joinGroupOrder
      .mockImplementationOnce(async () => {
        groupOrderMock.error.value = "groupJoin.joinFailed";
        return null;
      })
      .mockResolvedValueOnce({ groupOrderId: "go-1", restaurantId: "rest-1" });

    const wrapper = mountJoin();
    await flushPromises();

    expect(groupOrderMock.joinGroupOrder).toHaveBeenCalledOnce();
    expect(wrapper.text()).toContain("groupJoin.joinFailed");
    expect(push).not.toHaveBeenCalled();

    await wrapper.find('[data-testid="join-name-input"]').setValue("Sam");
    await wrapper.find('[data-testid="join-submit-button"]').trigger("click");
    await flushPromises();

    expect(groupOrderMock.joinGroupOrder).toHaveBeenLastCalledWith(
      "ABC12345",
      "Sam",
    );
    expect(push).toHaveBeenCalledOnce();
  });

  it("renders a not-found state for an unknown or expired share code", async () => {
    // What apiClient throws: an ApiException carrying the status. The bare
    // Error("404") this used to pass modelled the old string match, not the
    // client.
    groupApi.get.mockRejectedValueOnce(
      Object.assign(new Error("Not Found"), { status: 404, code: "NOT_FOUND" }),
    );

    const wrapper = mount(GroupOrderJoinView, {
      ...mountOptions,
      props: { shareCode: "NOPE0000" },
    });
    await flushPromises();

    expect(wrapper.find('[data-testid="join-not-found"]').exists()).toBe(true);
    expect(groupOrderMock.joinGroupOrder).not.toHaveBeenCalled();
  });

  it("does not collapse transient preview failures into not found", async () => {
    groupApi.get.mockRejectedValueOnce(
      Object.assign(new Error("Server unavailable"), { status: 500 }),
    );

    const wrapper = mount(GroupOrderJoinView, {
      ...mountOptions,
      props: { shareCode: "ABC12345" },
    });
    await flushPromises();

    expect(wrapper.find('[data-testid="join-not-found"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="join-preview-error"]').exists()).toBe(
      true,
    );
    expect(wrapper.find('[data-testid="load-error-retry"]').exists()).toBe(
      true,
    );
  });
});

describe("GroupOrderView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    groupOrderMock.groupOrder.value = loadedGroupOrder();
  });

  it("loads the group order and opens realtime on mount", async () => {
    mount(GroupOrderView, {
      ...mountOptions,
      props: { groupOrderId: "go-1" },
    });
    await flushPromises();

    expect(groupOrderMock.loadGroupOrder).toHaveBeenCalledWith("go-1");
    expect(groupOrderMock.connectToGroupOrder).toHaveBeenCalledWith("go-1");
  });

  it.each([
    ["pickup", 0],
    ["dine_in", 0.1],
  ])(
    "previews a %s order with the service charge the shop takes for it",
    async (fulfillmentType, serviceChargeRate) => {
      groupOrderMock.groupOrder.value = {
        ...loadedGroupOrder(),
        fulfillmentType,
      };
      vi.spyOn(menuApi, "getRestaurant").mockResolvedValueOnce({
        settings: { serviceChargeRate: 0.1 },
      } as never);
      mount(GroupOrderView, {
        ...mountOptions,
        props: { groupOrderId: "go-1" },
      });
      await flushPromises();

      expect(groupOrderMock.setChargeRates).toHaveBeenCalledWith(
        expect.objectContaining({ serviceChargeRate }),
      );
    },
  );

  it("closes realtime on unmount", async () => {
    const wrapper = mount(GroupOrderView, {
      ...mountOptions,
      props: { groupOrderId: "go-1" },
    });
    await flushPromises();

    wrapper.unmount();

    // A socket left open after the view is gone keeps receiving another
    // table's traffic and holds a Durable Object session for nobody.
    expect(groupOrderMock.disconnectRealtime).toHaveBeenCalled();
  });

  /**
   * The whole point of a group order is that other people can join it, and the
   * share link was the one piece with no UI: `getShareLink()` existed, was
   * exported and was unit-tested, but no view ever called it, so a host could
   * build a shared cart nobody could be invited into. These two assertions are
   * what that gap looked like — the panel is absent, and the composable is
   * never asked for a link.
   */
  describe("removing members", () => {
    function groupWithSam() {
      groupOrderMock.groupOrder.value = {
        ...loadedGroupOrder(),
        members: [
          { id: "m-1", name: "Alex", isHost: true, isOnline: true },
          { id: "m-2", name: "Sam", isHost: false, isOnline: true },
        ],
        cartItems: [
          {
            id: "c-1",
            menuItemId: "1",
            menuItemName: "滷肉飯",
            menuItemPrice: 100,
            quantity: 1,
            addedBy: "m-2",
            addedByName: "Sam",
            addedAt: 0,
          },
        ],
      };
    }

    beforeEach(() => {
      confirmDialog.mockReset().mockResolvedValue(true);
    });

    afterEach(() => {
      groupOrderMock.isHost.value = true;
      groupOrderMock.removedFromGroup.value = false;
    });

    it("lets the host remove a member after saying their dishes go too", async () => {
      groupWithSam();
      groupOrderMock.removeMember.mockResolvedValueOnce(undefined);
      const wrapper = mount(GroupOrderView, {
        ...mountOptions,
        props: { groupOrderId: "go-1" },
      });
      await flushPromises();

      // The host has no remove button of their own.
      expect(wrapper.find('[data-testid="remove-member-m-1"]').exists()).toBe(
        false,
      );
      confirmDialog.mockResolvedValueOnce(false);
      await wrapper.find('[data-testid="remove-member-m-2"]').trigger("click");
      await flushPromises();
      expect(confirmDialog).toHaveBeenCalledWith(
        expect.objectContaining({
          message: expect.stringContaining("group.removeMemberWithItems"),
        }),
      );
      expect(groupOrderMock.removeMember).not.toHaveBeenCalled();

      await wrapper.find('[data-testid="remove-member-m-2"]').trigger("click");
      await flushPromises();
      expect(groupOrderMock.removeMember).toHaveBeenCalledWith("m-2");
    });

    it("shows the error when removing fails", async () => {
      groupWithSam();
      groupOrderMock.removeMember.mockRejectedValueOnce(new Error("nope"));
      const wrapper = mount(GroupOrderView, {
        ...mountOptions,
        props: { groupOrderId: "go-1" },
      });
      await flushPromises();

      await wrapper.find('[data-testid="remove-member-m-2"]').trigger("click");
      await flushPromises();
      expect(wrapper.find('[data-testid="remove-member-error"]').text()).toBe(
        "group.removeMemberFailed",
      );
    });

    it("hides the member controls from anyone but the host", async () => {
      groupWithSam();
      groupOrderMock.isHost.value = false;
      const wrapper = mount(GroupOrderView, {
        ...mountOptions,
        props: { groupOrderId: "go-1" },
      });
      await flushPromises();

      expect(wrapper.find('[data-testid="group-member-list"]').exists()).toBe(
        false,
      );
    });

    it("tells a removed diner so, without the cart or the invite", async () => {
      groupOrderMock.removedFromGroup.value = true;
      groupOrderMock.isHost.value = false;
      const wrapper = mount(GroupOrderView, {
        ...mountOptions,
        props: { groupOrderId: "go-1" },
      });
      await flushPromises();

      expect(wrapper.find('[data-testid="group-removed"]').exists()).toBe(true);
      expect(wrapper.find('[data-testid="group-order-invite"]').exists()).toBe(
        false,
      );
      expect(wrapper.find('[data-testid="group-my-name"]').exists()).toBe(
        false,
      );
    });
  });

  it("shows my name in the group and lets me change it", async () => {
    groupOrderMock.renameMe.mockResolvedValueOnce(undefined);
    const wrapper = mount(GroupOrderView, {
      ...mountOptions,
      props: { groupOrderId: "go-1" },
    });
    await flushPromises();

    expect(wrapper.find('[data-testid="group-my-name-value"]').text()).toBe(
      "Alex",
    );
    await wrapper.find('[data-testid="group-rename-button"]').trigger("click");
    await wrapper.find('[data-testid="group-rename-input"]').setValue(" Sam ");
    await wrapper.find("form").trigger("submit");
    await flushPromises();

    expect(groupOrderMock.renameMe).toHaveBeenCalledWith("Sam");
    expect(wrapper.find('[data-testid="group-rename-input"]').exists()).toBe(
      false,
    );
  });

  it("says so when the new name is already taken", async () => {
    groupOrderMock.renameMe.mockRejectedValueOnce(
      Object.assign(new Error("taken"), { code: "GROUP_MEMBER_NAME_TAKEN" }),
    );
    const wrapper = mount(GroupOrderView, {
      ...mountOptions,
      props: { groupOrderId: "go-1" },
    });
    await flushPromises();

    await wrapper.find('[data-testid="group-rename-button"]').trigger("click");
    await wrapper.find('[data-testid="group-rename-input"]').setValue("Kim");
    await wrapper.find("form").trigger("submit");
    await flushPromises();

    expect(wrapper.find('[data-testid="group-rename-error"]').text()).toBe(
      "groupJoin.nameTaken",
    );
  });

  it("shows the invite link so other diners can join", async () => {
    const wrapper = mount(GroupOrderView, {
      ...mountOptions,
      props: { groupOrderId: "go-1" },
    });
    await flushPromises();

    expect(wrapper.find('[data-testid="group-order-invite"]').exists()).toBe(
      true,
    );
    expect(
      wrapper
        .get('[data-testid="group-order-invite"]')
        .element.closest("details:not([open])"),
    ).toBeNull();
    expect(groupOrderMock.getShareLink).toHaveBeenCalled();
    expect(wrapper.find('[data-testid="invite-link-value"]').text()).toBe(
      "https://example.test/group/SHARE123",
    );
    expect(wrapper.find('[data-testid="invite-qr"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="invite-share-code"]').text()).toBe(
      "ABC12345",
    );
  });

  it("hides the invite panel until the group order carries a share code", async () => {
    groupOrderMock.groupOrder.value = null;

    const wrapper = mount(GroupOrderView, {
      ...mountOptions,
      props: { groupOrderId: "go-1" },
    });
    await flushPromises();

    expect(wrapper.find('[data-testid="group-order-invite"]').exists()).toBe(
      false,
    );
  });

  /**
   * Auto-submit decides whether an unattended table still gets billed, so the
   * control belongs to the host alone. A member seeing it would either be
   * confused by a switch that 403s, or — worse if the guard ever slipped —
   * able to commit the table to an order nobody confirmed.
   */
  it("shows the auto-submit toggle to the host", async () => {
    groupOrderMock.isHost.value = true;

    const wrapper = mount(GroupOrderView, {
      ...mountOptions,
      props: { groupOrderId: "go-1" },
    });
    await flushPromises();

    expect(wrapper.find('[data-testid="auto-submit-toggle"]').exists()).toBe(
      true,
    );
  });

  it("hides the auto-submit toggle from a member who is not the host", async () => {
    groupOrderMock.isHost.value = false;

    const wrapper = mount(GroupOrderView, {
      ...mountOptions,
      props: { groupOrderId: "go-1" },
    });
    await flushPromises();

    expect(wrapper.find('[data-testid="auto-submit-toggle"]').exists()).toBe(
      false,
    );

    groupOrderMock.isHost.value = true;
  });

  it("asks the composable to flip the setting when the host toggles it", async () => {
    groupOrderMock.isHost.value = true;
    groupOrderMock.autoSubmitOnExpiry.value = false;

    const wrapper = mount(GroupOrderView, {
      ...mountOptions,
      props: { groupOrderId: "go-1" },
    });
    await flushPromises();

    await wrapper.find('[data-testid="auto-submit-toggle"]').trigger("click");
    await flushPromises();

    expect(groupOrderMock.setAutoSubmitOnExpiry).toHaveBeenCalledWith(true);
  });

  it("renders the cart panel while the group is still active", async () => {
    const wrapper = mount(GroupOrderView, {
      ...mountOptions,
      props: { groupOrderId: "go-1" },
    });
    await flushPromises();

    expect(wrapper.findComponent(GroupCartPanel).exists()).toBe(true);
    expect(wrapper.find('[data-testid="group-order-locked"]').exists()).toBe(
      false,
    );
  });

  /**
   * Only the methods finalize can carry out on its own are offered. `custom`
   * and `single_payer` need per-member amounts that a group order has nowhere
   * to store, so offering them would let the host pick a preference that makes
   * the order fail to finalize much later.
   */
  it("offers only the split methods finalize can honour", async () => {
    groupOrderMock.isHost.value = true;

    const wrapper = mount(GroupOrderView, {
      ...mountOptions,
      props: { groupOrderId: "go-1" },
    });
    await flushPromises();

    const panel = wrapper.findComponent(GroupCartPanel);
    const labels = panel
      .findAll('[data-testid^="split-mode-"]')
      .map((button) => button.attributes("data-testid"));

    expect(labels).toEqual([
      "split-mode-equal",
      "split-mode-by_item",
      "split-mode-proportional",
    ]);
  });

  it("asks the composable to change the split mode when the host picks one", async () => {
    groupOrderMock.isHost.value = true;

    const wrapper = mount(GroupOrderView, {
      ...mountOptions,
      props: { groupOrderId: "go-1" },
    });
    await flushPromises();

    await wrapper.find('[data-testid="split-mode-equal"]').trigger("click");
    await flushPromises();

    expect(groupOrderMock.setSplitBillMode).toHaveBeenCalledWith("equal");
  });

  /**
   * A diner deciding whether to add another dish needs the number they will
   * actually be asked for, and the service charge is the part they are most
   * likely to feel cheated by if it only appears at the end. Showing the lines
   * separately is what makes the total arguable rather than surprising.
   */
  it("breaks my share down instead of showing one number", async () => {
    const wrapper = mount(GroupOrderView, {
      ...mountOptions,
      props: { groupOrderId: "go-1" },
    });
    await flushPromises();

    const panel = wrapper.findComponent(GroupCartPanel);
    expect(panel.find('[data-testid="my-subtotal"]').exists()).toBe(true);
    expect(panel.find('[data-testid="my-service-charge"]').exists()).toBe(true);
    expect(panel.find('[data-testid="my-tax"]').exists()).toBe(true);
    expect(panel.find('[data-testid="my-share"]').exists()).toBe(true);
  });

  it("hides the fee lines the restaurant does not charge", async () => {
    groupOrderMock.myServiceCharge.value = 0;
    groupOrderMock.myTax.value = 0;

    const wrapper = mount(GroupOrderView, {
      ...mountOptions,
      props: { groupOrderId: "go-1" },
    });
    await flushPromises();

    const panel = wrapper.findComponent(GroupCartPanel);
    // A restaurant that charges neither should not show two zero rows.
    expect(panel.find('[data-testid="my-service-charge"]').exists()).toBe(
      false,
    );
    expect(panel.find('[data-testid="my-tax"]').exists()).toBe(false);
    expect(panel.find('[data-testid="my-share"]').exists()).toBe(true);

    groupOrderMock.myServiceCharge.value = 1;
    groupOrderMock.myTax.value = 0.5;
  });

  it("shows the host who-pays-the-fee selector", async () => {
    groupOrderMock.isHost.value = true;

    const wrapper = mount(GroupOrderView, {
      ...mountOptions,
      props: { groupOrderId: "go-1" },
    });
    await flushPromises();

    const modes = wrapper
      .findAll('[data-testid^="fee-mode-"]')
      .map((button) => button.attributes("data-testid"));

    expect(modes).toEqual([
      "fee-mode-proportional",
      "fee-mode-equal",
      "fee-mode-host",
    ]);
  });

  it("hides the who-pays-the-fee selector from a member", async () => {
    groupOrderMock.isHost.value = false;

    const wrapper = mount(GroupOrderView, {
      ...mountOptions,
      props: { groupOrderId: "go-1" },
    });
    await flushPromises();

    expect(wrapper.find('[data-testid="fee-mode-host"]').exists()).toBe(false);

    groupOrderMock.isHost.value = true;
  });

  it("asks the composable to change who carries the fee", async () => {
    groupOrderMock.isHost.value = true;

    const wrapper = mount(GroupOrderView, {
      ...mountOptions,
      props: { groupOrderId: "go-1" },
    });
    await flushPromises();

    await wrapper.find('[data-testid="fee-mode-host"]').trigger("click");
    await flushPromises();

    expect(groupOrderMock.setFeeMode).toHaveBeenCalledWith("host");
  });

  it.each(["finalizing", "finalizing_failed", "checkout"])(
    "locks editing once the group order reaches %s",
    async (status) => {
      groupOrderMock.groupOrder.value = loadedGroupOrder(status);

      const wrapper = mount(GroupOrderView, {
        ...mountOptions,
        props: { groupOrderId: "go-1" },
      });
      await flushPromises();

      // The order is being turned into a real one, or already has been.
      // Showing an editable cart invites changes that will never reach it.
      expect(wrapper.find('[data-testid="group-order-locked"]').exists()).toBe(
        true,
      );
      expect(wrapper.findComponent(GroupCartPanel).exists()).toBe(false);
    },
  );

  // `completed` means the order reached the restaurant, which is exactly when
  // the table settles up. Hiding the panel there would hide settlement itself.
  it("keeps the panel visible once the order has been sent, for settling", async () => {
    groupOrderMock.groupOrder.value = loadedGroupOrder("completed");

    const wrapper = mount(GroupOrderView, {
      ...mountOptions,
      props: { groupOrderId: "go-1" },
    });
    await flushPromises();

    expect(wrapper.find('[data-testid="group-order-locked"]').exists()).toBe(
      false,
    );
    const panel = wrapper.findComponent(GroupCartPanel);
    expect(panel.exists()).toBe(true);
    // The cart is read-only by then: the order it belongs to is already placed.
    expect(panel.props("orderStatus")).toBe("completed");
    expect(wrapper.find('[data-testid="group-order-completed"]').exists()).toBe(
      true,
    );
    expect(wrapper.find('[data-testid="group-order-menu-link"]').exists()).toBe(
      false,
    );
    expect(groupOrderMock.connectToGroupOrder).not.toHaveBeenCalled();
  });

  it("stores an order-scoped credential before opening completed order tracking", async () => {
    groupOrderMock.groupOrder.value = {
      ...loadedGroupOrder("completed"),
      tableId: "7",
    };
    groupOrderMock.getOrderTrackingToken.mockResolvedValueOnce({
      orderId: "order-1",
      restaurantId: "rest-1",
      tableId: 7,
      guestToken: "gt_group-order-1",
    });

    const wrapper = mount(GroupOrderView, {
      ...mountOptions,
      props: { groupOrderId: "go-1" },
    });
    await flushPromises();
    await wrapper.find('[data-testid="group-order-tracking"]').trigger("click");
    await flushPromises();

    expect(localStorage.getItem("guest_auth_token:order-1")).toBe(
      "gt_group-order-1",
    );
    expect(localStorage.getItem("guest_auth_token")).not.toBe(
      "gt_group-order-1",
    );
    expect(push).toHaveBeenCalledWith({
      name: "OrderTracking",
      params: { restaurantId: "rest-1", tableId: 7, orderId: "order-1" },
    });
  });

  it("locks editing for any future non-active status", async () => {
    groupOrderMock.groupOrder.value = loadedGroupOrder("paused_for_review");

    const wrapper = mount(GroupOrderView, {
      ...mountOptions,
      props: { groupOrderId: "go-1" },
    });
    await flushPromises();

    expect(wrapper.find('[data-testid="group-order-locked"]').exists()).toBe(
      true,
    );
    expect(wrapper.findComponent(GroupCartPanel).exists()).toBe(false);
  });
});

describe("GroupOrderView — submitting", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    groupOrderMock.groupOrder.value = {
      ...loadedGroupOrder(),
      cartItems: [
        {
          id: "item-1",
          menuItemId: "7",
          menuItemName: "Laksa",
          menuItemPrice: 12,
          quantity: 1,
          addedBy: "m-1",
          addedByName: "Alex",
          addedAt: 0,
        },
      ],
    };
    groupOrderMock.isHost.value = true;
  });

  beforeEach(() => {
    confirmDialog.mockReset().mockResolvedValue(true);
  });

  it("asks before sending the order, and sends nothing when declined", async () => {
    confirmDialog.mockResolvedValueOnce(false);
    const wrapper = await mountView();
    await wrapper.find('[data-testid="group-order-submit"]').trigger("click");
    await flushPromises();

    expect(confirmDialog).toHaveBeenCalledOnce();
    expect(groupOrderMock.submitOrder).not.toHaveBeenCalled();
  });

  async function mountView() {
    const wrapper = mount(GroupOrderView, {
      ...mountOptions,
      props: { groupOrderId: "go-1" },
    });
    await flushPromises();
    return wrapper;
  }

  it("offers the host a way to submit while the group is active", async () => {
    const wrapper = await mountView();

    expect(wrapper.find('[data-testid="group-order-submit"]').exists()).toBe(
      true,
    );
  });

  it("does not offer submitting to anyone but the host", async () => {
    groupOrderMock.isHost.value = false;

    const wrapper = await mountView();

    expect(wrapper.find('[data-testid="group-order-submit"]').exists()).toBe(
      false,
    );
  });

  it("withdraws the control once the group order is no longer active", async () => {
    groupOrderMock.groupOrder.value = loadedGroupOrder("finalizing");

    const wrapper = await mountView();

    expect(wrapper.find('[data-testid="group-order-submit"]').exists()).toBe(
      false,
    );
  });

  /**
   * Finalize refuses an empty group, so a live button there could only answer
   * a tap with an error. Grey it out and say why instead.
   */
  it("keeps the button disabled while the cart is empty, and says why", async () => {
    groupOrderMock.groupOrder.value = loadedGroupOrder();

    const wrapper = await mountView();
    const button = wrapper.find('[data-testid="group-order-submit"]');
    await button.trigger("click");
    await flushPromises();

    expect(button.attributes("disabled")).toBeDefined();
    expect(button.attributes("aria-describedby")).toBe(
      "group-order-submit-hint",
    );
    expect(
      wrapper.find('[data-testid="group-order-submit-hint"]').exists(),
    ).toBe(true);
    expect(groupOrderMock.submitOrder).not.toHaveBeenCalled();
  });

  it("enables the button once the cart has an item", async () => {
    const wrapper = await mountView();

    expect(
      wrapper.find('[data-testid="group-order-submit"]').attributes("disabled"),
    ).toBeUndefined();
    expect(
      wrapper.find('[data-testid="group-order-submit-hint"]').exists(),
    ).toBe(false);
  });

  it("submits through the composable", async () => {
    groupOrderMock.submitOrder.mockResolvedValueOnce(undefined);

    const wrapper = await mountView();
    await wrapper.find('[data-testid="group-order-submit"]').trigger("click");
    await flushPromises();

    expect(groupOrderMock.submitOrder).toHaveBeenCalledOnce();
  });

  it("cannot be fired twice while the first submit is in flight", async () => {
    let release: () => void = () => {};
    groupOrderMock.submitOrder.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = () => resolve();
        }),
    );

    const wrapper = await mountView();
    const button = wrapper.find('[data-testid="group-order-submit"]');
    await button.trigger("click");
    await flushPromises();

    // A double tap must not produce two real orders. The composable's
    // clientMutationId would catch it server-side, but the host should never
    // get that far.
    expect(button.attributes("disabled")).toBeDefined();
    await button.trigger("click");
    expect(groupOrderMock.submitOrder).toHaveBeenCalledOnce();

    release();
    await flushPromises();
  });

  it("clears an earlier cart error when the next action starts", async () => {
    groupOrderMock.updateCartItem
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce(undefined);
    const wrapper = await mountView();
    const plus = wrapper.get('[aria-label="group.increaseItem Laksa"]');

    await plus.trigger("click");
    await flushPromises();
    expect(wrapper.text()).toContain("group.updateItemFailed");

    await plus.trigger("click");
    await flushPromises();
    expect(wrapper.text()).not.toContain("group.updateItemFailed");
  });

  it("names the host when someone else tries to submit", async () => {
    groupOrderMock.submitOrder.mockRejectedValueOnce(
      Object.assign(new Error("Only the group host can lock this order"), {
        isHostOnly: true,
      }),
    );

    const wrapper = await mountView();
    await wrapper.find('[data-testid="group-order-submit"]').trigger("click");
    await flushPromises();

    expect(
      wrapper.find('[data-testid="group-order-submit-error"]').exists(),
    ).toBe(true);
    expect(
      wrapper.find('[data-testid="group-order-placed-warning"]').exists(),
    ).toBe(false);
  });

  it("names the rule the host tripped instead of saying submitting failed", async () => {
    // Finalizing runs the group cart through the same createOrder as checkout,
    // so its refusals arrive with codes the order-submit registry already has
    // copy for — the host is the only person who can act on them (#359).
    groupOrderMock.submitOrder.mockRejectedValueOnce(
      Object.assign(new Error("Insufficient inventory for 滷肉飯"), {
        code: "INSUFFICIENT_INVENTORY",
        status: 409,
      }),
    );

    const wrapper = await mountView();
    await wrapper.find('[data-testid="group-order-submit"]').trigger("click");
    await flushPromises();

    expect(
      wrapper.find('[data-testid="group-order-submit-error"]').text(),
    ).toContain("toast.orderSubmitInsufficientInventory");
  });

  it("falls back to the group's own copy for a failure carrying no known code", async () => {
    groupOrderMock.submitOrder.mockRejectedValueOnce(new Error("boom"));

    const wrapper = await mountView();
    await wrapper.find('[data-testid="group-order-submit"]').trigger("click");
    await flushPromises();

    expect(
      wrapper.find('[data-testid="group-order-submit-error"]').text(),
    ).toContain("group.submitFailed");
  });

  it("tells the host the order reached the restaurant even though submitting failed", async () => {
    groupOrderMock.submitOrder.mockRejectedValueOnce(
      Object.assign(new Error("Split total does not match order total"), {
        orderAlreadyPlaced: true,
      }),
    );

    const wrapper = await mountView();
    await wrapper.find('[data-testid="group-order-submit"]').trigger("click");
    await flushPromises();

    // finalize creates the real order before splitting the bill. Reporting this
    // as a plain failure sends the host to re-submit, or away from a table
    // whose food is already being cooked.
    const warning = wrapper.find('[data-testid="group-order-placed-warning"]');
    expect(warning.exists()).toBe(true);
    expect(
      wrapper.find('[data-testid="group-order-submit-error"]').exists(),
    ).toBe(false);
  });
});

describe("GroupOrderView — load failure", () => {
  it("offers a retry instead of loading forever", async () => {
    vi.clearAllMocks();
    groupOrderMock.groupOrder.value = null;
    groupOrderMock.loadGroupOrder.mockRejectedValueOnce(new Error("offline"));
    const wrapper = mount(GroupOrderView, {
      ...mountOptions,
      props: { groupOrderId: "go-1" },
    });
    await flushPromises();

    await wrapper.get('[data-testid="load-error-retry"]').trigger("click");
    await flushPromises();
    expect(groupOrderMock.loadGroupOrder).toHaveBeenCalledTimes(2);
  });
});

describe("group ordering routes", () => {
  beforeAll(async () => {
    await import("@/router");
  }, 30_000);

  it("registers the join route on the same shape getShareLink builds", async () => {
    const { default: router } = await import("@/router");
    const join = router
      .getRoutes()
      .find((route) => route.name === "GroupOrderJoin");

    // getShareLink() emits /group/:shareCode. If the route disagrees, every
    // link a host shares resolves to nothing.
    expect(join?.path).toBe("/group/:shareCode");
  });

  it("registers the group order route keyed by group order id", async () => {
    const { default: router } = await import("@/router");
    const view = router
      .getRoutes()
      .find((route) => route.name === "GroupOrder");

    expect(view?.path).toBe("/group/order/:groupOrderId");
  });

  it("resolves a shared link to the join view", async () => {
    const { default: router } = await import("@/router");
    const resolved = router.resolve("/group/ABC12345");

    expect(resolved.name).toBe("GroupOrderJoin");
    expect(resolved.params).toMatchObject({ shareCode: "ABC12345" });
  });
});
