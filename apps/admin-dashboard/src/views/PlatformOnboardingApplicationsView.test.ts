// @vitest-environment jsdom

import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PlatformOnboardingApplicationsView from "./PlatformOnboardingApplicationsView.vue";
import {
  onboardingApplicationsService,
  type OnboardingApplication,
} from "@/services/onboardingApplicationsService";

vi.mock("@/i18n", () => ({
  // useDateFormatter reads `locale` as well as `t`; a mock without it throws
  // inside every row's formatDate and the render silently aborts.
  useI18n: () => ({
    t: (key: string, params?: Record<string, string>) =>
      params ? `${key} ${Object.values(params).join(" ")}` : key,
    locale: { value: "zh-TW" },
  }),
}));

vi.mock("@/composables/useDateFormatter", () => ({
  useDateFormatter: () => ({
    formatDateTime: (date: Date) => date.toISOString(),
  }),
}));

vi.mock("@/services/onboardingApplicationsService", () => ({
  onboardingApplicationsService: {
    list: vi.fn(),
    auditEvents: vi.fn(),
    approve: vi.fn(),
    regenerateSetupLink: vi.fn(),
    reject: vi.fn(),
    purge: vi.fn(),
    createForOwner: vi.fn(),
  },
  ONBOARDING_APPLICATIONS_CHANGED: "onboarding-applications:changed",
  ONBOARDING_POLL_INTERVAL_MS: 60_000,
}));

vi.mock("@/services/marketsService", () => ({
  marketsService: {
    listMarkets: vi.fn(async () => [
      { id: "m-tc", name: "逢甲夜市", city: "台中市" },
      { id: "m-kl", name: "Jalan Alor", city: "Kuala Lumpur" },
    ]),
  },
}));

const SETUP_LINK =
  "https://admin.example.test/reset-password?token=setup-token";
const FRESH_LINK =
  "https://admin.example.test/reset-password?token=fresh-token";

function buildApplication(
  overrides: Partial<OnboardingApplication> = {},
): OnboardingApplication {
  return {
    id: "APP-1",
    businessName: "Laksa Shop",
    contactName: "Tan Mei",
    contactEmail: "tan@example.test",
    contactPhone: "0912345678",
    planId: "trial",
    latitude: 24.147736,
    longitude: 120.673648,
    assignedSubdomain: "laksa",
    status: "submitted",
    createdAt: "2026-06-01T00:00:00.000Z",
    updatedAt: "2026-06-01T00:00:00.000Z",
    ...overrides,
  };
}

function buildOwnerAccount(overrides = {}) {
  return {
    restaurantId: "restaurant-1",
    userId: "owner-1",
    username: "tan",
    setupPasswordLink: SETUP_LINK,
    setupPasswordExpiresAt: "2099-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function buildDelivery(overrides = {}) {
  return {
    id: "delivery-1",
    channel: "manual" as const,
    status: "pending" as const,
    recipientEmail: "tan@example.test",
    recipientName: "Tan Mei",
    setupPasswordExpiresAt: "2099-01-01T00:00:00.000Z",
    ...overrides,
  };
}

// Approve provisions a real tenant, so the row button only opens a dialog.
async function approveRow(wrapper: ReturnType<typeof mount>, id: string) {
  await wrapper
    .get(`[data-testid="approve-onboarding-${id}"]`)
    .trigger("click");
  await wrapper
    .get('[data-testid="approve-onboarding-dialog"] form')
    .trigger("submit");
}

function mockList(applications: OnboardingApplication[]) {
  vi.mocked(onboardingApplicationsService.list).mockResolvedValue({
    applications,
    total: applications.length,
    page: 1,
    limit: 50,
  });
}

describe("PlatformOnboardingApplicationsView", () => {
  const writeText = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    writeText.mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    mockList([buildApplication()]);
    vi.mocked(onboardingApplicationsService.auditEvents).mockResolvedValue([]);
    vi.mocked(onboardingApplicationsService.approve).mockResolvedValue({
      tenantId: "T-1",
      subdomain: "laksa",
      ownerAccount: buildOwnerAccount(),
      credentialDelivery: buildDelivery(),
      status: "completed",
    });
    vi.mocked(onboardingApplicationsService.reject).mockResolvedValue({
      status: "rejected",
    });
    vi.mocked(
      onboardingApplicationsService.regenerateSetupLink,
    ).mockResolvedValue({
      ownerAccount: buildOwnerAccount({
        setupPasswordLink: FRESH_LINK,
        setupPasswordExpiresAt: "2099-02-01T00:00:00.000Z",
      }),
      credentialDelivery: buildDelivery({ id: "delivery-2" }),
    });
  });

  it("loads onboarding applications and filters by submitted status by default", async () => {
    const wrapper = mount(PlatformOnboardingApplicationsView);
    await flushPromises();

    expect(onboardingApplicationsService.list).toHaveBeenCalledWith({
      status: "submitted",
      page: 1,
      limit: 50,
    });
    expect(wrapper.text()).toContain("Laksa Shop");
  });

  it("pages to applications beyond the first 50", async () => {
    vi.mocked(onboardingApplicationsService.list).mockResolvedValue({
      applications: [buildApplication()],
      total: 51,
      page: 1,
      limit: 50,
    });
    const wrapper = mount(PlatformOnboardingApplicationsView);
    await flushPromises();

    await wrapper.get('[data-testid="onboarding-next-page"]').trigger("click");
    await flushPromises();

    expect(onboardingApplicationsService.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 2 }),
    );
    wrapper.unmount();
  });

  it("shows a chronological application audit trail with actor and reason", async () => {
    vi.mocked(onboardingApplicationsService.auditEvents).mockResolvedValue([
      {
        id: "evt-0",
        eventType: "submitted",
        actorId: null,
        actorEmail: null,
        metadata: null,
        createdAtMs: Date.parse("2026-06-01T12:00:00.000Z"),
      },
      {
        id: "evt-1a",
        eventType: "approved",
        actorId: "admin-1",
        actorEmail: "admin@example.test",
        metadata: null,
        createdAtMs: Date.parse("2026-06-02T11:00:00.000Z"),
      },
      {
        id: "evt-1",
        eventType: "rejected",
        actorId: "admin-1",
        actorEmail: "admin@example.test",
        metadata: { reason: "Duplicate application" },
        createdAtMs: Date.parse("2026-06-02T12:00:00.000Z"),
      },
    ]);
    const wrapper = mount(PlatformOnboardingApplicationsView);
    await flushPromises();

    await wrapper.get('[data-testid="audit-events-APP-1"]').trigger("click");
    await flushPromises();

    expect(onboardingApplicationsService.auditEvents).toHaveBeenCalledWith(
      "APP-1",
    );
    expect(
      wrapper.get('[data-testid="onboarding-audit-dialog"]').text(),
    ).toContain("admin@example.test");
    expect(
      wrapper.get('[data-testid="onboarding-audit-dialog"]').text(),
    ).toContain("platformOnboarding.audit.submitted");
    expect(
      wrapper.get('[data-testid="onboarding-audit-dialog"]').text(),
    ).toContain("platformOnboarding.audit.approved");
    expect(
      wrapper.get('[data-testid="onboarding-audit-reason"]').text(),
    ).toContain("Duplicate application");
  });

  it("refreshes the list in the background while the page stays open", async () => {
    vi.useFakeTimers();
    try {
      const wrapper = mount(PlatformOnboardingApplicationsView);
      await flushPromises();
      expect(onboardingApplicationsService.list).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(60_000);
      expect(onboardingApplicationsService.list).toHaveBeenCalledTimes(2);

      wrapper.unmount();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(onboardingApplicationsService.list).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("tells the sidebar badge to recount after approving", async () => {
    const onChanged = vi.fn();
    window.addEventListener("onboarding-applications:changed", onChanged);
    try {
      const wrapper = mount(PlatformOnboardingApplicationsView);
      await flushPromises();
      expect(onChanged).not.toHaveBeenCalled();

      await approveRow(wrapper, "APP-1");
      await flushPromises();

      expect(onChanged).toHaveBeenCalledOnce();
      wrapper.unmount();
    } finally {
      window.removeEventListener("onboarding-applications:changed", onChanged);
    }
  });

  it("approves an application and shows the handoff", async () => {
    const wrapper = mount(PlatformOnboardingApplicationsView);
    await flushPromises();

    await approveRow(wrapper, "APP-1");
    await flushPromises();

    expect(onboardingApplicationsService.approve).toHaveBeenCalledWith("APP-1");
    expect(onboardingApplicationsService.list).toHaveBeenCalledTimes(2);
    expect(wrapper.get('[data-testid="owner-handoff-username"]').text()).toBe(
      "tan",
    );
    expect(wrapper.get('[data-testid="owner-handoff-setup-link"]').text()).toBe(
      SETUP_LINK,
    );
  });

  it("allows approving submitted applications in the managed onboarding flow", async () => {
    mockList([
      buildApplication({
        id: "APP-2",
        businessName: "Nasi Lemak Shop",
        planId: "standard",
        latitude: null,
        longitude: null,
      }),
    ]);

    const wrapper = mount(PlatformOnboardingApplicationsView);
    await flushPromises();

    const approveButton = wrapper.get(
      '[data-testid="approve-onboarding-APP-2"]',
    );
    expect(approveButton.attributes("disabled")).toBeUndefined();
    expect(wrapper.get('[data-testid="approvable-count"]').text()).toBe("1");

    await approveButton.trigger("click");
    await wrapper
      .get('[data-testid="approve-onboarding-dialog"] form')
      .trigger("submit");
    await flushPromises();

    expect(onboardingApplicationsService.approve).toHaveBeenCalledWith("APP-2");
  });

  it("copies the owner username and setup link for handing over", async () => {
    const wrapper = mount(PlatformOnboardingApplicationsView);
    await flushPromises();
    await approveRow(wrapper, "APP-1");
    await flushPromises();

    const copyUsername = wrapper.get('[data-testid="copy-owner-username"]');
    await copyUsername.trigger("click");
    await flushPromises();
    expect(writeText).toHaveBeenCalledWith("tan");

    const copyLink = wrapper.get('[data-testid="copy-owner-setup-link"]');
    await copyLink.trigger("click");
    await flushPromises();
    expect(writeText).toHaveBeenLastCalledWith(SETUP_LINK);
  });

  it("reports a clipboard failure instead of claiming the copy worked", async () => {
    writeText.mockRejectedValue(new Error("denied"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    const wrapper = mount(PlatformOnboardingApplicationsView);
    await flushPromises();
    await approveRow(wrapper, "APP-1");
    await flushPromises();

    await wrapper.get('[data-testid="copy-owner-setup-link"]').trigger("click");
    await flushPromises();

    expect(writeText).toHaveBeenCalledOnce();
    expect(wrapper.get('[data-testid="onboarding-error"]').text()).toContain(
      "platformOnboarding.errors.copy",
    );
  });

  it("shows how the credentials were delivered, including a failed email", async () => {
    vi.mocked(onboardingApplicationsService.approve).mockResolvedValue({
      tenantId: "T-1",
      ownerAccount: buildOwnerAccount(),
      credentialDelivery: buildDelivery({
        channel: "email",
        status: "failed",
        errorMessage: "ONBOARDING_NOTIFICATION_EMAIL binding is not configured",
      }),
      status: "completed",
    });

    const wrapper = mount(PlatformOnboardingApplicationsView);
    await flushPromises();
    await approveRow(wrapper, "APP-1");
    await flushPromises();

    const delivery = wrapper.get('[data-testid="owner-handoff-delivery"]');
    expect(delivery.text()).toContain(
      "ONBOARDING_NOTIFICATION_EMAIL binding is not configured",
    );
  });

  describe.each([
    ["email", "sent", "handoff.sentNote tan@example.test"],
    ["email", "failed", "handoff.manualNote"],
    ["email", "pending", "handoff.manualNote"],
    ["manual", "pending", "handoff.manualNote"],
  ] as const)("owner note for %s delivery %s", (channel, status, note) => {
    it("matches the recorded delivery on approve and on regenerate", async () => {
      const delivery = buildDelivery({ channel, status });
      vi.mocked(onboardingApplicationsService.approve).mockResolvedValue({
        tenantId: "T-1",
        ownerAccount: buildOwnerAccount({
          setupPasswordExpiresAt: "2020-01-01T00:00:00.000Z",
        }),
        credentialDelivery: delivery,
        status: "completed",
      });
      const wrapper = mount(PlatformOnboardingApplicationsView);
      await flushPromises();
      await approveRow(wrapper, "APP-1");
      await flushPromises();

      const noteText = () =>
        wrapper.get('[data-testid="owner-handoff-note"]').text();
      expect(noteText()).toBe(`platformOnboarding.${note}`);
      expect(
        wrapper.get('[data-testid="owner-handoff-delivery"]').text(),
      ).toContain(`platformOnboarding.deliveryStatus.${status}`);

      // Regeneration replaces the delivery and must re-derive the note.
      vi.mocked(
        onboardingApplicationsService.regenerateSetupLink,
      ).mockResolvedValue({
        ownerAccount: buildOwnerAccount({
          setupPasswordExpiresAt: "2020-01-01T00:00:00.000Z",
        }),
        credentialDelivery: delivery,
      });
      await wrapper
        .get('[data-testid="regenerate-setup-link"]')
        .trigger("click");
      await wrapper
        .get('[data-testid="confirm-regenerate-setup-link"]')
        .trigger("click");
      await flushPromises();
      expect(noteText()).toBe(`platformOnboarding.${note}`);
    });
  });

  it("reopens the handoff for a completed application without provisioning again", async () => {
    mockList([
      buildApplication({ id: "APP-3", status: "completed", tenantId: "T-3" }),
    ]);

    const wrapper = mount(PlatformOnboardingApplicationsView);
    await flushPromises();

    expect(
      wrapper.find('[data-testid="approved-owner-account"]').exists(),
    ).toBe(false);
    expect(
      wrapper
        .get('[data-testid="approve-onboarding-APP-3"]')
        .attributes("disabled"),
    ).toBeDefined();

    await wrapper.get('[data-testid="owner-handoff-APP-3"]').trigger("click");
    await flushPromises();

    expect(onboardingApplicationsService.approve).toHaveBeenCalledOnce();
    expect(onboardingApplicationsService.approve).toHaveBeenCalledWith("APP-3");
    // Reopening only reads the handoff back; it does not refresh the list.
    expect(onboardingApplicationsService.list).toHaveBeenCalledOnce();
    expect(wrapper.get('[data-testid="owner-handoff-setup-link"]').text()).toBe(
      SETUP_LINK,
    );

    await wrapper
      .get('[data-testid="dismiss-approved-owner-account"]')
      .trigger("click");
    expect(
      wrapper.find('[data-testid="approved-owner-account"]').exists(),
    ).toBe(false);
  });

  it("does not offer the handoff button before an application is completed", async () => {
    const wrapper = mount(PlatformOnboardingApplicationsView);
    await flushPromises();

    expect(wrapper.find('[data-testid="owner-handoff-APP-1"]').exists()).toBe(
      false,
    );
  });

  it("explains what to do when no unused setup link remains", async () => {
    mockList([buildApplication({ id: "APP-4", status: "completed" })]);
    vi.mocked(onboardingApplicationsService.approve).mockResolvedValue({
      tenantId: "T-4",
      status: "completed",
    });

    const wrapper = mount(PlatformOnboardingApplicationsView);
    await flushPromises();
    await wrapper.get('[data-testid="owner-handoff-APP-4"]').trigger("click");
    await flushPromises();

    expect(
      wrapper.get('[data-testid="owner-handoff-unavailable"]').text(),
    ).toContain("platformOnboarding.handoff.unavailable");
    expect(wrapper.find('[data-testid="copy-owner-setup-link"]').exists()).toBe(
      false,
    );
  });

  it("marks an expired setup link and refuses to copy it", async () => {
    mockList([buildApplication({ id: "APP-5", status: "completed" })]);
    vi.mocked(onboardingApplicationsService.approve).mockResolvedValue({
      tenantId: "T-5",
      ownerAccount: buildOwnerAccount({
        setupPasswordExpiresAt: "2020-01-01T00:00:00.000Z",
      }),
      status: "completed",
    });

    const wrapper = mount(PlatformOnboardingApplicationsView);
    await flushPromises();
    await wrapper.get('[data-testid="owner-handoff-APP-5"]').trigger("click");
    await flushPromises();

    expect(wrapper.find('[data-testid="owner-link-expired"]').exists()).toBe(
      true,
    );
    expect(
      wrapper
        .get('[data-testid="copy-owner-setup-link"]')
        .attributes("disabled"),
    ).toBeDefined();
    expect(writeText).not.toHaveBeenCalled();
  });

  // Regenerating rotates the token, so a link already handed to an owner stops
  // working. It must not be one stray click away while a usable link exists.
  it("offers regeneration only once the link is unusable, and asks first", async () => {
    mockList([buildApplication({ id: "APP-6", status: "completed" })]);

    const wrapper = mount(PlatformOnboardingApplicationsView);
    await flushPromises();
    await wrapper.get('[data-testid="owner-handoff-APP-6"]').trigger("click");
    await flushPromises();

    expect(wrapper.find('[data-testid="regenerate-setup-link"]').exists()).toBe(
      false,
    );

    vi.mocked(onboardingApplicationsService.approve).mockResolvedValue({
      tenantId: "T-6",
      ownerAccount: buildOwnerAccount({
        setupPasswordExpiresAt: "2020-01-01T00:00:00.000Z",
      }),
      status: "completed",
    });
    await wrapper.get('[data-testid="owner-handoff-APP-6"]').trigger("click");
    await flushPromises();

    await wrapper.get('[data-testid="regenerate-setup-link"]').trigger("click");
    await flushPromises();
    expect(
      onboardingApplicationsService.regenerateSetupLink,
    ).not.toHaveBeenCalled();

    await wrapper
      .get('[data-testid="confirm-regenerate-setup-link"]')
      .trigger("click");
    await flushPromises();

    expect(
      onboardingApplicationsService.regenerateSetupLink,
    ).toHaveBeenCalledWith("APP-6");
    expect(wrapper.get('[data-testid="owner-handoff-setup-link"]').text()).toBe(
      FRESH_LINK,
    );
    expect(wrapper.find('[data-testid="regenerate-setup-link"]').exists()).toBe(
      false,
    );
  });

  it("rejects a submitted application only with a reason", async () => {
    const wrapper = mount(PlatformOnboardingApplicationsView);
    await flushPromises();

    await wrapper
      .get('[data-testid="reject-onboarding-APP-1"]')
      .trigger("click");
    await flushPromises();

    const confirmReject = wrapper.get(
      '[data-testid="confirm-reject-onboarding"]',
    );
    expect(confirmReject.attributes("disabled")).toBeDefined();
    await wrapper
      .get('[data-testid="onboarding-rejection-reason-input"]')
      .setValue("Missing documents");
    expect(confirmReject.attributes("disabled")).toBeUndefined();
    await wrapper.get('[role="dialog"] form').trigger("submit");
    await flushPromises();

    expect(onboardingApplicationsService.reject).toHaveBeenCalledWith(
      "APP-1",
      "Missing documents",
    );
    expect(onboardingApplicationsService.list).toHaveBeenCalledTimes(2);
  });

  it("does not offer rejection again after an application is rejected", async () => {
    mockList([
      buildApplication({
        status: "rejected",
        rejectionReason: "Missing documents",
      }),
    ]);

    const wrapper = mount(PlatformOnboardingApplicationsView);
    await flushPromises();

    expect(
      wrapper
        .get('[data-testid="reject-onboarding-APP-1"]')
        .attributes("disabled"),
    ).toBeDefined();
    expect(
      wrapper.get('[data-testid="onboarding-rejection-reason"]').text(),
    ).toContain("platformOnboarding.rejectionReason");
  });
  it("purges a completed application only after the shop name is typed", async () => {
    mockList([buildApplication({ status: "completed" })]);
    vi.mocked(onboardingApplicationsService.purge).mockResolvedValue({
      purged: true,
    });
    const wrapper = mount(PlatformOnboardingApplicationsView);
    await flushPromises();

    await wrapper
      .get('[data-testid="purge-onboarding-APP-1"]')
      .trigger("click");
    const confirm = wrapper.get('[data-testid="confirm-purge-onboarding"]');
    const input = wrapper.get('[data-testid="onboarding-purge-confirm-input"]');
    await input.setValue("Laksa");
    expect(confirm.attributes("disabled")).toBeDefined();
    await input.setValue("Laksa Shop");
    expect(confirm.attributes("disabled")).toBeUndefined();
    await wrapper
      .get('[data-testid="purge-onboarding-dialog"] form')
      .trigger("submit");
    await flushPromises();

    expect(onboardingApplicationsService.purge).toHaveBeenCalledOnce();
    expect(onboardingApplicationsService.purge).toHaveBeenCalledWith("APP-1");
    expect(
      wrapper.find('[data-testid="purge-onboarding-dialog"]').exists(),
    ).toBe(false);
    expect(onboardingApplicationsService.list).toHaveBeenCalledTimes(2);
  });

  it("explains a refused purge and keeps the dialog open", async () => {
    mockList([buildApplication({ status: "completed" })]);
    vi.mocked(onboardingApplicationsService.purge).mockRejectedValue({
      response: { data: { error: { code: "RESTAURANT_HAS_ORDERS" } } },
    });
    const wrapper = mount(PlatformOnboardingApplicationsView);
    await flushPromises();

    await wrapper
      .get('[data-testid="purge-onboarding-APP-1"]')
      .trigger("click");
    await wrapper
      .get('[data-testid="onboarding-purge-confirm-input"]')
      .setValue("Laksa Shop");
    await wrapper
      .get('[data-testid="purge-onboarding-dialog"] form')
      .trigger("submit");
    await flushPromises();

    expect(
      wrapper.get('[data-testid="purge-onboarding-dialog"]').text(),
    ).toContain("platformOnboarding.purge.errors.hasOrders");
  });

  it("does not offer purge while an application is provisioning", async () => {
    mockList([buildApplication({ status: "provisioning" })]);
    const wrapper = mount(PlatformOnboardingApplicationsView);
    await flushPromises();

    expect(
      wrapper.find('[data-testid="purge-onboarding-APP-1"]').exists(),
    ).toBe(false);
  });

  it("shows the trading location and defaults market approval on", async () => {
    mockList([
      buildApplication({
        countryCode: "MY",
        city: "Kuala Lumpur",
        marketId: "market-1",
        marketName: "Pasar Malam",
        stallNumber: "A12",
      }),
    ]);
    const wrapper = mount(PlatformOnboardingApplicationsView);
    await flushPromises();
    const location = wrapper.get('[data-testid="application-location"]');
    for (const value of ["MY", "Kuala Lumpur", "Pasar Malam", "A12"])
      expect(location.text()).toContain(value);
    expect(
      (
        wrapper.get('[data-testid="approve-market-membership-APP-1"]')
          .element as HTMLInputElement
      ).checked,
    ).toBe(true);
    await approveRow(wrapper, "APP-1");
    await flushPromises();
    expect(onboardingApplicationsService.approve).toHaveBeenCalledWith(
      "APP-1",
      { approveMarketMembership: true },
    );
    expect(wrapper.get('[data-testid="handoff-location"]').text()).toContain(
      "Pasar Malam",
    );
  });

  it("allows opting out of market approval", async () => {
    mockList([buildApplication({ marketId: "market-1", marketName: "Pasar" })]);
    const wrapper = mount(PlatformOnboardingApplicationsView);
    await flushPromises();
    await wrapper
      .get('[data-testid="approve-market-membership-APP-1"]')
      .setValue(false);
    await approveRow(wrapper, "APP-1");
    await flushPromises();
    expect(onboardingApplicationsService.approve).toHaveBeenCalledWith(
      "APP-1",
      { approveMarketMembership: false },
    );
  });

  it("keeps owner credentials visible with an explicit market failure and retry after refresh", async () => {
    mockList([buildApplication({ marketId: "market-1", marketName: "Pasar" })]);
    vi.mocked(onboardingApplicationsService.approve).mockResolvedValueOnce({
      status: "completed",
      ownerAccount: buildOwnerAccount(),
      marketApproval: {
        status: "pending",
        errorCode: "MARKET_VENDOR_CURRENCY_MISMATCH",
      },
    });
    const wrapper = mount(PlatformOnboardingApplicationsView);
    await flushPromises();
    mockList([]);
    await approveRow(wrapper, "APP-1");
    await flushPromises();
    expect(wrapper.text()).toContain(
      "platformOnboarding.market.provisionedPending",
    );
    expect(wrapper.text()).toContain(
      "platformOnboarding.market.currencyMismatch",
    );
    expect(wrapper.get('[data-testid="owner-handoff-setup-link"]').text()).toBe(
      SETUP_LINK,
    );
    await wrapper.get('[data-testid="retry-market-approval"]').trigger("click");
    await flushPromises();
    expect(onboardingApplicationsService.approve).toHaveBeenLastCalledWith(
      "APP-1",
      { approveMarketMembership: true },
    );
    expect(
      onboardingApplicationsService.regenerateSetupLink,
    ).not.toHaveBeenCalled();
  });

  describe("approve confirmation and summary counters", () => {
    it("asks before approving and only provisions after confirm", async () => {
      const wrapper = mount(PlatformOnboardingApplicationsView, {
        attachTo: document.body,
      });
      await flushPromises();

      await wrapper
        .get('[data-testid="approve-onboarding-APP-1"]')
        .trigger("click");
      await flushPromises();

      const dialog = wrapper.get('[data-testid="approve-onboarding-dialog"]');
      expect(dialog.text()).toContain("Laksa Shop");
      expect(dialog.text()).toContain("tan@example.test");
      expect(onboardingApplicationsService.approve).not.toHaveBeenCalled();
      // Cancel, not Approve: Enter on open must not provision a tenant.
      expect(document.activeElement).toBe(
        dialog.get('button[type="button"]').element,
      );

      await dialog.get("form").trigger("submit");
      await flushPromises();

      expect(onboardingApplicationsService.approve).toHaveBeenCalledOnce();
      expect(onboardingApplicationsService.approve).toHaveBeenCalledWith(
        "APP-1",
      );
      expect(
        wrapper.find('[data-testid="approve-onboarding-dialog"]').exists(),
      ).toBe(false);
      wrapper.unmount();
    });

    it("cancels with the button or Escape without approving", async () => {
      const wrapper = mount(PlatformOnboardingApplicationsView, {
        attachTo: document.body,
      });
      await flushPromises();
      const open = () =>
        wrapper
          .get('[data-testid="approve-onboarding-APP-1"]')
          .trigger("click");

      await open();
      await wrapper
        .get('[data-testid="approve-onboarding-dialog"] button[type="button"]')
        .trigger("click");
      expect(
        wrapper.find('[data-testid="approve-onboarding-dialog"]').exists(),
      ).toBe(false);

      await open();
      await wrapper
        .get('[data-testid="confirm-approve-onboarding"]')
        .trigger("keydown", { key: "Escape" });
      expect(
        wrapper.find('[data-testid="approve-onboarding-dialog"]').exists(),
      ).toBe(false);
      expect(onboardingApplicationsService.approve).not.toHaveBeenCalled();
      wrapper.unmount();
    });

    it("does not prompt for Activation details on a completed application", async () => {
      mockList([
        buildApplication({ id: "APP-3", status: "completed", tenantId: "T-3" }),
      ]);
      const wrapper = mount(PlatformOnboardingApplicationsView);
      await flushPromises();

      await wrapper.get('[data-testid="owner-handoff-APP-3"]').trigger("click");
      await flushPromises();

      expect(
        wrapper.find('[data-testid="approve-onboarding-dialog"]').exists(),
      ).toBe(false);
      expect(onboardingApplicationsService.approve).toHaveBeenCalledWith(
        "APP-3",
      );
    });

    const submitted = (id: string) => buildApplication({ id });
    const rejected = (id: string) =>
      buildApplication({ id, status: "rejected" });

    it("updates the counters after reject", async () => {
      mockList([submitted("APP-1"), submitted("APP-2")]);
      const wrapper = mount(PlatformOnboardingApplicationsView);
      await flushPromises();
      expect(wrapper.get('[data-testid="approvable-count"]').text()).toBe("2");

      mockList([submitted("APP-2"), rejected("APP-1")]);
      await wrapper
        .get('[data-testid="reject-onboarding-APP-1"]')
        .trigger("click");
      await wrapper
        .get('[data-testid="onboarding-rejection-reason-input"]')
        .setValue("Missing documents");
      await wrapper.get('[role="dialog"] form').trigger("submit");
      await flushPromises();

      expect(wrapper.get('[data-testid="approvable-count"]').text()).toBe("1");
      expect(wrapper.get('[data-testid="rejected-count"]').text()).toBe("1");
    });

    it("updates the counters after approve and after delete", async () => {
      mockList([submitted("APP-1"), submitted("APP-2")]);
      const wrapper = mount(PlatformOnboardingApplicationsView);
      await flushPromises();

      mockList([
        submitted("APP-2"),
        buildApplication({ id: "APP-1", status: "completed" }),
      ]);
      await approveRow(wrapper, "APP-1");
      await flushPromises();
      expect(wrapper.get('[data-testid="approvable-count"]').text()).toBe("1");

      vi.mocked(onboardingApplicationsService.purge).mockResolvedValue({
        purged: true,
      });
      mockList([submitted("APP-2")]);
      await wrapper
        .get('[data-testid="purge-onboarding-APP-1"]')
        .trigger("click");
      await wrapper
        .get('[data-testid="onboarding-purge-confirm-input"]')
        .setValue("Laksa Shop");
      await wrapper
        .get('[data-testid="purge-onboarding-dialog"] form')
        .trigger("submit");
      await flushPromises();

      expect(wrapper.get('[data-testid="approvable-count"]').text()).toBe("1");
      expect(wrapper.get('[data-testid="total-count"]').text()).toBe("1");
    });

    it("ignores a slower load that started before a delete", async () => {
      mockList([submitted("APP-1"), submitted("APP-2")]);
      const wrapper = mount(PlatformOnboardingApplicationsView);
      await flushPromises();

      let releaseStale!: (value: never) => void;
      vi.mocked(onboardingApplicationsService.list).mockImplementationOnce(
        () => new Promise((resolve) => (releaseStale = resolve as never)),
      );
      void wrapper
        .get('[data-testid="refresh-onboarding-applications"]')
        .trigger("click");
      await flushPromises();

      mockList([submitted("APP-2")]);
      // The refresh button is disabled mid-load; the filter still reloads.
      await wrapper
        .get('[data-testid="onboarding-status-filter"]')
        .trigger("change");
      await flushPromises();
      releaseStale({
        applications: [submitted("APP-1"), submitted("APP-2")],
        total: 2,
        page: 1,
        limit: 50,
      } as never);
      await flushPromises();

      expect(wrapper.get('[data-testid="approvable-count"]').text()).toBe("1");
      expect(wrapper.get('[data-testid="total-count"]').text()).toBe("1");
    });
  });

  describe("operator-created applications", () => {
    async function fillAndSubmit(approveImmediately = true) {
      const wrapper = mount(PlatformOnboardingApplicationsView);
      await flushPromises();
      await wrapper
        .get('[data-testid="open-operator-onboarding"]')
        .trigger("click");
      await flushPromises();
      const dialog = wrapper.get('[data-testid="operator-onboarding-dialog"]');
      await dialog
        .get('[data-testid="operator-business-name"]')
        .setValue("Noodle Bar");
      await dialog
        .get('[data-testid="operator-contact-name"]')
        .setValue("Lin Mei");
      await dialog
        .get('[data-testid="operator-contact-email"]')
        .setValue("mei@example.test");
      await dialog
        .get('[data-testid="operator-contact-phone"]')
        .setValue("0912345678");
      // The default city has no market, so the 台中市 one only appears after this.
      await dialog.get('[data-testid="operator-city"]').setValue("台中市");
      await dialog.get('[data-testid="operator-market"]').setValue("m-tc");
      await dialog.get('[data-testid="operator-stall"]').setValue("A-12");
      await dialog.get('[data-testid="operator-latitude"]').setValue("24.15");
      await dialog.get('[data-testid="operator-longitude"]').setValue("120.67");
      if (!approveImmediately) {
        await dialog
          .get('[data-testid="operator-approve-immediately"]')
          .setValue(false);
      }
      await dialog.get("form").trigger("submit");
      await flushPromises();
      return wrapper;
    }

    it("creates and approves, then shows the owner handoff", async () => {
      vi.mocked(onboardingApplicationsService.createForOwner).mockResolvedValue(
        {
          application: buildApplication({
            id: "APP-2",
            businessName: "Noodle Bar",
            status: "completed",
          }),
          approval: {
            ownerAccount: buildOwnerAccount(),
            credentialDelivery: buildDelivery(),
            status: "completed",
          },
        },
      );

      const wrapper = await fillAndSubmit();

      expect(
        onboardingApplicationsService.createForOwner,
      ).toHaveBeenCalledOnce();
      expect(onboardingApplicationsService.createForOwner).toHaveBeenCalledWith(
        expect.objectContaining({
          businessName: "Noodle Bar",
          contactEmail: "mei@example.test",
          countryCode: "TW",
          city: "台中市",
          marketId: "m-tc",
          stallNumber: "A-12",
          planId: "trial",
          latitude: 24.15,
          longitude: 120.67,
          approveImmediately: true,
        }),
      );
      expect(
        wrapper.find('[data-testid="operator-onboarding-dialog"]').exists(),
      ).toBe(false);
      expect(
        wrapper.get('[data-testid="owner-handoff-setup-link"]').text(),
      ).toBe(SETUP_LINK);
      expect(onboardingApplicationsService.list).toHaveBeenCalledTimes(2);
    });

    it("reports a failed approval and keeps the application in the list", async () => {
      vi.mocked(onboardingApplicationsService.createForOwner).mockResolvedValue(
        {
          application: buildApplication({
            id: "APP-2",
            businessName: "Noodle Bar",
          }),
          approval: null,
          approvalError: {
            code: "PLAN_NOT_AVAILABLE_IN_REGION",
            message: "The pro plan is not offered in this region",
          },
        },
      );

      const wrapper = await fillAndSubmit(false);

      expect(onboardingApplicationsService.createForOwner).toHaveBeenCalledWith(
        expect.objectContaining({ approveImmediately: false }),
      );
      expect(wrapper.get('[data-testid="onboarding-error"]').text()).toContain(
        "The pro plan is not offered in this region",
      );
      expect(
        wrapper.find('[data-testid="approved-owner-account"]').exists(),
      ).toBe(false);
      expect(onboardingApplicationsService.list).toHaveBeenCalledTimes(2);
    });

    it("keeps the dialog open with a message on a duplicate email", async () => {
      vi.mocked(onboardingApplicationsService.createForOwner).mockRejectedValue(
        {
          response: {
            data: { error: { code: "APPLICATION_ALREADY_PENDING" } },
          },
        },
      );
      vi.spyOn(console, "error").mockImplementation(() => undefined);

      const wrapper = await fillAndSubmit();

      expect(
        wrapper.get('[data-testid="operator-onboarding-error"]').text(),
      ).toBe("platformOnboarding.create.errors.duplicate");
    });
  });
});
