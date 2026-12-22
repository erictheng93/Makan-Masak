<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { useRouter } from "vue-router";
import menuApi from "@/services/menuApi";
import GroupCartPanel from "@/components/group/GroupCartPanel.vue";
import HostRecoveryPanel from "@/components/group/HostRecoveryPanel.vue";
import InvitePanel from "@/components/group/InvitePanel.vue";
import { useGroupOrder } from "@/composables/useGroupOrder";
import { useI18n } from "@/composables/useI18n";
import { getGroupOrderErrorI18nKey } from "@/utils/group-order-error";
import { getOrderSubmitErrorCodeI18nKey } from "@/utils/order-submit-error";
import { storeGuestOrderToken } from "@/utils/guest-order-tokens";
import type { SplitBillConfig } from "@/composables/useGroupOrder";
import type { GroupOrderFeeMode } from "@makanmasak/shared-types";

const props = defineProps<{
  groupOrderId: string;
}>();

const router = useRouter();
const { t, tWithParams } = useI18n();
const group = useGroupOrder({ restaurantId: "" });

const shareCode = computed(() => group.groupOrder.value?.shareCode ?? "");
const shareLink = computed(() => (shareCode.value ? group.getShareLink() : ""));
const viewError = ref("");
const splitNotice = ref("");
const submitError = ref("");
const orderPlacedWarning = ref("");
const isSubmitting = ref(false);
const hasSessionExpired = computed(() => group.sessionExpired?.value === true);

const isLocked = computed(() => {
  const status = group.groupOrder.value?.status;
  return status !== undefined && status !== "active" && status !== "completed";
});

const canSubmitOrder = computed(
  () => group.isHost.value && group.groupOrder.value?.status === "active",
);
// Finalize refuses an empty group, so the button says so up front instead of
// sending the host a round trip that can only fail.
const isCartEmpty = computed(
  () => (group.groupOrder.value?.cartItems.length ?? 0) === 0,
);
const isCompleted = computed(
  () => group.groupOrder.value?.status === "completed",
);

const currentUserId = computed(() => group.currentMemberId?.value ?? "");

// Scan-to-join names people "Member 3"; this is where they fix that.
const myName = computed(
  () =>
    group.groupOrder.value?.members.find((m) => m.id === currentUserId.value)
      ?.name ?? "",
);
const isRemoved = computed(() => group.removedFromGroup?.value === true);

// Host only. Two taps: the first says what goes with the member.
const confirmingRemoveId = ref<string | null>(null);
const removingMemberId = ref<string | null>(null);
const removeError = ref("");

function itemCountFor(memberId: string): number {
  return (
    group.groupOrder.value?.cartItems.filter((i) => i.addedBy === memberId)
      .length ?? 0
  );
}

async function removeMember(memberId: string): Promise<void> {
  if (removingMemberId.value) return;
  removingMemberId.value = memberId;
  removeError.value = "";
  try {
    await group.removeMember(memberId);
    confirmingRemoveId.value = null;
  } catch (error) {
    removeError.value = t(
      getGroupOrderErrorI18nKey(error, "group.removeMemberFailed"),
    );
  } finally {
    removingMemberId.value = null;
  }
}

const isRenaming = ref(false);
const nameDraft = ref("");
const renameError = ref("");
const isSavingName = ref(false);

function startRename(): void {
  nameDraft.value = myName.value;
  renameError.value = "";
  isRenaming.value = true;
}

async function saveName(): Promise<void> {
  const name = nameDraft.value.trim();
  if (!name) {
    renameError.value = t("groupJoin.nameRequired");
    return;
  }
  if (name === myName.value) {
    isRenaming.value = false;
    return;
  }
  isSavingName.value = true;
  renameError.value = "";
  try {
    await group.renameMe(name);
    isRenaming.value = false;
  } catch (error) {
    renameError.value = t(
      (error as { code?: unknown })?.code === "GROUP_MEMBER_NAME_TAKEN"
        ? "groupJoin.nameTaken"
        : getGroupOrderErrorI18nKey(error, "group.renameFailed"),
    );
  } finally {
    isSavingName.value = false;
  }
}

const menuRoute = computed(() => {
  const groupOrder = group.groupOrder.value;
  if (!groupOrder?.restaurantId || !groupOrder.tableId) return null;

  return {
    name: "RestaurantMenu",
    params: {
      restaurantId: groupOrder.restaurantId,
      tableId: Number(groupOrder.tableId),
    },
  };
});

const autoSubmitError = ref("");
const isSavingAutoSubmit = ref(false);

async function toggleAutoSubmit(): Promise<void> {
  if (isSavingAutoSubmit.value) return;
  isSavingAutoSubmit.value = true;
  autoSubmitError.value = "";

  try {
    await group.setAutoSubmitOnExpiry(!group.autoSubmitOnExpiry.value);
  } catch (error) {
    autoSubmitError.value = t(
      getGroupOrderErrorI18nKey(error, "group.autoSubmitFailed"),
    );
  } finally {
    isSavingAutoSubmit.value = false;
  }
}

/**
 * Rates come from the restaurant, the same source the ordinary cart reads. A
 * preview built on anything else shows a number the kitchen will not charge —
 * the bug the cart already carries a comment about.
 */
async function loadChargeRates(restaurantId: string): Promise<void> {
  if (!restaurantId) return;
  try {
    const restaurant = await menuApi.getRestaurant(restaurantId);
    const settings = (restaurant?.settings ?? {}) as Record<string, unknown>;
    group.setChargeRates({
      serviceChargeRate: Number(settings.serviceChargeRate),
      taxRate: Number(settings.taxRate),
      currency: settings.currency,
    });
  } catch {
    // Leaving the rates at zero shows food-only figures rather than blocking
    // the whole cart on a settings lookup.
  }
}

async function loadGroupOrder(): Promise<void> {
  try {
    await group.loadGroupOrder(props.groupOrderId);
    void loadChargeRates(group.groupOrder.value?.restaurantId ?? "");
    // Completed groups intentionally cannot receive a group realtime token.
    // They are no longer a mutable cart, so treating that expected 400 as a
    // page-load failure hid the completed order from every diner (#396).
    if (group.groupOrder.value?.status === "active") {
      await group.connectToGroupOrder(props.groupOrderId);
    }
  } catch (error) {
    viewError.value = t(getGroupOrderErrorI18nKey(error, "group.loadFailed"));
  }
}

async function viewOrderTracking(): Promise<void> {
  viewError.value = "";
  try {
    const tracking = await group.getOrderTrackingToken();
    // Keep this scoped to its order and do not update the legacy "latest"
    // token. A group tracker must not displace another order on this device.
    storeGuestOrderToken(tracking.orderId, tracking.guestToken, false);
    const tableId = tracking.tableId ?? group.groupOrder.value?.tableId;
    await router.push(
      tableId == null
        ? {
            name: "ShopOrderTracking",
            params: {
              restaurantId: tracking.restaurantId,
              orderId: tracking.orderId,
            },
          }
        : {
            name: "OrderTracking",
            params: {
              restaurantId: tracking.restaurantId,
              tableId: Number(tableId),
              orderId: tracking.orderId,
            },
          },
    );
  } catch (error) {
    viewError.value = t(
      getGroupOrderErrorI18nKey(error, "group.connectionError"),
    );
  }
}

async function updateQuantity(itemId: string, quantity: number): Promise<void> {
  try {
    await group.updateCartItem(itemId, { quantity });
  } catch (error) {
    viewError.value = t(
      getGroupOrderErrorI18nKey(error, "group.updateItemFailed"),
    );
  }
}

async function removeItem(itemId: string): Promise<void> {
  try {
    await group.removeFromCart(itemId);
  } catch (error) {
    viewError.value = t(
      getGroupOrderErrorI18nKey(error, "group.removeItemFailed"),
    );
  }
}

async function changeFeeMode(mode: GroupOrderFeeMode): Promise<void> {
  try {
    await group.setFeeMode(mode);
  } catch (error) {
    viewError.value = t(
      getGroupOrderErrorI18nKey(error, "group.feeModeFailed"),
    );
  }
}

async function settleMyShare(): Promise<void> {
  try {
    await group.settleMyShare();
  } catch (error) {
    viewError.value = t(getGroupOrderErrorI18nKey(error, "group.settleFailed"));
  }
}

async function changeSplitMode(mode: SplitBillConfig["mode"]): Promise<void> {
  try {
    await group.setSplitBillMode(mode);
  } catch {
    splitNotice.value = t("group.splitUnavailable");
  }
}

async function submitGroupOrder(): Promise<void> {
  if (isSubmitting.value || isCartEmpty.value) return;

  isSubmitting.value = true;
  submitError.value = "";
  orderPlacedWarning.value = "";

  try {
    await group.submitOrder();
  } catch (error) {
    if (isOrderAlreadyPlacedError(error)) {
      orderPlacedWarning.value = t("group.orderAlreadyPlaced");
    } else if (isHostOnlyError(error)) {
      submitError.value = t("group.hostOnlySubmit");
    } else {
      // Finalizing runs the group cart through the same `createOrder` a solo
      // diner uses, so a refusal arrives with the checkout screen's codes —
      // out of stock, below the minimum, restaurant closed. The host is the
      // one holding the cart, so say which rule they tripped rather than
      // "submitting failed" (#359).
      submitError.value = t(
        getOrderSubmitErrorCodeI18nKey(error) ??
          getGroupOrderErrorI18nKey(error, "group.submitFailed"),
      );
    }
  } finally {
    isSubmitting.value = false;
  }
}

function isHostOnlyError(error: unknown): boolean {
  return (
    !!error &&
    typeof error === "object" &&
    (error as { isHostOnly?: unknown }).isHostOnly === true
  );
}

function isOrderAlreadyPlacedError(error: unknown): boolean {
  return (
    !!error &&
    typeof error === "object" &&
    (error as { orderAlreadyPlaced?: unknown }).orderAlreadyPlaced === true
  );
}

onMounted(() => {
  void loadGroupOrder();
});

onUnmounted(() => {
  group.disconnectRealtime();
});
</script>

<template>
  <main class="customer-shell min-h-screen bg-ios-bg px-4 py-6">
    <section class="mx-auto w-full max-w-2xl">
      <div class="mb-5">
        <p class="text-sm font-medium text-ios-secondary">
          {{ t("group.groupOrderLabel") }}
        </p>
        <h1 class="text-2xl font-semibold text-ios-text">
          {{ group.groupOrder.value?.hostName || t("group.sharedCart") }}
        </h1>
      </div>

      <p
        v-if="viewError"
        class="mb-4 rounded-xl bg-ios-red/10 p-4 text-sm text-ios-red"
      >
        {{ viewError }}
      </p>

      <p
        v-if="hasSessionExpired"
        data-testid="group-order-session-expired"
        class="mb-4 rounded-xl bg-ios-orange/10 p-4 text-sm text-ios-orange"
      >
        {{ t("group.sessionExpiredNotice") }}
      </p>

      <div
        v-if="isRemoved"
        data-testid="group-removed"
        role="status"
        class="rounded-2xl bg-ios-card p-6 text-center shadow-card-sm"
      >
        <h2 class="text-lg font-semibold text-ios-text">
          {{ t("group.removedTitle") }}
        </h2>
        <p class="mt-2 text-sm text-ios-secondary">
          {{ t("group.removedDesc") }}
        </p>
        <button
          type="button"
          class="mt-5 rounded-full bg-ios-blue px-5 py-2.5 text-sm font-semibold text-white transition-all duration-200 active:scale-[0.98]"
          @click="router.push('/')"
        >
          {{ t("common.home") }}
        </button>
      </div>

      <div
        v-else-if="isLocked"
        data-testid="group-order-locked"
        class="rounded-2xl bg-ios-card p-6 shadow-card-sm"
      >
        <h2 class="text-lg font-semibold text-ios-text">
          {{ t("group.lockedTitle") }}
        </h2>
        <p class="mt-2 text-sm text-ios-secondary">
          {{ t("group.lockedDesc") }}
        </p>
      </div>

      <template v-else-if="group.groupOrder.value">
        <section
          v-if="myName && !isCompleted"
          data-testid="group-my-name"
          class="mb-4 rounded-2xl bg-ios-card p-4 shadow-card-sm"
        >
          <form
            v-if="isRenaming"
            class="flex flex-col gap-3"
            @submit.prevent="saveName"
          >
            <label class="text-sm font-medium text-ios-text">
              {{ t("groupJoin.yourName") }}
              <input
                v-model="nameDraft"
                data-testid="group-rename-input"
                type="text"
                maxlength="50"
                autocomplete="name"
                class="mt-2 block w-full rounded-xl border-0 bg-ios-bg px-4 py-3 text-ios-text transition-all duration-200 placeholder:text-ios-tertiary focus:bg-white focus:ring-2 focus:ring-ios-blue/30"
                :placeholder="t('groupJoin.namePlaceholder')"
              />
            </label>
            <p
              v-if="renameError"
              data-testid="group-rename-error"
              class="text-sm text-ios-red"
            >
              {{ renameError }}
            </p>
            <div class="flex gap-2">
              <button
                type="button"
                class="flex-1 rounded-full bg-ios-bg px-4 py-2.5 text-sm font-semibold text-ios-secondary transition-all duration-200 active:scale-[0.98]"
                @click="isRenaming = false"
              >
                {{ t("common.cancel") }}
              </button>
              <button
                data-testid="group-rename-save"
                type="submit"
                class="flex-1 rounded-full bg-ios-blue px-4 py-2.5 text-sm font-semibold text-white transition-all duration-200 active:scale-[0.98] disabled:opacity-60"
                :disabled="isSavingName"
              >
                {{ t("common.save") }}
              </button>
            </div>
          </form>
          <div v-else class="flex items-center justify-between gap-3">
            <p class="min-w-0 text-sm text-ios-secondary">
              {{ t("groupJoin.yourName") }}
              <span
                data-testid="group-my-name-value"
                class="ml-1 font-semibold text-ios-text"
                >{{ myName }}</span
              >
            </p>
            <button
              data-testid="group-rename-button"
              type="button"
              class="flex-shrink-0 rounded-full bg-ios-blue/10 px-4 py-2 text-sm font-semibold text-ios-blue transition-all duration-200 active:scale-[0.98]"
              @click="startRename"
            >
              {{ t("group.rename") }}
            </button>
          </div>
        </section>

        <section
          v-if="group.isHost.value && !isCompleted"
          data-testid="group-member-list"
          class="mb-4 rounded-2xl bg-ios-card p-4 shadow-card-sm"
        >
          <h2 class="text-sm font-semibold text-ios-text">
            {{ t("group.members") }}
          </h2>
          <ul class="mt-2 divide-y divide-ios-separator/60">
            <li
              v-for="member in group.groupOrder.value.members"
              :key="member.id"
              :data-testid="`group-member-${member.id}`"
              class="py-2.5"
            >
              <div class="flex items-center justify-between gap-3">
                <span class="min-w-0 truncate text-sm text-ios-text">
                  {{ member.name }}
                  <span
                    v-if="member.isHost"
                    class="ml-1 text-xs text-ios-secondary"
                    >{{ t("group.hostBadge") }}</span
                  >
                </span>
                <button
                  v-if="!member.isHost && confirmingRemoveId !== member.id"
                  :data-testid="`remove-member-${member.id}`"
                  type="button"
                  class="flex-shrink-0 rounded-full bg-ios-red/10 px-3 py-1.5 text-xs font-semibold text-ios-red transition-all duration-200 active:scale-[0.98]"
                  @click="confirmingRemoveId = member.id"
                >
                  {{ t("group.removeMember") }}
                </button>
              </div>
              <div
                v-if="confirmingRemoveId === member.id"
                class="mt-2 rounded-xl bg-ios-red/5 p-3"
              >
                <p class="text-xs text-ios-text">
                  {{
                    itemCountFor(member.id) > 0
                      ? tWithParams("group.removeMemberWithItems", {
                          name: member.name,
                          count: itemCountFor(member.id),
                        })
                      : tWithParams("group.removeMemberConfirm", {
                          name: member.name,
                        })
                  }}
                </p>
                <div class="mt-2 flex gap-2">
                  <button
                    type="button"
                    class="flex-1 rounded-full bg-ios-bg px-3 py-2 text-xs font-semibold text-ios-secondary transition-all duration-200 active:scale-[0.98]"
                    @click="confirmingRemoveId = null"
                  >
                    {{ t("common.cancel") }}
                  </button>
                  <button
                    :data-testid="`confirm-remove-${member.id}`"
                    type="button"
                    class="flex-1 rounded-full bg-ios-red px-3 py-2 text-xs font-semibold text-white transition-all duration-200 active:scale-[0.98] disabled:opacity-60"
                    :disabled="removingMemberId === member.id"
                    @click="removeMember(member.id)"
                  >
                    {{ t("group.removeMember") }}
                  </button>
                </div>
              </div>
            </li>
          </ul>
          <p
            v-if="removeError"
            data-testid="remove-member-error"
            class="mt-2 text-sm text-ios-red"
          >
            {{ removeError }}
          </p>
        </section>

        <GroupCartPanel
          :cart-items="group.groupOrder.value.cartItems"
          :members="group.groupOrder.value.members"
          :current-user-id="currentUserId"
          :split-bill-config="group.groupOrder.value.splitBillConfig"
          :total-amount="group.totalAmount.value"
          :my-subtotal="group.mySubtotal.value"
          :my-service-charge="group.myServiceCharge.value"
          :my-tax="group.myTax.value"
          :my-share="group.myShare.value"
          :fee-mode="group.groupOrder.value.feeMode"
          :currency="group.currency.value"
          :is-host="group.isHost.value"
          :order-status="group.groupOrder.value.status"
          :split-bills="group.splitBills.value"
          :my-split-bill="group.mySplitBill.value"
          @update-quantity="updateQuantity"
          @remove-item="removeItem"
          @change-split-mode="changeSplitMode"
          @change-fee-mode="changeFeeMode"
          @settle-my-share="settleMyShare"
        />

        <section
          v-if="isCompleted"
          data-testid="group-order-completed"
          class="mt-4 rounded-2xl bg-ios-green/10 p-5 shadow-card-sm"
        >
          <h2 class="text-lg font-semibold text-ios-text">
            {{ t("group.orderPlacedTitle") }}
          </h2>
          <p class="mt-1 text-sm text-ios-secondary">
            {{ t("group.orderPlacedDesc") }}
          </p>
          <button
            data-testid="group-order-tracking"
            type="button"
            class="mt-4 w-full rounded-full bg-ios-blue px-4 py-3.5 text-base font-semibold text-white transition-all duration-200 active:scale-[0.98]"
            @click="viewOrderTracking"
          >
            {{ t("group.viewOrderProgress") }}
          </button>
        </section>

        <button
          v-if="!isLocked && !isCompleted && menuRoute"
          data-testid="group-order-menu-link"
          type="button"
          class="mt-4 w-full rounded-full border border-ios-blue/25 bg-ios-blue/10 px-4 py-3.5 text-base font-semibold text-ios-blue transition-all duration-200 active:scale-[0.98]"
          @click="router.push(menuRoute)"
        >
          {{ t("group.orderMore") }}
        </button>
      </template>

      <div v-else class="py-16 text-center text-ios-secondary">
        {{ t("group.loading") }}
      </div>

      <InvitePanel
        v-if="!isRemoved && !isLocked && !isCompleted"
        :share-code="shareCode"
        :share-link="shareLink"
      />

      <!--
        Host only. What this switch decides — whether a table that never
        pressed submit still gets an order — is the same decision as submitting,
        so it sits with whoever owns the group.
      -->
      <div
        v-if="group.isHost.value && !isLocked && !isCompleted"
        class="mt-6 rounded-2xl bg-ios-card p-5 shadow-card-sm"
      >
        <div class="flex items-start justify-between gap-4">
          <div class="min-w-0">
            <p class="text-base font-semibold text-ios-text">
              {{ t("group.autoSubmitTitle") }}
            </p>
            <p class="mt-1 text-sm text-ios-secondary">
              {{ t("group.autoSubmitDesc") }}
            </p>
          </div>

          <button
            data-testid="auto-submit-toggle"
            type="button"
            role="switch"
            :aria-checked="group.autoSubmitOnExpiry.value ? 'true' : 'false'"
            :aria-label="t('group.autoSubmitTitle')"
            :disabled="isSavingAutoSubmit"
            class="relative mt-1 min-h-11 w-[60px] flex-shrink-0 rounded-full transition-all duration-300 ease-out disabled:opacity-60"
            :class="
              group.autoSubmitOnExpiry.value ? 'bg-ios-green' : 'bg-ios-gray-4'
            "
            @click="toggleAutoSubmit"
          >
            <span
              class="absolute top-1/2 -translate-y-1/2 h-6 w-6 rounded-full bg-white shadow-sm transition-all duration-300 ease-out"
              :class="group.autoSubmitOnExpiry.value ? 'left-6' : 'left-1'"
            />
          </button>
        </div>

        <p
          data-testid="auto-submit-state"
          class="mt-3 text-sm font-medium"
          :class="
            group.autoSubmitOnExpiry.value
              ? 'text-ios-green'
              : 'text-ios-secondary'
          "
        >
          {{
            group.autoSubmitOnExpiry.value
              ? t("group.autoSubmitOn")
              : t("group.autoSubmitOff")
          }}
        </p>

        <p
          v-if="autoSubmitError"
          data-testid="auto-submit-error"
          class="mt-3 rounded-xl bg-ios-red/10 p-3 text-sm text-ios-red"
        >
          {{ autoSubmitError }}
        </p>
      </div>

      <div v-if="canSubmitOrder" class="mt-4">
        <button
          data-testid="group-order-submit"
          type="button"
          class="w-full rounded-full px-4 py-3.5 text-base font-semibold transition-all duration-200 active:scale-[0.98] disabled:active:scale-100"
          :class="
            isCartEmpty
              ? 'bg-ios-separator text-ios-secondary cursor-not-allowed'
              : 'bg-ios-blue text-white disabled:opacity-50'
          "
          :disabled="isSubmitting || isCartEmpty"
          :aria-describedby="
            isCartEmpty ? 'group-order-submit-hint' : undefined
          "
          @click="submitGroupOrder"
        >
          {{ isSubmitting ? t("group.submitting") : t("group.submitOrder") }}
        </button>
        <p
          v-if="isCartEmpty"
          id="group-order-submit-hint"
          data-testid="group-order-submit-hint"
          class="mt-2 text-center text-xs text-ios-secondary"
        >
          {{ t("group.emptyCart") }}
        </p>
      </div>

      <p
        v-if="orderPlacedWarning"
        data-testid="group-order-placed-warning"
        class="mt-4 rounded-xl bg-ios-orange/10 p-4 text-sm text-ios-orange"
      >
        {{ orderPlacedWarning }}
      </p>

      <p
        v-else-if="submitError"
        data-testid="group-order-submit-error"
        class="mt-4 rounded-xl bg-ios-red/10 p-4 text-sm text-ios-red"
      >
        {{ submitError }}
      </p>

      <p
        v-if="splitNotice"
        class="mt-4 rounded-xl bg-ios-orange/10 p-4 text-sm text-ios-orange"
      >
        {{ splitNotice }}
      </p>

      <HostRecoveryPanel
        :group-order-id="props.groupOrderId"
        :recover="group.recoverHost"
      />
    </section>
  </main>
</template>
