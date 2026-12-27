<template>
  <button
    v-for="a in actions"
    :key="a.key"
    type="button"
    class="btn-ghost btn-sm"
    :class="a.danger && 'text-ios-red'"
    :aria-label="a.label"
    :disabled="a.disabled"
    @click="emit(a.key)"
  >
    {{ a.label }}
  </button>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "@/i18n";
import type { Employee } from "@/types/employee";

type ActionKey = "edit" | "reset" | "toggle" | "archive" | "restore";
interface Action {
  key: ActionKey;
  label: string;
  danger?: boolean;
  disabled?: boolean;
}

const props = defineProps<{
  user: Employee;
  archived: boolean;
  busy?: boolean;
  isAdministrator: boolean;
}>();
const emit = defineEmits<{
  (e: ActionKey): void;
}>();
const { t } = useI18n();

const actions = computed<Action[]>(() => {
  const busy = !!props.busy;
  const list: Action[] = [{ key: "edit", label: t("users.actions.edit") }];
  if (props.user.role !== 0 || props.isAdministrator)
    list.push({ key: "reset", label: t("users.actions.resetPassword") });
  if (props.archived) {
    list.push({
      key: "restore",
      label: t("users.actions.restore"),
      disabled: busy,
    });
  } else {
    const active = props.user.status === "active";
    list.push(
      {
        key: "toggle",
        label: active ? t("users.actions.disable") : t("users.actions.enable"),
        danger: active,
        disabled: busy,
      },
      {
        key: "archive",
        label: t("users.actions.archive"),
        danger: true,
        disabled: busy,
      },
    );
  }
  return list;
});
</script>
