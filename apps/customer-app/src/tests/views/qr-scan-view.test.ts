import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import QRScanView from "@/views/QRScanView.vue";

const reader = vi.hoisted(() => ({
  decodeFromStream: vi.fn(async () => undefined),
  reset: vi.fn(),
}));

vi.mock("@zxing/library", () => ({
  BrowserQRCodeReader: vi.fn(function () {
    return reader;
  }),
}));
vi.mock("vue-router", () => ({
  useRouter: () => ({ push: vi.fn(), back: vi.fn() }),
}));
vi.mock("vue-toastification", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}));
vi.mock("@/composables/useI18n", () => ({
  useI18n: () => ({ t: (key: string) => key, tWithParams: (k: string) => k }),
}));
vi.mock("@/services/menuApi", () => ({ menuApi: {} }));
vi.mock("@/services/signedQrApi", () => ({ signedQrApi: {} }));
vi.mock("@/components/AppBar.vue", () => ({
  default: { template: "<header><slot name='actions' /></header>" },
}));
vi.mock("@/components/ManualInputModal.vue", () => ({
  default: { template: "<div />" },
}));

const getUserMedia = vi.fn();
const stop = vi.fn();
const stream = {
  getTracks: () => [{ stop }],
  getVideoTracks: () => [{ getCapabilities: () => ({}) }],
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const mountView = async () => {
  const wrapper = mount(QRScanView);
  await flushPromises();
  return wrapper;
};
const refused = (name: string) => Object.assign(new Error(name), { name });

describe("QRScanView", () => {
  it.each([
    ["NotAllowedError", "denied"],
    ["NotFoundError", "notFound"],
    ["NotReadableError", "inUse"],
    ["NotSupportedError", "unsupported"],
    ["OverconstrainedError", "failed"],
  ])("says what is wrong on %s", async (name, reason) => {
    getUserMedia.mockRejectedValue(refused(name));

    const wrapper = await mountView();

    const problem = wrapper.get('[data-testid="camera-problem"]');
    expect(problem.text()).toContain(`qrScanView.camera.${reason}.title`);
    expect(problem.text()).toContain(`qrScanView.camera.${reason}.help`);
    expect(reader.decodeFromStream).not.toHaveBeenCalled();
    expect(wrapper.find('[data-testid="scan-manual-input"]').exists()).toBe(
      true,
    );
  });

  it("starts scanning after a retry that gets the camera", async () => {
    getUserMedia.mockRejectedValueOnce(refused("NotReadableError"));
    getUserMedia.mockResolvedValue(stream);

    const wrapper = await mountView();
    await wrapper.get('[data-testid="camera-retry"]').trigger("click");
    await flushPromises();

    expect(getUserMedia).toHaveBeenCalledTimes(2);
    expect(reader.decodeFromStream).toHaveBeenCalledExactlyOnceWith(
      stream,
      wrapper.get("video").element,
      expect.any(Function),
    );
    expect(wrapper.find('[data-testid="camera-problem"]').exists()).toBe(false);
    wrapper.unmount();
    expect(reader.reset).toHaveBeenCalledOnce();
    expect(stop).toHaveBeenCalledOnce();
  });

  it("releases the camera when permission arrives after leaving", async () => {
    getUserMedia.mockResolvedValue(stream);
    const wrapper = mount(QRScanView);
    wrapper.unmount();
    await flushPromises();
    expect(reader.decodeFromStream).not.toHaveBeenCalled();
    expect(stop).toHaveBeenCalledOnce();
  });
});
