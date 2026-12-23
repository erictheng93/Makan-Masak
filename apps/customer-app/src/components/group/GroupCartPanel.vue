<script setup lang="ts">
/**
 * Group Cart Panel
 * 群組購物車面板 - 顯示所有成員的購物車項目
 */
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import type {
  GroupCartItem,
  GroupMember,
  GroupOrder,
  SplitBillConfig,
  GroupSplitBill,
} from "@/composables/useGroupOrder";
import type { GroupOrderFeeMode } from "@makanmasak/shared-types";
import { useCurrency } from "@/composables/useCurrency";

// Props
interface Props {
  cartItems: GroupCartItem[];
  members: GroupMember[];
  currentUserId: string;
  splitBillConfig: SplitBillConfig;
  totalAmount: number;
  mySubtotal: number;
  myServiceCharge: number;
  myTax: number;
  myShare: number;
  feeMode: GroupOrderFeeMode;
  /** The group's restaurant currency. */
  currency?: string;
  isHost: boolean;
  orderStatus: GroupOrder["status"];
  /** Empty while the table is still ordering. */
  splitBills: GroupSplitBill[];
  mySplitBill?: GroupSplitBill;
}

const props = defineProps<Props>();

// Emit events
const emit = defineEmits<{
  (e: "update-quantity", itemId: string, quantity: number): void;
  (e: "remove-item", itemId: string): void;
  (e: "change-split-mode", mode: SplitBillConfig["mode"]): void;
  (e: "change-fee-mode", mode: GroupOrderFeeMode): void;
  (e: "settle-my-share"): void;
}>();

const isSettling = computed(() => props.splitBills.length > 0);
const settledCount = computed(
  () => props.splitBills.filter((bill) => bill.isSettled).length,
);
const memberName = (memberId: string) =>
  props.members.find((member) => member.id === memberId)?.name ?? "";

// i18n
const { t } = useI18n();

// Computed
const itemsByMember = computed(() => {
  const grouped: Record<string, GroupCartItem[]> = {};

  props.cartItems.forEach((item) => {
    if (!grouped[item.addedBy]) {
      grouped[item.addedBy] = [];
    }
    grouped[item.addedBy].push(item);
  });

  return grouped;
});

const memberById = computed(() => {
  const map: Record<string, GroupMember> = {};
  props.members.forEach((m) => {
    map[m.id] = m;
  });
  return map;
});

const { formatAmount: formatPrice } = useCurrency(() => props.currency);

// Methods
function canModifyItem(item: GroupCartItem): boolean {
  return (
    props.orderStatus === "active" &&
    (item.addedBy === props.currentUserId || props.isHost)
  );
}

function getMemberName(memberId: string): string {
  const member = memberById.value[memberId];
  if (!member) return t("group.unknownMember");
  if (memberId === props.currentUserId) return t("group.me");
  return member.name;
}

/**
 * Who ordered what. Colour only backs up the name, never replaces it: the
 * design system has five hues, and red/green/orange are the ones colour-blind
 * diners confuse. Pairs are the tokens' soft background + deep text, each
 * measured at 4.5:1 or better (design-tokens.js).
 */
const MEMBER_COLORS = {
  blue: { tag: "bg-ios-blue-soft text-ios-blue-deep", bar: "bg-ios-blue" },
  green: { tag: "bg-ios-green-soft text-ios-green-deep", bar: "bg-ios-green" },
  orange: {
    tag: "bg-ios-orange-soft text-ios-orange-deep",
    bar: "bg-ios-orange",
  },
  teal: { tag: "bg-ios-teal-soft text-ios-teal-deep", bar: "bg-ios-teal" },
  red: { tag: "bg-ios-red-soft text-ios-red-deep", bar: "bg-ios-red" },
} as const;
type MemberColor = keyof typeof MEMBER_COLORS;

// The host is blue, the primary colour. Everyone else takes the next hue in
// join order, so the first five people never share one; red comes last
// because it reads as an error here. From the sixth person colours repeat.
const GUEST_COLORS: MemberColor[] = ["green", "orange", "teal", "red", "blue"];

const colorByMember = computed(() => {
  const map: Record<string, MemberColor> = {};
  const guests = props.members
    .filter((member) => !member.isHost)
    .sort((a, b) => a.joinedAt - b.joinedAt);
  for (const member of props.members) {
    if (member.isHost) map[member.id] = "blue";
  }
  guests.forEach((member, index) => {
    map[member.id] = GUEST_COLORS[index % GUEST_COLORS.length];
  });
  return map;
});

function memberColor(memberId: string): MemberColor | undefined {
  return colorByMember.value[memberId];
}

function memberTagClass(memberId: string): string {
  const color = memberColor(memberId);
  return color ? MEMBER_COLORS[color].tag : "bg-ios-bg text-ios-secondary";
}

function memberBarClass(memberId: string): string {
  const color = memberColor(memberId);
  return color ? MEMBER_COLORS[color].bar : "bg-ios-separator";
}
</script>

<template>
  <div
    class="group-cart-panel bg-ios-card rounded-2xl shadow-[0_2px_8px_rgb(0,0,0,0.04)] overflow-hidden"
  >
    <!-- Header -->
    <div class="px-4 py-3 bg-ios-blue text-white">
      <div class="flex items-center justify-between">
        <div class="flex items-center space-x-2">
          <svg
            class="w-5 h-5"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              stroke-width="2"
              d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z"
            />
          </svg>
          <span class="font-semibold">{{ t("group.sharedCart") }}</span>
        </div>
        <span class="text-sm opacity-90">
          {{ members.length }} {{ t("group.members") }}
        </span>
      </div>
    </div>

    <!-- Cart Items by Member -->
    <div class="divide-y divide-gray-100">
      <template v-for="(items, memberId) in itemsByMember" :key="memberId">
        <div class="relative p-4 pl-5">
          <!-- A colour bar down the side ties a member's dishes together. -->
          <span
            aria-hidden="true"
            class="absolute left-1.5 top-4 bottom-4 w-1 rounded-full"
            :class="memberBarClass(memberId)"
          />
          <!-- Member Header -->
          <div class="flex items-center space-x-2 mb-3">
            <span
              :data-testid="`member-tag-${memberId}`"
              :data-member-color="memberColor(memberId) ?? 'none'"
              class="px-2 py-0.5 text-xs font-medium rounded-full"
              :class="memberTagClass(memberId)"
            >
              {{ getMemberName(memberId) }}
              <span v-if="memberById[memberId]?.isHost" class="ml-0.5">{{
                t("group.hostBadge")
              }}</span>
            </span>
            <span
              v-if="memberById[memberId]?.isOnline"
              class="w-2 h-2 bg-green-500 rounded-full"
              :title="t('group.online')"
            />
          </div>

          <!-- Member's Items -->
          <div class="space-y-3">
            <div
              v-for="item in items"
              :key="item.id"
              class="flex items-center justify-between"
            >
              <div class="flex-1 min-w-0">
                <div class="text-sm font-medium text-gray-900 truncate">
                  {{ item.menuItemName }}
                </div>
                <div class="text-xs text-gray-500">
                  {{ formatPrice(item.menuItemPrice) }} x {{ item.quantity }}
                </div>
                <div
                  v-if="item.notes"
                  class="text-xs text-gray-400 italic mt-0.5"
                >
                  {{ item.notes }}
                </div>
              </div>

              <div class="flex items-center space-x-3 ml-4">
                <!-- Price -->
                <span class="text-sm font-semibold text-gray-900">
                  {{ formatPrice(item.menuItemPrice * item.quantity) }}
                </span>

                <!-- Actions (only for own items or host) -->
                <div
                  v-if="canModifyItem(item)"
                  class="flex items-center space-x-1"
                >
                  <!-- Quantity Controls -->
                  <button
                    class="w-6 h-6 flex items-center justify-center text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded"
                    :disabled="item.quantity <= 1"
                    @click="emit('update-quantity', item.id, item.quantity - 1)"
                  >
                    <svg
                      class="w-4 h-4"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        stroke-width="2"
                        d="M20 12H4"
                      />
                    </svg>
                  </button>
                  <span class="w-6 text-center text-sm">{{
                    item.quantity
                  }}</span>
                  <button
                    class="w-6 h-6 flex items-center justify-center text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded"
                    @click="emit('update-quantity', item.id, item.quantity + 1)"
                  >
                    <svg
                      class="w-4 h-4"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        stroke-width="2"
                        d="M12 4v16m8-8H4"
                      />
                    </svg>
                  </button>

                  <!-- Remove -->
                  <button
                    class="w-6 h-6 flex items-center justify-center text-red-400 hover:text-red-600 hover:bg-red-50 rounded ml-1"
                    @click="emit('remove-item', item.id)"
                  >
                    <svg
                      class="w-4 h-4"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        stroke-width="2"
                        d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                      />
                    </svg>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </template>

      <!-- Empty State -->
      <div v-if="cartItems.length === 0" class="p-8 text-center text-gray-500">
        <svg
          class="w-12 h-12 mx-auto mb-3 text-gray-300"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="2"
            d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z"
          />
        </svg>
        <p>{{ t("group.emptyCart") }}</p>
        <p class="text-sm mt-1">
          {{ t("group.startAdding") }}
        </p>
      </div>
    </div>

    <!-- Split Bill Summary -->
    <div class="px-4 py-4 bg-gray-50 border-t border-gray-100">
      <!-- Split Mode Selector (Host Only) -->
      <div v-if="isHost && orderStatus === 'active'" class="mb-4">
        <label class="block text-xs font-medium text-gray-500 mb-2">
          {{ t("group.splitMethod") }}
        </label>
        <!--
          Only the methods finalize can perform unaided. `custom` and
          `single_payer` need per-member amounts that a group order cannot
          store, so offering them would let the host choose a preference that
          fails at finalize instead of here.
        -->
        <div class="grid grid-cols-3 gap-2">
          <button
            v-for="mode in ['equal', 'by_item', 'proportional'] as const"
            :key="mode"
            :data-testid="`split-mode-${mode}`"
            class="px-3 py-1.5 text-xs font-medium rounded-full transition-colors"
            :class="
              splitBillConfig.mode === mode
                ? 'bg-ios-blue text-white'
                : 'bg-ios-bg text-ios-secondary hover:bg-ios-separator'
            "
            @click="emit('change-split-mode', mode)"
          >
            {{ t(`group.split.${mode}`) }}
          </button>
        </div>

        <!--
          A second, separate question: the split method divides the food, this
          decides who carries the service charge and tax on top of it.
        -->
        <label class="block text-xs font-medium text-gray-500 mt-4 mb-2">
          {{ t("group.feeMethod") }}
        </label>
        <div class="grid grid-cols-3 gap-2">
          <button
            v-for="mode in ['proportional', 'equal', 'host'] as const"
            :key="mode"
            :data-testid="`fee-mode-${mode}`"
            class="px-3 py-1.5 text-xs font-medium rounded-full transition-colors"
            :class="
              feeMode === mode
                ? 'bg-ios-blue text-white'
                : 'bg-ios-bg text-ios-secondary hover:bg-ios-separator'
            "
            @click="emit('change-fee-mode', mode)"
          >
            {{ t(`group.fee.${mode}`) }}
          </button>
        </div>
      </div>

      <!--
        My share is broken out rather than given as one figure. The service
        charge is the line a diner is most likely to dispute, and a total that
        cannot be checked against its parts is one they can only accept or
        argue about after the fact.
      -->
      <div class="space-y-2">
        <div class="flex justify-between text-sm">
          <span class="text-gray-600">{{ t("group.total") }}</span>
          <span class="font-semibold text-gray-900">{{
            formatPrice(totalAmount)
          }}</span>
        </div>

        <div
          data-testid="my-subtotal"
          class="flex justify-between text-sm border-t border-gray-100 pt-2"
        >
          <span class="text-gray-600">{{ t("group.mySubtotal") }}</span>
          <span class="text-gray-900">{{ formatPrice(mySubtotal) }}</span>
        </div>

        <!-- Only shown when the restaurant actually charges it. -->
        <div
          v-if="myServiceCharge > 0"
          data-testid="my-service-charge"
          class="flex justify-between text-sm"
        >
          <span class="text-gray-600">{{ t("group.myServiceCharge") }}</span>
          <span class="text-gray-900">{{ formatPrice(myServiceCharge) }}</span>
        </div>

        <div
          v-if="myTax > 0"
          data-testid="my-tax"
          class="flex justify-between text-sm"
        >
          <span class="text-gray-600">{{ t("group.myTax") }}</span>
          <span class="text-gray-900">{{ formatPrice(myTax) }}</span>
        </div>

        <div
          data-testid="my-share"
          class="flex justify-between text-sm border-t border-gray-100 pt-2"
        >
          <span class="text-gray-600">{{ t("group.myShare") }}</span>
          <span class="font-bold text-ios-blue">{{
            formatPrice(myShare)
          }}</span>
        </div>

        <div v-if="isSettling" data-testid="settlement-panel" class="mt-3">
          <div class="flex items-center justify-between mb-2">
            <span class="text-sm font-semibold text-ios-text">{{
              t("group.settlement")
            }}</span>
            <span data-testid="settled-count" class="text-xs text-ios-secondary"
              >{{ settledCount }} / {{ splitBills.length }}</span
            >
          </div>

          <div class="space-y-1.5">
            <div
              v-for="bill in splitBills"
              :key="bill.id"
              :data-testid="`split-bill-${bill.memberId}`"
              class="flex items-center justify-between rounded-xl bg-gray-50 px-3 py-2"
            >
              <span
                :data-testid="`bill-tag-${bill.memberId}`"
                :data-member-color="memberColor(bill.memberId) ?? 'none'"
                class="rounded-full px-2 py-0.5 text-sm font-medium"
                :class="memberTagClass(bill.memberId)"
                >{{ memberName(bill.memberId) }}</span
              >
              <span class="flex items-center gap-2">
                <span class="text-sm text-gray-900">{{
                  formatPrice(bill.totalAmount)
                }}</span>
                <span
                  v-if="bill.isSettled"
                  :data-testid="`settled-${bill.memberId}`"
                  class="rounded-full bg-green-100 px-2 py-0.5 text-[11px] font-semibold text-green-700"
                  >{{ t("group.settled") }}</span
                >
              </span>
            </div>
          </div>

          <!-- Each diner settles their own share; nobody settles for anyone
               else, and no money moves through this button. -->
          <button
            v-if="mySplitBill && !mySplitBill.isSettled"
            type="button"
            data-testid="settle-my-share"
            class="mt-3 w-full rounded-full bg-ios-blue py-3 text-sm font-semibold text-white active:scale-95 transition-transform duration-150"
            @click="emit('settle-my-share')"
          >
            {{ t("group.settleMyShare") }}
            {{ formatPrice(mySplitBill.totalAmount) }}
          </button>
          <p
            v-else-if="mySplitBill"
            data-testid="my-share-settled"
            class="mt-3 text-center text-sm text-green-700"
          >
            {{ t("group.myShareSettled") }}
          </p>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.group-cart-panel {
  max-height: 70vh;
  overflow-y: auto;
}
</style>
