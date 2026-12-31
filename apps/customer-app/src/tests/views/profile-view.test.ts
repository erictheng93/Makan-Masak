import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ProfileView from "@/views/ProfileView.vue";
import { customerIdentityApi } from "@/services/customerIdentityApi";
import { customerOrderApi } from "@/services/customerOrderApi";

const { confirm, logout } = vi.hoisted(() => ({
  confirm: vi.fn(),
  logout: vi.fn(),
}));
vi.mock("vue-router", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@makanmasak/shared/composables/useConfirmModal", () => ({
  useConfirmModal: () => ({ confirm }),
}));
vi.mock("@/composables/useI18n", () => ({
  useI18n: () => ({ t: (key: string) => key }),
}));
vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({
    isAuthenticated: true,
    checkAuth: vi.fn(async () => true),
    logout,
  }),
}));
vi.mock("@/services/customerOrderApi", () => ({
  customerOrderApi: { getMyProfile: vi.fn() },
}));
vi.mock("@/services/customerIdentityApi", () => ({
  customerIdentityApi: { getMe: vi.fn(), updatePreferences: vi.fn() },
}));
const child = vi.hoisted(() => ({ default: { template: "<div />" } }));
vi.mock("@/components/AppBar.vue", () => child);
vi.mock("@/components/LanguageSwitcher.vue", () => child);
vi.mock("@/components/follow/FollowingList.vue", () => child);
vi.mock("@/components/follow/FavoriteDishesList.vue", () => child);
vi.mock("@/components/settings/NotificationSettingsCard.vue", () => child);

const preferences = { waitingListOptIn: true, dietaryTags: [] };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(customerOrderApi.getMyProfile).mockResolvedValue({
    id: "c1",
    username: "mei",
    fullName: "Mei",
    role: 5,
  } as never);
  vi.mocked(customerIdentityApi.getMe).mockResolvedValue({
    preferences,
  } as never);
});

const mountProfile = async () => {
  const wrapper = mount(ProfileView, {
    global: { stubs: { RouterLink: true } },
  });
  await flushPromises();
  return wrapper;
};
const toggle = (wrapper: Awaited<ReturnType<typeof mountProfile>>) =>
  wrapper.get('[data-testid="waiting-list-toggle"]');

describe("ProfileView", () => {
  it("saves the waiting-list switch as soon as it is flipped", async () => {
    vi.mocked(customerIdentityApi.updatePreferences).mockImplementation(
      async (next) => next as never,
    );
    const wrapper = await mountProfile();

    await toggle(wrapper).setValue(false);
    await flushPromises();

    expect(customerIdentityApi.updatePreferences).toHaveBeenCalledOnce();
    expect(customerIdentityApi.updatePreferences).toHaveBeenCalledWith(
      expect.objectContaining({ waitingListOptIn: false }),
    );
    expect(wrapper.text()).toContain("notifications.saved");
  });

  it("puts the switch back when saving fails", async () => {
    vi.mocked(customerIdentityApi.updatePreferences).mockRejectedValue(
      new Error("offline"),
    );
    const wrapper = await mountProfile();

    await toggle(wrapper).setValue(false);
    await flushPromises();

    expect((toggle(wrapper).element as HTMLInputElement).checked).toBe(true);
    expect(wrapper.text()).toContain("notifications.saveFailed");
  });

  it("sends one logout however often the button is tapped", async () => {
    confirm.mockResolvedValue(true);
    logout.mockReturnValue(new Promise(() => {}));
    const wrapper = await mountProfile();
    const button = wrapper
      .findAll("button")
      .find((b) => b.text() === "profile.logoutAccount")!;

    await button.trigger("click");
    await flushPromises();
    await button.trigger("click");
    await flushPromises();

    expect(button.attributes("disabled")).toBeDefined();
    expect(logout).toHaveBeenCalledOnce();
  });

  it("offers a retry when the profile cannot be loaded", async () => {
    vi.mocked(customerOrderApi.getMyProfile).mockRejectedValueOnce(
      new Error("offline"),
    );
    const wrapper = await mountProfile();

    await wrapper.get('[data-testid="load-error-retry"]').trigger("click");
    await flushPromises();

    expect(customerOrderApi.getMyProfile).toHaveBeenCalledTimes(2);
    expect(wrapper.text()).toContain("Mei");
  });
});
