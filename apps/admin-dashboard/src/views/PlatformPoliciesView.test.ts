// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { platformPoliciesService } from "@/services/platformPoliciesService";
import PlatformPoliciesView from "./PlatformPoliciesView.vue";

const { confirm, success, toastError, user } = vi.hoisted(() => ({
  confirm: vi.fn(),
  success: vi.fn(),
  toastError: vi.fn(),
  user: { adminTier: "operator" },
}));

vi.mock("vue-toastification", () => ({
  useToast: () => ({ success, error: toastError }),
}));
vi.mock("@makanmasak/shared/composables/useConfirmModal", () => ({
  useConfirmModal: () => ({ confirm }),
}));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ user }) }));
vi.mock("@/services/platformPoliciesService", () => ({
  platformPoliciesService: {
    registry: vi.fn(),
    list: vi.fn(),
    set: vi.fn(),
    clear: vi.fn(),
    listMarkets: vi.fn(),
  },
}));

const service = vi.mocked(platformPoliciesService);
const TW = { type: "country", id: "TW" };
const TAX = "pricing.default_tax_rate_bps";

const buildState = (id: string, bps: number) => ({
  scopeType: "country" as const,
  scopeId: id,
  policies: { [TAX]: { value: bps, updatedBy: "a@b.c", updatedAt: 0 } },
  restaurantsWithoutCountry: 3,
});

const blocked = (count: number) => ({
  response: {
    data: {
      error: { code: "POLICY_BLOCKED_BY_UNKNOWN_COUNTRY", details: { count } },
    },
  },
});

async function mountView() {
  const wrapper = mount(PlatformPoliciesView);
  await flushPromises();
  return wrapper;
}

type Wrapper = Awaited<ReturnType<typeof mountView>>;
const taxValue = (wrapper: Wrapper) =>
  (
    wrapper.get(`[data-testid="policy-input-${TAX}"]`)
      .element as HTMLInputElement
  ).value;
const click = async (wrapper: Wrapper, testId: string) => {
  await wrapper.get(`[data-testid="${testId}"]`).trigger("click");
  await flushPromises();
};

describe("PlatformPoliciesView", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    user.adminTier = "operator";
    service.registry.mockResolvedValue([
      {
        key: "modules.disabled",
        merge: "ceiling_deny",
        scopes: ["country"],
        ui: { kind: "list", options: ["pos", "loyalty"] },
      },
      {
        key: "payments.allowed_providers",
        merge: "ceiling_allow",
        scopes: ["country", "market"],
        ui: { kind: "list", options: ["tng"] },
      },
      { key: TAX, merge: "default", scopes: ["country"], ui: { kind: "bps" } },
    ]);
    service.list.mockResolvedValue(buildState("TW", 500));
    service.listMarkets.mockResolvedValue([
      { id: "m-1", name: "逢甲夜市", city: "台中市" },
    ]);
  });

  it("loads Taiwan first and shows bps as a percentage", async () => {
    const wrapper = await mountView();

    expect(service.list).toHaveBeenCalledWith(TW);
    expect(taxValue(wrapper)).toBe("5");
    expect(
      wrapper.get('[data-testid="policies-unknown-country"]').text(),
    ).toContain("3");
    expect(
      wrapper
        .get('[data-testid="policy-row-modules.disabled"]')
        .attributes("data-state"),
    ).toBe("unset");
  });

  it("saves a percentage back as bps", async () => {
    const wrapper = await mountView();
    await wrapper.get(`[data-testid="policy-input-${TAX}"]`).setValue("6.35");
    await click(wrapper, `policy-save-${TAX}`);

    expect(service.set).toHaveBeenCalledWith(TW, TAX, 635, undefined);
    expect(success).toHaveBeenCalledOnce();
  });

  it.each(["", "-1", "100.01"])(
    "will not save the percentage %j",
    async (input) => {
      const wrapper = await mountView();
      await wrapper.get(`[data-testid="policy-input-${TAX}"]`).setValue(input);
      await click(wrapper, `policy-save-${TAX}`);
      expect(service.set).not.toHaveBeenCalled();
    },
  );

  it("asks again when the unknown-country count changes during retry", async () => {
    service.set
      .mockRejectedValueOnce(blocked(3))
      .mockRejectedValueOnce(blocked(4));
    confirm.mockResolvedValue(true);
    const wrapper = await mountView();
    await wrapper
      .get('[data-testid="policy-option-modules.disabled-pos"]')
      .setValue(true);
    await click(wrapper, "policy-save-modules.disabled");

    expect(confirm).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ message: expect.stringContaining("4") }),
    );
    expect(service.set.mock.calls.map((call) => call[3])).toEqual([
      undefined,
      3,
      4,
    ]);
    expect(service.set).toHaveBeenLastCalledWith(
      TW,
      "modules.disabled",
      ["pos"],
      4,
    );
  });

  it("does not resend or claim success when the admin declines", async () => {
    service.set.mockRejectedValueOnce(blocked(3));
    confirm.mockResolvedValue(false);
    const wrapper = await mountView();
    await click(wrapper, "policy-save-modules.disabled");

    expect(service.set).toHaveBeenCalledOnce();
    expect(success).not.toHaveBeenCalled();
  });

  it("shows the server's reason when a save is refused", async () => {
    service.set.mockRejectedValueOnce({
      response: { data: { error: { code: "X", message: "Fee above cap" } } },
    });
    const wrapper = await mountView();
    await click(wrapper, `policy-save-${TAX}`);

    expect(toastError).toHaveBeenCalledWith("Fee above cap");
    expect(success).not.toHaveBeenCalled();
  });

  it("ignores a slow answer for a scope the admin already left", async () => {
    const wrapper = await mountView();
    let answerMalaysia!: (state: ReturnType<typeof buildState>) => void;
    service.list.mockReturnValueOnce(
      new Promise((resolve) => (answerMalaysia = resolve)),
    );
    await click(wrapper, "policies-country-MY");
    await click(wrapper, "policies-country-TW");
    answerMalaysia(buildState("MY", 800));
    await flushPromises();

    expect(taxValue(wrapper)).toBe("5");
  });

  it("keeps the other edits when one key is saved", async () => {
    const wrapper = await mountView();
    await wrapper
      .get('[data-testid="policy-option-modules.disabled-pos"]')
      .setValue(true);
    await click(wrapper, `policy-save-${TAX}`);

    const row = wrapper.get('[data-testid="policy-row-modules.disabled"]');
    expect(row.attributes("data-dirty")).toBe("true");
  });

  it("stays on the scope when the admin keeps their unsaved edits", async () => {
    confirm.mockResolvedValue(false);
    const wrapper = await mountView();
    await wrapper.get(`[data-testid="policy-input-${TAX}"]`).setValue("6");
    const market = wrapper.get('[data-testid="policies-market-select"]');
    await market.setValue("m-1");
    await flushPromises();

    expect(service.list).toHaveBeenCalledOnce();
    expect(taxValue(wrapper)).toBe("6");
    expect((market.element as HTMLSelectElement).value).toBe("");
  });

  it("clears a key", async () => {
    const wrapper = await mountView();
    await click(wrapper, `policy-clear-${TAX}`);
    expect(service.clear).toHaveBeenCalledWith(TW, TAX);
  });

  it("shows only market-scope keys for a market", async () => {
    const wrapper = await mountView();
    await wrapper.get('[data-testid="policies-market-select"]').setValue("m-1");
    await flushPromises();

    expect(service.list).toHaveBeenLastCalledWith({
      type: "market",
      id: "m-1",
    });
    expect(
      wrapper
        .findAll('[data-testid^="policy-row-"]')
        .map((row) => row.attributes("data-testid")),
    ).toEqual(["policy-row-payments.allowed_providers"]);
  });

  it("gives support admins a read-only page", async () => {
    user.adminTier = "support";
    const wrapper = await mountView();

    expect(wrapper.find('[data-testid^="policy-save-"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid^="policy-clear-"]').exists()).toBe(false);
    expect(
      wrapper.get(`[data-testid="policy-input-${TAX}"]`).attributes("disabled"),
    ).toBeDefined();
  });

  it("offers a retry when loading fails", async () => {
    service.registry.mockRejectedValueOnce(new Error("down"));
    const wrapper = await mountView();
    await wrapper
      .get('[data-testid="policies-load-error"] button')
      .trigger("click");
    await flushPromises();

    expect(taxValue(wrapper)).toBe("5");
  });
});
