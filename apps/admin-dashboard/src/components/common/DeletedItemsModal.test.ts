// @vitest-environment jsdom

import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import DeletedItemsModal from "./DeletedItemsModal.vue";
import { api } from "@/services/api";

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("vue-toastification", () => ({ useToast: () => toastMock }));
vi.mock("@/i18n", () => ({
  useI18n: () => ({ t: (key: string) => key, locale: ref("zh-TW") }),
}));
vi.mock("@/services/api", () => ({ api: { get: vi.fn(), post: vi.fn() } }));

const rows = [
  { id: 7, deletedAt: "2026-12-20T00:00:00.000Z", number: "A1" },
  { id: 8, deletedAt: "2026-12-19T00:00:00.000Z", number: "A2" },
];

async function open() {
  const wrapper = mount(DeletedItemsModal, {
    props: {
      title: "Deleted tables",
      hint: "",
      listUrl: "/tables/deleted?restaurantId=r1",
      itemUrl: "/tables",
      describe: (row: { id: number; deletedAt: string }) => ({
        name: (row as (typeof rows)[number]).number,
        detail: "",
      }),
    },
    global: { stubs: { teleport: true } },
  });
  await flushPromises();
  return wrapper;
}

describe("DeletedItemsModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(api.get).mockResolvedValue({
      data: { success: true, data: rows },
    } as never);
  });
  afterEach(() => vi.restoreAllMocks());

  it("restores a row, drops it from the list and tells the page", async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { success: true } } as never);
    const wrapper = await open();
    expect(api.get).toHaveBeenCalledWith("/tables/deleted?restaurantId=r1");

    await wrapper.get('[data-testid="restore-item-7"]').trigger("click");
    await flushPromises();

    expect(api.post).toHaveBeenCalledExactlyOnceWith("/tables/7/restore");
    expect(wrapper.find('[data-testid="deleted-item-7"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="deleted-item-8"]').exists()).toBe(true);
    expect(wrapper.emitted("restored")).toHaveLength(1);
  });

  it("keeps the row and names the cause when the table number is taken", async () => {
    vi.mocked(api.post).mockRejectedValue({
      response: { data: { error: { code: "TABLE_NUMBER_TAKEN" } } },
    });
    const wrapper = await open();

    await wrapper.get('[data-testid="restore-item-7"]').trigger("click");
    await flushPromises();

    expect(toastMock.error).toHaveBeenCalledWith("deletedItems.numberTaken");
    expect(wrapper.find('[data-testid="deleted-item-7"]').exists()).toBe(true);
    expect(wrapper.emitted("restored")).toBeUndefined();
  });

  it("does not present a failed load as an empty list", async () => {
    vi.mocked(api.get).mockRejectedValue(new Error("offline"));
    const wrapper = await open();
    expect(wrapper.find('[data-testid="deleted-items-error"]').exists()).toBe(
      true,
    );
    expect(wrapper.find('[data-testid="deleted-items-empty"]').exists()).toBe(
      false,
    );
  });
});
