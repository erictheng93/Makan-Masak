<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { useRouter } from "vue-router";
import menuApi from "@/services/menuApi";
import GroupCartPanel from "@/components/group/GroupCartPanel.vue";
import HostRecoveryPanel from "@/components/group/HostRecoveryPanel.vue";
import InvitePanel from "@/components/group/InvitePanel.vue";
import AppBar from "@/components/AppBar.vue";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import LoadError from "@makanmasak/shared/components/LoadError.vue";
import { useGroupOrder } from "@/composables/useGroupOrder";
import { useI18n } from "@/composables/useI18n";
import { getGroupOrderErrorI18nKey } from "@/utils/group-order-error";
import { getOrderSubmitErrorCodeI18nKey } from "@/utils/order-submit-error";
import { storeGuestOrderToken } from "@/utils/guest-order-tokens";
import type { SplitBillConfig } from "@/composables/useGroupOrder";
import type { GroupOrderFeeMode } from "@makanmasak/shared-types";
import { paysServiceCharge } from "@makanmasak/utils";
import { LockClosedIcon, UserMinusIcon } from "@heroicons/vue/24/outline";

const props = defineProps<{
  groupOrderId: string;
}>();

const router = useRouter();
const { t, tWithParams } = useI18n();
const group = useGroupOrder({ restaurantId: "" });
const { confirm } = useConfirmModal();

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

const pageTitle = computed(() => {
  const name = group.groupOrder.value?.hostName;
  return name
    ? tWithParams("group.pageTitle", { name })
    : t("group.sharedCart");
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

// Host only. The dialog says what goes with the member.
const removingMemberId = ref<string | null>(null);
const removeError = ref("");

function itemCountFor(memberId: string): number {
  return (
    group.groupOrder.value?.cartItems.filter((i) => i.addedBy === memberId)
      .length ?? 0
  );
}

async function removeMember(member: {
  id: string;
  name: string;
}): Promise<void> {
  if (removingMemberId.value) return;
  const count = itemCountFor(member.id);
  const confirmed = await confirm({
    type: "danger",
    title: t("group.removeMember"),
    message:
      count > 0
        ? tWithParams("group.removeMemberWithItems", {
            name: member.name,
            count,
          })
        : tWithParams("group.removeMemberConfirm", { name: member.name }),
    confirmLabel: t("group.removeMember"),
  });
  if (!confirmed) return;

  removingMemberId.value = member.id;
  removeError.value = "";
  try {
    await group.removeMember(member.id);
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
      serviceChargeRate: paysServiceCharge(
        settings,
        group.groupOrder.value?.fulfillmentType,
      )
        ? Number(settings.serviceChargeRate)
        : 0,
      taxRate: Number(settings.taxRate),
      currency: settings.currency,
    });
  } catch {
    // Leaving the rates at zero shows food-only figures rather than blocking
    // the whole cart on a settings lookup.
  }
}

const goBack = () => router.push(menuRoute.value ?? "/");

async function loadGroupOrder(): Promise<void> {
  viewError.value = "";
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

function clearActionMessages(): void {
  viewError.value = "";
  splitNotice.value = "";
}

async function updateQuantity(itemId: string, quantity: number): Promise<void> {
  clearActionMessages();
  try {
    await group.updateCartItem(itemId, { quantity });
  } catch (error) {
    viewError.value = t(
      getGroupOrderErrorI18nKey(error, "group.updateItemFailed"),
    );
  }
}

async function removeItem(itemId: string): Promise<void> {
  clearActionMessages();
  try {
    await group.removeFromCart(itemId);
  } catch (error) {
    viewError.value = t(
      getGroupOrderErrorI18nKey(error, "group.removeItemFailed"),
    );
  }
}

async function changeFeeMode(mode: GroupOrderFeeMode): Promise<void> {
  clearActionMessages();
  try {
    await group.setFeeMode(mode);
  } catch (error) {
    viewError.value = t(
      getGroupOrderErrorI18nKey(error, "group.feeModeFailed"),
    );
  }
}

const isSettlingShare = ref(false);

async function settleMyShare(): Promise<void> {
  if (isSettlingShare.value) return;
  isSettlingShare.value = true;
  clearActionMessages();
  try {
    await group.settleMyShare();
  } catch (error) {
    viewError.value = t(getGroupOrderErrorI18nKey(error, "group.settleFailed"));
  } finally {
    isSettlingShare.value = false;
  }
}

async function changeSplitMode(mode: SplitBillConfig["mode"]): Promise<void> {
  clearActionMessages();
  try {
    await group.setSplitBillMode(mode);
  } catch {
    splitNotice.value = t("group.splitUnavailable");
  }
}

async function submitGroupOrder(): Promise<void> {
  if (isSubmitting.value || isCartEmpty.value) return;

  // Nobody can change the order after this, so it is asked once.
  isSubmitting.value = true;
  const confirmed = await confirm({
    type: "warning",
    title: t("group.submitOrder"),
    message: t("group.submitConfirm"),
    confirmLabel: t("group.submitOrder"),
  });
  if (!confirmed) {
    isSubmitting.value = false;
    return;
  }
  clearActionMessages();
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

// The page's one main button: submit for the host, order more for a member.
const hasBottomBar = computed(
  () =>
    !isRemoved.value &&
    group.groupOrder.value?.status === "active" &&
    (group.isHost.value || !!menuRoute.value),
);

onMounted(() => {
  void loadGroupOrder();
});

onUnmounted(() => {
  group.disconnectRealtime();
});
</script>

<template>
  <div class="customer-shell min-h-screen bg-ios-bg">
    <AppBar :title="pageTitle" @back="goBack" />

    <main
      class="mx-auto w-full max-w-md space-y-4 px-4 py-6"
      :class="hasBottomBar && 'pb-32'"
    >
      <p
        v-if="viewError && group.groupOrder.value"
        role="alert"
        class="ui-panel p-4 text-sm text-ios-red"
      >
        {{ viewError }}
      </p>

      <p
        v-if="hasSessionExpired"
        data-testid="group-order-session-expired"
        role="alert"
        class="ui-panel p-4 text-sm text-ios-orange"
      >
        {{ t("group.sessionExpiredNotice") }}
      </p>

      <div
        v-if="isRemoved"
        data-testid="group-removed"
        role="status"
        class="ui-panel ui-empty-state"
      >
        <UserMinusIcon aria-hidden="true" />
        <h2 class="text-base font-semibold">{{ t("group.removedTitle") }}</h2>
        <p>{{ t("group.removedDesc") }}</p>
        <button type="button" class="btn-primary" @click="router.push('/')">
          {{ t("common.home") }}
        </button>
      </div>

      <div
        v-else-if="isLocked"
        data-testid="group-order-locked"
        class="ui-panel ui-empty-state"
      >
        <LockClosedIcon aria-hidden="true" />
        <h2 class="text-base font-semibold">{{ t("group.lockedTitle") }}</h2>
        <p>{{ t("group.lockedDesc") }}</p>
      </div>

      <template v-else-if="group.groupOrder.value">
        <section
          v-if="isCompleted"
          data-testid="group-order-completed"
          class="ui-panel p-4"
        >
          <h2 class="text-base font-semibold">
            {{ t("group.orderPlacedTitle") }}
          </h2>
          <p class="mt-1 text-sm text-ios-secondary">
            {{ t("group.orderPlacedDesc") }}
          </p>
          <button
            data-testid="group-order-tracking"
            type="button"
            class="btn-primary btn-lg mt-4 w-full"
            @click="viewOrderTracking"
          >
            {{ t("group.viewOrderProgress") }}
          </button>
        </section>

        <!-- The host's first job is getting people in. -->
        <InvitePanel
          v-if="group.isHost.value && !isCompleted"
          :share-code="shareCode"
          :share-link="shareLink"
        />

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
          :settling="isSettlingShare"
          @update-quantity="updateQuantity"
          @remove-item="removeItem"
          @change-split-mode="changeSplitMode"
          @change-fee-mode="changeFeeMode"
          @settle-my-share="settleMyShare"
        />

        <p v-if="splitNotice" role="alert" class="text-sm text-ios-orange">
          {{ splitNotice }}
        </p>

        <button
          v-if="group.isHost.value && !isCompleted && menuRoute"
          data-testid="group-order-menu-link"
          type="button"
          class="btn-secondary btn-lg w-full"
          @click="router.push(menuRoute)"
        >
          {{ t("group.orderMore") }}
        </button>

        <section
          v-if="!isCompleted && (myName || group.isHost.value)"
          class="ui-panel p-4"
        >
          <h2 class="text-base font-semibold">{{ t("groupJoin.members") }}</h2>

          <div v-if="myName" data-testid="group-my-name" class="mt-2">
            <form
              v-if="isRenaming"
              class="space-y-3"
              @submit.prevent="saveName"
            >
              <div>
                <label class="label" for="group-my-name-input">{{
                  t("groupJoin.yourName")
                }}</label>
                <input
                  id="group-my-name-input"
                  v-model="nameDraft"
                  data-testid="group-rename-input"
                  type="text"
                  maxlength="50"
                  autocomplete="name"
                  class="w-full"
                  :aria-invalid="!!renameError"
                  :aria-describedby="
                    renameError ? 'group-rename-error' : undefined
                  "
                  :placeholder="t('groupJoin.namePlaceholder')"
                />
                <p
                  v-if="renameError"
                  id="group-rename-error"
                  data-testid="group-rename-error"
                  class="ui-field-error"
                >
                  {{ renameError }}
                </p>
              </div>
              <div class="flex justify-end gap-2">
                <button
                  type="button"
                  class="btn-ghost"
                  @click="isRenaming = false"
                >
                  {{ t("common.cancel") }}
                </button>
                <button
                  data-testid="group-rename-save"
                  type="submit"
                  class="btn-secondary"
                  :disabled="isSavingName"
                >
                  {{ t("common.save") }}
                </button>
              </div>
            </form>
            <div v-else class="flex items-center justify-between gap-3">
              <p class="min-w-0 truncate text-sm text-ios-secondary">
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
                class="btn-ghost btn-sm shrink-0"
                @click="startRename"
              >
                {{ t("group.rename") }}
              </button>
            </div>
          </div>

          <div v-if="group.isHost.value" data-testid="group-member-list">
            <ul class="mt-2 divide-y divide-ios-separator">
              <li
                v-for="member in group.groupOrder.value.members"
                :key="member.id"
                :data-testid="`group-member-${member.id}`"
                class="flex min-h-12 items-center justify-between gap-3 text-sm"
              >
                <span class="min-w-0 truncate">
                  {{ member.name }}
                  <span
                    v-if="member.isHost"
                    class="text-xs text-ios-secondary"
                    >{{ t("group.hostBadge") }}</span
                  >
                </span>
                <button
                  v-if="!member.isHost"
                  :data-testid="`remove-member-${member.id}`"
                  type="button"
                  class="btn-ghost btn-sm shrink-0 text-ios-red"
                  :disabled="removingMemberId === member.id"
                  @click="removeMember(member)"
                >
                  {{ t("group.removeMember") }}
                </button>
              </li>
            </ul>
            <p
              v-if="removeError"
              data-testid="remove-member-error"
              role="alert"
              class="ui-field-error"
            >
              {{ removeError }}
            </p>
          </div>
        </section>

        <InvitePanel
          v-if="!group.isHost.value && !isCompleted"
          :share-code="shareCode"
          :share-link="shareLink"
        />

        <!--
          Host only. What this switch decides — whether a table that never
          pressed submit still gets an order — is the same decision as
          submitting, so it sits with whoever owns the group.
        -->
        <section v-if="group.isHost.value && !isCompleted" class="ui-panel p-4">
          <label class="flex items-start justify-between gap-4">
            <span class="min-w-0">
              <span class="block text-sm font-semibold">
                {{ t("group.autoSubmitTitle") }}
              </span>
              <span class="mt-1 block text-xs text-ios-secondary">
                {{ t("group.autoSubmitDesc") }}
              </span>
            </span>
            <!-- The switch shows what the server says, not what was tapped. -->
            <input
              data-testid="auto-submit-toggle"
              type="checkbox"
              role="switch"
              class="ui-switch shrink-0"
              :checked="group.autoSubmitOnExpiry.value"
              :disabled="isSavingAutoSubmit"
              @click.prevent="toggleAutoSubmit"
            />
          </label>
          <p
            data-testid="auto-submit-state"
            class="mt-2 text-xs text-ios-secondary"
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
            role="alert"
            class="ui-field-error"
          >
            {{ autoSubmitError }}
          </p>
        </section>
      </template>

      <LoadError
        v-else-if="viewError"
        class="ui-panel"
        :title="viewError"
        @retry="loadGroupOrder"
      />

      <div v-else class="space-y-4" aria-busy="true">
        <p class="sr-only">{{ t("group.loading") }}</p>
        <div class="ui-skeleton h-64" />
        <div class="ui-skeleton h-24" />
      </div>

      <HostRecoveryPanel
        :group-order-id="props.groupOrderId"
        :recover="group.recoverHost"
      />
    </main>

    <div
      v-if="hasBottomBar"
      class="customer-checkout-footer fixed inset-x-0 bottom-0 border-t border-ios-separator bg-ios-card py-4"
    >
      <div class="mx-auto max-w-md space-y-2 px-4">
        <p
          v-if="orderPlacedWarning"
          data-testid="group-order-placed-warning"
          role="alert"
          class="text-sm text-ios-orange"
        >
          {{ orderPlacedWarning }}
        </p>
        <p
          v-else-if="submitError"
          data-testid="group-order-submit-error"
          role="alert"
          class="text-sm text-ios-red"
        >
          {{ submitError }}
        </p>
        <template v-if="canSubmitOrder">
          <p
            v-if="isCartEmpty"
            id="group-order-submit-hint"
            data-testid="group-order-submit-hint"
            class="text-center text-xs text-ios-secondary"
          >
            {{ t("group.emptyCart") }}
          </p>
          <button
            data-testid="group-order-submit"
            type="button"
            class="btn-primary btn-lg w-full"
            :disabled="isSubmitting || isCartEmpty"
            :aria-describedby="
              isCartEmpty ? 'group-order-submit-hint' : undefined
            "
            @click="submitGroupOrder"
          >
            {{ isSubmitting ? t("group.submitting") : t("group.submitOrder") }}
          </button>
        </template>
        <button
          v-else-if="!group.isHost.value && menuRoute"
          data-testid="group-order-menu-link"
          type="button"
          class="btn-primary btn-lg w-full"
          @click="router.push(menuRoute)"
        >
          {{ t("group.orderMore") }}
        </button>
      </div>
    </div>
  </div>
</template>
