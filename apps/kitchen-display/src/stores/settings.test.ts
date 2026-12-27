import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import {
  mount,
  flushPromises,
  DOMWrapper,
  enableAutoUnmount,
} from "@vue/test-utils";
import SettingsView from "@/views/SettingsView.vue";
import { nextTick } from "vue";
import { useSettingsStore } from "./settings";

beforeEach(() => {
  localStorage.clear();
  setActivePinia(createPinia());
  document.documentElement.className = "";
});

describe("useSettingsStore", () => {
  it("loads saved settings by merging them with defaults", async () => {
    localStorage.setItem(
      "kitchen_settings",
      JSON.stringify({
        audioEnabled: false,
        refreshInterval: 45,
        theme: "dark",
      }),
    );
    const store = useSettingsStore();

    store.loadSettings();
    await nextTick();

    expect(store.settings).toMatchObject({
      audioEnabled: false,
      refreshInterval: 45,
      autoRefresh: true,
      warningThreshold: 10,
      urgentThreshold: 15,
    });
    expect(store.audioEnabled).toBe(false);
    expect(store.refreshInterval).toBe(45);
  });

  it("falls back to defaults when persisted settings are invalid JSON", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    localStorage.setItem("kitchen_settings", "{not-json");
    const store = useSettingsStore();

    store.loadSettings();

    expect(store.settings.audioEnabled).toBe(true);
    expect(store.settings.refreshInterval).toBe(30);
    expect(console.error).toHaveBeenCalled();
  });

  it("persists updated settings and toggles common display options", async () => {
    const store = useSettingsStore();

    store.toggleAudio();
    store.toggleAutoRefresh();
    store.toggleCustomerNames();
    await nextTick();

    expect(store.settings.audioEnabled).toBe(false);
    expect(store.settings.autoRefresh).toBe(false);
    expect(store.settings.showCustomerNames).toBe(false);
    expect(JSON.parse(localStorage.getItem("kitchen_settings")!)).toMatchObject(
      {
        audioEnabled: false,
        autoRefresh: false,
        showCustomerNames: false,
      },
    );
  });

  it("clamps numeric settings to safe kitchen display ranges", () => {
    const store = useSettingsStore();

    store.setSoundVolume(150);
    store.setRefreshInterval(1);
    store.setUrgentThreshold(99);
    store.setWarningThreshold(-10);

    expect(store.settings.soundVolume).toBe(100);
    expect(store.settings.refreshInterval).toBe(5);
    expect(store.settings.urgentThreshold).toBe(60);
    expect(store.settings.warningThreshold).toBe(1);
  });

  it("applies the font size without wiping other root classes", () => {
    const store = useSettingsStore();
    document.documentElement.classList.add("dark");

    store.setFontSize("extra-large");
    store.setFontSize("large");

    expect([...document.documentElement.classList]).toEqual([
      "dark",
      "text-lg",
    ]);
  });
});

enableAutoUnmount(afterEach);
it("exposes named switches and time selects that write to the store", async () => {
  const wrapper = mount(SettingsView, { attachTo: document.body });
  const store = useSettingsStore();
  const switches = wrapper.findAll('input[role="switch"]');
  expect(switches).toHaveLength(3);
  const before = store.settings.showCustomerNames;
  await switches[0].setValue(!before);
  expect(store.settings.showCustomerNames).toBe(!before);

  expect(wrapper.get('label[for="urgent-threshold"]').text()).toBe("緊急時間");
  await wrapper.get("#urgent-threshold").setValue("30");
  expect(store.settings.urgentThreshold).toBe(30);
});
