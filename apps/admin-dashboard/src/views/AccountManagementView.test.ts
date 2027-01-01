// @vitest-environment jsdom

import { flushPromises, mount } from "@vue/test-utils";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Component } from "vue";

const get = vi.hoisted(() => vi.fn());
const post = vi.hoisted(() => vi.fn());
const patch = vi.hoisted(() => vi.fn());
const auth = vi.hoisted(() => ({ user: { id: "me", adminTier: "operator" } }));

vi.mock("@/services/api", () => ({
  api: { get, post, patch },
  unwrapApiList: (payload: unknown) => payload,
}));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => auth }));
vi.mock("vue-toastification", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}));
vi.mock("@/components/employees/ResetPasswordModal.vue", () => ({
  default: { template: "<div />" },
}));

let AccountManagementView: Component;

const admins = [{ id: "other", username: "boss", adminTier: "administrator" }];

function respond(url: string, options?: { params?: { role?: number } }) {
  const data =
    url === "/users" && options?.params?.role === 0 ? admins : ([] as unknown);
  return Promise.resolve({ data: { success: true, data } });
}

async function mountView() {
  const wrapper = mount(AccountManagementView, {
    attachTo: document.body,
    global: { stubs: { RouterLink: true } },
  });
  await flushPromises();
  return wrapper;
}

describe("AccountManagementView", () => {
  beforeAll(async () => {
    AccountManagementView = (await import("./AccountManagementView.vue"))
      .default;
  }, 30_000);

  beforeEach(() => {
    vi.clearAllMocks();
    document.body.innerHTML = "";
    get.mockImplementation(respond);
  });

  it("marks each missing field and moves focus to the first one", async () => {
    const wrapper = await mountView();

    await wrapper
      .get('[data-testid="account-management-owner-form"]')
      .trigger("submit");
    await flushPromises();

    const username = wrapper.get(
      '[data-testid="account-management-owner-username"]',
    );
    expect(username.attributes("aria-invalid")).toBe("true");
    const describedBy = username.attributes("aria-describedby")!;
    expect(wrapper.get(`#${describedBy}`).text()).toBe("請輸入用戶名");
    expect(document.activeElement).toBe(username.element);
    expect(post).not.toHaveBeenCalled();
  });

  it("gives a non-administrator no way to add or change platform admins", async () => {
    const wrapper = await mountView();

    await wrapper
      .get('[data-testid="account-management-tab-admins"]')
      .trigger("click");

    expect(wrapper.text()).toContain("boss");
    expect(wrapper.find("form").exists()).toBe(false);
    expect(
      wrapper.find('[data-testid="account-management-tier-select"]').exists(),
    ).toBe(false);
    expect(
      wrapper
        .find('[data-testid="account-management-reset-password"]')
        .exists(),
    ).toBe(false);
  });

  it("says the accounts failed to load and retries, instead of none", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    get.mockRejectedValue(new Error("offline"));
    const wrapper = await mountView();

    const failed = wrapper.get('[data-testid="account-management-load-error"]');
    expect(wrapper.text()).not.toContain("尚無店主帳號");

    get.mockImplementation(respond);
    await failed.get("button").trigger("click");
    await flushPromises();
    expect(wrapper.text()).toContain("尚無店主帳號");
  });

  it("locks the tier select while saving and shows the server's tier after a failure", async () => {
    let fail!: (error: Error) => void;
    patch.mockReturnValue(
      new Promise((_resolve, reject) => {
        fail = reject;
      }),
    );
    auth.user.adminTier = "administrator";
    const wrapper = await mountView();
    await wrapper
      .get('[data-testid="account-management-tab-admins"]')
      .trigger("click");
    const select = wrapper.get(
      '[data-testid="account-management-tier-select"]',
    );

    await select.setValue("support");
    expect(select.attributes("disabled")).toBeDefined();
    fail(new Error("offline"));
    await flushPromises();

    expect((select.element as HTMLSelectElement).value).toBe("administrator");
    expect(select.attributes("disabled")).toBeUndefined();
    auth.user.adminTier = "operator";
  });
});
