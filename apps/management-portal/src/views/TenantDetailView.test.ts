import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import TenantDetailView from "./TenantDetailView.vue";
import { useTenantsStore } from "@/stores/tenants";

vi.mock("vue-router", () => ({
  useRoute: () => ({ params: { id: "t-1" } }),
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("vue-toastification", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));

enableAutoUnmount(afterEach);
beforeEach(() => setActivePinia(createPinia()));

it("asks a never-deployed tenant for a version in a dialog", async () => {
  const store = useTenantsStore();
  vi.spyOn(store, "fetchTenant").mockImplementation(async () => {
    store.currentTenant = {
      id: "t-1",
      businessName: "Noodles",
      contactEmail: "a@example.test",
      status: "active",
      createdAt: "2026-01-01",
    } as never;
  });
  const deploy = vi.spyOn(store, "deployTenant").mockResolvedValue({} as never);
  vi.spyOn(store, "refreshTenant").mockResolvedValue(undefined);
  const prompt = vi.spyOn(window, "prompt");
  const wrapper = mount(TenantDetailView, {
    global: { stubs: { teleport: true } },
  });
  await flushPromises();

  await wrapper
    .get('[data-testid="management-tenant-deploy"]')
    .trigger("click");
  expect(prompt).not.toHaveBeenCalled();
  await wrapper.get("#tenant-deploy-version").setValue("not-a-version");
  await wrapper.get("form").trigger("submit");
  await flushPromises();
  expect(deploy).not.toHaveBeenCalled();
  expect(wrapper.get("#tenant-deploy-version").attributes("aria-invalid")).toBe(
    "true",
  );

  await wrapper.get("#tenant-deploy-version").setValue("1.2.0");
  await wrapper.get("form").trigger("submit");
  await flushPromises();
  expect(deploy).toHaveBeenCalledWith("t-1", "1.2.0", "initial");
});
