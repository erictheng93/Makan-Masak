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
  if (!normalizedCode || isRecovering.value) return;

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
  <section class="ui-panel p-4">
    <div v-if="hasCredentials">
      <div class="flex items-center justify-between gap-3">
        <div class="min-w-0">
          <h2 class="text-sm font-semibold">
            {{ t("group.hostRecoveryTitle") }}
          </h2>
          <p class="mt-1 text-xs text-ios-secondary">
            {{ t("group.hostRecoveryDesc") }}
          </p>
        </div>
        <button
          data-testid="reveal-recovery-code"
          type="button"
          class="btn-ghost btn-sm shrink-0"
          :aria-expanded="isRevealed"
          @click="isRevealed = !isRevealed"
        >
          {{ isRevealed ? t("group.hideCode") : t("group.showCode") }}
        </button>
      </div>

      <p
        v-if="isRevealed"
        data-testid="recovery-code-value"
        class="mt-3 select-all break-all font-mono text-sm"
      >
        {{ credentials?.recoveryCode }}
      </p>
    </div>

    <form v-else class="space-y-3" @submit.prevent="submitRecovery">
      <div>
        <label class="label" for="group-order-recovery-code">
          {{ t("group.recoverHostAccess") }}
        </label>
        <input
          id="group-order-recovery-code"
          v-model="recoveryCodeInput"
          data-testid="recovery-code-input"
          type="text"
          autocomplete="one-time-code"
          class="w-full"
          :aria-invalid="!!error"
          :aria-describedby="error ? 'group-order-recovery-error' : undefined"
          :placeholder="t('group.recoveryCodePlaceholder')"
        />
        <p
          v-if="error"
          id="group-order-recovery-error"
          data-testid="recovery-error"
          role="alert"
          class="ui-field-error"
        >
          {{ error }}
        </p>
      </div>

      <button
        data-testid="recovery-submit"
        type="button"
        class="btn-secondary"
        :disabled="isRecovering"
        @click="submitRecovery"
      >
        {{ isRecovering ? t("group.recovering") : t("group.recover") }}
      </button>
    </form>
  </section>
</template>
