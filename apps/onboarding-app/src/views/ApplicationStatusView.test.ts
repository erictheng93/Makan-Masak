import { reactive } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const route = {
    params: { applicationId: "app-123" },
    hash: "#tracking-secret",
  };
  return {
    route,
    useRoute: vi.fn(() => route),
    push: vi.fn(),
    getApplication: vi.fn(),
  };
});

vi.mock("vue-router", () => ({
  RouterLink: { props: ["to"], template: '<a :href="to"><slot /></a>' },
  useRoute: mocks.useRoute,
  useRouter: () => ({ push: mocks.push }),
}));

vi.mock("@/i18n", () => ({
  useI18n: () => ({ t: (key: string) => key }),
}));

vi.mock("@/services/api", () => {
  class MockApiError extends Error {
    code: string;

    constructor(message: string, code: string) {
      super(message);
      this.code = code;
    }
  }

  return {
    ApiError: MockApiError,
    onboardingApi: { getApplication: mocks.getApplication },
  };
});

import ApplicationStatusView from "./ApplicationStatusView.vue";
import { ApiError } from "@/services/api";

const application = (status: string, rejectionReason?: string) => ({
  id: "app-123",
  businessName: "Demo Noodles",
  contactName: "Lin Mei",
  contactEmail: "mei@example.com",
  address: "1 Fengjia Road",
  district: "Xitun District",
  city: "Taichung City",
  latitude: 24.147736,
  longitude: 120.673648,
  planId: "standard",
  assignedSubdomain: "demo-noodles",
  status,
  createdAt: "2026-09-15T00:00:00.000Z",
  rejectionReason,
});

describe("ApplicationStatusView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.route.params.applicationId = "app-123";
    mocks.route.hash = "#tracking-secret";
  });

  it.each(["submitted", "provisioning", "completed"])(
    "loads and displays a %s application",
    async (status) => {
      mocks.getApplication.mockResolvedValue(application(status));

      const wrapper = mount(ApplicationStatusView);
      await flushPromises();

      expect(mocks.getApplication).toHaveBeenCalledWith(
        "app-123",
        "tracking-secret",
      );
      expect(wrapper.text()).toContain(`status.labels.${status}`);
    },
  );

  it("refreshes a changed tracking link and ignores a late previous response", async () => {
    const route = reactive({
      ...mocks.route,
      params: { ...mocks.route.params },
    });
    mocks.useRoute.mockReturnValueOnce(route);
    let finish!: (value: ReturnType<typeof application>) => void;
    mocks.getApplication.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    mocks.getApplication.mockResolvedValueOnce({
      ...application("completed"),
      businessName: "Second shop",
    });
    const wrapper = mount(ApplicationStatusView);
    await flushPromises();
    route.params.applicationId = "app-456";
    route.hash = "#new-secret";
    await flushPromises();
    expect(mocks.getApplication).toHaveBeenLastCalledWith(
      "app-456",
      "new-secret",
    );
    finish(application("submitted"));
    await flushPromises();
    expect(wrapper.text()).toContain("Second shop");
    expect(wrapper.text()).not.toContain("Demo Noodles");
    wrapper.unmount();
  });

  it("tells the owner of a completed application how to sign in", async () => {
    mocks.getApplication.mockResolvedValue(application("completed"));

    const wrapper = mount(ApplicationStatusView);
    await flushPromises();

    expect(
      wrapper.get('[data-testid="onboarding-status-completed-hint"]').text(),
    ).toBe("status.completedHint");
  });

  it("shows no sign-in hint before the application is completed", async () => {
    mocks.getApplication.mockResolvedValue(application("submitted"));

    const wrapper = mount(ApplicationStatusView);
    await flushPromises();

    expect(
      wrapper.find('[data-testid="onboarding-status-completed-hint"]').exists(),
    ).toBe(false);
  });

  it("displays the rejection reason for a rejected application", async () => {
    mocks.getApplication.mockResolvedValue(
      application("rejected", "Please provide your business registration."),
    );

    const wrapper = mount(ApplicationStatusView);
    await flushPromises();

    expect(wrapper.text()).toContain("status.labels.rejected");
    expect(wrapper.text()).toContain(
      "Please provide your business registration.",
    );
  });

  it("does not fetch when the tracking secret is absent from the fragment", async () => {
    mocks.route.hash = "";

    const wrapper = mount(ApplicationStatusView);
    await flushPromises();

    expect(mocks.getApplication).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain("status.error.missingLink");
  });

  it("shows an invalid-link error for a rejected secret", async () => {
    mocks.getApplication.mockRejectedValue(
      new ApiError(
        "Application secret is required",
        "APPLICATION_SECRET_REQUIRED",
      ),
    );

    const wrapper = mount(ApplicationStatusView);
    await flushPromises();

    expect(wrapper.text()).toContain("status.error.invalidLink");
    expect(
      wrapper.get('[data-testid="status-find-application"]').attributes("href"),
    ).toBe("/find-application");
  });

  it("offers no resend link when the service, not the link, failed", async () => {
    mocks.getApplication.mockRejectedValue(new ApiError("down", "GET_FAILED"));

    const wrapper = mount(ApplicationStatusView);
    await flushPromises();

    expect(wrapper.text()).toContain("status.error.unavailable");
    expect(
      wrapper.find('[data-testid="status-find-application"]').exists(),
    ).toBe(false);
  });

  it("treats an unknown application id as an invalid link", async () => {
    mocks.getApplication.mockRejectedValue(
      new ApiError("Application not found", "NOT_FOUND"),
    );

    const wrapper = mount(ApplicationStatusView);
    await flushPromises();

    expect(wrapper.text()).toContain("status.error.invalidLink");
  });

  it.each([
    ["pending", "clock"],
    ["submitted", "clock"],
    ["approved", "success"],
    ["provisioning", "clock"],
    ["completed", "success"],
    ["rejected", "rejected"],
  ])("uses a truthful icon for %s", async (status, icon) => {
    mocks.getApplication.mockResolvedValue(application(status));
    const wrapper = mount(ApplicationStatusView);
    await flushPromises();
    expect(
      wrapper.get("[data-status-icon]").attributes("data-status-icon"),
    ).toBe(icon);
    expect(wrapper.get('[role="status"]').text()).toContain(
      `status.labels.${status}`,
    );
  });

  it("does not show a completion icon for an invalid status link", async () => {
    mocks.route.hash = "";
    const wrapper = mount(ApplicationStatusView);
    await flushPromises();
    expect(
      wrapper.get("[data-status-icon]").attributes("data-status-icon"),
    ).toBe("error");
  });

  it("shows a loading icon while the status request is pending", async () => {
    mocks.route.hash = "#tracking-secret";
    let finish!: (value: ReturnType<typeof application>) => void;
    mocks.getApplication.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const wrapper = mount(ApplicationStatusView);
    await wrapper.vm.$nextTick();
    expect(
      wrapper.get("[data-status-icon]").attributes("data-status-icon"),
    ).toBe("loading");
    expect(wrapper.get('[role="status"]').text()).toBe("status.loading");
    finish(application("pending"));
    await flushPromises();
    wrapper.unmount();
  });
});
