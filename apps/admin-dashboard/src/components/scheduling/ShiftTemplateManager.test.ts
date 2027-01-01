// @vitest-environment jsdom

import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import ShiftTemplateManager from "./ShiftTemplateManager.vue";
import { schedulingService } from "@/services/schedulingService";

vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("vue-toastification", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}));
vi.mock("@/services/schedulingService", () => ({
  schedulingService: {
    createShiftTemplate: vi.fn().mockResolvedValue({ id: 2 }),
    updateShiftTemplate: vi.fn().mockResolvedValue({ id: 1 }),
  },
}));

const night = {
  id: 1,
  name: "Night",
  startTime: "18:00",
  endTime: "02:00",
  shiftType: "overnight",
  breakDurationMinutes: 60,
};

const mountManager = () =>
  mount(ShiftTemplateManager, {
    props: {
      isOpen: true,
      restaurantId: "r1",
      templates: [night] as never,
    },
    global: { stubs: { teleport: true, ShiftColorField: true } },
  });

describe("ShiftTemplateManager", () => {
  it("keeps the shift type and break when a template is renamed", async () => {
    const wrapper = mountManager();
    await wrapper
      .get('[aria-label="shiftTemplates.editTemplate Night"]')
      .trigger("click");
    await wrapper.get("#quick-template-name").setValue("Late");
    await wrapper.get("form").trigger("submit");
    await flushPromises();

    expect(schedulingService.updateShiftTemplate).toHaveBeenCalledWith(
      1,
      expect.objectContaining({
        shiftType: "overnight",
        durationMinutes: 420,
      }),
    );
  });

  it("creates with weekdays the full editor accepts", async () => {
    const wrapper = mountManager();
    await wrapper.get("#quick-template-name").setValue("Day");
    await wrapper.get("form").trigger("submit");
    await flushPromises();

    expect(schedulingService.createShiftTemplate).toHaveBeenCalledWith(
      "r1",
      expect.objectContaining({ applicableDays: "[1,2,3,4,5]" }),
    );
  });
});
