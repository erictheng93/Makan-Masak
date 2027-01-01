<template>
  <AppDialog
    :open="isOpen"
    :title="employee ? t('users.modal.editTitle') : t('users.modal.addTitle')"
    form
    persistent
    @close="requestClose"
    @submit="handleSave"
  >
    <div class="space-y-4">
      <div>
        <label class="label" for="employee-username">{{
          t("users.modal.usernameLabel")
        }}</label>
        <input
          id="employee-username"
          v-model="form.username"
          type="text"
          class="w-full"
          :aria-invalid="!!errors.username"
          :aria-describedby="
            errors.username ? 'employee-username-error' : undefined
          "
          required
          :disabled="!!employee"
        />
        <p
          v-if="errors.username"
          id="employee-username-error"
          data-testid="error-username"
          role="alert"
          class="ui-field-error"
        >
          {{ errors.username }}
        </p>
      </div>
      <div v-if="!employee">
        <label class="label" for="employee-password">
          {{ t("users.modal.passwordLabel") }}
        </label>
        <div class="relative">
          <input
            id="employee-password"
            v-model="form.password"
            :type="showPassword ? 'text' : 'password'"
            required
            autocomplete="new-password"
            class="w-full pr-12"
            :aria-invalid="passwordInvalid || !!errors.password"
            aria-describedby="employee-password-hint"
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
        <p
          id="employee-password-hint"
          data-testid="password-hint"
          class="mt-1 text-xs"
          :class="passwordInvalid ? 'text-ios-red' : 'text-ios-secondary'"
        >
          {{ t("users.modal.passwordHint") }}
        </p>
        <p
          v-if="errors.password"
          data-testid="error-password"
          role="alert"
          class="ui-field-error"
        >
          {{ errors.password }}
        </p>
      </div>
      <div>
        <label class="label" for="employee-fullName">{{
          t("users.modal.fullNameLabel")
        }}</label>
        <input
          id="employee-fullName"
          v-model="form.fullName"
          type="text"
          class="w-full"
          required
          :aria-invalid="!!errors.fullName"
          :aria-describedby="
            errors.fullName ? 'employee-fullName-error' : undefined
          "
        />
        <p
          v-if="errors.fullName"
          id="employee-fullName-error"
          data-testid="error-fullName"
          role="alert"
          class="ui-field-error"
        >
          {{ errors.fullName }}
        </p>
      </div>
      <div>
        <label class="label" for="employee-email">{{
          t("users.modal.emailLabel")
        }}</label>
        <input
          id="employee-email"
          v-model="form.email"
          type="email"
          class="w-full"
          :aria-invalid="!!errors.email"
          :aria-describedby="errors.email ? 'employee-email-error' : undefined"
        />
        <p
          v-if="errors.email"
          id="employee-email-error"
          data-testid="error-email"
          role="alert"
          class="ui-field-error"
        >
          {{ errors.email }}
        </p>
      </div>
      <div>
        <label class="label" for="employee-role">
          {{ t("users.modal.roleLabel") }}
        </label>
        <select
          id="employee-role"
          v-model.number="form.role"
          required
          class="w-full"
        >
          <option :value="null" disabled>
            {{ t("users.modal.selectRole") }}
          </option>
          <option value="1">{{ t("users.search.ownerRole") }}</option>
          <option value="2">{{ t("users.search.chefRole") }}</option>
          <option value="3">{{ t("users.search.serviceRole") }}</option>
          <option value="4">{{ t("users.search.cashierRole") }}</option>
        </select>
      </div>

      <div v-if="employee">
        <label class="label" for="employee-status">
          {{ t("users.modal.statusLabel") }}
        </label>
        <select id="employee-status" v-model="form.status" class="w-full">
          <option value="active">{{ t("users.status.active") }}</option>
          <option value="inactive">{{ t("users.status.inactive") }}</option>
        </select>
      </div>

      <div v-if="canEditWage">
        <label for="employee-hourly-rate" class="label">
          {{ t("users.modal.hourlyRateLabel", { symbol: currencySymbol }) }}
        </label>
        <input
          id="employee-hourly-rate"
          v-model.number="hourlyRate"
          type="number"
          min="0"
          :step="inputStep"
          inputmode="decimal"
          :placeholder="inputPlaceholder"
          data-testid="employee-hourly-rate"
          aria-describedby="employee-hourly-rate-hint"
          class="w-full"
        />
        <p
          id="employee-hourly-rate-hint"
          class="mt-1 text-xs text-ios-secondary"
        >
          {{ t("users.modal.hourlyRateHint") }}
        </p>
      </div>
    </div>

    <template #footer>
      <button type="button" class="btn-secondary" @click="requestClose">
        {{ t("users.modal.cancel") }}
      </button>
      <button type="submit" :disabled="saving" class="btn-primary">
        {{
          saving
            ? t("common.saving")
            : employee
              ? t("users.modal.update")
              : t("users.modal.add")
        }}
      </button>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import { Eye, EyeOff } from "@lucide/vue";
import { useI18n } from "@/i18n";
import { useCurrency } from "@/composables/useCurrency";
import { useDiscardGuard } from "@/components/menu/discardGuard";
import type { Employee, EmployeeFormData } from "@/types/employee";

const props = defineProps<{
  isOpen: boolean;
  employee?: Employee | null;
  /** Owned by the parent: true while the save request is in flight. */
  saving?: boolean;
  /** Server (or parent) field messages keyed by field name. */
  fieldErrors?: Record<string, string>;
  /** Owner / platform admin only; the field is neither shown nor sent otherwise. */
  canEditWage?: boolean;
}>();

const emit = defineEmits<{
  close: [];
  save: [form: EmployeeFormData, isEdit: boolean];
}>();

const { t } = useI18n();
const { currencySymbol, inputStep, inputPlaceholder, centsToMajor } =
  useCurrency();

// Mirrors apps/api users/schemas/validation.ts strongPasswordSchema.
const PASSWORD_STRENGTH_REGEX =
  /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]/;
const isStrongPassword = (p: string) =>
  p.length >= 8 && p.length <= 100 && PASSWORD_STRENGTH_REGEX.test(p);

const passwordInvalid = ref(false);
const showPassword = ref(false);
const nameMissing = ref(false);
const errors = computed<Record<string, string>>(() => ({
  ...props.fieldErrors,
  ...(nameMissing.value && { fullName: t("users.modal.fullNameRequired") }),
}));

const form = ref<EmployeeFormData>({
  username: "",
  password: "",
  fullName: "",
  email: "",
  role: null,
  status: "active",
  hourlyRate: "",
});

// v-model.number gives "" for a blank box; keep it as the explicit "not set".
const hourlyRate = computed({
  get: () => form.value.hourlyRate ?? "",
  set: (value: number | "") => (form.value.hourlyRate = value),
});

watch(
  () => props.isOpen,
  (open) => {
    passwordInvalid.value = false;
    showPassword.value = false;
    nameMissing.value = false;
    if (open && props.employee) {
      form.value = {
        username: props.employee.username,
        password: "",
        fullName: props.employee.fullName || "",
        email: props.employee.email || "",
        role: props.employee.role,
        status: props.employee.status === "active" ? "active" : "inactive",
        hourlyRate:
          props.employee.hourlyRateCents == null
            ? ""
            : centsToMajor(props.employee.hourlyRateCents),
      };
    } else if (open) {
      form.value = {
        username: "",
        password: "",
        fullName: "",
        email: "",
        role: null,
        status: "active",
        hourlyRate: "",
      };
    }
    opened = JSON.stringify(form.value);
  },
);

// Escape and Cancel ask before dropping what was typed.
const confirmDiscard = useDiscardGuard();
let opened = JSON.stringify(form.value);
const requestClose = async () => {
  if (await confirmDiscard(JSON.stringify(form.value) !== opened)) {
    emit("close");
  }
};

watch(
  () => form.value.fullName,
  () => (nameMissing.value = false),
);

watch(
  () => form.value.password,
  () => (passwordInvalid.value = false),
);

const handleSave = () => {
  if (props.saving) return;
  if (!props.employee && !isStrongPassword(form.value.password)) {
    passwordInvalid.value = true;
    return;
  }
  if (!form.value.fullName.trim()) {
    nameMissing.value = true;
    return;
  }
  const payload = { ...form.value };
  if (!props.canEditWage) delete payload.hourlyRate;
  emit("save", payload, !!props.employee);
};
</script>
