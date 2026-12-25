<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { apiClient } from "@/services/api";
import { useGroupOrder } from "@/composables/useGroupOrder";
import { useI18n } from "@/composables/useI18n";
import {
  getGroupOrderErrorI18nKey,
  isGroupOrderNotFound,
} from "@/utils/group-order-error";
import {
  clearMemberCredentials,
  readHostCredentials,
  readMemberCredentials,
  saveActiveGroupOrder,
} from "@/utils/groupOrderSession";
import AppBar from "@/components/AppBar.vue";
import {
  ExclamationTriangleIcon,
  LinkSlashIcon,
} from "@heroicons/vue/24/outline";

interface GroupOrderJoinPreview {
  groupOrderId: string;
  restaurantId: string;
  restaurantName?: string | null;
  tableId?: string | null;
  hostName: string;
  memberCount: number;
  fulfillmentType: "dine_in" | "delivery" | "pickup";
  expiresAt: string;
  status: string;
}

const props = defineProps<{
  shareCode: string;
}>();

const router = useRouter();
const { t, tWithParams, currentLanguage } = useI18n();
const preview = ref<GroupOrderJoinPreview | null>(null);
const isLoading = ref(true);
const isNotFound = ref(false);
const previewError = ref("");
const isJoining = ref(false);
/** Tries `Member N`, `N+1`, … when two people scan at the same moment. */
const AUTO_NAME_ATTEMPTS = 5;
const joinError = ref("");
const showJoinForm = ref(false);
const memberName = ref("");

const groupOrder = useGroupOrder({ restaurantId: "" });

const fulfillmentLabel = computed(() => {
  switch (preview.value?.fulfillmentType) {
    case "delivery":
      return t("groupJoin.fulfillmentDelivery");
    case "pickup":
      return t("groupJoin.fulfillmentPickup");
    case "dine_in":
    default:
      return t("groupJoin.fulfillmentDineIn");
  }
});

const expiresAtLabel = computed(() => {
  if (!preview.value?.expiresAt) return "";
  return new Intl.DateTimeFormat(currentLanguage.value, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(preview.value.expiresAt));
});

async function loadPreview(): Promise<void> {
  isLoading.value = true;
  isNotFound.value = false;
  previewError.value = "";

  try {
    preview.value = await apiClient.get<GroupOrderJoinPreview>(
      `/orders/group/join/${props.shareCode}`,
    );
  } catch (error) {
    preview.value = null;
    if (isGroupOrderNotFound(error)) {
      isNotFound.value = true;
    } else {
      previewError.value = t(
        getGroupOrderErrorI18nKey(error, "groupJoin.loadFailed"),
      );
    }
  } finally {
    isLoading.value = false;
  }
}

/**
 * Scanning the invite is the whole action: a phone that already belongs to
 * this group goes straight back in, anyone else joins under a numbered name
 * they can change inside the group. The name form is only the fallback.
 */
async function enterGroup(): Promise<void> {
  const current = preview.value;
  if (!current) return;

  if (
    readHostCredentials(current.groupOrderId) ||
    (await isStillMember(current.groupOrderId))
  ) {
    const tableId = current.tableId ?? undefined;
    saveActiveGroupOrder({
      groupOrderId: current.groupOrderId,
      restaurantId: current.restaurantId,
      tableId,
    });
    await goToGroup({ ...current, tableId });
    return;
  }

  isJoining.value = true;
  joinError.value = "";
  try {
    for (let attempt = 0; attempt < AUTO_NAME_ATTEMPTS; attempt++) {
      const name = tWithParams("groupJoin.defaultMemberName", {
        n: current.memberCount + 1 + attempt,
      });
      const joined = await groupOrder.joinGroupOrder(props.shareCode, name);
      if (joined) {
        await goToGroup(joined);
        return;
      }
      if (groupOrder.error.value !== "groupJoin.nameTaken") break;
    }
    joinError.value = t(groupOrder.error.value ?? "groupJoin.joinFailed");
    showJoinForm.value = true;
  } finally {
    isJoining.value = false;
  }
}

/**
 * A member the host removed keeps a dead credential on this phone. Rescanning
 * should join afresh, not land on a group that no longer has them.
 */
async function isStillMember(groupOrderId: string): Promise<boolean> {
  const stored = readMemberCredentials(groupOrderId);
  if (!stored) return false;
  try {
    const summary = await apiClient.get<{
      members?: Array<{ id?: string; memberId?: string }>;
    }>(`/orders/group/${groupOrderId}`);
    const present = (summary?.members ?? []).some(
      (m) => (m.memberId ?? m.id) === stored.memberId,
    );
    if (!present) clearMemberCredentials(groupOrderId);
    return present;
  } catch {
    // Can't tell; going in is the old behaviour and the group page re-checks.
    return true;
  }
}

async function submitJoin(): Promise<void> {
  const name = memberName.value.trim();
  if (!name) {
    joinError.value = t("groupJoin.nameRequired");
    return;
  }

  isJoining.value = true;
  joinError.value = "";

  try {
    const joined = await groupOrder.joinGroupOrder(props.shareCode, name);
    if (!joined) {
      // joinGroupOrder catches its own failure into the composable's error ref,
      // which holds a translation key rather than a message.
      joinError.value = t(groupOrder.error.value ?? "groupJoin.joinFailed");
      return;
    }
    await goToGroup(joined);
  } catch (error) {
    joinError.value = t(
      getGroupOrderErrorI18nKey(error, "groupJoin.joinFailed"),
    );
  } finally {
    isJoining.value = false;
  }
}

// Straight to the table menu so the member can start ordering; a group
// without a table has no menu route, so it keeps the shared cart.
async function goToGroup(target: {
  groupOrderId: string;
  restaurantId: string;
  tableId?: string;
}): Promise<void> {
  const { groupOrderId, restaurantId, tableId } = target;
  await router.push(
    restaurantId && tableId
      ? {
          name: "RestaurantMenu",
          params: { restaurantId, tableId: Number(tableId) },
        }
      : { name: "GroupOrder", params: { groupOrderId } },
  );
}

async function start(): Promise<void> {
  await loadPreview();
  await enterGroup();
}

onMounted(() => {
  void start();
});
</script>

<template>
  <div class="customer-shell min-h-screen bg-ios-bg">
    <AppBar :title="t('groupJoin.join')" @back="router.push('/')" />

    <main class="mx-auto w-full max-w-md space-y-6 px-4 py-6">
      <div v-if="isLoading" aria-busy="true">
        <p class="sr-only">{{ t("groupJoin.loading") }}</p>
        <div class="ui-skeleton h-72" />
      </div>

      <div
        v-else-if="isNotFound"
        data-testid="join-not-found"
        class="ui-panel ui-empty-state"
      >
        <LinkSlashIcon aria-hidden="true" />
        <h2 class="text-base font-semibold">
          {{ t("groupJoin.notFoundTitle") }}
        </h2>
        <p>{{ t("groupJoin.notFoundDesc") }}</p>
        <button type="button" class="btn-primary" @click="router.push('/')">
          {{ t("common.home") }}
        </button>
      </div>

      <div
        v-else-if="previewError"
        data-testid="join-preview-error"
        role="alert"
        class="ui-panel ui-empty-state"
      >
        <ExclamationTriangleIcon aria-hidden="true" />
        <h2 class="text-base font-semibold">
          {{ t("groupJoin.loadFailedTitle") }}
        </h2>
        <p>{{ previewError }}</p>
        <button
          data-testid="join-retry-button"
          type="button"
          class="btn-primary"
          @click="start"
        >
          {{ t("groupJoin.retry") }}
        </button>
      </div>

      <section v-else-if="preview" class="ui-panel p-4">
        <h2 class="text-xl font-semibold">
          {{
            tWithParams("groupJoin.hostOrdering", {
              hostName: preview.hostName,
            })
          }}
        </h2>

        <dl class="mt-3 divide-y divide-ios-separator text-sm">
          <div
            v-if="preview.restaurantName"
            class="flex justify-between gap-3 py-2"
          >
            <dt class="shrink-0 text-ios-secondary">
              {{ t("groupJoin.restaurant") }}
            </dt>
            <dd data-testid="join-restaurant-name" class="min-w-0 text-end">
              {{ preview.restaurantName }}
            </dd>
          </div>
          <div class="flex justify-between gap-3 py-2">
            <dt class="text-ios-secondary">{{ t("groupJoin.members") }}</dt>
            <dd class="tabular-nums">{{ preview.memberCount }}</dd>
          </div>
          <div class="flex justify-between gap-3 py-2">
            <dt class="text-ios-secondary">{{ t("groupJoin.fulfillment") }}</dt>
            <dd>{{ fulfillmentLabel }}</dd>
          </div>
          <div class="flex justify-between gap-3 py-2">
            <dt class="shrink-0 text-ios-secondary">
              {{ t("groupJoin.expires") }}
            </dt>
            <dd class="min-w-0 text-end">{{ expiresAtLabel }}</dd>
          </div>
        </dl>

        <p
          v-if="!showJoinForm"
          data-testid="join-entering"
          role="status"
          class="mt-4 text-center text-sm text-ios-secondary"
        >
          {{ t("groupJoin.joining") }}
        </p>

        <form v-else class="mt-4 space-y-4" @submit.prevent="submitJoin">
          <div>
            <label class="label" for="join-name">{{
              t("groupJoin.yourName")
            }}</label>
            <input
              id="join-name"
              v-model="memberName"
              data-testid="join-name-input"
              class="w-full"
              autocomplete="name"
              type="text"
              :aria-invalid="!!joinError"
              :aria-describedby="joinError ? 'join-error' : undefined"
              :placeholder="t('groupJoin.namePlaceholder')"
            />
            <p
              v-if="joinError"
              id="join-error"
              role="alert"
              class="ui-field-error"
            >
              {{ joinError }}
            </p>
          </div>

          <button
            data-testid="join-submit-button"
            type="button"
            class="btn-primary btn-lg w-full"
            :disabled="isJoining"
            @click="submitJoin"
          >
            {{ isJoining ? t("groupJoin.joining") : t("groupJoin.joinNow") }}
          </button>
        </form>
      </section>
    </main>
  </div>
</template>
