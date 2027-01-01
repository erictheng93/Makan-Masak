<template>
  <div class="ui-page">
    <header class="ui-page-heading">
      <div>
        <h1>{{ t("groupOrders.title") }}</h1>
        <p>{{ t("groupOrders.subtitle") }}</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <button
          type="button"
          class="btn-secondary"
          @click="exportGroupOrderReport"
        >
          <ArrowDownTrayIcon class="h-4 w-4" aria-hidden="true" />
          {{ t("groupOrders.exportReport") }}
        </button>
        <button
          type="button"
          class="btn-secondary"
          data-testid="generate-share-code"
          :disabled="isGeneratingCode"
          @click="generateShareCode"
        >
          {{ t("groupOrders.generateShareCode") }}
        </button>
        <button
          type="button"
          class="btn-primary"
          data-testid="open-create-group-order"
          @click="createGroupOrder"
        >
          {{ t("groupOrders.createOrder") }}
        </button>
      </div>
    </header>

    <dl class="ui-stat-strip">
      <div v-for="stat in statCells" :key="stat.label" class="ui-stat">
        <dt>{{ stat.label }}</dt>
        <dd class="ui-stat-value">{{ stat.value }}</dd>
      </div>
    </dl>

    <div class="grid grid-cols-1 items-start gap-4 xl:grid-cols-3">
      <section class="ui-panel xl:col-span-2">
        <h2 class="px-4 pt-4 text-base font-semibold">
          {{ t("groupOrders.orderList") }}
        </h2>
        <div class="ui-toolbar p-4">
          <div class="relative min-w-48 flex-1">
            <MagnifyingGlassIcon
              class="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-ios-tertiary"
              aria-hidden="true"
            />
            <input
              v-model="searchQuery"
              type="search"
              :placeholder="t('groupOrders.searchPlaceholder')"
              :aria-label="t('groupOrders.searchPlaceholder')"
              class="w-full pl-10"
            />
          </div>
          <select
            v-model="statusFilter"
            :aria-label="t('groupOrders.statusLabel')"
          >
            <option value="">{{ t("groupOrders.allStatus") }}</option>
            <option
              v-for="status in Object.keys(STATUS_KEYS)"
              :key="status"
              :value="status"
            >
              {{ getStatusText(status) }}
            </option>
          </select>
          <button
            type="button"
            class="btn-secondary btn-icon"
            :aria-label="t('common.refresh')"
            @click="refreshGroupOrders()"
          >
            <ArrowPathIcon class="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <LoadError
          v-if="loadFailed"
          :title="t('groupOrders.alerts.loadFailed')"
          @retry="refreshGroupOrders()"
        />
        <div
          v-else-if="!isLoaded"
          class="space-y-3 p-4 pt-0"
          role="status"
          :aria-label="t('common.loading')"
        >
          <div v-for="n in 3" :key="n" class="ui-skeleton h-16" />
        </div>
        <div v-else-if="!groupOrders.length" class="ui-empty-state">
          <UserGroupIcon aria-hidden="true" />
          <h2>{{ t("groupOrders.noOrders") }}</h2>
          <p>{{ t("groupOrders.noOrdersHint") }}</p>
          <button
            type="button"
            class="btn-secondary mt-2"
            @click="createGroupOrder"
          >
            {{ t("groupOrders.createOrder") }}
          </button>
        </div>
        <div v-else-if="!filteredGroupOrders.length" class="ui-empty-state">
          <MagnifyingGlassIcon aria-hidden="true" />
          <h2>{{ t("groupOrders.noMatches") }}</h2>
          <button
            type="button"
            data-testid="group-orders-clear-filters"
            class="btn-secondary mt-2"
            @click="clearFilters"
          >
            {{ t("groupOrders.clearFilters") }}
          </button>
        </div>
        <ul
          v-else
          class="divide-y divide-ios-separator border-t border-ios-separator"
        >
          <li
            v-for="groupOrder in filteredGroupOrders"
            :key="groupOrder.id"
            class="flex cursor-pointer flex-wrap items-center gap-x-4 gap-y-2 p-4"
            :class="
              selectedGroupOrder?.id === groupOrder.id
                ? 'bg-ios-bg'
                : 'hover:bg-ios-bg'
            "
            :aria-current="selectedGroupOrder?.id === groupOrder.id"
            @click="selectGroupOrder(groupOrder)"
          >
            <div class="min-w-0 flex-1 basis-52">
              <div class="flex flex-wrap items-center gap-2">
                <h3 class="text-sm font-semibold">
                  {{ groupOrder.shareCode }}
                </h3>
                <span class="badge" :class="statusBadge(groupOrder.status)">
                  {{ getStatusText(groupOrder.status) }}
                </span>
              </div>
              <p class="mt-1 text-xs text-ios-secondary">
                {{ tableText(groupOrder) }} ·
                {{ formatDateTime(groupOrder.createdAt) }} ·
                {{ t("groupOrders.host") }} {{ groupOrder.hostName }}
              </p>
            </div>
            <div class="tabular-nums sm:text-end">
              <p class="text-sm font-semibold">
                {{ formatPrice(groupOrder.totalAmount) }}
              </p>
              <p class="mt-1 text-xs text-ios-secondary">
                {{ groupOrder.memberCount }} {{ t("groupOrders.people") }} ·
                {{ groupOrder.itemCount }} {{ t("groupOrders.items") }} ·
                {{ t("groupOrders.paid") }}
                {{ groupOrder.paidMembers }}/{{ groupOrder.memberCount }}
              </p>
            </div>
            <div class="ms-auto flex gap-1">
              <button
                v-if="groupOrder.status === 'active'"
                type="button"
                class="btn-ghost btn-sm"
                @click.stop="shareGroupOrder(groupOrder)"
              >
                {{ t("groupOrders.share") }}
              </button>
              <button
                type="button"
                :data-testid="`group-order-details-${groupOrder.id}`"
                class="btn-ghost btn-sm"
                @click.stop="selectGroupOrder(groupOrder)"
              >
                {{ t("groupOrders.details") }}
              </button>
            </div>
          </li>
        </ul>
      </section>

      <section
        ref="detailsPanel"
        class="ui-panel p-4 xl:sticky xl:top-4 xl:max-h-[calc(100dvh-6rem)] xl:overflow-y-auto"
      >
        <h2 class="text-base font-semibold">
          {{
            selectedGroupOrder
              ? t("groupOrders.orderDetails")
              : t("groupOrders.selectOrder")
          }}
        </h2>

        <div v-if="selectedGroupOrder" class="mt-3 space-y-4">
          <div class="flex items-center justify-between gap-2">
            <h3 class="text-lg font-semibold">
              {{ selectedGroupOrder.shareCode }}
            </h3>
            <div class="flex gap-2">
              <button
                type="button"
                class="btn-secondary btn-icon"
                :title="t('groupOrders.copyShareCode')"
                :aria-label="t('groupOrders.copyShareCode')"
                @click="copyShareCode(selectedGroupOrder.shareCode)"
              >
                <DocumentDuplicateIcon class="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                class="btn-secondary"
                @click="shareGroupOrder(selectedGroupOrder!)"
              >
                {{ t("groupOrders.share") }}
              </button>
            </div>
          </div>

          <dl class="space-y-2 text-sm">
            <div class="flex justify-between gap-4">
              <dt class="text-ios-secondary">
                {{ t("groupOrders.statusLabel") }}
              </dt>
              <dd>
                <span
                  class="badge"
                  :class="statusBadge(selectedGroupOrder.status)"
                >
                  {{ getStatusText(selectedGroupOrder.status) }}
                </span>
              </dd>
            </div>
            <div class="flex justify-between gap-4">
              <dt class="text-ios-secondary">
                {{ t("groupOrders.tableLabel") }}
              </dt>
              <dd>
                {{
                  selectedGroupOrder.tableNumber || t("groupOrders.takeaway")
                }}
              </dd>
            </div>
            <div class="flex justify-between gap-4">
              <dt class="text-ios-secondary">
                {{ t("groupOrders.createdTime") }}
              </dt>
              <dd>{{ formatClockTime(selectedGroupOrder.createdAt) }}</dd>
            </div>
            <div class="flex justify-between gap-4">
              <dt class="text-ios-secondary">
                {{ t("groupOrders.hostLabel") }}
              </dt>
              <dd>{{ selectedGroupOrder.hostName }}</dd>
            </div>
          </dl>

          <button
            v-if="selectedGroupOrder.status === 'active'"
            type="button"
            :data-testid="`staff-finalize-${selectedGroupOrder.id}`"
            :disabled="isFinalizingAsStaff || !selectedGroupOrder.itemCount"
            class="btn-secondary w-full"
            @click="finalizeAsStaff(selectedGroupOrder.id)"
          >
            {{
              isFinalizingAsStaff
                ? t("groupOrders.alerts.finalizing")
                : t("groupOrders.alerts.finalize")
            }}
          </button>

          <p
            v-if="
              selectedGroupOrder.status === 'active' &&
              !selectedGroupOrder.itemCount
            "
            class="text-sm text-ios-secondary"
          >
            {{ t("groupOrders.finalizeNeedsItems") }}
          </p>

          <!-- 最終結帳失敗診斷與復原 -->
          <div
            v-if="selectedGroupOrder.finalizeFailure"
            class="border-t border-ios-separator pt-4 text-sm"
          >
            <h3 class="mb-2 font-semibold text-ios-red">
              {{ t("groupOrders.finalizeFailure.title") }}
            </h3>
            <dl class="space-y-1">
              <div class="flex justify-between gap-4">
                <dt class="text-ios-secondary">
                  {{ t("groupOrders.finalizeFailure.code") }}
                </dt>
                <dd class="min-w-0 font-mono [overflow-wrap:anywhere]">
                  {{ selectedGroupOrder.finalizeFailure.code }}
                </dd>
              </div>
              <div class="flex justify-between gap-4">
                <dt class="text-ios-secondary">
                  {{ t("groupOrders.finalizeFailure.failedAt") }}
                </dt>
                <dd>
                  {{
                    formatDateTime(selectedGroupOrder.finalizeFailure.failedAt)
                  }}
                </dd>
              </div>
              <div>
                <dt class="text-ios-secondary">
                  {{ t("groupOrders.finalizeFailure.error") }}
                </dt>
                <dd class="[overflow-wrap:anywhere]">
                  {{ selectedGroupOrder.finalizeFailure.splitError }}
                </dd>
              </div>
              <div
                v-if="
                  selectedGroupOrder.finalizeFailure.expectedTotalCents !==
                    undefined &&
                  selectedGroupOrder.finalizeFailure.roundedTotalCents !==
                    undefined
                "
                class="flex justify-between gap-4"
              >
                <dt class="text-ios-secondary">
                  {{ t("groupOrders.finalizeFailure.totalMismatch") }}
                </dt>
                <dd class="tabular-nums">
                  {{
                    formatCents(
                      selectedGroupOrder.finalizeFailure.expectedTotalCents,
                    )
                  }}
                  /
                  {{
                    formatCents(
                      selectedGroupOrder.finalizeFailure.roundedTotalCents,
                    )
                  }}
                </dd>
              </div>
            </dl>
            <div
              v-if="
                selectedGroupOrder.finalizeFailure.recoveryErrorDetails?.length
              "
              class="mt-3"
            >
              <h4 class="font-semibold">
                {{ t("groupOrders.finalizeFailure.recoveryHistory") }}
              </h4>
              <p class="mt-1">
                {{ t("groupOrders.finalizeFailure.recoveryAttempts") }}:
                {{
                  selectedGroupOrder.finalizeFailure.recoveryErrorDetails.length
                }}
              </p>
              <ul class="mt-2 space-y-1 text-ios-secondary">
                <li
                  v-for="recoveryError in selectedGroupOrder.finalizeFailure
                    .recoveryErrorDetails"
                  :key="`${recoveryError.code}-${recoveryError.attemptedAt}`"
                >
                  <span class="font-mono">{{ recoveryError.code }}</span>
                  ·
                  {{ t("groupOrders.finalizeFailure.recoveryAttemptedAt") }}:
                  {{ formatDateTime(recoveryError.attemptedAt) }}
                </li>
              </ul>
            </div>
            <p
              v-if="finalizationRecoveryError"
              data-testid="finalization-recovery-error"
              role="alert"
              class="ui-field-error mt-3"
            >
              {{ t("groupOrders.finalizeFailure.recoveryFailed") }}:
              {{ finalizationRecoveryError }}
            </p>
            <template v-if="selectedGroupOrder.status === 'finalizing_failed'">
              <label
                :for="`finalization-bearer-${selectedGroupOrder.id}`"
                class="label mt-3 block"
              >
                {{ t("groupOrders.finalizeFailure.bearerMember") }}
              </label>
              <select
                :id="`finalization-bearer-${selectedGroupOrder.id}`"
                v-model="finalizationBearerMemberId"
                :disabled="isRecoveringFinalization"
                class="w-full"
                :data-testid="`finalization-bearer-${selectedGroupOrder.id}`"
              >
                <option value="">
                  {{ t("groupOrders.finalizeFailure.bearerMemberPlaceholder") }}
                </option>
                <option
                  v-for="member in selectedGroupOrder.members"
                  :key="member.id"
                  :value="member.id"
                >
                  {{ member.name || member.memberName || member.id }}
                </option>
              </select>
              <button
                type="button"
                :data-testid="`recover-finalization-${selectedGroupOrder.id}`"
                :disabled="isRecoveringFinalization"
                class="btn-primary mt-3 w-full"
                @click="
                  recoverFinalization(
                    selectedGroupOrder.id,
                    finalizationBearerMemberId || undefined,
                  )
                "
              >
                {{
                  isRecoveringFinalization
                    ? t("groupOrders.finalizeFailure.recovering")
                    : t("groupOrders.finalizeFailure.recover")
                }}
              </button>
            </template>
          </div>

          <div class="border-t border-ios-separator pt-4">
            <h3 class="text-sm font-semibold">
              {{ t("groupOrders.members") }} ({{
                selectedGroupOrder.members.length
              }})
            </h3>
            <ul class="divide-y divide-ios-separator">
              <li
                v-for="member in selectedGroupOrder.members"
                :key="member.id"
                class="flex items-center justify-between gap-3 py-2"
              >
                <div class="min-w-0">
                  <p class="truncate text-sm font-medium">
                    {{ member.name || "" }}
                  </p>
                  <p class="text-xs tabular-nums text-ios-secondary">
                    {{ member.itemCount }} {{ t("groupOrders.items") }} ·
                    {{ formatPrice(member.totalAmount) }}
                  </p>
                </div>
                <span class="badge" :class="memberBadge(member)">
                  {{ getMemberPaymentStatusText(member) }}
                </span>
              </li>
            </ul>
          </div>

          <dl
            class="space-y-2 border-t border-ios-separator pt-4 text-sm tabular-nums"
          >
            <div
              v-for="line in amountLines"
              :key="line.label"
              class="flex justify-between gap-4"
            >
              <dt class="text-ios-secondary">{{ line.label }}</dt>
              <dd>{{ formatPrice(line.amount) }}</dd>
            </div>
            <div class="flex justify-between gap-4 text-base font-semibold">
              <dt>{{ t("groupOrders.total") }}</dt>
              <dd>{{ formatPrice(selectedGroupOrder.totalAmount) }}</dd>
            </div>
          </dl>
        </div>

        <p v-else class="mt-2 text-sm text-ios-secondary">
          {{ t("groupOrders.selectOrderHint") }}
        </p>
      </section>
    </div>

    <AppDialog
      :open="showCreateDialog"
      :title="t('groupOrders.createOrder')"
      form
      persistent
      @close="cancelCreateDialog"
      @submit="submitCreateGroupOrder"
    >
      <div class="space-y-4">
        <div>
          <label class="label" for="group-host-name">
            {{ t("groupOrders.hostNameLabel") }}
          </label>
          <input
            id="group-host-name"
            v-model="newGroupOrder.hostName"
            type="text"
            required
            autofocus
            data-testid="create-host-name"
            class="w-full"
            :placeholder="t('groupOrders.hostNamePlaceholder')"
          />
        </div>
        <div class="grid grid-cols-2 gap-4">
          <div>
            <label class="label" for="group-expected-members">
              {{ t("groupOrders.expectedMembers") }}
            </label>
            <input
              id="group-expected-members"
              v-model.number="newGroupOrder.expectedMembers"
              type="number"
              min="2"
              max="20"
              data-testid="create-expected-members"
              class="w-full"
              :placeholder="t('groupOrders.expectedMembersPlaceholder')"
            />
          </div>
          <div>
            <label class="label" for="group-table-number">
              {{ t("groupOrders.tableNumberLabel") }}
            </label>
            <input
              id="group-table-number"
              v-model="newGroupOrder.tableNumber"
              type="text"
              class="w-full"
              :placeholder="t('groupOrders.tableNumberPlaceholder')"
            />
          </div>
        </div>
        <div>
          <label class="label" for="group-notes">
            {{ t("groupOrders.notesLabel") }}
          </label>
          <textarea
            id="group-notes"
            v-model="newGroupOrder.notes"
            rows="3"
            class="w-full"
            :placeholder="t('groupOrders.notesPlaceholder')"
          />
        </div>
      </div>
      <template #footer>
        <button type="button" class="btn-secondary" @click="cancelCreateDialog">
          {{ t("groupOrders.cancel") }}
        </button>
        <button
          type="submit"
          :disabled="!canCreateGroupOrder || isCreating"
          class="btn-primary"
          data-testid="submit-create-group-order"
        >
          {{
            isCreating
              ? t("groupOrders.creating")
              : t("groupOrders.createOrderBtn")
          }}
        </button>
      </template>
    </AppDialog>

    <AppDialog
      :open="showShareDialog"
      :title="t('groupOrders.shareOrder')"
      @close="closeShareDialog"
    >
      <div class="space-y-4">
        <div>
          <label class="label" for="group-share-code">
            {{ t("groupOrders.shareCode") }}
          </label>
          <div class="flex gap-2">
            <input
              id="group-share-code"
              :value="shareData.shareCode"
              readonly
              class="min-w-0 flex-1"
            />
            <button
              type="button"
              class="btn-secondary"
              @click="copyShareCode(shareData.shareCode)"
            >
              {{ t("groupOrders.copy") }}
            </button>
          </div>
        </div>

        <!-- 團主接手碼：僅建立當下回傳一次 -->
        <div v-if="shareData.recoveryCode">
          <label class="label" for="group-recovery-code">
            {{ t("groupOrders.hostRecoveryCode") }}
          </label>
          <div class="flex gap-2">
            <input
              id="group-recovery-code"
              :value="shareData.recoveryCode"
              readonly
              data-testid="host-recovery-code"
              aria-describedby="group-recovery-hint"
              class="min-w-0 flex-1"
            />
            <button
              type="button"
              class="btn-secondary"
              @click="copyRecoveryCode"
            >
              {{ t("groupOrders.copy") }}
            </button>
          </div>
          <p id="group-recovery-hint" class="mt-1 text-xs text-ios-secondary">
            {{ t("groupOrders.hostRecoveryHint") }}
          </p>
        </div>

        <div>
          <label class="label" for="group-share-link">
            {{ t("groupOrders.shareLink") }}
          </label>
          <div class="flex gap-2">
            <input
              id="group-share-link"
              :value="shareData.shareUrl"
              readonly
              class="min-w-0 flex-1"
            />
            <button type="button" class="btn-secondary" @click="copyShareUrl">
              {{ t("groupOrders.copy") }}
            </button>
          </div>
        </div>
      </div>
      <template #footer>
        <button type="button" class="btn-secondary" @click="shareToWhatsApp">
          WhatsApp
        </button>
        <button type="button" class="btn-secondary" @click="shareToWechat">
          {{ t("groupOrders.wechat") }}
        </button>
      </template>
    </AppDialog>
  </div>
</template>

<script setup lang="ts">
import { toLocalDateStr } from "@/utils/dateUtils";
import { ref, computed, onBeforeUnmount, onMounted } from "vue";
import { createVisibilityAwarePoller } from "@/services/visibilityAwarePoller";
import {
  UserGroupIcon,
  MagnifyingGlassIcon,
  ArrowPathIcon,
  ArrowDownTrayIcon,
  DocumentDuplicateIcon,
} from "@heroicons/vue/24/outline";
import { useI18n } from "@/i18n";
import { useToast } from "vue-toastification";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import LoadError from "@makanmasak/shared/components/LoadError.vue";
import { useDiscardGuard } from "@/components/menu/discardGuard";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import { useCurrency } from "@/composables/useCurrency";
import { useAsyncAction } from "@/composables/useAsyncAction";
import { useDateFormatter } from "@/composables/useDateFormatter";
import { useAuthStore } from "@/stores/auth";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";
import {
  groupOrdersService,
  type GroupOrder as ApiGroupOrder,
  type GroupOrderMember as ApiGroupOrderMember,
} from "@/services/groupOrdersService";

const { t } = useI18n();
const { formatPrice } = useCurrency();
const { formatDateTime, formatTime } = useDateFormatter();
const authStore = useAuthStore();
const toast = useToast();
const { confirm } = useConfirmModal();

// 類別定義
type ApiGroupOrderMemberPayload = Omit<ApiGroupOrderMember, "name"> & {
  name?: string;
  memberName?: string;
};

type GroupOrderMember = ApiGroupOrderMember & {
  memberName?: string;
};

type ApiGroupOrderPayload = Omit<ApiGroupOrder, "members"> & {
  members?: ApiGroupOrderMemberPayload[];
  paidMembers?: number;
};

type GroupOrder = Omit<ApiGroupOrder, "members"> & {
  paidMembers: number;
  members: GroupOrderMember[];
};

// 響應式狀態
const searchQuery = ref("");
const statusFilter = ref("");
const selectedGroupOrder = ref<GroupOrder | null>(null);
const showCreateDialog = ref(false);
const showShareDialog = ref(false);
const isRecoveringFinalization = ref(false);
const isFinalizingAsStaff = ref(false);
const finalizationRecoveryError = ref<string | null>(null);
const finalizationBearerMemberId = ref("");
const isCreating = ref(false);
const isLoaded = ref(false);
const loadFailed = ref(false);
const detailsPanel = ref<HTMLElement | null>(null);

// 統計數據 - populated from API
const activeGroupOrders = ref(0);
const totalGroupOrders = ref(0);
const averageOrderValue = ref(0);
const avgGroupSize = ref(0);

// 表單數據
const newGroupOrder = ref({
  tableNumber: "",
  hostName: "",
  expectedMembers: 2,
  notes: "",
});

const shareData = ref({
  shareCode: "",
  shareUrl: "",
  // Only set right after a create -- the server returns the recovery code once
  // and never again, so an existing group cannot reproduce it.
  recoveryCode: "",
});

// 團體訂單數據 - fetched from API
const groupOrders = ref<GroupOrder[]>([]);

// 計算屬性
const filteredGroupOrders = computed(() => {
  let filtered = [...groupOrders.value];

  // 狀態篩選
  if (statusFilter.value) {
    filtered = filtered.filter((order) => order.status === statusFilter.value);
  }

  // 搜尋篩選
  if (searchQuery.value) {
    const query = searchQuery.value.toLowerCase();
    filtered = filtered.filter(
      (order) =>
        order.shareCode.toLowerCase().includes(query) ||
        order.tableNumber?.toLowerCase().includes(query) ||
        order.hostName.toLowerCase().includes(query),
    );
  }

  return filtered;
});

const canCreateGroupOrder = computed(() => {
  return (
    newGroupOrder.value.hostName && newGroupOrder.value.expectedMembers >= 2
  );
});

// 工具函數
// formatTime expects an HH:mm value, so ISO datetimes must first become Date.
const formatClockTime = (dateTime: string) => formatTime(new Date(dateTime));
const formatCents = (amountCents: number) => formatPrice(amountCents / 100);

const STATUS_KEYS: Record<string, string> = {
  active: "groupOrders.status.active",
  finalizing: "groupOrders.status.finalizing",
  finalizing_failed: "groupOrders.status.finalizingFailed",
  checkout: "groupOrders.status.checkout",
  completed: "groupOrders.status.completed",
  cancelled: "groupOrders.status.cancelled",
};

const statusBadge = (status: string) =>
  ({
    active: "badge-info",
    finalizing: "badge-warning",
    finalizing_failed: "badge-danger",
    checkout: "badge-warning",
    completed: "badge-success",
  })[status] ?? "";

const getStatusText = (status: string) =>
  STATUS_KEYS[status] ? t(STATUS_KEYS[status]) : status;

const memberBadge = (member: GroupOrderMember) => {
  if (member.revenueRecognised) return "badge-success";
  if (member.paymentStatus === "paid") return "";
  return member.paymentStatus === "pending" ? "badge-warning" : "badge-danger";
};

const tableText = (order: GroupOrder) =>
  order.tableNumber
    ? t("groupOrders.tableNumber", { number: order.tableNumber })
    : t("groupOrders.takeaway");

const statCells = computed(() => [
  { label: t("groupOrders.activeOrders"), value: activeGroupOrders.value },
  { label: t("groupOrders.totalOrders"), value: totalGroupOrders.value },
  {
    label: t("groupOrders.avgOrderValue"),
    value: formatPrice(averageOrderValue.value),
  },
  {
    label: t("groupOrders.avgMembers"),
    value: `${avgGroupSize.value.toFixed(1)} ${t("groupOrders.people")}`,
  },
]);

const amountLines = computed(() => {
  const order = selectedGroupOrder.value;
  if (!order) return [];
  return [
    { label: t("groupOrders.subtotal"), amount: order.subtotal },
    { label: t("groupOrders.serviceCharge"), amount: order.serviceCharge },
    { label: t("groupOrders.tax"), amount: order.taxAmount },
  ];
});

const clearFilters = () => {
  searchQuery.value = "";
  statusFilter.value = "";
};

const getPaymentStatusText = (status: string) => {
  const texts: Record<string, string> = {
    unpaid: t("groupOrders.paymentStatus.unpaid"),
    pending: t("groupOrders.paymentStatus.pending"),
    paid: t("groupOrders.paymentStatus.paid"),
  };
  return texts[status] || status;
};

const getMemberPaymentStatusText = (member: GroupOrderMember) => {
  if (member.paymentStatus === "paid" && !member.revenueRecognised) {
    return t("groupOrders.paymentStatus.selfSettled");
  }
  return getPaymentStatusText(member.paymentStatus);
};

const normalizeGroupOrderMember = (
  member: ApiGroupOrderMemberPayload,
): GroupOrderMember => ({
  ...member,
  name: member.name || member.memberName || "",
});

const countPaidMembers = (members: GroupOrderMember[]) =>
  members.filter((member) => member.revenueRecognised === true).length;

const normalizeGroupOrder = (order: ApiGroupOrderPayload): GroupOrder => {
  const members = (order.members ?? []).map(normalizeGroupOrderMember);

  return {
    ...order,
    members,
    paidMembers: order.paidMembers ?? countPaidMembers(members),
  };
};

// 操作函數
const selectGroupOrder = (groupOrder: GroupOrder) => {
  selectedGroupOrder.value = groupOrder;
  finalizationRecoveryError.value = null;
  finalizationBearerMemberId.value = "";
  // Below the list on narrow screens, so bring it into view.
  if (window.matchMedia?.("(max-width: 1279px)").matches) {
    detailsPanel.value?.scrollIntoView({ behavior: "smooth" });
  }
};

const refreshGroupOrders = async ({ silent = false } = {}) => {
  if (loadFailed.value) {
    loadFailed.value = false;
    isLoaded.value = false;
  }
  try {
    const restaurantId = authStore.restaurantId ?? undefined;
    const [ordersData, statsData] = await Promise.all([
      groupOrdersService.getGroupOrders({ restaurantId }),
      groupOrdersService.getGroupOrderStats({ restaurantId }),
    ]);

    groupOrders.value = ordersData.map(normalizeGroupOrder);
    isLoaded.value = true;

    activeGroupOrders.value = statsData.activeGroupOrders ?? 0;
    totalGroupOrders.value = statsData.totalGroupOrders ?? 0;
    averageOrderValue.value = statsData.averageOrderValue ?? 0;
    avgGroupSize.value = statsData.averageGroupSize ?? 0;

    // Update selected order with fresh data
    if (selectedGroupOrder.value) {
      const updated = groupOrders.value.find(
        (o) => o.id === selectedGroupOrder.value!.id,
      );
      if (updated) {
        selectedGroupOrder.value = updated;
      }
    }
  } catch (err) {
    if (!isLoaded.value) loadFailed.value = true;
    if (!silent) {
      toast.error(
        resolveUserFacingError(err, t, {
          fallbackKey: "groupOrders.alerts.loadFailed",
        }).message,
      );
    }
  }
};

const recoverFinalization = async (
  groupOrderId: string,
  bearerMemberId?: string,
) => {
  if (isRecoveringFinalization.value) return;

  isRecoveringFinalization.value = true;
  finalizationRecoveryError.value = null;

  try {
    if (bearerMemberId) {
      await groupOrdersService.recoverFinalization(groupOrderId, {
        bearerMemberId,
      });
    } else {
      await groupOrdersService.recoverFinalization(groupOrderId);
    }
    await refreshGroupOrders();
  } catch (error) {
    finalizationRecoveryError.value = resolveUserFacingError(error, t, {
      codeKeys: {
        GROUP_ORDER_FINALIZATION_RECOVERY_IN_PROGRESS:
          "groupOrders.finalizeFailure.recoveryInProgress",
        GROUP_ORDER_FINALIZATION_RECOVERY_RECLAIMED:
          "groupOrders.finalizeFailure.recoveryReclaimed",
        BAD_REQUEST: "groupOrders.finalizeFailure.recoveryRetryFailed",
      },
      fallbackKey: "groupOrders.finalizeFailure.recoveryRetryFailed",
    }).message;
    await refreshGroupOrders();
  } finally {
    isRecoveringFinalization.value = false;
  }
};

const finalizeAsStaff = async (groupOrderId: string) => {
  if (isFinalizingAsStaff.value) return;
  // Claimed before asking, so a second click cannot open a second request.
  isFinalizingAsStaff.value = true;
  try {
    const confirmed = await confirm({
      type: "warning",
      title: t("groupOrders.alerts.finalize"),
      message: t("groupOrders.alerts.finalizeConfirm"),
      confirmLabel: t("groupOrders.alerts.finalize"),
    });
    if (!confirmed) return;
    await groupOrdersService.finalizeAsStaff(groupOrderId);
    toast.success(t("groupOrders.alerts.finalized"));
    await refreshGroupOrders({ silent: true });
  } catch (error) {
    toast.error(
      resolveUserFacingError(error, t, {
        fallbackKey: "groupOrders.alerts.finalizeFailed",
      }).message,
    );
  } finally {
    isFinalizingAsStaff.value = false;
  }
};

const createGroupOrder = () => {
  showCreateDialog.value = true;
  newGroupOrder.value = {
    tableNumber: "",
    hostName: "",
    expectedMembers: 2,
    notes: "",
  };
};

const closeCreateDialog = () => {
  showCreateDialog.value = false;
};

const confirmDiscard = useDiscardGuard();
const cancelCreateDialog = async () => {
  const { tableNumber, hostName, notes } = newGroupOrder.value;
  if (await confirmDiscard(Boolean(tableNumber || hostName || notes))) {
    closeCreateDialog();
  }
};

const submitCreateGroupOrder = async () => {
  if (!canCreateGroupOrder.value || isCreating.value) return;

  const restaurantId = authStore.restaurantId;
  if (!restaurantId) return;

  isCreating.value = true;
  try {
    const created = await groupOrdersService.createGroupOrder({
      tableNumber: newGroupOrder.value.tableNumber || undefined,
      hostName: newGroupOrder.value.hostName,
      expectedMembers: newGroupOrder.value.expectedMembers,
      restaurantId,
      notes: newGroupOrder.value.notes || undefined,
    });

    closeCreateDialog();

    // Refresh list from API
    await refreshGroupOrders({ silent: true });

    // The response keys the group as `groupOrderId`; matching on `created.id`
    // compared against undefined and never found the row.
    const newGroup = groupOrders.value.find(
      (o) => o.id === created.groupOrderId,
    );
    if (newGroup) {
      // Pass the recovery code straight into the share dialog. It is shown once
      // so staff can hand host control to a diner, who can then submit the
      // group or decide what happens when it expires.
      shareGroupOrder(newGroup, created.recoveryCode);
    }

    toast.success(
      t("groupOrders.alerts.orderCreated", { shareCode: created.shareCode }),
    );
  } catch (error) {
    toast.error(
      resolveUserFacingError(error, t, {
        fallbackKey: "groupOrders.alerts.createFailed",
      }).message,
    );
  } finally {
    isCreating.value = false;
  }
};

/**
 * The share link is handed to diners, so it has to point at the customer app,
 * not at wherever the owner happens to be standing. `window.location.origin`
 * here is the admin dashboard (https://admin.makanmasak.com), which has no
 * group route at all -- and the path was wrong too: the customer app joins a
 * group at `/group/:shareCode` (apps/customer-app/src/router/index.ts), not
 * `/order/group/:shareCode`. Both halves had to change for the link to resolve.
 */
const buildShareUrl = (shareCode: string) => {
  const customerAppUrl =
    import.meta.env.VITE_CUSTOMER_APP_URL || "http://localhost:3000";
  return `${customerAppUrl.replace(/\/+$/, "")}/group/${shareCode}`;
};

const shareGroupOrder = (groupOrder: GroupOrder, recoveryCode = "") => {
  shareData.value = {
    shareCode: groupOrder.shareCode,
    shareUrl: buildShareUrl(groupOrder.shareCode),
    recoveryCode,
  };
  showShareDialog.value = true;
};

const closeShareDialog = () => {
  showShareDialog.value = false;
};

const copyShareCode = async (shareCode: string) => {
  try {
    await navigator.clipboard.writeText(shareCode);
    toast.success(t("groupOrders.alerts.shareCodeCopied"));
  } catch (error) {
    toast.error(
      resolveUserFacingError(error, t, {
        fallbackKey: "groupOrders.alerts.copyFailed",
      }).message,
    );
  }
};

const copyRecoveryCode = async () => {
  try {
    await navigator.clipboard.writeText(shareData.value.recoveryCode);
    toast.success(t("groupOrders.alerts.recoveryCodeCopied"));
  } catch (error) {
    toast.error(
      resolveUserFacingError(error, t, {
        fallbackKey: "groupOrders.alerts.copyFailed",
      }).message,
    );
  }
};

const copyShareUrl = async () => {
  try {
    await navigator.clipboard.writeText(shareData.value.shareUrl);
    toast.success(t("groupOrders.alerts.shareLinkCopied"));
  } catch (error) {
    toast.error(
      resolveUserFacingError(error, t, {
        fallbackKey: "groupOrders.alerts.copyFailed",
      }).message,
    );
  }
};

const shareToWhatsApp = () => {
  const text = t("groupOrders.whatsappMessage", {
    shareCode: shareData.value.shareCode,
    shareUrl: shareData.value.shareUrl,
  });
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`);
  toast.success(t("groupOrders.alerts.shareLinkCopied"));
};

const shareToWechat = async () => {
  const text = t("groupOrders.whatsappMessage", {
    shareCode: shareData.value.shareCode,
    shareUrl: shareData.value.shareUrl,
  });
  try {
    if (navigator.share) {
      await navigator.share({ text, url: shareData.value.shareUrl });
      return;
    }
    await navigator.clipboard.writeText(shareData.value.shareUrl);
    toast.success(t("groupOrders.alerts.shareLinkCopied"));
  } catch (error) {
    if ((error as DOMException).name !== "AbortError") {
      toast.error(t("groupOrders.alerts.shareFailed"));
    }
  }
};

// Every call creates a group order, so a double tap must not send two.
const { run: generateShareCode, pending: isGeneratingCode } = useAsyncAction(
  async () => {
    const restaurantId = authStore.restaurantId;
    if (!restaurantId) return;
    const confirmed = await confirm({
      type: "warning",
      title: t("groupOrders.generateShareCode"),
      message: t("groupOrders.generateShareCodeConfirm"),
      confirmLabel: t("groupOrders.generateShareCode"),
    });
    if (!confirmed) return;

    const result = await groupOrdersService.generateShareCode(restaurantId);
    shareData.value = {
      shareCode: result.shareCode,
      shareUrl: buildShareUrl(result.shareCode),
      recoveryCode: result.recoveryCode ?? "",
    };
    showShareDialog.value = true;
    // Refresh list since generate-code creates a new group order
    await refreshGroupOrders({ silent: true });
    toast.success(
      t("groupOrders.alerts.shareCodeGenerated", {
        shareCode: result.shareCode,
      }),
    );
  },
  { fallbackError: t("groupOrders.alerts.createFailed") },
);

const exportGroupOrderReport = async () => {
  const restaurantId = authStore.restaurantId ?? undefined;
  try {
    const data = await groupOrdersService.exportGroupOrders({
      restaurantId,
      format: "csv",
    });
    // The API returns CSV text, not a Blob — convert it
    const blob =
      data instanceof Blob
        ? data
        : new Blob([typeof data === "string" ? data : JSON.stringify(data)], {
            type: "text/csv;charset=utf-8;",
          });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `group-orders-${toLocalDateStr(new Date())}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(t("groupOrders.alerts.exported"));
  } catch (error) {
    toast.error(
      resolveUserFacingError(error, t, {
        fallbackKey: "groupOrders.alerts.exportFailed",
      }).message,
    );
  }
};

// Customers join, add items and finalize from their phones while this page
// is open. Skip a tick while staff finalize or recover an order.
const groupOrdersPoller = createVisibilityAwarePoller({
  intervalMs: 15_000,
  onTick: () => {
    if (isFinalizingAsStaff.value || isRecoveringFinalization.value) return;
    return refreshGroupOrders({ silent: true });
  },
});

// 生命週期
onBeforeUnmount(() => groupOrdersPoller.stop());
onMounted(async () => {
  groupOrdersPoller.start();
  await refreshGroupOrders();

  // 預選第一個團體訂單
  if (groupOrders.value.length > 0) {
    selectedGroupOrder.value = groupOrders.value[0];
  }
});
</script>
