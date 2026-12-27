// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick, ref } from "vue";
import { mount, type VueWrapper } from "@vue/test-utils";
import { UserRole } from "@/types";
import TrialExpiredModal from "./TrialExpiredModal.vue";

const isTrialExpired = ref(true);
const user = ref<{ role: UserRole } | null>({ role: UserRole.OWNER });

vi.mock("@makanmasak/shared/composables/useModuleAccess", () => ({
  useModuleAccess: () => ({ isTrialExpired }),
}));
vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({ user: user.value }),
}));
vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (k: string) => k }) }));

// Shared refs drive every live instance, so leftovers would open as well.
const mounted: VueWrapper[] = [];

function mountModal() {
  const wrapper = mount(TrialExpiredModal, {
    global: {
      stubs: {
        teleport: true,
        "router-link": { template: "<a><slot /></a>" },
      },
    },
  });
  mounted.push(wrapper);
  return wrapper;
}

const isOpen = (wrapper: VueWrapper) =>
  wrapper.find('[role="dialog"][aria-modal="true"]').exists();

describe("TrialExpiredModal", () => {
  afterEach(() => {
    mounted.splice(0).forEach((w) => w.unmount());
  });

  beforeEach(() => {
    sessionStorage.clear();
    isTrialExpired.value = true;
    user.value = { role: UserRole.OWNER };
  });

  it("opens for an owner whose trial has expired", async () => {
    const wrapper = mountModal();
    await nextTick();
    expect(isOpen(wrapper)).toBe(true);
  });

  it("opens when the plan arrives after the page", async () => {
    isTrialExpired.value = false;
    const wrapper = mountModal();
    await nextTick();
    expect(isOpen(wrapper)).toBe(false);

    isTrialExpired.value = true;
    await nextTick();
    expect(isOpen(wrapper)).toBe(true);
  });

  it.each(["trial-expired-modal-continue", "trial-expired-modal-action"])(
    "stays closed in this login session after %s",
    async (testid) => {
      const wrapper = mountModal();
      await nextTick();
      await wrapper.get(`[data-testid="${testid}"]`).trigger("click");
      expect(isOpen(wrapper)).toBe(false);
      expect(sessionStorage.getItem("trial_expired_modal_seen")).toBe("1");

      const reloaded = mountModal();
      await nextTick();
      expect(isOpen(reloaded)).toBe(false);
    },
  );

  it.each([
    ["trial still running", () => (isTrialExpired.value = false)],
    ["not an owner", () => (user.value = { role: UserRole.CHEF })],
  ])("stays closed when %s", async (_label, arrange) => {
    arrange();
    const wrapper = mountModal();
    await nextTick();
    expect(isOpen(wrapper)).toBe(false);
  });
});
