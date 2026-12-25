import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SignedOrderEntryView from "@/views/SignedOrderEntryView.vue";
import { prepareMenu } from "@/services/prefetchMenu";
import { signedQrApi } from "@/services/signedQrApi";

const routerReplace = vi.hoisted(() => vi.fn());
const route = vi.hoisted(() => ({
  fullPath:
    "/order?t=seat&r=restaurant-1&d=10&n=VIP-1&v=4&f=2&sig=0123456789abcdef",
}));

vi.mock("vue-router", () => ({
  useRoute: () => route,
  useRouter: () => ({ replace: routerReplace }),
}));

vi.mock("@/composables/useI18n", () => ({
  useI18n: () => ({
    t: (key: string) =>
      key === "toast.qrSignatureInvalid"
        ? "此 QR Code 已過期或簽章無效，請重新掃描桌上的 QR Code。"
        : key,
  }),
}));

vi.mock("@/services/signedQrApi", () => ({
  signedQrApi: {
    verify: vi.fn(),
  },
}));

vi.mock("@/services/prefetchMenu", () => ({ prepareMenu: vi.fn() }));

describe("SignedOrderEntryView", () => {
  beforeEach(() => {
    routerReplace.mockReset();
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("verifies the signed QR and redirects a seat to its table menu", async () => {
    vi.mocked(signedQrApi.verify).mockResolvedValue({
      valid: true,
      type: "seat",
      restaurantId: "restaurant-1",
      tableId: 10,
      tableNumber: "A1",
      seatId: 21,
      seatNumber: "VIP-1",
      formatVersion: 2,
    });

    mount(SignedOrderEntryView);
    await flushPromises();

    expect(signedQrApi.verify).toHaveBeenCalledWith(
      "seat",
      `${window.location.origin}${route.fullPath}`,
    );
    expect(localStorage.getItem("makanmakan_table_qr:restaurant-1:10")).toBe(
      `${window.location.origin}${route.fullPath}`,
    );
    expect(routerReplace).toHaveBeenCalledWith({
      name: "RestaurantMenu",
      params: {
        restaurantId: "restaurant-1",
        tableId: 10,
      },
      // seatNumber travels with the id: "VIP-1" is what the sticker says, and
      // it is the only value the menu may render. Deriving a label from the id
      // (21) would print a number matching no seat in the venue.
      query: {
        seatId: "21",
        seatNumber: "VIP-1",
      },
    });
  });

  it("gets the table's menu ready while the server checks the code", async () => {
    vi.mocked(signedQrApi.verify).mockReturnValue(new Promise(() => {}));

    mount(SignedOrderEntryView);
    await flushPromises();

    expect(prepareMenu).toHaveBeenCalledExactlyOnceWith("restaurant-1", 10);
    expect(routerReplace).not.toHaveBeenCalled();
  });

  it("asks for no menu when the link is not a table code", async () => {
    const signedLink = route.fullPath;
    route.fullPath = "/order?t=seat&r=restaurant-1";

    const wrapper = mount(SignedOrderEntryView);
    await flushPromises();
    route.fullPath = signedLink;

    expect(wrapper.text()).toContain("toast.qrProcessError");
    expect(prepareMenu).not.toHaveBeenCalled();
    expect(signedQrApi.verify).not.toHaveBeenCalled();
  });

  it("blocks a tampered signed QR link and shows the error screen", async () => {
    vi.mocked(signedQrApi.verify).mockRejectedValue(
      new Error("此 QR Code 已過期或簽章無效，請重新掃描桌上的 QR Code。"),
    );

    const wrapper = mount(SignedOrderEntryView);
    await flushPromises();

    expect(signedQrApi.verify).toHaveBeenCalledWith(
      "seat",
      `${window.location.origin}${route.fullPath}`,
    );
    expect(routerReplace).not.toHaveBeenCalled();
    expect(
      localStorage.getItem("makanmakan_table_qr:restaurant-1:10"),
    ).toBeNull();
    expect(wrapper.text()).toContain("toast.qrValidationFailed");
    expect(wrapper.text()).toContain("toast.qrProcessError");
    expect(wrapper.text()).not.toContain("Invalid QR signature");
  });
});
