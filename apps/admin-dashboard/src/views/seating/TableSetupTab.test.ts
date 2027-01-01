// @vitest-environment jsdom

import { defineComponent, ref } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import TableSetupTab from "./TableSetupTab.vue";
import { api } from "@/services/api";
import type { PrintableQRCode } from "@/utils/qrPrintSheet";

// The failure paths below are driven on purpose and the code logs each one.
const silencedConsole: Array<{ mockRestore: () => void }> = [];
beforeEach(() => {
  for (const method of ["error"] as const) {
    silencedConsole.push(
      vi.spyOn(console, method).mockImplementation(() => {}),
    );
  }
});
afterEach(() => {
  silencedConsole.splice(0).forEach((spy) => spy.mockRestore());
});

// restaurants.id is a TEXT UUID v7 — the whole point of this suite is that it
// must reach the API as a string, never coerced through Number().
const RESTAURANT_ID = "019469a0-0099-7000-8000-000000000099";

const toastMock = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
}));

const confirmMock = vi.hoisted(() => vi.fn());
const translate = vi.hoisted(() => vi.fn((key: string) => key));

vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({ restaurantId: RESTAURANT_ID }),
}));

vi.mock("vue-router", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useRoute: () => ({ query: {} }),
}));

vi.mock("@/i18n", () => ({
  useI18n: () => ({ t: translate, locale: ref("zh-TW") }),
}));

vi.mock("vue-toastification", () => ({
  useToast: () => toastMock,
}));

vi.mock("@makanmasak/shared/composables/useConfirmModal", () => ({
  useConfirmModal: () => ({ confirm: confirmMock }),
}));

const printQRCodeSheetMock = vi.hoisted(() =>
  vi.fn((_title: string, _qrCodes: PrintableQRCode[]) => true),
);
const printQRCodeSheetInWindowMock = vi.hoisted(() =>
  vi.fn((_window: Window, _title: string, _qrCodes: PrintableQRCode[]) => true),
);
const toPrintableDataUrlMock = vi.hoisted(() =>
  vi.fn(async (content: string) => `data:image/png;base64,${content}`),
);

vi.mock("@/utils/qrPrintSheet", () => ({
  printQRCodeSheet: printQRCodeSheetMock,
  printQRCodeSheetInWindow: printQRCodeSheetInWindowMock,
  toPrintableDataUrl: toPrintableDataUrlMock,
}));

vi.mock("@/services/api", () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
  unwrapApiList: (data: unknown) => (Array.isArray(data) ? data : []),
}));

const QRCodeRendererStub = defineComponent({
  name: "QRCodeRenderer",
  props: {
    content: { type: String, required: true },
    size: { type: Number, default: 0 },
    padding: { type: Number, default: 0 },
    containerClass: { type: String, default: "" },
  },
  template: `<div data-testid="qr-renderer" :data-content="content" />`,
});

function buildTable(overrides: Record<string, unknown> = {}) {
  return {
    id: 11,
    number: "A1",
    name: "Window",
    capacity: 4,
    location: "1F",
    isActive: true,
    isOccupied: false,
    qrCode: `qr-${(overrides as { id?: number }).id ?? 11}`,
    ...overrides,
  };
}

function bulkQrResponse(tables: { id: number }[]) {
  return {
    data: {
      success: true,
      data: tables.map(({ id }) => ({ tableId: id, qrCode: `new-${id}` })),
    },
  } as never;
}

async function mountTab(tables: Record<string, unknown>[] = []) {
  vi.mocked(api.get).mockResolvedValue({
    data: { success: true, data: tables },
  } as never);

  const wrapper = mount(TableSetupTab, {
    global: {
      stubs: {
        teleport: true,
        QRModeSelector: true,
        QRCodeRenderer: QRCodeRendererStub,
      },
    },
  });
  await flushPromises();
  return wrapper;
}

describe("TableSetupTab", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(window, "open").mockReturnValue({} as Window);
    confirmMock.mockResolvedValue(true);
  });

  it("follows table occupancy in the background, quietly, until it is left", async () => {
    vi.useFakeTimers();
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    try {
      const wrapper = await mountTab([buildTable()]);
      const tableLoads = () =>
        vi.mocked(api.get).mock.calls.filter(([url]) => url === "/tables")
          .length;
      expect(tableLoads()).toBe(1);

      vi.mocked(api.get).mockRejectedValueOnce(new Error("network"));
      await vi.advanceTimersByTimeAsync(30_000);
      expect(tableLoads()).toBe(2);
      expect(toastMock.error).not.toHaveBeenCalled();

      wrapper.unmount();
      await vi.advanceTimersByTimeAsync(30_000);
      expect(tableLoads()).toBe(2);
    } finally {
      consoleError.mockRestore();
      vi.useRealTimers();
    }
  });

  it("offers a retry, not a first table, when the tables did not load", async () => {
    vi.mocked(api.get).mockRejectedValueOnce(new Error("offline"));
    const wrapper = await mountTab([buildTable()]);
    expect(
      wrapper.find('[data-testid="open-create-table-empty"]').exists(),
    ).toBe(false);
    expect(wrapper.text()).not.toMatch(/queue\.all 0/);

    await wrapper.get('[data-testid="load-error-retry"]').trigger("click");
    await flushPromises();
    expect(wrapper.find('[data-testid="select-table-11"]').exists()).toBe(true);
  });

  it("sends restaurantId as a string when creating a table", async () => {
    const wrapper = await mountTab();
    vi.mocked(api.post).mockResolvedValue({ data: { success: true } } as never);

    const vm = wrapper.vm as unknown as {
      tableForm: { tableNumber: string; capacity: number };
      saveTable: () => Promise<void>;
    };
    vm.tableForm.tableNumber = "A1";
    vm.tableForm.capacity = 4;
    await vm.saveTable();
    await flushPromises();

    expect(api.post).toHaveBeenCalledWith(
      "/tables",
      expect.objectContaining({ restaurantId: RESTAURANT_ID, number: "A1" }),
    );
    // Regression guard: Number(uuid) is NaN, which JSON-serialises to null and
    // the API rejects with VALIDATION_ERROR.
    const payload = vi.mocked(api.post).mock.calls[0][1] as {
      restaurantId: unknown;
    };
    expect(typeof payload.restaurantId).toBe("string");
    expect(toastMock.success).toHaveBeenCalled();
  });

  it("sends seat mode configuration when creating a table", async () => {
    const wrapper = await mountTab();
    vi.mocked(api.post).mockResolvedValue({
      data: {
        success: true,
        data: { ...buildTable(), qrMode: "seat", seatCount: 4 },
      },
    } as never);

    const vm = wrapper.vm as unknown as {
      tableForm: {
        tableNumber: string;
        capacity: number;
        qrMode: "table" | "seat";
        seatConfig: {
          count: number;
          numberingStyle: "numeric" | "alphabetic";
        };
      };
      saveTable: () => Promise<void>;
    };
    vm.tableForm.tableNumber = "A1";
    vm.tableForm.capacity = 4;
    vm.tableForm.qrMode = "seat";
    vm.tableForm.seatConfig = {
      count: 4,
      numberingStyle: "alphabetic",
    };

    await vm.saveTable();
    await flushPromises();

    expect(api.post).toHaveBeenCalledWith(
      "/tables",
      expect.objectContaining({
        qrMode: "seat",
        seatCount: 4,
        seatNumberingStyle: "alphabetic",
      }),
    );
    expect(api.post).not.toHaveBeenCalledWith(
      "/seats/batch-create",
      expect.anything(),
    );
  });

  it("maps persisted seat settings back into the edit form", async () => {
    const wrapper = await mountTab([
      buildTable({
        qrMode: "seat",
        seatCount: 3,
        seatNumberingStyle: "alphabetic",
      }),
    ]);

    const vm = wrapper.vm as unknown as {
      tables: Array<Record<string, unknown>>;
      tableForm: {
        qrMode: "table" | "seat";
        seatConfig: { count: number; numberingStyle: string };
      };
      editTable: (table: Record<string, unknown>) => void;
    };
    vm.editTable(vm.tables[0]);

    expect(vm.tableForm.qrMode).toBe("seat");
    expect(vm.tableForm.seatConfig).toEqual({
      count: 3,
      numberingStyle: "alphabetic",
    });
  });

  it("fetches all pages when there are more than 100 tables", async () => {
    const wrapper = await mountTab();
    vi.mocked(api.get)
      .mockResolvedValueOnce({
        data: {
          success: true,
          data: [buildTable({ id: 1, number: "T1" })],
          pagination: { page: 1, limit: 100, total: 101, totalPages: 2 },
        },
      } as never)
      .mockResolvedValueOnce({
        data: {
          success: true,
          data: [buildTable({ id: 101, number: "T101" })],
          pagination: { page: 2, limit: 100, total: 101, totalPages: 2 },
        },
      } as never);

    await (
      wrapper.vm as unknown as { fetchTables: () => Promise<void> }
    ).fetchTables();
    await flushPromises();

    expect(api.get).toHaveBeenCalledWith("/tables", {
      restaurantId: RESTAURANT_ID,
      page: 1,
      limit: 100,
    });
    expect(api.get).toHaveBeenLastCalledWith("/tables", {
      restaurantId: RESTAURANT_ID,
      page: 2,
      limit: 100,
    });
    const vm = wrapper.vm as unknown as {
      tables: Array<{ tableNumber: string }>;
      tablePagination: { total: number };
    };
    expect(vm.tables.map((t) => t.tableNumber)).toEqual(["T1", "T101"]);
    expect(vm.tablePagination.total).toBe(101);
  });

  it("leaves a new occupant and order alone when saving only a location", async () => {
    const wrapper = await mountTab([buildTable({ id: 1, number: "T1" })]);
    const vm = wrapper.vm as unknown as {
      tables: Array<Record<string, unknown>>;
      tableForm: { location: string };
      editTable: (table: Record<string, unknown>) => void;
      saveTable: () => Promise<void>;
    };
    vm.editTable(vm.tables[0]);
    Object.assign(vm.tables[0], { status: "occupied", currentOrderId: 42 });
    vm.tableForm.location = "2F";
    await vm.saveTable();
    const payload = vi.mocked(api.put).mock.calls[0][1];
    expect(payload).toMatchObject({ location: "2F" });
    expect(payload).not.toHaveProperty("isOccupied");
    expect(payload).not.toHaveProperty("isActive");
    expect(payload).not.toHaveProperty("currentOrderId");
  });

  it("sends status fields on create/edit, allows clearing name and location, and updates total count", async () => {
    const wrapper = await mountTab([
      buildTable({ id: 1, number: "T1", name: "窗邊", location: "1F" }),
    ]);
    vi.mocked(api.post).mockResolvedValueOnce({
      data: {
        success: true,
        data: buildTable({
          id: 2,
          number: "T2",
          isActive: false,
          isOccupied: false,
        }),
      },
    } as never);
    vi.mocked(api.put).mockResolvedValueOnce({
      data: { success: true },
    } as never);

    const vm = wrapper.vm as unknown as {
      tables: Array<Record<string, unknown>>;
      tablePagination: { total: number };
      tableForm: {
        tableNumber: string;
        tableName: string;
        location: string;
        capacity: number;
        status: string;
        seatConfig: { count: number; numberingStyle: string };
      };
      editTable: (table: Record<string, unknown>) => void;
      saveTable: () => Promise<void>;
    };

    // Whitespace-only table number is rejected before API call
    vm.tableForm.tableNumber = "   ";
    await vm.saveTable();
    expect(api.post).not.toHaveBeenCalled();

    // Growing capacity from 4 to 6 updates seatConfig.count to 6
    vm.tableForm.capacity = 6;
    await flushPromises();
    expect(vm.tableForm.seatConfig.count).toBe(6);

    // Create with maintenance status updates total count immediately
    vm.tableForm.tableNumber = " T2 ";
    vm.tableForm.status = "maintenance";
    await vm.saveTable();
    expect(api.post).toHaveBeenCalledWith(
      "/tables",
      expect.objectContaining({
        number: "T2",
        isActive: false,
        isOccupied: false,
      }),
    );
    expect(vm.tablePagination.total).toBe(2);

    // Edit: clear name & location and switch to occupied
    vm.editTable(vm.tables[0]);
    vm.tableForm.tableName = "";
    vm.tableForm.location = "   ";
    vm.tableForm.status = "occupied";
    await vm.saveTable();
    expect(api.put).toHaveBeenCalledWith(
      "/tables/1",
      expect.objectContaining({
        name: null,
        location: null,
        isActive: true,
        isOccupied: true,
      }),
    );
  });

  it("sorts numbers naturally and shows the table name", async () => {
    const wrapper = await mountTab(
      ["A10", "A2", "A1"].map((number, id) =>
        buildTable({ id: id + 1, number, name: "窗邊" }),
      ),
    );
    expect(wrapper.findAll("li .font-semibold").map((el) => el.text())).toEqual(
      ["A1 · 窗邊", "A2 · 窗邊", "A10 · 窗邊"],
    );
  });

  it("previews a batch, catches duplicates and resumes from the first failed number", async () => {
    const wrapper = await mountTab([buildTable({ number: "A09" })]);
    await wrapper.get('[data-testid="open-create-table"]').trigger("click");
    const first = wrapper.get<HTMLInputElement>("#table-number");
    const count = wrapper.get<HTMLInputElement>("#table-count");
    await first.setValue("A08");
    await count.setValue(3);
    expect(wrapper.text()).toContain("A08 – A10");
    await wrapper.get("form").trigger("submit");
    expect(api.post).not.toHaveBeenCalled();
    expect(toastMock.warning).toHaveBeenCalledWith(
      expect.stringContaining("A09"),
    );
    await first.setValue("B08");
    await wrapper.get("#table-capacity").setValue(6);
    vi.mocked(api.post)
      .mockResolvedValue({ data: { success: true } } as never)
      .mockResolvedValueOnce({ data: { success: true } } as never)
      .mockRejectedValueOnce(new Error("offline"));
    await wrapper.get("form").trigger("submit");
    await flushPromises();
    expect(first.element.value).toBe("B09");
    expect(count.element.value).toBe("2");
    await wrapper.get("form").trigger("submit");
    await flushPromises();
    expect(vi.mocked(api.post).mock.calls.map(([, body]) => body)).toEqual(
      ["B08", "B09", "B09", "B10"].map((number) =>
        expect.objectContaining({ number, capacity: 6 }),
      ),
    );
    expect(wrapper.find("#table-count").exists()).toBe(false);
  });

  it("leaves the status alone when an edit did not touch it", async () => {
    vi.mocked(api.put).mockResolvedValue({ data: { success: true } } as never);
    const wrapper = await mountTab([buildTable()]);
    const vm = wrapper.vm as unknown as {
      tables: Array<Record<string, unknown>>;
      tableForm: { tableName: string };
      editTable: (table: Record<string, unknown>) => void;
      saveTable: () => Promise<void>;
    };
    vm.editTable(vm.tables[0]);
    vm.tableForm.tableName = "Window";
    await vm.saveTable();

    const payload = vi.mocked(api.put).mock.lastCall?.[1];
    expect(payload).toMatchObject({ name: "Window" });
    expect(payload).not.toHaveProperty("isOccupied");
    expect(payload).not.toHaveProperty("isActive");
    wrapper.unmount();
  });

  it("chunks bulk QR regeneration into batches of 50", async () => {
    const manyTables = Array.from({ length: 55 }, (_, index) =>
      buildTable({ id: index + 1, number: `T${index + 1}` }),
    );
    const wrapper = await mountTab(manyTables);
    vi.mocked(api.post)
      .mockResolvedValueOnce(bulkQrResponse(manyTables.slice(0, 50)))
      .mockResolvedValueOnce(bulkQrResponse(manyTables.slice(50)));

    await (
      wrapper.vm as unknown as { generateAllQRCodes: () => Promise<void> }
    ).generateAllQRCodes();
    await flushPromises();

    expect(toastMock.success).toHaveBeenCalledWith("tables.alert.qrGenerated");
    expect(api.post).toHaveBeenCalledTimes(2);
    expect(
      (vi.mocked(api.post).mock.calls[0][1] as { tableIds: number[] }).tableIds,
    ).toHaveLength(50);
    expect(
      (vi.mocked(api.post).mock.calls[1][1] as { tableIds: number[] }).tableIds,
    ).toHaveLength(5);
  });

  it("does not send seatCount when editing an existing seat-mode table", async () => {
    const wrapper = await mountTab([
      buildTable({ qrMode: "seat", seatCount: 4, capacity: 4 }),
    ]);
    vi.mocked(api.put).mockResolvedValue({ data: { success: true } } as never);

    const vm = wrapper.vm as unknown as {
      tables: Array<Record<string, unknown>>;
      tableForm: { capacity: number };
      editTable: (table: Record<string, unknown>) => void;
      saveTable: () => Promise<void>;
    };
    vm.editTable(vm.tables[0]);
    vm.tableForm.capacity = 5;
    await vm.saveTable();

    const payload = vi.mocked(api.put).mock.calls[0][1] as Record<
      string,
      unknown
    >;
    expect(payload).not.toHaveProperty("seatCount");
  });

  it("sends restaurantId as a string when bulk-generating QR codes", async () => {
    const wrapper = await mountTab([buildTable()]);
    vi.mocked(api.post).mockResolvedValueOnce(bulkQrResponse([buildTable()]));

    await (
      wrapper.vm as unknown as { generateAllQRCodes: () => Promise<void> }
    ).generateAllQRCodes();
    await flushPromises();

    expect(api.post).toHaveBeenCalledWith("/tables/bulk-qr", {
      restaurantId: RESTAURANT_ID,
      tableIds: [11],
    });
  });

  it("omits orderId when manually marking an available table occupied", async () => {
    const wrapper = await mountTab([buildTable()]);
    vi.mocked(api.post).mockResolvedValue({ data: { success: true } } as never);

    await (
      wrapper.vm as unknown as {
        changeTableStatus: (t: unknown) => Promise<void>;
      }
    ).changeTableStatus({ id: 11, status: "available" });
    await flushPromises();

    // orderId: 0 fails occupyTableSchema (positive number | non-empty string)
    expect(api.post).toHaveBeenCalledWith("/tables/11/occupy", {
      occupiedBy: "manual",
    });
    const payload = vi.mocked(api.post).mock.calls[0][1] as Record<
      string,
      unknown
    >;
    expect(payload).not.toHaveProperty("orderId");
  });

  it("surfaces a toast instead of failing silently when saving fails", async () => {
    const wrapper = await mountTab();
    vi.mocked(api.post).mockRejectedValue(new Error("400"));

    const vm = wrapper.vm as unknown as {
      tableForm: { tableNumber: string };
      saveTable: () => Promise<void>;
    };
    vm.tableForm.tableNumber = "A1";
    await vm.saveTable();
    await flushPromises();

    expect(toastMock.error).toHaveBeenCalledWith("tables.alert.saveFailed");
  });

  it("surfaces a toast when a status change fails", async () => {
    const wrapper = await mountTab([buildTable()]);
    vi.mocked(api.post).mockRejectedValue(new Error("400"));

    await (
      wrapper.vm as unknown as {
        changeTableStatus: (t: unknown) => Promise<void>;
      }
    ).changeTableStatus({ id: 11, status: "available" });
    await flushPromises();

    expect(toastMock.error).toHaveBeenCalledWith(
      "tables.alert.statusChangeFailed",
    );
  });

  it("deletes an available table after confirmation", async () => {
    const wrapper = await mountTab([buildTable()]);
    vi.mocked(api.delete).mockResolvedValue({
      data: { success: true },
    } as never);

    await (
      wrapper.vm as unknown as {
        deleteTable: (table: Record<string, unknown>) => Promise<void>;
      }
    ).deleteTable({
      id: 11,
      tableNumber: "A1",
      status: "available",
      currentOrderId: null,
    });
    await flushPromises();

    expect(confirmMock).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "danger",
        title: "tables.confirm.deleteTitle",
        confirmLabel: "tables.confirm.deleteAction",
      }),
    );
    expect(api.delete).toHaveBeenCalledWith("/tables/11");
    expect(toastMock.success).toHaveBeenCalledWith(
      "tables.alert.deleteSuccess",
    );
  });

  it("removes a deleted table locally without refetching the list", async () => {
    const wrapper = await mountTab([buildTable()]);
    vi.mocked(api.delete).mockResolvedValue({
      data: { success: true },
    } as never);
    const getCalls = vi.mocked(api.get).mock.calls.length;

    await (
      wrapper.vm as unknown as {
        deleteTable: (table: Record<string, unknown>) => Promise<void>;
      }
    ).deleteTable({ id: 11, tableNumber: "A1", status: "available" });
    await flushPromises();

    expect(api.get).toHaveBeenCalledTimes(getCalls);
    expect(wrapper.find('[data-testid="edit-table-11"]').exists()).toBe(false);
  });

  it("patches one table in place and guards double clicks while occupying", async () => {
    const wrapper = await mountTab([buildTable()]);
    let finish!: (v: unknown) => void;
    vi.mocked(api.post).mockReturnValue(
      new Promise((resolve) => (finish = resolve)) as never,
    );
    const getCalls = vi.mocked(api.get).mock.calls.length;
    const button = () => wrapper.find('[data-testid="status-table-11"]');

    await button().trigger("click");
    expect(button().attributes("disabled")).toBeDefined();
    await button().trigger("click");
    expect(api.post).toHaveBeenCalledTimes(1);

    finish({ data: { success: true } });
    await flushPromises();
    expect(button().attributes("disabled")).toBeUndefined();
    expect(api.get).toHaveBeenCalledTimes(getCalls);
  });

  it("names a taken table number at the field, and recounts after a delete", async () => {
    const wrapper = await mountTab([buildTable()]);
    const vm = wrapper.vm as unknown as {
      tablePagination: { total: number };
      saveTable: () => Promise<void>;
      showTableModal: boolean;
      tableForm: { tableNumber: string };
    };
    vm.showTableModal = true;
    vm.tableForm.tableNumber = "A1";
    vi.mocked(api.post).mockRejectedValueOnce({
      response: {
        status: 409,
        data: { error: { code: "TABLE_NUMBER_TAKEN" } },
      },
    });
    await vm.saveTable();
    await flushPromises();
    expect(wrapper.text()).toContain("tables.alert.numberTaken");
    expect(toastMock.error).not.toHaveBeenCalled();

    const before = vm.tablePagination.total;
    vi.mocked(api.delete).mockResolvedValue({
      data: { success: true },
    } as never);
    await wrapper.get('[data-testid="delete-table-11"]').trigger("click");
    await flushPromises();
    expect(vm.tablePagination.total).toBe(before - 1);
    wrapper.unmount();
  });

  it("disables Add while saving and inserts the created table without refetching", async () => {
    const wrapper = await mountTab();
    let finish!: (v: unknown) => void;
    vi.mocked(api.post).mockReturnValue(
      new Promise((resolve) => (finish = resolve)) as never,
    );
    const getCalls = vi.mocked(api.get).mock.calls.length;
    const vm = wrapper.vm as unknown as {
      tableForm: { tableNumber: string };
      saveTable: () => Promise<void>;
      isSavingTable: boolean;
    };
    vm.tableForm.tableNumber = "B2";

    const first = vm.saveTable();
    const second = vm.saveTable();
    await flushPromises();
    expect(vm.isSavingTable).toBe(true);
    expect(api.post).toHaveBeenCalledTimes(1);

    finish({
      data: { success: true, data: buildTable({ id: 42, number: "B2" }) },
    });
    await Promise.all([first, second]);
    await flushPromises();

    expect(vm.isSavingTable).toBe(false);
    expect(api.get).toHaveBeenCalledTimes(getCalls);
    expect(wrapper.find('[data-testid="edit-table-42"]').exists()).toBe(true);
  });

  it("opens the QR modal by clicking the QR preview itself", async () => {
    const wrapper = await mountTab([buildTable({ id: 11 })]);

    // The dedicated "view QR" button is gone — the code is the affordance.
    expect(
      wrapper.findAll("button").some((b) => b.text() === "tables.viewQR"),
    ).toBe(false);

    await wrapper.get('[data-testid="open-qr-11"]').trigger("click");

    const vm = wrapper.vm as unknown as {
      showQRModal: boolean;
      selectedTable: { id: number } | null;
    };
    expect(vm.showQRModal).toBe(true);
    expect(vm.selectedTable?.id).toBe(11);
  });

  it("still opens the QR modal for a table whose code is not ready", async () => {
    // The modal is the only place to regenerate, so a not-ready code must not
    // make the preview inert.
    const wrapper = await mountTab([
      buildTable({ id: 11, qrCode: "pending:019469" }),
    ]);

    await wrapper.get('[data-testid="open-qr-11"]').trigger("click");

    expect(
      (wrapper.vm as unknown as { showQRModal: boolean }).showQRModal,
    ).toBe(true);
  });

  it("disables deleting an occupied table from the table card", async () => {
    const wrapper = await mountTab([
      buildTable({ isOccupied: true, currentOrderId: "order-1" }),
    ]);

    const deleteButton = wrapper.get('[data-testid="delete-table-11"]');

    expect(deleteButton.attributes("disabled")).toBeDefined();
    expect(deleteButton.attributes("title")).toBe("tables.deleteBlocked");
  });
});

describe("TableSetupTab QR print selection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(window, "open").mockReturnValue({} as Window);
    confirmMock.mockResolvedValue(true);
  });

  function vmOf(wrapper: Awaited<ReturnType<typeof mountTab>>) {
    return wrapper.vm as unknown as {
      tables: { qrCode: string }[];
      tablesToReprint: { id: number }[];
      generateAllQRCodes: () => Promise<void>;
      selectedTableIds: number[];
      selectedPrintableCount: number;
      toggleTableSelection: (id: number) => void;
      toggleSelectAllFiltered: () => void;
      allFilteredSelected: boolean;
      printSelectedTableQRCodes: () => Promise<void>;
      printAllTableQRCodes: () => Promise<void>;
      searchQuery: string;
    };
  }

  it("refreshes QR codes after a failed batch and retries only unconfirmed tables", async () => {
    const tables = Array.from({ length: 101 }, (_, i) =>
      buildTable({ id: i + 1, number: `T${i + 1}` }),
    );
    const wrapper = await mountTab(tables);
    const vm = vmOf(wrapper);
    vm.toggleSelectAllFiltered();
    const replaced = tables.slice(0, 50);
    const remaining = tables.slice(50);
    vi.mocked(api.post)
      .mockResolvedValueOnce(bulkQrResponse(replaced))
      .mockRejectedValueOnce(new Error("offline"));
    vi.mocked(api.get).mockResolvedValueOnce({
      data: {
        success: true,
        data: [
          ...replaced.map((t) => ({ ...t, qrCode: `new-${t.id}` })),
          ...remaining,
        ],
      },
    } as never);

    await vm.generateAllQRCodes();

    expect(api.post).toHaveBeenCalledTimes(2);
    expect(api.get).toHaveBeenCalledTimes(2);
    expect(vm.tables[0].qrCode).toBe("new-1");
    expect(vm.selectedTableIds).toEqual(remaining.map((t) => t.id));
    expect(translate).toHaveBeenCalledWith("tables.alert.qrGeneratePartial", {
      count: 50,
      total: 101,
    });
    expect(toastMock.warning).toHaveBeenCalledWith(
      "tables.alert.qrGeneratePartial",
    );
    expect(toastMock.error).not.toHaveBeenCalled();
    expect(toastMock.success).not.toHaveBeenCalled();
    expect(vm.tablesToReprint.map((t) => t.id)).toEqual(
      replaced.map((t) => t.id),
    );

    vi.mocked(api.post)
      .mockResolvedValueOnce(bulkQrResponse(remaining.slice(0, 50)))
      .mockResolvedValueOnce(bulkQrResponse(remaining.slice(50)));
    await vm.generateAllQRCodes();
    expect(
      vi
        .mocked(api.post)
        .mock.calls.slice(2)
        .flatMap(([, body]) => (body as { tableIds: number[] }).tableIds),
    ).toEqual(remaining.map((t) => t.id));
    // The first 50 are no longer selected, so the reminder covers every table.
    expect(vm.tablesToReprint).toHaveLength(101);
    await wrapper
      .findAll('[data-testid="reprint-replaced"] button')[1]
      .trigger("click");
    expect(wrapper.find('[data-testid="reprint-replaced"]').exists()).toBe(
      false,
    );
  });

  it("counts only the tables returned by a partially successful batch", async () => {
    const tables = [buildTable({ id: 1 }), buildTable({ id: 2 })];
    const vm = vmOf(await mountTab(tables));
    vm.toggleSelectAllFiltered();
    vi.mocked(api.post).mockResolvedValueOnce(bulkQrResponse([tables[1]]));

    await vm.generateAllQRCodes();

    expect(vm.selectedTableIds).toEqual([1]);
    expect(translate).toHaveBeenCalledWith("tables.alert.qrGeneratePartial", {
      count: 1,
      total: 2,
    });
  });

  it("keeps the selection and reports failure if the first batch fails", async () => {
    const vm = vmOf(await mountTab([buildTable()]));
    vm.toggleSelectAllFiltered();
    vi.mocked(api.post).mockRejectedValueOnce(new Error("offline"));

    await vm.generateAllQRCodes();

    expect(vm.selectedTableIds).toEqual([11]);
    expect(toastMock.error).toHaveBeenCalledWith(
      "tables.alert.qrGenerateFailed",
    );
    expect(toastMock.warning).not.toHaveBeenCalled();
  });

  it("starts with nothing selected", async () => {
    const vm = vmOf(
      await mountTab([
        buildTable({ id: 1, number: "A1" }),
        buildTable({ id: 2, number: "B1" }),
      ]),
    );
    expect(vm.selectedTableIds).toEqual([]);
    expect(vm.selectedPrintableCount).toBe(0);
  });

  it("toggles a single table on and off", async () => {
    const vm = vmOf(await mountTab([buildTable({ id: 1 })]));
    vm.toggleTableSelection(1);
    expect(vm.selectedTableIds).toEqual([1]);
    vm.toggleTableSelection(1);
    expect(vm.selectedTableIds).toEqual([]);
  });

  it("keeps a selection made under one filter when the filter changes", async () => {
    const wrapper = await mountTab([
      buildTable({ id: 1, number: "A1", location: "1F" }),
      buildTable({ id: 2, number: "B1", location: "2F" }),
    ]);
    const vm = vmOf(wrapper);

    vm.searchQuery = "1F";
    await wrapper.vm.$nextTick();
    vm.toggleTableSelection(1);

    // Filtering to another floor must not silently drop what is already picked:
    // building a print run across sections is the point of selecting at all.
    vm.searchQuery = "2F";
    await wrapper.vm.$nextTick();
    vm.toggleTableSelection(2);

    expect([...vm.selectedTableIds].sort()).toEqual([1, 2]);
  });

  it("select-all applies to the filtered set only", async () => {
    const wrapper = await mountTab([
      buildTable({ id: 1, number: "A1", location: "1F" }),
      buildTable({ id: 2, number: "B1", location: "2F" }),
    ]);
    const vm = vmOf(wrapper);

    vm.searchQuery = "1F";
    await wrapper.vm.$nextTick();
    vm.toggleSelectAllFiltered();

    expect(vm.selectedTableIds).toEqual([1]);
    expect(vm.allFilteredSelected).toBe(true);
  });

  it("prints exactly the selected tables, not the filtered ones", async () => {
    const wrapper = await mountTab([
      buildTable({ id: 1, number: "A1" }),
      buildTable({ id: 2, number: "B1" }),
      buildTable({ id: 3, number: "C1" }),
    ]);
    const vm = vmOf(wrapper);

    vm.toggleTableSelection(1);
    vm.toggleTableSelection(3);
    await vm.printSelectedTableQRCodes();

    expect(printQRCodeSheetInWindowMock).toHaveBeenCalledOnce();
    const [, , codes] = printQRCodeSheetInWindowMock.mock.calls[0];
    expect(codes).toHaveLength(2);
    expect(codes.map((code) => code.label)).toEqual([
      "tables.qrModal.title",
      "tables.qrModal.title",
    ]);
    expect(toPrintableDataUrlMock.mock.calls.map((c) => c[0])).toEqual([
      "qr-1",
      "qr-3",
    ]);
  });

  it("prints prepared pending table QR codes before live codes", async () => {
    const wrapper = await mountTab([
      buildTable({
        id: 1,
        number: "A1",
        qrCode: "live-qr-1",
        pendingQrCode: "pending-qr-1",
      }),
    ]);
    const vm = vmOf(wrapper);

    vm.toggleTableSelection(1);
    await vm.printSelectedTableQRCodes();

    expect(toPrintableDataUrlMock).toHaveBeenCalledWith("pending-qr-1");
  });

  it("opens the print window before asynchronously encoding table QR codes", async () => {
    let finishEncoding: ((dataUrl: string) => void) | undefined;
    toPrintableDataUrlMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishEncoding = resolve;
        }),
    );
    const wrapper = await mountTab([buildTable({ id: 1, number: "A1" })]);
    const openWindow = vi.spyOn(window, "open").mockReturnValue({} as Window);

    const printing = vmOf(wrapper).printAllTableQRCodes();

    try {
      expect(openWindow).toHaveBeenCalledOnce();
    } finally {
      finishEncoding?.("data:image/png;base64,qr-1");
      await printing;
    }
  });

  it("excludes placeholder pending table QR codes from selected printing", async () => {
    const wrapper = await mountTab([
      buildTable({ id: 1, number: "A1", qrCode: "pending:019469" }),
      buildTable({ id: 2, number: "B1", qrCode: "qr-2" }),
    ]);
    const vm = vmOf(wrapper);

    vm.toggleTableSelection(1);
    vm.toggleTableSelection(2);

    expect(vm.selectedPrintableCount).toBe(1);

    await vm.printSelectedTableQRCodes();

    expect(toastMock.warning).toHaveBeenCalledWith(
      "qrReadiness.skippedNotReady",
    );
    expect(toPrintableDataUrlMock.mock.calls.map((call) => call[0])).toEqual([
      "qr-2",
    ]);
  });

  it("does not render a scannable QR for placeholder pending codes", async () => {
    const wrapper = await mountTab([
      buildTable({ id: 1, number: "A1", qrCode: "pending:019469" }),
      buildTable({ id: 2, number: "B1", qrCode: "qr-2" }),
    ]);

    const rendered = () =>
      wrapper
        .findAllComponents(QRCodeRendererStub)
        .map((renderer) => renderer.props("content"));

    await wrapper.get('[data-testid="open-qr-1"]').trigger("click");
    expect(rendered()).toEqual([]);
    expect(wrapper.text()).toContain("qrReadiness.notReadyDescription");

    await wrapper.get('[data-testid="open-qr-2"]').trigger("click");
    expect(rendered()).toEqual(["qr-2"]);
  });

  it("prints every table despite an active filter", async () => {
    const wrapper = await mountTab([
      buildTable({ id: 1, number: "A1", location: "1F", qrCode: "pending:1" }),
      buildTable({ id: 2, number: "A2", location: "1F", qrCode: "qr-2" }),
      buildTable({ id: 3, number: "B1", location: "2F", qrCode: "qr-3" }),
    ]);
    const vm = vmOf(wrapper);
    vi.spyOn(window, "open").mockReturnValue({} as Window);

    vm.searchQuery = "1F";
    await wrapper.vm.$nextTick();
    await vm.printAllTableQRCodes();

    expect(toastMock.warning).toHaveBeenCalledWith(
      "qrReadiness.skippedNotReady",
    );
    expect(toPrintableDataUrlMock.mock.calls.map((call) => call[0])).toEqual([
      "qr-2",
      "qr-3",
    ]);
  });

  it("warns instead of opening an empty sheet when nothing is selected", async () => {
    const vm = vmOf(await mountTab([buildTable({ id: 1 })]));
    await vm.printSelectedTableQRCodes();
    expect(printQRCodeSheetMock).not.toHaveBeenCalled();
    expect(toastMock.warning).toHaveBeenCalledWith(
      "tables.alert.nothingToPrint",
    );
  });

  it("drops selected ids that no longer exist after a refetch", async () => {
    const wrapper = await mountTab([
      buildTable({ id: 1 }),
      buildTable({ id: 2 }),
    ]);
    const vm = vmOf(wrapper);
    vm.toggleTableSelection(1);
    vm.toggleTableSelection(2);

    // table 2 deleted elsewhere; a stale id would print a QR that no longer exists
    vi.mocked(api.get).mockResolvedValue({
      data: { success: true, data: [buildTable({ id: 1 })] },
    } as never);
    await (
      wrapper.vm as unknown as { fetchTables: () => Promise<void> }
    ).fetchTables();
    await flushPromises();

    expect(vm.selectedTableIds).toEqual([1]);
  });

  it("releases at once, and restores the card when the server refuses", async () => {
    let reject!: (error: Error) => void;
    vi.mocked(api.post).mockReturnValue(
      new Promise((_resolve, fail) => (reject = fail)),
    );
    const wrapper = await mountTab([buildTable({ isOccupied: true })]);
    const button = () => wrapper.get('[data-testid="status-table-11"]');
    const occupiedLabel = button().text();

    await button().trigger("click");
    expect(button().text()).not.toBe(occupiedLabel);
    expect(button().attributes("disabled")).toBeDefined();

    reject(new Error("refused"));
    await flushPromises();
    expect(button().text()).toBe(occupiedLabel);
    expect(toastMock.error).toHaveBeenCalledWith(
      "tables.alert.statusChangeFailed",
    );
  });
});
