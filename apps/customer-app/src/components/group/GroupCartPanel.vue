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
import { choicesText } from "@/utils/cart-line";
import {
  MinusIcon,
  PlusIcon,
  ShoppingBagIcon,
  TrashIcon,
} from "@heroicons/vue/24/outline";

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
  /** My settlement is being sent. */
  settling?: boolean;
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

  // Mine first: what I ordered is what I came to check.
  return Object.entries(grouped).sort(
    ([a], [b]) =>
      Number(b === props.currentUserId) - Number(a === props.currentUserId),
  );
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
  blue: "bg-ios-blue-soft text-ios-blue-deep",
  green: "bg-ios-green-soft text-ios-green-deep",
  orange: "bg-ios-orange-soft text-ios-orange-deep",
  teal: "bg-ios-teal-soft text-ios-teal-deep",
  red: "bg-ios-red-soft text-ios-red-deep",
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
  return color ? MEMBER_COLORS[color] : "bg-ios-bg text-ios-secondary";
}
</script>

<template>
  <div class="space-y-4">
    <section class="ui-panel p-4">
      <div class="flex items-baseline justify-between gap-3">
        <h2 class="text-base font-semibold">{{ t("group.sharedCart") }}</h2>
        <span class="text-xs text-ios-secondary">
          {{ members.length }} {{ t("group.members") }}
        </span>
      </div>

      <div v-if="cartItems.length === 0" class="ui-empty-state">
        <ShoppingBagIcon aria-hidden="true" />
        <p>{{ t("group.emptyCart") }}</p>
        <p>{{ t("group.startAdding") }}</p>
      </div>

      <div v-else class="divide-y divide-ios-separator">
        <div
          v-for="[memberId, items] in itemsByMember"
          :key="memberId"
          class="py-3"
        >
          <span
            :data-testid="`member-tag-${memberId}`"
            :data-member-color="memberColor(memberId) ?? 'none'"
            class="inline-flex rounded-full px-2 py-0.5 text-xs font-medium"
            :class="memberTagClass(memberId)"
          >
            {{ getMemberName(memberId) }}
            <span v-if="memberById[memberId]?.isHost" class="ml-0.5">{{
              t("group.hostBadge")
            }}</span>
          </span>

          <ul class="mt-2 space-y-3">
            <li v-for="item in items" :key="item.id" class="text-sm">
              <div class="flex items-start justify-between gap-3">
                <div class="min-w-0">
                  <p class="font-medium">{{ item.menuItemName }}</p>
                  <p class="text-xs text-ios-secondary">
                    {{ formatPrice(item.menuItemPrice) }} × {{ item.quantity }}
                  </p>
                  <p
                    v-if="choicesText(item.options)"
                    class="text-xs text-ios-secondary"
                  >
                    {{ choicesText(item.options) }}
                  </p>
                  <p v-if="item.notes" class="text-xs text-ios-secondary">
                    {{ item.notes }}
                  </p>
                </div>
                <span class="shrink-0 tabular-nums">
                  {{ formatPrice(item.menuItemPrice * item.quantity) }}
                </span>
              </div>
              <!-- Only your own dishes, or anyone's for the host. -->
              <div
                v-if="canModifyItem(item)"
                class="mt-1 flex items-center justify-end gap-2"
              >
                <button
                  type="button"
                  class="btn-ghost btn-icon text-ios-red"
                  :aria-label="`${t('group.removeItem')} ${item.menuItemName}`"
                  @click="emit('remove-item', item.id)"
                >
                  <TrashIcon class="h-5 w-5" aria-hidden="true" />
                </button>
                <div class="ui-stepper">
                  <button
                    type="button"
                    :aria-label="`${t('group.decreaseItem')} ${item.menuItemName}`"
                    :disabled="item.quantity <= 1"
                    @click="emit('update-quantity', item.id, item.quantity - 1)"
                  >
                    <MinusIcon aria-hidden="true" />
                  </button>
                  <span>{{ item.quantity }}</span>
                  <button
                    type="button"
                    :aria-label="`${t('group.increaseItem')} ${item.menuItemName}`"
                    @click="emit('update-quantity', item.id, item.quantity + 1)"
                  >
                    <PlusIcon aria-hidden="true" />
                  </button>
                </div>
              </div>
            </li>
          </ul>
        </div>
      </div>
    </section>

    <section class="ui-panel space-y-4 p-4">
      <!-- Split mode (host only). -->
      <template v-if="isHost && orderStatus === 'active'">
        <!--
          Only the methods finalize can perform unaided. `custom` and
          `single_payer` need per-member amounts that a group order cannot
          store, so offering them would let the host choose a preference that
          fails at finalize instead of here.
        -->
        <div>
          <p class="label">{{ t("group.splitMethod") }}</p>
          <div class="ui-tabs">
            <button
              v-for="mode in ['equal', 'by_item', 'proportional'] as const"
              :key="mode"
              type="button"
              :data-testid="`split-mode-${mode}`"
              :aria-pressed="splitBillConfig.mode === mode"
              @click="emit('change-split-mode', mode)"
            >
              {{ t(`group.split.${mode}`) }}
            </button>
          </div>
        </div>
        <!--
          A second, separate question: the split method divides the food, this
          decides who carries the service charge and tax on top of it.
        -->
        <div>
          <p class="label">{{ t("group.feeMethod") }}</p>
          <div class="ui-tabs">
            <button
              v-for="mode in ['proportional', 'equal', 'host'] as const"
              :key="mode"
              type="button"
              :data-testid="`fee-mode-${mode}`"
              :aria-pressed="feeMode === mode"
              @click="emit('change-fee-mode', mode)"
            >
              {{ t(`group.fee.${mode}`) }}
            </button>
          </div>
        </div>
      </template>

      <!--
        My share is broken out rather than given as one figure. The service
        charge is the line a diner is most likely to dispute, and a total that
        cannot be checked against its parts is one they can only accept or
        argue about after the fact.
      -->
      <dl class="space-y-2 text-sm">
        <div class="flex justify-between gap-3">
          <dt class="text-ios-secondary">{{ t("group.total") }}</dt>
          <dd class="font-semibold tabular-nums">
            {{ formatPrice(totalAmount) }}
          </dd>
        </div>
        <div
          data-testid="my-subtotal"
          class="flex justify-between gap-3 border-t border-ios-separator pt-2"
        >
          <dt class="text-ios-secondary">{{ t("group.mySubtotal") }}</dt>
          <dd class="tabular-nums">{{ formatPrice(mySubtotal) }}</dd>
        </div>
        <!-- Only shown when the restaurant actually charges it. -->
        <div
          v-if="myServiceCharge > 0"
          data-testid="my-service-charge"
          class="flex justify-between gap-3"
        >
          <dt class="text-ios-secondary">{{ t("group.myServiceCharge") }}</dt>
          <dd class="tabular-nums">{{ formatPrice(myServiceCharge) }}</dd>
        </div>
        <div
          v-if="myTax > 0"
          data-testid="my-tax"
          class="flex justify-between gap-3"
        >
          <dt class="text-ios-secondary">{{ t("group.myTax") }}</dt>
          <dd class="tabular-nums">{{ formatPrice(myTax) }}</dd>
        </div>
        <div
          data-testid="my-share"
          class="flex justify-between gap-3 text-base font-semibold"
        >
          <dt>{{ t("group.myShare") }}</dt>
          <dd class="tabular-nums">{{ formatPrice(myShare) }}</dd>
        </div>
      </dl>

      <div
        v-if="isSettling"
        data-testid="settlement-panel"
        class="border-t border-ios-separator pt-4"
      >
        <div class="flex items-baseline justify-between gap-3">
          <h3 class="text-sm font-semibold">{{ t("group.settlement") }}</h3>
          <span data-testid="settled-count" class="text-xs text-ios-secondary"
            >{{ settledCount }} / {{ splitBills.length }}</span
          >
        </div>
        <ul class="divide-y divide-ios-separator">
          <li
            v-for="bill in splitBills"
            :key="bill.id"
            :data-testid="`split-bill-${bill.memberId}`"
            class="flex items-center justify-between gap-3 py-2"
          >
            <span
              :data-testid="`bill-tag-${bill.memberId}`"
              :data-member-color="memberColor(bill.memberId) ?? 'none'"
              class="rounded-full px-2 py-0.5 text-xs font-medium"
              :class="memberTagClass(bill.memberId)"
              >{{ memberName(bill.memberId) }}</span
            >
            <span class="flex items-center gap-2 text-sm tabular-nums">
              {{ formatPrice(bill.totalAmount) }}
              <span
                v-if="bill.isSettled"
                :data-testid="`settled-${bill.memberId}`"
                class="badge badge-success"
                >{{ t("group.settled") }}</span
              >
            </span>
          </li>
        </ul>
        <!-- Each diner settles their own share; nobody settles for anyone
             else, and no money moves through this button. -->
        <button
          v-if="mySplitBill && !mySplitBill.isSettled"
          type="button"
          data-testid="settle-my-share"
          class="btn-primary btn-lg mt-2 w-full"
          :disabled="settling"
          @click="emit('settle-my-share')"
        >
          <template v-if="settling">{{ t("payment.processing") }}</template>
          <template v-else>
            {{ t("group.settleMyShare") }}
            {{ formatPrice(mySplitBill.totalAmount) }}
          </template>
        </button>
        <p
          v-else-if="mySplitBill"
          data-testid="my-share-settled"
          class="mt-2 text-center text-sm text-ios-green-deep"
        >
          {{ t("group.myShareSettled") }}
        </p>
      </div>
    </section>
  </div>
</template>
