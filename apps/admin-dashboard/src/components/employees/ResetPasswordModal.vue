<template>
  <AppDialog
    :open="!!user"
    :title="t('users.resetPasswordModal.title')"
    size="sm"
    form
    persistent
    data-testid="reset-password-modal"
    @close="close"
    @submit="submit"
  >
    <div v-if="user" class="space-y-4">
      <p class="text-sm text-ios-secondary">
        {{
          t("users.resetPasswordModal.description", { username: user.username })
        }}
      </p>
      <div>
        <label for="reset-password-new" class="label">
          {{ t("users.resetPasswordModal.newPassword") }}
        </label>
        <div class="relative">
          <input
            id="reset-password-new"
            v-model="newPassword"
            data-testid="reset-password-new"
            :type="showPassword ? 'text' : 'password'"
            autocomplete="new-password"
            required
            class="w-full pr-12"
            aria-describedby="reset-password-rule"
          />
          <button
            type="button"
            class="btn-ghost btn-icon absolute right-0 top-0"
            :aria-label="
              showPassword
                ? t('users.modal.hidePassword')
                : t('users.modal.showPassword')
            "
            :aria-pressed="showPassword"
            @click="showPassword = !showPassword"
          >
            <component
              :is="showPassword ? EyeOff : Eye"
              class="h-4 w-4"
              aria-hidden="true"
            />
          </button>
        </div>
        <p id="reset-password-rule" class="mt-1 text-xs text-ios-secondary">
          {{ t("accountManagement.passwordStrength") }}
        </p>
      </div>

      <div>
        <label for="reset-password-confirm" class="label">
          {{ t("users.resetPasswordModal.confirmPassword") }}
        </label>
        <input
          id="reset-password-confirm"
          v-model="confirmPassword"
          data-testid="reset-password-confirm"
          :type="showPassword ? 'text' : 'password'"
          autocomplete="new-password"
          required
          class="w-full"
        />
      </div>

      <p
        v-if="error"
        role="alert"
        data-testid="reset-password-error"
        class="ui-field-error"
      >
        {{ error }}
      </p>
    </div>

    <template #footer>
      <button type="button" class="btn-secondary" @click="close">
        {{ t("users.modal.cancel") }}
      </button>
      <button
        type="submit"
        data-testid="reset-password-submit"
        :disabled="saving"
        class="btn-primary"
      >
        {{ saving ? t("common.saving") : t("users.resetPasswordModal.submit") }}
      </button>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import { ref, watch } from "vue";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import { Eye, EyeOff } from "lucide-vue-next";
import { useI18n } from "@/i18n";
import { useToast } from "vue-toastification";
import { api } from "@/services/api";
import type { UserId } from "@/types/api-user";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";

/**
 * The person resetting types the new password, so they know it and can hand
 * it over. The old flow generated one client-side and never showed it, which
 * left the account unusable by anyone.
 */
const props = defineProps<{
  user: { id: UserId; username: string } | null;
}>();

const emit = defineEmits<{
  close: [];
  done: [];
}>();

const { t } = useI18n();
const toast = useToast();

// Mirrors strongPasswordSchema in apps/api/src/features/users/schemas/validation.ts
// exactly: its regex is unanchored at the end, so only the first character is
// restricted to the set. A stricter copy here would refuse passwords the API
// accepts, such as "Pass_word1!".
const PASSWORD_RULE =
  /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]/;
const meetsPasswordRule = (password: string) =>
  password.length >= 8 &&
  password.length <= 100 &&
  PASSWORD_RULE.test(password);

const newPassword = ref("");
const confirmPassword = ref("");
const error = ref("");
const saving = ref(false);
const showPassword = ref(false);

watch(
  () => props.user,
  () => {
    newPassword.value = "";
    confirmPassword.value = "";
    error.value = "";
    showPassword.value = false;
  },
);

function close() {
  if (!saving.value) emit("close");
}

async function submit() {
  if (!props.user || saving.value) return;
  if (!meetsPasswordRule(newPassword.value)) {
    error.value = t("accountManagement.passwordStrength");
    return;
  }
  if (newPassword.value !== confirmPassword.value) {
    error.value = t("users.resetPasswordModal.mismatch");
    return;
  }
  error.value = "";
  saving.value = true;
  try {
    await api.post(`/users/${props.user.id}/reset-password`, {
      newPassword: newPassword.value,
      confirmPassword: confirmPassword.value,
    });
    toast.success(
      t("users.confirm.resetPasswordSuccess", {
        username: props.user.username,
      }),
    );
    emit("done");
  } catch (e: unknown) {
    error.value = resolveUserFacingError(e, t, {
      fallbackKey: "users.errors.resetFailed",
    }).message;
  } finally {
    saving.value = false;
  }
}
</script>
