import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  getMarkets: vi.fn(),
  submitApplication: vi.fn(),
  store: {
    application: null as Record<string, unknown> | null,
    draft: null as Record<string, unknown> | null,
    saveDraft: vi.fn(),
    applicationSecret: "tracking-secret" as string | null,
    apiErrorCode: null as string | null,
    isLoading: false,
    clearError: vi.fn(),
  },
  current: null as Record<string, unknown> | null,
}));

vi.mock("vue-router", () => ({
  useRouter: () => ({ push: mocks.push }),
}));

vi.mock("vue-toastification", () => ({
  useToast: () => ({
    error: mocks.toastError,
    success: mocks.toastSuccess,
  }),
}));

vi.mock("@/i18n", () => ({
  useI18n: () => ({
    locale: { value: "ms-MY" },
    t: (key: string) =>
      key === "apply.form.market.independent"
        ? "我是獨立店面，不屬於任何商圈"
        : key,
  }),
}));

vi.mock("@/services/api", () => ({
  onboardingApi: {
    getMarkets: mocks.getMarkets,
  },
}));

// Reactive like the real Pinia store, so a failed submit that sets
// apiErrorCode re-renders the page. `current` is the instance the view holds.
vi.mock("@/stores/onboarding", async () => {
  const { reactive } = await import("vue");
  return {
    useOnboardingStore: () => {
      mocks.current = reactive({
        ...mocks.store,
        submitApplication: mocks.submitApplication,
      });
      return mocks.current;
    },
  };
});

import ApplyView from "./ApplyView.vue";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, reject, resolve };
}

// Shared mutable store state: every test starts from a clean slate, including
// the top-level ones that sit outside a describe with its own reset.
beforeEach(() => {
  mocks.store.application = null;
  mocks.store.draft = null;
});

async function chooseTaiwanCity(wrapper: ReturnType<typeof mount>) {
  await wrapper.get('[data-testid="onboarding-country"]').setValue("TW");
  await wrapper.get('[data-testid="onboarding-city"]').setValue("臺中市");
  await flushPromises();
}

async function fillRequiredFields(wrapper: ReturnType<typeof mount>) {
  await wrapper
    .get('[data-testid="onboarding-business-name"]')
    .setValue("Demo Noodles");
  await wrapper
    .get('[data-testid="onboarding-contact-name"]')
    .setValue("Lin Mei");
  await wrapper
    .get('[data-testid="onboarding-contact-email"]')
    .setValue("mei@example.test");
  await wrapper
    .get('[data-testid="onboarding-contact-phone"]')
    .setValue("0912345678");
  await wrapper
    .get('[data-testid="onboarding-latitude"]')
    .setValue("24.147736");
  await wrapper
    .get('[data-testid="onboarding-longitude"]')
    .setValue("120.673648");
  await wrapper
    .get('[data-testid="onboarding-address"]')
    .setValue("1 Fengjia Road");
  await wrapper
    .get('[data-testid="onboarding-district"]')
    .setValue("Xitun District");
  await chooseTaiwanCity(wrapper);
}

describe("ApplyView locale and market selection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.store.application = null;
    mocks.store.applicationSecret = "tracking-secret";
    mocks.store.apiErrorCode = null;
    mocks.store.isLoading = false;
    mocks.getMarkets.mockResolvedValue([]);
    mocks.submitApplication.mockResolvedValue(true);
  });

  it("starts without guessing a country and keeps downstream choices disabled", () => {
    const wrapper = mount(ApplyView);

    expect(
      (
        wrapper.get('[data-testid="onboarding-country"]')
          .element as HTMLSelectElement
      ).value,
    ).toBe("");
    expect(
      wrapper.get('[data-testid="onboarding-city"]').attributes("disabled"),
    ).toBeDefined();
    expect(wrapper.find('[data-testid="onboarding-market"]').exists()).toBe(
      false,
    );
  });

  it("hides the market field when the city has no markets, shows it when it has", async () => {
    const wrapper = mount(ApplyView);
    await chooseTaiwanCity(wrapper);
    expect(wrapper.find('[data-testid="onboarding-market"]').exists()).toBe(
      false,
    );

    mocks.getMarkets.mockResolvedValue([{ id: "m1", name: "Fengjia Market" }]);
    await wrapper.get('[data-testid="onboarding-city"]').setValue("臺北市");
    await flushPromises();
    expect(wrapper.find('[data-testid="onboarding-market"]').exists()).toBe(
      true,
    );
  });

  it("only offers cities that belong to the chosen country", async () => {
    const wrapper = mount(ApplyView);

    await wrapper.get('[data-testid="onboarding-country"]').setValue("MY");

    const cityOptions = wrapper
      .get('[data-testid="onboarding-city"]')
      .findAll("option")
      .map((option) => option.text());

    expect(cityOptions).toContain("Kuala Lumpur");
    expect(cityOptions).not.toContain("臺中市");
  });

  it("clears city, market, and stall when the country changes", async () => {
    mocks.getMarkets.mockResolvedValue([
      { id: "market-1", name: "Fengjia Market" },
    ]);
    const wrapper = mount(ApplyView);

    await wrapper
      .get('[data-testid="onboarding-business-name"]')
      .setValue("Keeps its value");
    await chooseTaiwanCity(wrapper);
    await wrapper.get('[data-testid="onboarding-market"]').setValue("market-1");
    await wrapper
      .get('[data-testid="onboarding-stall-number"]')
      .setValue("A-12");
    await wrapper.get('[data-testid="onboarding-country"]').setValue("MY");

    expect(
      (
        wrapper.get('[data-testid="onboarding-city"]')
          .element as HTMLSelectElement
      ).value,
    ).toBe("");
    expect(wrapper.find('[data-testid="onboarding-market"]').exists()).toBe(
      false,
    );
    expect(
      wrapper.find('[data-testid="onboarding-stall-number"]').exists(),
    ).toBe(false);
    expect(
      (
        wrapper.get('[data-testid="onboarding-business-name"]')
          .element as HTMLInputElement
      ).value,
    ).toBe("Keeps its value");
  });

  it("offers an explicit independent-shop choice before fetched markets", async () => {
    mocks.getMarkets.mockResolvedValue([
      { id: "market-1", name: "Fengjia Market" },
    ]);
    const wrapper = mount(ApplyView);

    await chooseTaiwanCity(wrapper);

    const marketOptions = wrapper
      .get('[data-testid="onboarding-market"]')
      .findAll("option")
      .map((option) => option.text());

    expect(marketOptions).toEqual([
      "我是獨立店面，不屬於任何商圈",
      "Fengjia Market",
    ]);
    expect(mocks.getMarkets).toHaveBeenCalledWith({
      country: "TW",
      city: "臺中市",
    });
  });

  it("clears the market and stall when the city changes", async () => {
    mocks.getMarkets.mockResolvedValue([
      { id: "market-1", name: "Fengjia Market" },
    ]);
    const wrapper = mount(ApplyView);

    await chooseTaiwanCity(wrapper);
    await wrapper.get('[data-testid="onboarding-market"]').setValue("market-1");
    await wrapper
      .get('[data-testid="onboarding-stall-number"]')
      .setValue("A-12");
    await wrapper.get('[data-testid="onboarding-city"]').setValue("臺北市");
    await flushPromises();

    expect(
      (
        wrapper.get('[data-testid="onboarding-market"]')
          .element as HTMLSelectElement
      ).value,
    ).toBe("");
    expect(
      wrapper.find('[data-testid="onboarding-stall-number"]').exists(),
    ).toBe(false);
  });

  it("ignores a stale market response after the selected city changes", async () => {
    const taichung = deferred<Array<{ id: string; name: string }>>();
    mocks.getMarkets
      .mockReturnValueOnce(taichung.promise)
      .mockResolvedValueOnce([{ id: "taipei", name: "Taipei Market" }]);
    const wrapper = mount(ApplyView);

    await wrapper.get('[data-testid="onboarding-country"]').setValue("TW");
    await wrapper.get('[data-testid="onboarding-city"]').setValue("臺中市");
    await wrapper.get('[data-testid="onboarding-city"]').setValue("臺北市");
    await flushPromises();

    taichung.resolve([{ id: "taichung", name: "Taichung Market" }]);
    await flushPromises();

    expect(wrapper.text()).toContain("Taipei Market");
    expect(wrapper.text()).not.toContain("Taichung Market");
  });

  it("ignores a stale market error and shows an error for the current city", async () => {
    const staleRequest = deferred<Array<{ id: string; name: string }>>();
    mocks.getMarkets
      .mockReturnValueOnce(staleRequest.promise)
      .mockRejectedValueOnce(new Error("current request failed"));
    const wrapper = mount(ApplyView);

    await wrapper.get('[data-testid="onboarding-country"]').setValue("TW");
    await wrapper.get('[data-testid="onboarding-city"]').setValue("臺中市");
    await wrapper.get('[data-testid="onboarding-city"]').setValue("臺北市");
    await flushPromises();

    expect(wrapper.text()).toContain("apply.form.market.fetchError");

    staleRequest.reject(new Error("stale request failed"));
    await flushPromises();

    expect(wrapper.text()).toContain("apply.form.market.fetchError");
  });

  it("retries a failed draft market lookup before submitting a restored stall", async () => {
    mocks.store.draft = {
      countryCode: "TW",
      city: "臺中市",
      marketId: "market-1",
      stallNumber: "A-12",
    };
    mocks.getMarkets
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce([{ id: "market-1", name: "Fengjia Market" }]);
    const wrapper = mount(ApplyView);
    await flushPromises();
    const submit = wrapper.get('[data-testid="onboarding-submit"]');
    expect(submit.attributes("disabled")).toBeDefined();
    await wrapper.get("#onboarding-market-error button").trigger("click");
    await flushPromises();
    expect(submit.attributes("disabled")).toBeUndefined();
    expect(
      wrapper.get<HTMLSelectElement>("#onboarding-market").element.value,
    ).toBe("market-1");
    expect(
      wrapper.get<HTMLInputElement>("#onboarding-stall-number").element.value,
    ).toBe("A-12");
  });

  it("normalizes an unsupported persisted country without discarding other draft fields", () => {
    mocks.store.application = {
      businessName: "Legacy Shop",
      contactName: "Owner",
      contactEmail: "owner@example.test",
      contactPhone: "0123456789",
      address: "Legacy address",
      district: "Legacy district",
      city: "Legacy city",
      countryCode: "SG",
      latitude: 1.3,
      longitude: 103.8,
      marketId: "old-market",
      planId: "trial",
      stallNumber: "9",
      status: "pending",
    };

    const wrapper = mount(ApplyView);

    expect(
      (
        wrapper.get('[data-testid="onboarding-country"]')
          .element as HTMLSelectElement
      ).value,
    ).toBe("");
    expect(
      (
        wrapper.get('[data-testid="onboarding-city"]')
          .element as HTMLSelectElement
      ).value,
    ).toBe("");
    expect(
      (
        wrapper.get('[data-testid="onboarding-business-name"]')
          .element as HTMLInputElement
      ).value,
    ).toBe("Legacy Shop");
    expect(
      wrapper.find('[data-testid="onboarding-stall-number"]').exists(),
    ).toBe(false);
  });

  it("shows a translated message for a known server error, never the server's English", async () => {
    mocks.submitApplication.mockImplementation(async () => {
      mocks.current!.apiErrorCode = "RATE_LIMITED";
      return false;
    });
    const wrapper = mount(ApplyView);
    await fillRequiredFields(wrapper);

    await wrapper.get("form").trigger("submit");
    await flushPromises();

    expect(mocks.toastError).toHaveBeenCalledWith(
      "apply.submitErrors.rateLimited",
    );
    expect(wrapper.text()).toContain("apply.submitErrors.rateLimited");
    expect(wrapper.text()).not.toContain("Too many");
  });

  it("links each field error to its input for assistive technology", async () => {
    const wrapper = mount(ApplyView);

    await wrapper.get("form").trigger("submit");
    await flushPromises();

    const email = wrapper.get('[data-testid="onboarding-contact-email"]');
    expect(email.attributes("aria-invalid")).toBe("true");
    const describedBy = email.attributes("aria-describedby");
    expect(wrapper.get(`#${describedBy}`).text()).toBe(
      "apply.validation.emailRequired",
    );
    expect(wrapper.find('label[for="onboarding-contact-email"]').exists()).toBe(
      true,
    );
    expect(mocks.submitApplication).not.toHaveBeenCalled();
  });

  it("sends trimmed contact fields so server length checks match the form's", async () => {
    const wrapper = mount(ApplyView);
    await fillRequiredFields(wrapper);
    await wrapper
      .get('[data-testid="onboarding-contact-phone"]')
      .setValue("  0912345678  ");

    await wrapper.get("form").trigger("submit");
    await flushPromises();

    expect(mocks.submitApplication).toHaveBeenCalledWith(
      expect.objectContaining({ contactPhone: "0912345678" }),
    );
  });

  it("falls back to the generic message for an unknown server error", async () => {
    mocks.submitApplication.mockImplementation(async () => {
      mocks.current!.apiErrorCode = "PLATFORM_DB_UNAVAILABLE";
      return false;
    });
    const wrapper = mount(ApplyView);
    await fillRequiredFields(wrapper);

    await wrapper.get("form").trigger("submit");
    await flushPromises();

    expect(mocks.toastError).toHaveBeenCalledWith(
      "apply.toast.submitFailureFallback",
    );
  });

  it("rejects a phone number the server would reject before submitting", async () => {
    const wrapper = mount(ApplyView);
    await fillRequiredFields(wrapper);
    await wrapper
      .get('[data-testid="onboarding-contact-phone"]')
      .setValue("12345");

    await wrapper.get("form").trigger("submit");
    await flushPromises();

    expect(mocks.submitApplication).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain("apply.validation.phoneInvalid");
  });

  it("omits empty market fields from an independent-shop submission", async () => {
    const wrapper = mount(ApplyView);
    await fillRequiredFields(wrapper);

    await wrapper.get("form").trigger("submit");
    await flushPromises();

    expect(mocks.submitApplication).toHaveBeenCalledWith({
      businessName: "Demo Noodles",
      contactName: "Lin Mei",
      contactEmail: "mei@example.test",
      contactPhone: "0912345678",
      address: "1 Fengjia Road",
      district: "Xitun District",
      city: "臺中市",
      countryCode: "TW",
      latitude: 24.147736,
      longitude: 120.673648,
      planId: "trial",
      locale: "ms-MY",
    });
  });

  it("opens the success page without a link fragment when the server mailed it", async () => {
    mocks.store.applicationSecret = null;
    const wrapper = mount(ApplyView);
    await fillRequiredFields(wrapper);

    await wrapper.get("form").trigger("submit");
    await flushPromises();

    expect(mocks.push).toHaveBeenCalledWith({ path: "/success", hash: "" });
  });

  it("submits the selected market and stall and never sends a stale independent-shop stall", async () => {
    mocks.getMarkets.mockResolvedValue([
      { id: "market-1", name: "Fengjia Market" },
    ]);
    const wrapper = mount(ApplyView);
    await fillRequiredFields(wrapper);
    await wrapper.get('[data-testid="onboarding-market"]').setValue("market-1");
    await wrapper
      .get('[data-testid="onboarding-stall-number"]')
      .setValue("A-12");

    await wrapper.get("form").trigger("submit");
    await flushPromises();

    expect(mocks.submitApplication).toHaveBeenCalledWith(
      expect.objectContaining({ marketId: "market-1", stallNumber: "A-12" }),
    );

    mocks.submitApplication.mockClear();

    await wrapper.get('[data-testid="onboarding-market"]').setValue("");
    await wrapper.get("form").trigger("submit");
    await flushPromises();

    expect(mocks.submitApplication).toHaveBeenCalledWith(
      expect.not.objectContaining({ marketId: expect.anything() }),
    );
    expect(mocks.submitApplication).toHaveBeenCalledWith(
      expect.not.objectContaining({ stallNumber: expect.anything() }),
    );
  });
});

describe("ApplyView draft persistence", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.store.application = null;
    mocks.store.draft = null;
    mocks.getMarkets.mockResolvedValue([]);
  });

  it("saves the draft as the applicant edits, without the plan", async () => {
    const wrapper = mount(ApplyView);
    await wrapper
      .get('[data-testid="onboarding-business-name"]')
      .setValue("Demo Noodles");
    await wrapper
      .get('[data-testid="onboarding-latitude"]')
      .setValue("24.147736");

    expect(mocks.store.saveDraft).toHaveBeenLastCalledWith(
      expect.objectContaining({
        businessName: "Demo Noodles",
        latitude: 24.147736,
      }),
    );
    expect(mocks.store.saveDraft).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ planId: expect.anything() }),
    );
  });

  it("restores country, city and market, and the market survives its async load", async () => {
    mocks.store.draft = {
      businessName: "Demo Noodles",
      countryCode: "TW",
      city: "臺中市",
      marketId: "market-1",
      stallNumber: "A-12",
      latitude: 24.1,
      longitude: 120.6,
    };
    mocks.getMarkets.mockResolvedValue([
      { id: "market-1", name: "Fengjia Market" },
    ]);
    const wrapper = mount(ApplyView);
    await flushPromises();

    const value = (id: string) =>
      (
        wrapper.get(`[data-testid="${id}"]`).element as
          | HTMLInputElement
          | HTMLSelectElement
      ).value;
    expect(value("onboarding-business-name")).toBe("Demo Noodles");
    expect(value("onboarding-country")).toBe("TW");
    expect(value("onboarding-city")).toBe("臺中市");
    expect(value("onboarding-market")).toBe("market-1");
    expect(value("onboarding-stall-number")).toBe("A-12");
    expect(value("onboarding-latitude")).toBe("24.1");
    expect(mocks.getMarkets).toHaveBeenCalledWith({
      country: "TW",
      city: "臺中市",
    });
  });
});

it("labels the only forward button as a submit action", () => {
  const wrapper = mount(ApplyView);
  const button = wrapper.get('[data-testid="onboarding-submit"]');
  expect(button.attributes("type")).toBe("submit");
  expect(button.text()).toBe("apply.form.submit");
});

describe("Taichung spelling", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.store.application = null;
    mocks.store.draft = null;
    mocks.getMarkets.mockResolvedValue([]);
  });

  it("offers only one Taichung in the Taiwan city list", async () => {
    const wrapper = mount(ApplyView);
    await wrapper.get('[data-testid="onboarding-country"]').setValue("TW");
    const options = wrapper
      .get('[data-testid="onboarding-city"]')
      .findAll("option")
      .map((option) => option.text());
    expect(options).toContain("臺中市");
    expect(options).not.toContain("台中市");
  });

  it("shows a saved legacy 台中市 as the selectable 臺中市", async () => {
    mocks.store.draft = {
      countryCode: "TW",
      city: "台中市",
    };
    const wrapper = mount(ApplyView);
    await flushPromises();
    expect(
      (
        wrapper.get('[data-testid="onboarding-city"]')
          .element as HTMLSelectElement
      ).value,
    ).toBe("臺中市");
    expect(mocks.getMarkets).toHaveBeenCalledWith({
      country: "TW",
      city: "臺中市",
    });
    mocks.store.draft = null;
  });
});

describe("validation feedback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.store.application = null;
    mocks.store.draft = null;
    mocks.getMarkets.mockResolvedValue([]);
  });

  it("clears a field's error when that field changes, leaving the others", async () => {
    const wrapper = mount(ApplyView);
    await wrapper.get("form").trigger("submit");
    await flushPromises();
    expect(wrapper.text()).toContain("apply.validation.businessNameRequired");

    await wrapper
      .get('[data-testid="onboarding-business-name"]')
      .setValue("Demo Noodles");

    expect(wrapper.text()).not.toContain(
      "apply.validation.businessNameRequired",
    );
    expect(
      wrapper
        .get('[data-testid="onboarding-business-name"]')
        .attributes("aria-invalid"),
    ).toBeUndefined();
    expect(wrapper.text()).toContain("apply.validation.contactNameRequired");
  });

  it("moves focus to the first invalid field after a failed submit", async () => {
    const wrapper = mount(ApplyView, { attachTo: document.body });
    await wrapper.get("form").trigger("submit");
    await flushPromises();

    expect(document.activeElement).toBe(
      wrapper.get('[data-testid="onboarding-business-name"]').element,
    );
    wrapper.unmount();
  });

  it("uses the select-wording key for the city error", async () => {
    const wrapper = mount(ApplyView);
    await wrapper.get("form").trigger("submit");
    await flushPromises();
    expect(wrapper.text()).toContain("apply.validation.cityRequired");
    expect(mocks.submitApplication).not.toHaveBeenCalled();
  });
});

it("opens the manual coordinate fields when a submit finds none", async () => {
  mocks.store.draft = null;
  mocks.getMarkets.mockResolvedValue([]);
  const wrapper = mount(ApplyView);
  const details = () => wrapper.get("details").element as HTMLDetailsElement;
  expect(details().open).toBe(false);

  await wrapper.get("form").trigger("submit");
  await flushPromises();

  expect(details().open).toBe(true);
});

it("puts the address before coordinates", () => {
  const wrapper = mount(ApplyView);
  const controls = wrapper
    .findAll("input, select")
    .map((input) => input.attributes("data-testid"));
  expect(controls.indexOf("onboarding-address")).toBeLessThan(
    controls.indexOf("onboarding-latitude"),
  );
  expect(controls.indexOf("onboarding-country")).toBeLessThan(
    controls.indexOf("onboarding-latitude"),
  );
});
