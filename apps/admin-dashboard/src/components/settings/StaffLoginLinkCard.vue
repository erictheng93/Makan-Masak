<template>
  <div class="ui-panel space-y-4 p-4 sm:p-6" data-testid="staff-login-card">
    <header>
      <h2 class="text-base font-semibold">
        {{ t("settings.staffLogin.title") }}
      </h2>
      <p class="mt-1 text-sm text-ios-secondary">
        {{ t("settings.staffLogin.description") }}
      </p>
    </header>

    <div v-if="current" class="space-y-3">
      <div v-for="link in links" :key="link.id">
        <label class="label" :for="`staff-login-${link.id}`">
          {{ link.label }}
        </label>
        <div class="flex items-center gap-2">
          <input
            :id="`staff-login-${link.id}`"
            :value="link.url"
            readonly
            class="min-w-0 flex-1"
            :data-testid="`staff-login-${link.id}-url`"
          />
          <button
            type="button"
            class="btn-secondary shrink-0"
            :data-testid="`staff-login-${link.id}-copy`"
            @click="copy(link.url)"
          >
            {{ t("settings.staffLogin.copy") }}
          </button>
        </div>
      </div>
    </div>
    <p v-else class="text-sm text-ios-secondary">
      {{ t("settings.staffLogin.notSet") }}
    </p>

    <form @submit.prevent="save">
      <label for="login-slug" class="label">
        {{ t("settings.staffLogin.code") }}
      </label>
      <div class="flex items-center gap-2">
        <input
          id="login-slug"
          v-model.trim="draft"
          type="text"
          autocomplete="off"
          class="min-w-0 flex-1"
          :aria-invalid="Boolean(fieldError)"
          aria-describedby="login-slug-note"
          data-testid="staff-login-slug-input"
          @input="fieldError = ''"
        />
        <button
          type="submit"
          class="btn-primary shrink-0"
          :disabled="saving || draft === current"
          data-testid="staff-login-save"
        >
          {{ t("settings.staffLogin.save") }}
        </button>
      </div>
      <p
        v-if="fieldError"
        id="login-slug-note"
        class="ui-field-error"
        data-testid="staff-login-slug-error"
      >
        {{ fieldError }}
      </p>
      <p v-else id="login-slug-note" class="mt-1 text-xs text-ios-secondary">
        {{ t("settings.staffLogin.codeHint") }}
      </p>
      <p v-if="current" class="mt-1 text-xs text-ios-orange">
        {{ t("settings.staffLogin.changeWarning") }}
      </p>
    </form>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useToast } from "vue-toastification";
import { useI18n } from "@/i18n";
import { api } from "@/services/api";
import { KITCHEN_DISPLAY_URL } from "@/utils/loginRedirect";
import { RESERVED_SHOP_SLUGS, SHOP_SLUG_PATTERN } from "@/utils/loginShop";
import { getApiErrorStatus } from "@makanmasak/shared/utils/unknown";

const props = defineProps<{
  restaurantId: string;
  loginSlug: string | null;
}>();
const emit = defineEmits<{ saved: [slug: string] }>();

const { t } = useI18n();
const toast = useToast();

const current = ref(props.loginSlug);
const draft = ref(props.loginSlug ?? "");
const saving = ref(false);
const fieldError = ref("");

watch(
  () => props.loginSlug,
  (slug) => {
    current.value = slug;
    draft.value = slug ?? "";
  },
);

const isDirty = computed(() => draft.value !== (current.value ?? ""));
defineExpose({ isDirty });

const links = computed(() => [
  {
    id: "admin",
    label: t("settings.staffLogin.adminLink"),
    url: `${window.location.origin}/s/${current.value}`,
  },
  {
    id: "kitchen",
    label: t("settings.staffLogin.kitchenLink"),
    url: `${KITCHEN_DISPLAY_URL}/s/${current.value}`,
  },
]);

const copy = async (url: string) => {
  try {
    await navigator.clipboard.writeText(url);
    toast.success(t("settings.staffLogin.copied"));
  } catch {
    toast.error(t("settings.staffLogin.copyFailed"));
  }
};

const validate = (slug: string): string => {
  if (!SHOP_SLUG_PATTERN.test(slug)) return t("settings.staffLogin.invalid");
  if (RESERVED_SHOP_SLUGS.includes(slug)) {
    return t("settings.staffLogin.reserved");
  }
  return "";
};

const save = async () => {
  if (saving.value) return;
  fieldError.value = validate(draft.value);
  if (fieldError.value) return;

  saving.value = true;
  try {
    await api.put(`/restaurants/${props.restaurantId}/login-slug`, {
      loginSlug: draft.value,
    });
    current.value = draft.value;
    toast.success(t("settings.staffLogin.saved"));
    emit("saved", draft.value);
  } catch (error: unknown) {
    const code = (
      error as { response?: { data?: { error?: { code?: string } } } }
    ).response?.data?.error?.code;
    if (getApiErrorStatus(error) === 409 || code === "SLUG_TAKEN") {
      fieldError.value = t("settings.staffLogin.taken");
    } else if (code === "SLUG_RESERVED") {
      fieldError.value = t("settings.staffLogin.reserved");
    } else if (code === "SLUG_INVALID") {
      fieldError.value = t("settings.staffLogin.invalid");
    } else {
      toast.error(t("settings.staffLogin.saveFailed"));
    }
  } finally {
    saving.value = false;
  }
};
</script>
