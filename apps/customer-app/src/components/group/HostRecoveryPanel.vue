<script setup lang="ts">
import { computed, ref } from "vue";
import { useGroupOrder } from "@/composables/useGroupOrder";
import { useI18n } from "@/composables/useI18n";
import { readHostCredentials } from "@/utils/groupOrderSession";
import { getGroupOrderErrorI18nKey } from "@/utils/group-order-error";

const props = defineProps<{
  groupOrderId: string;
  recover?: (groupOrderId: string, recoveryCode: string) => Promise<void>;
}>();

const emit = defineEmits<{
  (event: "recovered"): void;
}>();

const { t } = useI18n();
const fallbackRecover =
  props.recover ?? useGroupOrder({ restaurantId: "" }).recoverHost;
const recoveryCodeInput = ref("");
const isRevealed = ref(false);
const isRecovering = ref(false);
const error = ref("");
const credentials = ref(readHostCredentials(props.groupOrderId));

const hasCredentials = computed(() => credentials.value !== null);

async function submitRecovery(): Promise<void> {
  const normalizedCode = recoveryCodeInput.value.trim();
  error.value = "";
  if (!normalizedCode) return;

  isRecovering.value = true;
  try {
    await fallbackRecover(props.groupOrderId, normalizedCode);
    credentials.value = readHostCredentials(props.groupOrderId);
    recoveryCodeInput.value = "";
    emit("recovered");
  } catch (recoveryError) {
    error.value = recoveryErrorMessage(recoveryError);
  } finally {
    isRecovering.value = false;
  }
}

function recoveryErrorMessage(recoveryError: unknown): string {
  const status =
    recoveryError && typeof recoveryError === "object"
      ? (recoveryError as { status?: unknown }).status
      : undefined;

  if (status === 429) {
    return t("group.recoverRateLimited");
  }

  if (status === 400) {
    return t("group.recoverMismatch");
  }

  return t(getGroupOrderErrorI18nKey(recoveryError, "group.recoverFailed"));
}
</script>

<template>
  <section class="mt-4 rounded-2xl bg-ios-card p-5 shadow-card-sm">
    <div v-if="hasCredentials">
      <div class="flex items-center justify-between gap-3">
        <div>
          <h2 class="text-sm font-semibold text-ios-text">
            {{ t("group.hostRecoveryTitle") }}
          </h2>
          <p class="mt-1 text-xs text-ios-secondary">
            {{ t("group.hostRecoveryDesc") }}
          </p>
        </div>
        <button
          data-testid="reveal-recovery-code"
          type="button"
          class="btn-primary shrink-0"
          @click="isRevealed = !isRevealed"
        >
          {{ isRevealed ? t("group.hideCode") : t("group.showCode") }}
        </button>
      </div>

      <p
        v-if="isRevealed"
        data-testid="recovery-code-value"
        class="mt-4 select-all break-all rounded-xl bg-ios-bg p-4 font-mono text-sm text-ios-text"
      >
        {{ credentials?.recoveryCode }}
      </p>
    </div>

    <form v-else class="space-y-3" @submit.prevent="submitRecovery">
      <div>
        <label
          for="group-order-recovery-code"
          class="text-sm font-semibold text-ios-text"
        >
          {{ t("group.recoverHostAccess") }}
        </label>
        <input
          id="group-order-recovery-code"
          v-model="recoveryCodeInput"
          data-testid="recovery-code-input"
          type="text"
          autocomplete="one-time-code"
          class="mt-2 w-full"
          :placeholder="t('group.recoveryCodePlaceholder')"
        />
      </div>

      <p
        v-if="error"
        data-testid="recovery-error"
        class="rounded-xl bg-ios-red/10 p-4 text-sm text-ios-red"
      >
        {{ error }}
      </p>

      <button
        data-testid="recovery-submit"
        type="button"
        class="btn-primary"
        :disabled="isRecovering"
        @click="submitRecovery"
      >
        {{ isRecovering ? t("group.recovering") : t("group.recover") }}
      </button>
    </form>
  </section>
</template>
