import { flushPromises, mount, enableAutoUnmount } from "@vue/test-utils";
import { createPinia } from "pinia";
import { afterEach, expect, it, vi } from "vitest";
import { licensesApi, tenantsApi } from "@/services/api";
import LicensesView from "./LicensesView.vue";

const confirm = vi.hoisted(() => vi.fn());
vi.mock("@makanmasak/shared/composables/useConfirmModal", () => ({
  useConfirmModal: () => ({ confirm }),
}));

vi.mock("vue-toastification", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}));
vi.mock("@/services/api", () => ({
  tenantsApi: { list: vi.fn() },
  licensesApi: {
    upgrade: vi.fn(),
    generate: vi.fn(),
    getTenantLicense: vi.fn(),
  },
}));

enableAutoUnmount(afterEach);

it("uses the current tenant keys, excludes expired licenses and confirms key rotation", async () => {
  const tenant = {
    id: "a",
    businessName: "Noodles",
    contactEmail: "a@example.test",
    licenseKey: "current-key",
    licenseTier: "standard",
    status: "active",
    createdAt: "2026-01-01",
  } as const;
  vi.mocked(tenantsApi.list).mockResolvedValue({
    data: [
      tenant,
      {
        ...tenant,
        id: "b",
        licenseKey: "expired-key",
        licenseExpiresAt: "2020-01-01",
      },
    ],
    pagination: { limit: 100, total: 2, page: 1, totalPages: 1 },
  });
  const wrapper = mount(LicensesView, {
    attachTo: document.body,
    global: { plugins: [createPinia()], stubs: { RouterLink: true } },
  });
  await flushPromises();
  expect(licensesApi.getTenantLicense).not.toHaveBeenCalled();
  expect(wrapper.get("tbody").text()).toContain("current-key");
  expect(wrapper.get(".ui-stat").text()).toContain("1");
  confirm.mockResolvedValue(false);
  await wrapper.get("tbody button").trigger("click");
  expect(licensesApi.upgrade).not.toHaveBeenCalled();
  expect(confirm).toHaveBeenCalledWith(
    expect.objectContaining({ confirmLabel: expect.any(String) }),
  );
  confirm.mockResolvedValue(true);
  await wrapper.get("tbody button").trigger("click");
  await flushPromises();
  expect(licensesApi.upgrade).toHaveBeenCalledWith("a", "professional");
  await wrapper
    .get('[data-testid="management-license-generate"]')
    .trigger("click");
  await flushPromises();
  const select = document.querySelector<HTMLSelectElement>("#license-tenant")!;
  select.value = "a";
  select.dispatchEvent(new Event("change"));
  const months = document.querySelector<HTMLInputElement>("#license-expiry")!;
  months.value = "6";
  months.dispatchEvent(new Event("input"));
  months.form!.requestSubmit();
  await flushPromises();
  expect(licensesApi.generate).toHaveBeenCalledWith({
    tenantId: "a",
    tier: "standard",
    validityMonths: 6,
  });
});
