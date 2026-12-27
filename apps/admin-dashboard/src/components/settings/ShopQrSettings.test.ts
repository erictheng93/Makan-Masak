// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import ShopQrSettings from "./ShopQrSettings.vue";

const { get, toPrintableDataUrl, toast } = vi.hoisted(() => ({
  get: vi.fn(),
  toPrintableDataUrl: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/i18n", () => ({
  useI18n: () => ({ t: (key: string) => key }),
}));
vi.mock("vue-toastification", () => ({ useToast: () => toast }));
vi.mock("@/services/api", () => ({
  api: { get, put: vi.fn(), post: vi.fn() },
}));
vi.mock("@/utils/qrPrintSheet", () => ({
  toPrintableDataUrl,
  printQRCodeSheet: vi.fn(),
}));

const enabledShop = {
  data: {
    data: {
      enabled: true,
      qrCode: "SHOP-rest-1-1",
      qrUrl: "https://example.test/s/1",
      qrCodeImageUrl: null,
      version: 1,
      settings: {},
    },
  },
};

const mountSection = async () => {
  const wrapper = mount(ShopQrSettings, {
    props: { restaurantId: "rest-1", canEnable: true },
  });
  await flushPromises();
  return wrapper;
};

describe("ShopQrSettings", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    toPrintableDataUrl.mockResolvedValue("data:image/png;base64,AA==");
  });

  it("says that loading failed instead of showing shop ordering as off", async () => {
    get.mockRejectedValueOnce(new Error("offline"));
    const wrapper = await mountSection();

    expect(wrapper.find('[data-testid="shop-mode-switch"]').exists()).toBe(
      false,
    );
    const alert = wrapper.get('[role="alert"]');
    expect(alert.text()).toContain("settings.loadFailed");

    get.mockResolvedValueOnce(enabledShop);
    await alert.get("button").trigger("click");
    await flushPromises();

    expect(get).toHaveBeenCalledTimes(2);
    expect(get).toHaveBeenCalledWith("/restaurants/rest-1/qr/shop");
    const toggle = wrapper.get<HTMLInputElement>(
      '[data-testid="shop-mode-switch"]',
    );
    expect(toggle.element.checked).toBe(true);
  });

  it("says so when the QR picture cannot be drawn", async () => {
    get.mockResolvedValueOnce(enabledShop);
    toPrintableDataUrl.mockRejectedValueOnce(new Error("chunk missing"));
    const wrapper = await mountSection();

    expect(toast.error).toHaveBeenCalledWith("settings.alerts.generateFailed");
    // The link itself can still be copied.
    expect(wrapper.text()).toContain("https://example.test/s/1");
  });
});
