// @vitest-environment jsdom

import { config, mount, flushPromises } from "@vue/test-utils";
import { ref } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import OptionGroupsView from "./OptionGroupsView.vue";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";

const get = vi.fn();
const post = vi.fn();
const put = vi.fn();
const patch = vi.fn();
const del = vi.fn();
const toastSuccess = vi.fn();
const toastError = vi.fn();

const RESTAURANT_ID = "019f9373-397c-7202-99d6-24c61976f3ff";

vi.mock("@/i18n", () => ({
  useI18n: () => ({ t: (key: string) => key, locale: ref("zh-TW") }),
}));

import {
  clearRestaurantCurrency,
  setRestaurantCurrency,
} from "@/composables/useCurrency";

// The failure paths below are driven on purpose and the code logs each one.
const silencedConsole: Array<{ mockRestore: () => void }> = [];
beforeEach(() => {
  for (const method of ["error"] as const) {
    silencedConsole.push(
      vi.spyOn(console, method).mockImplementation(() => {}),
    );
  }
});
afterEach(() => {
  silencedConsole.splice(0).forEach((spy) => spy.mockRestore());
  clearRestaurantCurrency();
});

vi.mock("@/composables/useCurrency", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/composables/useCurrency")>();
  return {
    ...actual,
    useCurrency: () => ({
      ...actual.useCurrency(),
      formatPrice: (value: number) => `$${value}`,
    }),
  };
});

vi.mock("@/services/api", () => ({
  api: {
    get: (...args: unknown[]) => get(...args),
    post: (...args: unknown[]) => post(...args),
    put: (...args: unknown[]) => put(...args),
    patch: (...args: unknown[]) => patch(...args),
    delete: (...args: unknown[]) => del(...args),
  },
}));

vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({ restaurantId: RESTAURANT_ID }),
}));

vi.mock("vue-toastification", () => ({
  useToast: () => ({ success: toastSuccess, error: toastError }),
}));

config.global.stubs = { teleport: true };

function group(overrides: Record<string, unknown> = {}) {
  return {
    id: "group-sweet",
    restaurantId: RESTAURANT_ID,
    publicId: "sweetness",
    kind: "choice",
    name: "甜度",
    type: "multiple",
    required: true,
    maxSelections: 2,
    sortOrder: 0,
    choices: [
      {
        id: "choice-half",
        groupId: "group-sweet",
        publicId: "half",
        name: "半糖",
        priceAdjustment: 0,
        isDefault: true,
        isAvailable: true,
        maxQuantity: null,
        sortOrder: 0,
      },
    ],
    ...overrides,
  };
}

function respondWith(groups: unknown[]) {
  get.mockResolvedValue({ data: { success: true, data: groups } });
}

// Attached, so a key pressed in a dialog reaches its document listener.
async function mountView() {
  const wrapper = mount(OptionGroupsView, { attachTo: document.body });
  await flushPromises();
  return wrapper;
}

describe("OptionGroupsView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.body.innerHTML = "";
    respondWith([]);
    post.mockResolvedValue({ data: { success: true } });
    put.mockResolvedValue({ data: { success: true } });
    patch.mockResolvedValue({ data: { success: true } });
    del.mockResolvedValue({ data: { success: true } });
  });

  it("names the group dialog, traps focus and returns focus after Escape", async () => {
    const wrapper = mount(OptionGroupsView, { attachTo: document.body });
    await flushPromises();
    const trigger = wrapper.get('[data-testid="add-group"]');
    (trigger.element as HTMLButtonElement).focus();
    await trigger.trigger("click");
    await flushPromises();
    const dialog = wrapper.get('[role="dialog"]');
    expect(dialog.attributes("aria-modal")).toBe("true");
    expect(dialog.element.contains(document.activeElement)).toBe(true);
    await dialog.trigger("keydown", { key: "Escape" });
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
    expect(document.activeElement).toBe(trigger.element);
    wrapper.unmount();
  });

  it("offers a retry when the groups did not load, not an empty list", async () => {
    get.mockRejectedValueOnce(new Error("offline"));
    const wrapper = await mountView();
    expect(wrapper.find('[data-testid="option-groups-empty"]').exists()).toBe(
      false,
    );
    respondWith([group()]);
    await wrapper.get('[data-testid="load-error-retry"]').trigger("click");
    await flushPromises();
    expect(get).toHaveBeenCalledTimes(2);
    expect(get).toHaveBeenLastCalledWith(
      expect.stringContaining("/option-groups"),
    );
    expect(wrapper.text()).toContain("甜度");
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it("keeps edited group data until discarding is confirmed", async () => {
    const wrapper = await mountView();
    await wrapper.get('[data-testid="add-group"]').trigger("click");
    wrapper.vm.groupForm.name = "甜度";
    await wrapper
      .get('[data-testid="group-modal"]')
      .trigger("keydown", { key: "Escape" });
    const confirmation = useConfirmModal();
    const pending = confirmation.modalState.value;
    await wrapper
      .get('[data-testid="group-modal"]')
      .trigger("keydown", { key: "Escape" });
    expect(confirmation.modalState.value).toBe(pending);
    expect(confirmation.modalState.value?.message).toBe("menu.discard.message");
    confirmation.close(false);
    await flushPromises();
    expect(wrapper.vm.showGroupModal).toBe(true);
    expect(wrapper.vm.groupForm.name).toBe("甜度");
    await wrapper
      .get('[data-testid="group-modal"]')
      .trigger("keydown", { key: "Escape" });
    confirmation.close(true);
    await flushPromises();
    expect(wrapper.vm.showGroupModal).toBe(false);
  });

  it("does not dismiss a saving choice with Escape", async () => {
    respondWith([group()]);
    const wrapper = await mountView();
    await wrapper
      .get('[data-testid="add-choice-group-sweet"]')
      .trigger("click");
    wrapper.vm.choiceForm.name = "無糖";
    wrapper.vm.choiceForm.publicId = "none";
    let complete!: (value: unknown) => void;
    post.mockReturnValueOnce(
      new Promise((resolve) => {
        complete = resolve;
      }),
    );
    await wrapper.get('[data-testid="choice-modal"] form').trigger("submit");
    await wrapper
      .get('[data-testid="choice-modal"]')
      .trigger("keydown", { key: "Escape" });
    expect(wrapper.vm.showChoiceModal).toBe(true);
    complete({ data: { success: true } });
    await flushPromises();
    expect(wrapper.vm.showChoiceModal).toBe(false);
  });

  it("loads the restaurant's groups on open", async () => {
    respondWith([group()]);
    const wrapper = await mountView();

    expect(get).toHaveBeenCalledWith(`/menu/${RESTAURANT_ID}/option-groups`);
    expect(
      wrapper.get('[data-testid="option-group-group-sweet"]').text(),
    ).toContain("甜度");
  });

  it("shows an empty state rather than a bare list", async () => {
    const wrapper = await mountView();

    expect(wrapper.find('[data-testid="option-groups-empty"]').exists()).toBe(
      true,
    );
  });

  // Blank has to travel as null. Omitting it leaves the stored cap untouched,
  // which is how "back to unlimited" silently fails.
  it("sends null to clear a cap", async () => {
    respondWith([group()]);
    const wrapper = await mountView();

    await wrapper
      .get('[data-testid="edit-group-group-sweet"]')
      .trigger("click");
    expect(wrapper.vm.groupForm.maxSelections).toBe(2);

    wrapper.vm.groupForm.maxSelections = "";
    await wrapper.get('[data-testid="group-modal"] form').trigger("submit");
    await flushPromises();

    expect(put).toHaveBeenCalledWith(
      "/menu/option-groups/group-sweet",
      expect.objectContaining({ maxSelections: null }),
    );
  });

  it("fills in a valid publicId for a new group and choice", async () => {
    get.mockResolvedValue({ data: { success: true, data: [group()] } });
    const wrapper = mount(OptionGroupsView);
    await flushPromises();

    await wrapper.get('[data-testid="add-group"]').trigger("click");
    expect(wrapper.vm.groupForm.publicId).toMatch(/^group-[0-9a-f]{8}$/);
    await wrapper
      .get('[data-testid="add-choice-group-sweet"]')
      .trigger("click");
    expect(wrapper.vm.choiceForm.publicId).toMatch(/^choice-[0-9a-f]{8}$/);
  });

  // publicId is the cart contract and kind decides the container: neither may
  // be edited, so the form must not even offer them.
  it("does not offer publicId or kind when editing", async () => {
    respondWith([group()]);
    const wrapper = await mountView();

    await wrapper
      .get('[data-testid="edit-group-group-sweet"]')
      .trigger("click");

    expect(wrapper.find('[data-testid="group-public-id-input"]').exists()).toBe(
      false,
    );
    expect(wrapper.find('[data-testid="group-kind-select"]').exists()).toBe(
      false,
    );

    await wrapper.get('[data-testid="group-modal"] form').trigger("submit");
    await flushPromises();

    const payload = put.mock.calls.at(-1)![1] as Record<string, unknown>;
    expect(payload).not.toHaveProperty("publicId");
    expect(payload).not.toHaveProperty("kind");
  });

  it("never sends a cap for a single-choice group", async () => {
    respondWith([group()]);
    const wrapper = await mountView();

    await wrapper
      .get('[data-testid="edit-group-group-sweet"]')
      .trigger("click");
    wrapper.vm.groupForm.type = "single";
    await wrapper.get('[data-testid="group-modal"] form').trigger("submit");
    await flushPromises();

    expect(put).toHaveBeenCalledWith(
      "/menu/option-groups/group-sweet",
      expect.objectContaining({ type: "single", maxSelections: null }),
    );
  });

  it("toggles a choice sold out and back", async () => {
    respondWith([group()]);
    const wrapper = await mountView();

    await wrapper
      .get('[data-testid="toggle-choice-choice-half"]')
      .trigger("change");
    await flushPromises();

    expect(patch).toHaveBeenCalledWith("/menu/option-choices/choice-half", {
      isAvailable: false,
    });

    respondWith([
      group({
        choices: [
          {
            id: "choice-half",
            groupId: "group-sweet",
            publicId: "half",
            name: "半糖",
            priceAdjustment: 0,
            isDefault: false,
            isAvailable: false,
            maxQuantity: null,
            sortOrder: 0,
          },
        ],
      }),
    ]);
    const soldOut = await mountView();

    expect(
      soldOut.find('[data-testid="choice-soldout-choice-half"]').exists(),
    ).toBe(true);
  });

  it("reports a public id collision in the owner's language", async () => {
    respondWith([group()]);
    const wrapper = await mountView();
    post.mockRejectedValueOnce({
      response: {
        data: { error: { code: "OPTION_GROUP_PUBLIC_ID_CONFLICT" } },
      },
    });

    await wrapper.get('[data-testid="add-group"]').trigger("click");
    wrapper.vm.groupForm.name = "甜度";
    wrapper.vm.groupForm.publicId = "sweetness";
    await wrapper.get('[data-testid="group-modal"] form').trigger("submit");
    await flushPromises();

    expect(toastError).toHaveBeenCalledWith(
      "optionGroups.errors.publicIdConflict",
    );
    // The modal stays open so the owner can correct the identifier.
    expect(wrapper.vm.showGroupModal).toBe(true);
  });

  it("only offers a quantity cap on add-on groups", async () => {
    respondWith([group({ kind: "addon", id: "group-addons" })]);
    const wrapper = await mountView();

    await wrapper
      .get('[data-testid="add-choice-group-addons"]')
      .trigger("click");

    expect(
      wrapper.find('[data-testid="choice-max-quantity-input"]').exists(),
    ).toBe(true);
  });

  it("does not offer a quantity cap on choice groups", async () => {
    respondWith([group()]);
    const wrapper = await mountView();

    await wrapper
      .get('[data-testid="add-choice-group-sweet"]')
      .trigger("click");

    expect(
      wrapper.find('[data-testid="choice-max-quantity-input"]').exists(),
    ).toBe(false);
  });

  it.each([
    ["TWD", "1"],
    ["MYR", "0.01"],
  ] as const)(
    "steps a choice's price adjustment by the %s unit",
    async (code, step) => {
      setRestaurantCurrency(code);
      respondWith([group({ kind: "addon", id: "group-addons" })]);
      const wrapper = await mountView();

      await wrapper
        .get('[data-testid="add-choice-group-addons"]')
        .trigger("click");

      expect(
        wrapper.get('[data-testid="choice-price-input"]').attributes("step"),
      ).toBe(step);
      clearRestaurantCurrency();
    },
  );

  it("flips the sold-out switch at once, once, and flips back on failure", async () => {
    respondWith([group()]);
    const wrapper = await mountView();
    let fail!: (error: Error) => void;
    patch.mockReturnValueOnce(
      new Promise((_resolve, reject) => (fail = reject)),
    );
    const toggle = () =>
      wrapper.get('[data-testid="toggle-choice-choice-half"]');
    const soldOut = () =>
      wrapper.find('[data-testid="choice-soldout-choice-half"]').exists();

    await toggle().trigger("change");
    expect(soldOut()).toBe(true);
    expect(toggle().attributes("disabled")).toBeDefined();
    await toggle().trigger("change");
    expect(patch).toHaveBeenCalledOnce();

    fail(new Error("boom"));
    await flushPromises();

    expect(soldOut()).toBe(false);
    expect(toastError).toHaveBeenCalledWith("optionGroups.errors.saveFailed");
    expect(toastSuccess).not.toHaveBeenCalled();
    expect(get).toHaveBeenCalledOnce();
  });

  it("removes a deleted choice at once and puts it back on failure", async () => {
    respondWith([group()]);
    const wrapper = await mountView();
    let fail!: (error: Error) => void;
    del.mockReturnValueOnce(new Promise((_resolve, reject) => (fail = reject)));

    await wrapper
      .get('[data-testid="delete-choice-choice-half"]')
      .trigger("click");
    useConfirmModal().close(true);
    await flushPromises();
    expect(wrapper.find('[data-testid="choice-choice-half"]').exists()).toBe(
      false,
    );

    fail(new Error("boom"));
    await flushPromises();
    expect(wrapper.find('[data-testid="choice-choice-half"]').exists()).toBe(
      true,
    );
  });

  it("adds a created group from the reply without reading the list again", async () => {
    const wrapper = await mountView();
    post.mockResolvedValueOnce({
      data: { success: true, data: group({ choices: [] }) },
    });

    await wrapper.get('[data-testid="add-group"]').trigger("click");
    wrapper.vm.groupForm.name = "甜度";
    wrapper.vm.groupForm.publicId = "sweetness";
    await wrapper.get('[data-testid="group-modal"] form').trigger("submit");
    await flushPromises();

    expect(
      wrapper.find('[data-testid="option-group-group-sweet"]').exists(),
    ).toBe(true);
    expect(get).toHaveBeenCalledOnce();
  });
});
