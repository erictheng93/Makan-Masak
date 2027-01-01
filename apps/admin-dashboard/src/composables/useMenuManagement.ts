import {
  ref,
  computed,
  watch,
  onMounted,
  onUnmounted,
  getCurrentInstance,
} from "vue";
import { useRealtime } from "@/services/realtimeService";
import { RealtimeEventType } from "@makanmasak/shared-types";
import { api } from "@/services/api";
import { useRowWrites } from "@/composables/useRowWrites";
import { removeRow } from "@/utils/removeRow";
import { useAuthStore } from "@/stores/auth";
import { useToast } from "vue-toastification";
import { useI18n } from "@/i18n";
import type { MenuItemImportInput } from "@/utils/menuItemImport";
import type { ImageMenuCategoryDraft } from "@/utils/imageAssistedMenuImport";
import type { ImageVariants } from "@/composables/useImageUpload";
import { getApiErrorCode, isRecord } from "@makanmasak/shared/utils/unknown";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";
import { markErrorHandled } from "@/utils/errorHandler";

export interface CategoryData {
  id: number;
  name: string;
  nameEn?: string;
  description?: string;
  sortOrder: number;
  isActive?: boolean;
  isVisible?: boolean;
  itemCount?: number;
}

export interface MenuItemData {
  id: number;
  categoryId: number;
  catalogType: "menu_item" | "product";
  name: string;
  nameEn?: string | null;
  description?: string | null;
  price: number;
  originalPrice?: number | null;
  costPrice?: number | null;
  ingredients?: string | null;
  spiceLevel?: number;
  preparationTime?: number;
  calories?: number | null;
  dietaryInfo?: Record<string, boolean>;
  allergens?: string[];
  tags?: string[];
  keywords?: string | null;
  options?: Record<string, unknown> | null;
  imageUrl?: string | null;
  imageId?: string | null;
  imageVariants?: ImageVariants | null;
  isFeatured: boolean;
  isAvailable: boolean;
  sortOrder: number;
  inventoryCount?: number | null;
  minInventoryAlert?: number | null;
  orderCount?: number;
  /** Diners who saved this dish; only on the owner's `includeAll` read. */
  favoriteCount?: number;
  rating?: number;
  reviewCount?: number;
  /**
   * Unix-ms timestamp from menu_items.updated_at_ms. Echoed back on save as the
   * optimistic-lock precondition, so a stale form cannot overwrite someone
   * else's concurrent edit (#85).
   */
  updatedAt?: number;
}

/**
 * Outcome of a single-item save.
 *
 * "conflict" is separate from "failed" on purpose: the remedy is to reload the
 * item, not to retry the same body, and the UI has to say so.
 */
export type SaveMenuItemOutcome = "saved" | "failed" | "conflict";

interface ApiValidationDetail {
  field?: string;
  index?: number;
  message?: string;
}

interface ApiErrorPayload {
  message?: string;
  details?: ApiValidationDetail[];
}

function getApiErrorPayload(error: unknown): ApiErrorPayload | undefined {
  if (
    !isRecord(error) ||
    !isRecord(error.response) ||
    !isRecord(error.response.data) ||
    !isRecord(error.response.data.error)
  ) {
    return undefined;
  }

  const payload = error.response.data.error;
  return {
    message: typeof payload.message === "string" ? payload.message : undefined,
    details: Array.isArray(payload.details)
      ? payload.details.filter(isRecord).map((detail) => ({
          field: typeof detail.field === "string" ? detail.field : undefined,
          index: typeof detail.index === "number" ? detail.index : undefined,
          message:
            typeof detail.message === "string" ? detail.message : undefined,
        }))
      : undefined,
  };
}

// Singleton state — shared across components within the same page
const categories = ref<CategoryData[]>([]);
const menuItems = ref<MenuItemData[]>([]);
const isLoading = ref(false);
// The last read failed, so an empty list says nothing about the menu.
const loadFailed = ref(false);
const selectedCategoryId = ref<number | null>(null);
let menuRequest = 0;
let listedRestaurantId: string | number | null = null;
// Own writes in flight / just finished: the realtime echo of our own write must
// not refetch on top of the save. Events in this window are deferred to one
// background refetch after it, so another device's change is not lost.
let ownWrites = 0;
let lastOwnWriteEnd = 0;
const OWN_WRITE_ECHO_MS = 2000;
// Availability the owner last asked for, while a dish's switch is being saved.
const wantedAvailability = new Map<number, boolean>();

const normalizeItem = (item: MenuItemData): MenuItemData => ({
  ...item,
  nameEn: item.nameEn || "",
  catalogType: item.catalogType ?? "menu_item",
  isFeatured: !!item.isFeatured,
  isAvailable: !!item.isAvailable,
});

// A menu read that overlaps an own write is asked again, so it cannot undo it.
const menuWrites = useRowWrites<number>();

async function trackOwnWrite<T>(write: () => Promise<T>): Promise<T> {
  ownWrites++;
  try {
    return await menuWrites.track(write);
  } finally {
    ownWrites--;
    lastOwnWriteEnd = Date.now();
  }
}

export function useMenuManagement() {
  const authStore = useAuthStore();
  const toast = useToast();
  const { t } = useI18n();

  let disposed = false;

  // ── Computed ──

  const filteredItemsByCategory = computed(() => {
    if (selectedCategoryId.value === null) return menuItems.value;
    return menuItems.value.filter(
      (item) => item.categoryId === selectedCategoryId.value,
    );
  });

  const getItemsInCategory = (categoryId: number) => {
    return menuItems.value.filter((item) => item.categoryId === categoryId);
  };

  const getCategoryName = (categoryId: number) => {
    const cat = categories.value.find((c) => c.id === categoryId);
    return cat?.name ?? t("menu.unknownCategory");
  };

  // Patch local state from a write response; false means the response lacked
  // the entity and the caller must refetch.
  const upsertItem = (saved: MenuItemData | undefined): boolean => {
    if (!saved?.id) return false;
    const index = menuItems.value.findIndex((i) => i.id === saved.id);
    const next = normalizeItem({
      ...(index >= 0 ? menuItems.value[index] : {}),
      ...saved,
    });
    if (index >= 0) menuItems.value[index] = next;
    else menuItems.value.push(next);
    return true;
  };

  const upsertCategory = (saved: CategoryData | undefined): boolean => {
    if (!saved?.id) return false;
    const index = categories.value.findIndex((c) => c.id === saved.id);
    const next = {
      itemCount: 0,
      ...(index >= 0 ? categories.value[index] : {}),
      ...saved,
      nameEn: saved.nameEn || "",
    };
    if (index >= 0) categories.value[index] = next;
    else categories.value.push(next);
    categories.value.sort((a, b) => a.sortOrder - b.sortOrder);
    return true;
  };

  // ── Fetch ──

  const fetchMenu = async () => {
    if (!authStore.restaurantId || disposed) return;
    const restaurantId = authStore.restaurantId;
    const request = ++menuRequest;
    // These lists outlive the page; another shop's dishes must not stand in.
    if (listedRestaurantId !== restaurantId) {
      listedRestaurantId = restaurantId;
      categories.value = [];
      menuItems.value = [];
    }
    isLoading.value = true;
    try {
      const response = await menuWrites.read(() =>
        api.get<{
          categories: CategoryData[];
          menuItems: MenuItemData[];
        }>(`/menu/${restaurantId}?includeAll=true`, {
          headers: { "Cache-Control": "no-cache" },
        }),
      );
      if (
        disposed ||
        request !== menuRequest ||
        restaurantId !== authStore.restaurantId
      )
        return;
      const payload = response.data?.success ? response.data.data : undefined;
      loadFailed.value = !payload;
      if (payload) {
        categories.value = payload.categories.map((c) => ({
          ...c,
          nameEn: c.nameEn || "",
        }));
        // Module-level selection survives a restaurant switch; drop it if the
        // new list no longer has that category.
        if (
          selectedCategoryId.value !== null &&
          !categories.value.some((c) => c.id === selectedCategoryId.value)
        ) {
          selectedCategoryId.value = null;
        }
        // No client-side deleted-item filter: soft-deleted items carry
        // deleted_at_ms and the API excludes them at the source (#80). The old
        // sortOrder !== -1 convention is retired.
        // updatedAt rides along: saveMenuItem needs a version to send, or an
        // edit cannot be checked against concurrent changes (#85).
        menuItems.value = payload.menuItems.map(normalizeItem);
      }
    } catch (error) {
      if (
        disposed ||
        request !== menuRequest ||
        restaurantId !== authStore.restaurantId
      )
        return;
      console.error("Failed to fetch menu:", error);
      loadFailed.value = true;
      // With nothing listed, the page says it in place of the dishes.
      if (menuItems.value.length) toast.error(t("menu.errors.fetchFailed"));
    } finally {
      if (
        !disposed &&
        request === menuRequest &&
        restaurantId === authStore.restaurantId
      )
        isLoading.value = false;
    }
  };

  if (getCurrentInstance()) {
    const realtime = useRealtime();
    let subscription: string | undefined;
    let refreshing = false;
    let dirty = false;
    const refresh = async () => {
      dirty = true;
      if (refreshing || disposed) return;
      refreshing = true;
      try {
        while (dirty && !disposed) {
          dirty = false;
          await fetchMenu();
        }
      } finally {
        refreshing = false;
      }
    };
    let deferred: ReturnType<typeof setTimeout> | undefined;
    // Events inside the own-write window may be another device's change, so
    // they are deferred to one background refetch, never dropped.
    const onMenuEvent = () => {
      if (deferred || disposed) return;
      const wait =
        ownWrites > 0
          ? OWN_WRITE_ECHO_MS
          : lastOwnWriteEnd + OWN_WRITE_ECHO_MS - Date.now();
      if (wait <= 0) return void refresh();
      deferred = setTimeout(() => {
        deferred = undefined;
        onMenuEvent();
      }, wait);
    };
    onMounted(() => {
      subscription = realtime.subscribe(
        RealtimeEventType.MENU_AVAILABILITY_UPDATE,
        (event) => {
          if (event.restaurantId === String(authStore.restaurantId))
            onMenuEvent();
        },
      );
    });
    // Refetch only on a reconnect after a drop: the first connect is not a gap
    // in this page's data, the menu was just fetched on mount.
    let hasBeenConnected = realtime.connectionStatus.value === "connected";
    let dropped = false;
    watch(realtime.connectionStatus, (status) => {
      if (status !== "connected") {
        dropped = hasBeenConnected;
        return;
      }
      hasBeenConnected = true;
      if (dropped) void refresh();
      dropped = false;
    });
    onUnmounted(() => {
      disposed = true;
      clearTimeout(deferred);
      if (subscription) realtime.unsubscribe(subscription);
    });
  }

  // ── Category CRUD ──

  const saveCategory = async (
    form: {
      name: string;
      nameEn?: string;
      description?: string;
      sortOrder: number;
      isVisible?: boolean;
    },
    editingId?: number,
  ): Promise<{ id?: number } | null> => {
    if (!authStore.restaurantId) return null;
    try {
      let saved: CategoryData | undefined;
      if (editingId) {
        // isVisible is update-only in the API contract (createCategorySchema
        // does not declare it, so POSTing it would just be stripped). New
        // categories start visible by DB default.
        const response = await trackOwnWrite(() =>
          api.put<CategoryData>(`/menu/categories/${editingId}`, form),
        );
        saved = response.data?.data;
        toast.success(t("menu.toast.categoryUpdated"));
      } else {
        const { isVisible: _isVisible, ...createPayload } = form;
        const response = await trackOwnWrite(() =>
          api.post<CategoryData>(
            `/menu/${authStore.restaurantId}/categories`,
            createPayload,
          ),
        );
        saved = response.data?.data;
        toast.success(t("menu.toast.categoryCreated"));
      }
      if (!upsertCategory(saved)) await fetchMenu();
      return { id: saved?.id };
    } catch (error: unknown) {
      console.error("Failed to save category:", error);
      toast.error(
        resolveUserFacingError(error, t, {
          fallbackKey: "menu.errors.saveFailed",
        }).message,
      );
      return null;
    }
  };

  const deleteCategory = async (categoryId: number) => {
    try {
      await trackOwnWrite(() => api.delete(`/menu/categories/${categoryId}`));
      // The server has confirmed: drop the category and its dishes here too.
      categories.value = categories.value.filter((c) => c.id !== categoryId);
      menuItems.value = menuItems.value.filter(
        (i) => i.categoryId !== categoryId,
      );
      toast.success(t("menu.toast.categoryDeleted"));
      if (selectedCategoryId.value === categoryId) {
        selectedCategoryId.value = null;
      }
    } catch (error: unknown) {
      console.error("Failed to delete category:", error);
      toast.error(
        resolveUserFacingError(error, t, {
          fallbackKey: "menu.errors.deleteFailed",
        }).message,
      );
      await fetchMenu();
    }
  };

  const reorderCategories = async (orderedCategories: CategoryData[]) => {
    if (!authStore.restaurantId) return;
    const before = new Map(
      categories.value.map((c, index) => [
        c.id,
        { index, sortOrder: c.sortOrder },
      ]),
    );
    // Optimistic update, sortOrder included: a later category edit sends it.
    categories.value = orderedCategories.map((c, i) => ({
      ...c,
      sortOrder: i,
    }));
    try {
      await trackOwnWrite(() =>
        api.patch(`/menu/${authStore.restaurantId}/categories/reorder`, {
          categories: orderedCategories.map((c, i) => ({
            id: c.id,
            sortOrder: i,
          })),
        }),
      );
    } catch (error) {
      console.error("Failed to reorder categories:", error);
      toast.error(t("menu.errors.reorderFailed"));
      categories.value = categories.value
        .map((c) => ({
          ...c,
          sortOrder: before.get(c.id)?.sortOrder ?? c.sortOrder,
        }))
        .sort(
          (a, b) =>
            (before.get(a.id)?.index ?? 0) - (before.get(b.id)?.index ?? 0),
        );
      await fetchMenu();
    }
  };

  // ── Menu Item CRUD ──

  const saveMenuItem = async (
    form: {
      name: string;
      nameEn?: string | null;
      description?: string | null;
      price: number;
      originalPrice?: number | null;
      costPrice?: number | null;
      ingredients?: string | null;
      spiceLevel?: number;
      preparationTime?: number;
      calories?: number | null;
      dietaryInfo?: Record<string, boolean>;
      allergens?: string[];
      tags?: string[];
      keywords?: string | null;
      options?: Record<string, unknown> | null;
      categoryId: number;
      catalogType?: "menu_item" | "product";
      imageUrl?: string | null;
      imageId?: string | null;
      imageVariants?: ImageVariants | null;
      isFeatured: boolean;
      isAvailable: boolean;
      sortOrder: number;
      inventoryCount?: number | null;
      minInventoryAlert?: number | null;
      // Set when editing: the updatedAt the form was populated from.
      updatedAt?: number;
    },
    editingId?: number,
    // `quiet`: the caller has more to write and reports success itself.
    { quiet = false } = {},
  ): Promise<SaveMenuItemOutcome> => {
    if (!authStore.restaurantId) return "failed";
    try {
      let saved: MenuItemData | undefined;
      const payload = {
        ...form,
        price: Number(form.price),
        categoryId: Number(form.categoryId),
        imageUrl: form.imageUrl || null,
        imageId: form.imageId || null,
        imageVariants: form.imageVariants ?? null,
      };
      if (editingId) {
        // The form writes every field it rendered, so it must prove which
        // version it rendered. A form with no version cannot be saved safely —
        // treat it as a conflict so the UI offers the same reload remedy
        // instead of sending a body the API would reject as invalid (#85).
        if (!form.updatedAt) return "conflict";
        const response = await trackOwnWrite(() =>
          api.put<MenuItemData>(`/menu/items/${editingId}`, {
            ...payload,
            updatedAt: form.updatedAt,
          }),
        );
        saved = response.data?.data;
        if (!quiet) toast.success(t("menu.toast.itemUpdated"));
      } else {
        const { updatedAt: _updatedAt, ...createPayload } = payload;
        const response = await trackOwnWrite(() =>
          api.post<MenuItemData>(
            `/menu/${authStore.restaurantId}/items`,
            createPayload,
          ),
        );
        saved = response.data?.data;
        toast.success(t("menu.toast.itemCreated"));
      }
      if (!upsertItem(saved)) await fetchMenu();
      return "saved";
    } catch (error: unknown) {
      markErrorHandled(error);
      console.error("Failed to save menu item:", error);
      if (getApiErrorCode(error) === "MENU_ITEM_MODIFIED") {
        return "conflict";
      }
      toast.error(describeSaveFailure(error));
      return "failed";
    }
  };

  const MENU_FIELD_LABEL_KEYS: Record<string, string> = {
    name: "menu.form.itemName",
    categoryId: "menu.form.category",
    price: "menu.form.price",
    originalPrice: "menu.form.originalPrice",
    description: "menu.form.description",
    preparationTime: "menu.form.preparationTime",
    inventoryCount: "menu.form.inventoryCount",
    options: "menu.form.options",
  };

  const localizeValidationMessage = (rawMessage: string): string => {
    if (
      rawMessage.includes("price cannot be higher than originalPrice") ||
      rawMessage.includes("originalPrice")
    ) {
      return t("menu.errors.priceExceedsOriginal");
    }
    if (rawMessage === "Validation failed") {
      return t("menu.errors.validationFailed");
    }
    if (/^Required$/i.test(rawMessage)) {
      return t("common.fillRequired");
    }
    if (
      /^Too (small|big)/i.test(rawMessage) ||
      /^Invalid input/i.test(rawMessage)
    ) {
      return t("menu.errors.invalidFieldValue");
    }
    return rawMessage;
  };

  /**
   * Say which field the API rejected, not just that something was rejected.
   *
   * A shape error in the hand-typed `options` JSON surfaced as the envelope's
   * generic "Validation failed" while `error.details` already carried the zod
   * issue naming the offending key — the one piece of information the owner
   * needed to fix it. Same source `describeImportFailure` reads for CSV rows.
   */
  const describeSaveFailure = (error: unknown): string => {
    const apiError = getApiErrorPayload(error);
    const details = apiError?.details ?? [];
    const issue = details.find((detail) => detail.message);

    if (issue?.message) {
      if (issue.message.includes("price cannot be higher than originalPrice")) {
        return t("menu.errors.priceExceedsOriginal");
      }
      const localizedMessage =
        issue.field === "name" && /^Too big/i.test(issue.message)
          ? t("menu.errors.itemNameTooLong")
          : localizeValidationMessage(issue.message);
      if (issue.field) {
        const rootField = issue.field.split(".")[0];
        const fieldKey = MENU_FIELD_LABEL_KEYS[rootField];
        const fieldLabel = fieldKey ? t(fieldKey) : issue.field;
        return `${fieldLabel}: ${localizedMessage}`;
      }
      return localizedMessage;
    }
    if (apiError?.message) {
      return localizeValidationMessage(apiError.message);
    }
    return t("menu.errors.saveFailed");
  };

  /**
   * Turn a failed bulk import into one sentence the owner can act on.
   *
   * The API reports per-row problems in `error.details` — zod paths like
   * "items.6.price" for shape errors, `{ index }` for the cross-tenant category
   * check — and `index` is the 0-based position in the array we submitted, which
   * is CSV line `index + 2` (line 1 is the header, matching the wording
   * parseMenuItemImport already uses).
   */
  const describeImportFailure = (error: unknown, lines?: number[]): string => {
    const apiError = getApiErrorPayload(error);
    const details = apiError?.details ?? [];

    for (const detail of details) {
      const index =
        typeof detail?.index === "number"
          ? detail.index
          : Number(String(detail?.field ?? "").split(".")[1]);
      if (Number.isInteger(index)) {
        return t("menu.errors.importRowFailed", {
          // `lines` maps the submitted (compacted) index back to its CSV line.
          row: lines?.[index] ?? index + 2,
          reason: detail?.message || apiError?.message || "",
        });
      }
    }

    return apiError?.message || t("menu.errors.importFailed");
  };

  const importMenuItems = async (
    items: MenuItemImportInput[],
    lines?: number[],
  ) => {
    if (!authStore.restaurantId || items.length === 0) return;
    try {
      // One atomic request, not one POST per row: a per-row loop left every
      // item before the failing one committed, so a retry duplicated them (#85).
      const response = await api.post<{ created: number }>(
        `/menu/${authStore.restaurantId}/items/bulk`,
        { items },
      );
      const created = response.data?.data?.created ?? items.length;
      toast.success(t("menu.toast.itemsImported", { count: created }));
      await fetchMenu();
    } catch (error: unknown) {
      console.error("Failed to import menu items:", error);
      const message = describeImportFailure(error, lines);
      toast.error(message);
      // Nothing was written, so the caller can safely offer a retry — it must
      // show which row stopped it, hence the message rides on the error.
      throw new Error(message);
    }
  };

  /**
   * Categories deliberately remain individual requests: the existing API has
   * no category bulk endpoint. Callers then use importMenuItems once for the
   * atomic item write; if that write fails, these empty categories are kept for
   * a safe retry rather than attempting an unreliable cross-request rollback.
   */
  const createImageAssistedCategories = async (
    drafts: ImageMenuCategoryDraft[],
    ids: Map<string, number> = new Map(),
  ): Promise<Map<string, number>> => {
    if (!authStore.restaurantId) return ids;

    for (const draft of drafts) {
      if (ids.has(draft.key)) continue;
      const response = await api.post<CategoryData>(
        `/menu/${authStore.restaurantId}/categories`,
        { name: draft.name, sortOrder: draft.sortOrder },
      );
      const category = response.data?.data;
      if (!category?.id) {
        throw new Error("Category creation returned no category id");
      }
      ids.set(draft.key, category.id);
    }
    return ids;
  };

  const deleteMenuItem = async (item: MenuItemData) => {
    const restore = removeRow(menuItems.value, item.id);
    try {
      await trackOwnWrite(() => api.delete(`/menu/items/${item.id}`));
      toast.success(t("menu.toast.itemDeleted"));
    } catch (error: unknown) {
      console.error("Failed to delete menu item:", error);
      toast.error(
        resolveUserFacingError(error, t, {
          fallbackKey: "menu.errors.deleteFailed",
        }).message,
      );
      restore();
      // It may be gone already (deleted elsewhere), so check.
      await fetchMenu();
    }
  };

  /**
   * Flips at once and sends one request at a time; taps made meanwhile are
   * sent as the newest wanted state once the reply is in. Resolves false for
   * those later taps: the first call is the one that finishes.
   */
  const toggleMenuItemStatus = async (item: MenuItemData): Promise<boolean> => {
    const row = () => menuItems.value.find((i) => i.id === item.id);
    const target = row();
    if (!target) return false;
    let confirmed = target.isAvailable;
    const queued = wantedAvailability.has(item.id);
    target.isAvailable = !confirmed; // optimistic
    wantedAvailability.set(item.id, target.isAvailable);
    if (queued) return false;
    try {
      let wanted: boolean;
      while ((wanted = wantedAvailability.get(item.id)!) !== confirmed) {
        // Deliberately no updatedAt: this writes availability and nothing else,
        // so it cannot clobber a concurrent price or name edit, and the newest
        // sold-out decision is the one that should win. Sending a version here
        // would make the toggle fail whenever anything else about the item had
        // changed — see STOCK_ONLY_ITEM_FIELDS in the API's menu schemas (#85).
        const response = await trackOwnWrite(() =>
          api.put<MenuItemData>(`/menu/items/${item.id}`, {
            isAvailable: wanted,
          }),
        );
        confirmed = wanted;
        // Version and fields travel together: a new updatedAt over an old price
        // would let the next edit here silently revert another device's change.
        const saved = response.data?.data;
        if (saved && row()) {
          upsertItem({
            ...saved,
            id: item.id,
            isAvailable: wantedAvailability.get(item.id)!,
          });
        }
      }
    } catch (error) {
      console.error("Failed to toggle status:", error);
      const current = row();
      if (current) current.isAvailable = confirmed;
      toast.error(t("menu.errors.toggleFailed"));
    } finally {
      wantedAvailability.delete(item.id);
    }
    return true;
  };

  return {
    // State
    categories,
    menuItems,
    isLoading,
    loadFailed,
    selectedCategoryId,
    // The restaurant currently being managed — for a platform admin this is the
    // one picked in the header selector, not anything carried in their token.
    // Wrapped in computed() because Pinia unwraps store refs on access, which
    // would otherwise snapshot the value at composable-call time.
    restaurantId: computed(() => authStore.restaurantId),
    // Computed
    filteredItemsByCategory,
    // Methods
    getItemsInCategory,
    getCategoryName,
    fetchMenu,
    saveCategory,
    deleteCategory,
    reorderCategories,
    saveMenuItem,
    importMenuItems,
    createImageAssistedCategories,
    deleteMenuItem,
    toggleMenuItemStatus,
  };
}
