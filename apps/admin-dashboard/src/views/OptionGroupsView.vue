<template>
  <div class="ui-page min-h-screen bg-ios-bg p-4 md:p-6">
    <div class="mx-auto max-w-4xl">
      <div
        class="ui-toolbar mb-5 flex flex-wrap items-center justify-between gap-3"
      >
        <div>
          <h1 class="ui-page-heading">
            {{ t("optionGroups.title") }}
          </h1>
          <p class="mt-1 text-sm text-ios-secondary">
            {{ t("optionGroups.description") }}
          </p>
        </div>
        <button
          type="button"
          data-testid="add-group"
          class="btn-primary"
          @click="openCreateGroup"
        >
          {{ t("optionGroups.addGroup") }}
        </button>
      </div>

      <div
        v-if="isLoading"
        class="ui-panel p-8 text-center text-sm text-ios-secondary"
      >
        {{ t("common.loading") }}
      </div>

      <div
        v-else-if="groups.length === 0"
        data-testid="option-groups-empty"
        class="ui-panel p-10 text-center"
      >
        <p class="text-sm font-semibold text-ios-text">
          {{ t("optionGroups.emptyTitle") }}
        </p>
        <p class="mt-2 text-sm text-ios-secondary">
          {{ t("optionGroups.emptyHint") }}
        </p>
      </div>

      <div v-else class="space-y-4">
        <section
          v-for="group in groups"
          :key="group.id"
          :data-testid="`option-group-${group.id}`"
          class="ui-panel p-5"
        >
          <div
            class="ui-toolbar flex flex-wrap items-start justify-between gap-3"
          >
            <div>
              <div class="flex items-center gap-2">
                <h2 class="text-base font-bold text-ios-text">
                  {{ group.name }}
                </h2>
                <span
                  class="rounded-full bg-ios-bg px-2.5 py-1 text-xs font-semibold text-ios-text"
                >
                  {{ t(`optionGroups.kind.${group.kind}`) }}
                </span>
              </div>
              <p class="mt-1 text-xs text-ios-secondary">
                {{ t(`menu.form.${group.type}Choice`) }}
                <span v-if="group.required">
                  · {{ t("menu.form.requiredOption") }}</span
                >
                <span v-if="group.maxSelections != null">
                  · {{ t("menu.form.optionMaxSelections") }}
                  {{ group.maxSelections }}</span
                >
                · <code class="text-xs">{{ group.publicId }}</code>
                ·
                <span :data-testid="`usage-${group.id}`">{{
                  t("optionGroups.usedByItems", {
                    count: group.usageCount,
                  })
                }}</span>
              </p>
            </div>
            <div class="flex items-center gap-2">
              <button
                type="button"
                :data-testid="`edit-group-${group.id}`"
                class="btn-secondary btn-sm"
                @click="openEditGroup(group)"
              >
                {{ t("common.edit") }}
              </button>
              <button
                type="button"
                :data-testid="`delete-group-${group.id}`"
                :title="
                  t('optionGroups.deleteAffects', {
                    count: group.usageCount,
                  })
                "
                class="btn-secondary btn-sm"
                @click="confirmDeleteGroup(group)"
              >
                {{ t("common.delete") }}
              </button>
            </div>
          </div>

          <div class="mt-4 space-y-2">
            <div
              v-for="choice in group.choices"
              :key="choice.id"
              :data-testid="`choice-${choice.id}`"
              class="grid grid-cols-1 gap-2 rounded-2xl bg-ios-bg p-3 sm:grid-cols-[1fr_auto_auto_auto] sm:items-center"
            >
              <div>
                <span
                  class="text-sm font-medium"
                  :class="
                    choice.isAvailable ? 'text-ios-text' : 'text-ios-secondary'
                  "
                  >{{ choice.name }}</span
                >
                <span
                  v-if="choice.isDefault"
                  class="ml-2 text-xs text-ios-secondary"
                  >{{ t("menu.form.defaultOption") }}</span
                >
                <span
                  v-if="!choice.isAvailable"
                  :data-testid="`choice-soldout-${choice.id}`"
                  class="ml-2 rounded-full bg-ios-red-soft px-2 py-0.5 text-xs font-semibold text-ios-error"
                  >{{ t("optionGroups.soldOut") }}</span
                >
              </div>
              <span class="text-sm text-ios-text">{{
                formatPrice(choice.priceAdjustment)
              }}</span>
              <button
                type="button"
                :data-testid="`toggle-choice-${choice.id}`"
                class="rounded-full px-3 py-1.5 text-xs font-semibold"
                :class="
                  choice.isAvailable
                    ? 'bg-ios-orange-soft text-ios-warning'
                    : 'bg-ios-green-soft text-ios-success'
                "
                @click="setChoiceAvailability(choice.id, !choice.isAvailable)"
              >
                {{
                  choice.isAvailable
                    ? t("optionGroups.markSoldOut")
                    : t("optionGroups.markInStock")
                }}
              </button>
              <button
                type="button"
                :data-testid="`edit-choice-${choice.id}`"
                class="btn-secondary btn-sm"
                @click="openEditChoice(group, choice)"
              >
                {{ t("common.edit") }}
              </button>
              <button
                type="button"
                :data-testid="`delete-choice-${choice.id}`"
                class="btn-secondary btn-sm"
                @click="confirmDeleteChoice(choice.id)"
              >
                {{ t("common.delete") }}
              </button>
            </div>

            <button
              type="button"
              :data-testid="`add-choice-${group.id}`"
              class="btn-secondary btn-sm"
              @click="openCreateChoice(group)"
            >
              {{ t("menu.form.addChoice") }}
            </button>
          </div>
        </section>
      </div>
    </div>

    <!-- Group create / edit -->
    <div
      v-if="showGroupModal"
      v-dialog-focus
      role="dialog"
      aria-modal="true"
      aria-labelledby="group-dialog-title"
      tabindex="-1"
      data-testid="group-modal"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
      @keydown.esc.stop="closeEditor('group')"
    >
      <form
        class="ui-panel w-full max-w-md rounded-3xl bg-white p-6 shadow-xl"
        :aria-busy="isSaving"
        @submit.prevent="saveGroup"
      >
        <h3
          id="group-dialog-title"
          class="mb-4 text-base font-bold text-ios-text"
        >
          {{
            editingGroup
              ? t("optionGroups.editGroup")
              : t("optionGroups.addGroup")
          }}
        </h3>
        <div class="space-y-3">
          <label class="block text-sm font-semibold text-ios-text">
            {{ t("menu.form.optionGroupName") }}
            <input
              v-model="groupForm.name"
              data-testid="group-name-input"
              type="text"
              required
              class="mt-1.5 w-full"
            />
          </label>

          <!-- publicId and kind are fixed once the group exists: the cart
               refers to publicId, and kind decides the container. -->
          <label
            v-if="!editingGroup"
            class="block text-sm font-semibold text-ios-text"
          >
            {{ t("optionGroups.publicId") }}
            <input
              v-model="groupForm.publicId"
              data-testid="group-public-id-input"
              type="text"
              required
              pattern="[A-Za-z0-9_\-]{1,50}"
              class="mt-1.5 w-full font-mono"
            />
            <span class="mt-1 block text-xs font-normal text-ios-secondary">{{
              t("optionGroups.publicIdHint")
            }}</span>
          </label>

          <label
            v-if="!editingGroup"
            class="block text-sm font-semibold text-ios-text"
          >
            {{ t("optionGroups.kindLabel") }}
            <select
              v-model="groupForm.kind"
              data-testid="group-kind-select"
              class="mt-1.5 w-full"
            >
              <option value="choice">
                {{ t("optionGroups.kind.choice") }}
              </option>
              <option value="size">{{ t("optionGroups.kind.size") }}</option>
              <option value="addon">{{ t("optionGroups.kind.addon") }}</option>
            </select>
          </label>

          <label class="block text-sm font-semibold text-ios-text">
            {{ t("optionGroups.typeLabel") }}
            <select
              v-model="groupForm.type"
              data-testid="group-type-select"
              class="mt-1.5 w-full"
            >
              <option value="single">{{ t("menu.form.singleChoice") }}</option>
              <option value="multiple">
                {{ t("menu.form.multipleChoice") }}
              </option>
            </select>
          </label>

          <label class="flex items-center gap-2 text-sm text-ios-text">
            <input
              v-model="groupForm.required"
              data-testid="group-required-input"
              type="checkbox"
            />
            {{ t("menu.form.requiredOption") }}
          </label>

          <label
            v-if="groupForm.type === 'multiple'"
            class="block text-sm font-semibold text-ios-text"
          >
            {{ t("menu.form.optionMaxSelections") }}
            <input
              v-model="groupForm.maxSelections"
              data-testid="group-max-selections-input"
              type="number"
              min="1"
              step="1"
              class="mt-1.5 w-full"
            />
            <span class="mt-1 block text-xs font-normal text-ios-secondary">{{
              t("optionGroups.blankMeansNoCap")
            }}</span>
          </label>
        </div>

        <div class="ui-toolbar mt-6 flex justify-end gap-2">
          <button
            type="button"
            class="btn-secondary"
            :disabled="isSaving"
            @click="closeEditor('group')"
          >
            {{ t("common.cancel") }}
          </button>
          <button
            type="submit"
            data-testid="save-group"
            :disabled="isSaving"
            class="btn-primary"
          >
            {{ t("common.save") }}
          </button>
        </div>
      </form>
    </div>

    <!-- Choice create / edit -->
    <div
      v-if="showChoiceModal"
      v-dialog-focus
      role="dialog"
      aria-modal="true"
      aria-labelledby="choice-dialog-title"
      tabindex="-1"
      data-testid="choice-modal"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
      @keydown.esc.stop="closeEditor('choice')"
    >
      <form
        class="ui-panel w-full max-w-md rounded-3xl bg-white p-6 shadow-xl"
        :aria-busy="isSaving"
        @submit.prevent="saveChoice"
      >
        <h3
          id="choice-dialog-title"
          class="mb-4 text-base font-bold text-ios-text"
        >
          {{ editingChoice ? t("common.edit") : t("menu.form.addChoice") }}
        </h3>
        <div class="space-y-3">
          <label class="block text-sm font-semibold text-ios-text">
            {{ t("menu.form.optionChoiceName") }}
            <input
              v-model="choiceForm.name"
              data-testid="choice-name-input"
              type="text"
              required
              class="mt-1.5 w-full"
            />
          </label>
          <label
            v-if="!editingChoice"
            class="block text-sm font-semibold text-ios-text"
          >
            {{ t("optionGroups.publicId") }}
            <input
              v-model="choiceForm.publicId"
              data-testid="choice-public-id-input"
              type="text"
              required
              pattern="[A-Za-z0-9_\-]{1,50}"
              class="mt-1.5 w-full font-mono"
            />
          </label>
          <label class="block text-sm font-semibold text-ios-text">
            {{ t("optionGroups.priceAdjustment") }}
            <input
              v-model="choiceForm.priceAdjustment"
              data-testid="choice-price-input"
              type="number"
              :step="inputStep"
              class="mt-1.5 w-full"
            />
          </label>
          <label
            v-if="choiceGroupKind === 'addon'"
            class="block text-sm font-semibold text-ios-text"
          >
            {{ t("menu.form.optionMaxQuantity") }}
            <input
              v-model="choiceForm.maxQuantity"
              data-testid="choice-max-quantity-input"
              type="number"
              min="1"
              step="1"
              class="mt-1.5 w-full"
            />
          </label>
          <label class="flex items-center gap-2 text-sm text-ios-text">
            <input
              v-model="choiceForm.isDefault"
              data-testid="choice-default-input"
              type="checkbox"
            />
            {{ t("menu.form.defaultOption") }}
          </label>
        </div>
        <div class="ui-toolbar mt-6 flex justify-end gap-2">
          <button
            type="button"
            class="btn-secondary"
            :disabled="isSaving"
            @click="closeEditor('choice')"
          >
            {{ t("common.cancel") }}
          </button>
          <button
            type="submit"
            data-testid="save-choice"
            :disabled="isSaving"
            class="btn-primary"
          >
            {{ t("common.save") }}
          </button>
        </div>
      </form>
    </div>
  </div>
</template>

<script setup lang="ts">
import { vDialogFocus } from "@/utils/dialog-focus";
import { onMounted, ref } from "vue";
import { useI18n } from "@/i18n";
import { useCurrency } from "@/composables/useCurrency";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import {
  useOptionGroups,
  type OptionGroupData,
} from "@/composables/useOptionGroups";

const { t } = useI18n();
const { formatPrice, inputStep } = useCurrency();
const {
  groups,
  isLoading,
  fetchGroups,
  createGroup,
  updateGroup,
  deleteGroup,
  createChoice,
  updateChoice,
  deleteChoice,
  setChoiceAvailability,
} = useOptionGroups();
const { confirm: confirmModal } = useConfirmModal();

type NumericFormValue = number | "" | null;

const showGroupModal = ref(false);
const editingGroup = ref<OptionGroupData | null>(null);
const groupForm = ref({
  name: "",
  publicId: "",
  kind: "choice" as OptionGroupData["kind"],
  type: "single" as OptionGroupData["type"],
  required: false,
  maxSelections: "" as NumericFormValue,
});

const showChoiceModal = ref(false);
const choiceGroupId = ref<string>("");
const choiceGroupKind = ref<OptionGroupData["kind"]>("choice");
const editingChoice = ref<string | null>(null);
const choiceForm = ref({
  name: "",
  publicId: "",
  priceAdjustment: 0 as NumericFormValue,
  maxQuantity: "" as NumericFormValue,
  isDefault: false,
});

const isSaving = ref(false);
const initialForms = { group: "", choice: "" };

let isConfirmingClose = false;
const closeEditor = async (kind: "group" | "choice") => {
  if (isSaving.value || isConfirmingClose) return;
  isConfirmingClose = true;
  try {
    const form = kind === "group" ? groupForm.value : choiceForm.value;
    if (
      JSON.stringify(form) !== initialForms[kind] &&
      !(await confirmModal({
        type: "warning",
        title: t("common.cancel"),
        message: t("confirmations.unsavedChanges"),
        confirmLabel: t("common.confirm"),
      }))
    )
      return;
    if (!isSaving.value)
      (kind === "group" ? showGroupModal : showChoiceModal).value = false;
  } finally {
    isConfirmingClose = false;
  }
};

/** Blank is "no cap" and must reach the API as null, not as 0 or omitted. */
const nullableCount = (value: NumericFormValue): number | null => {
  if (value === "" || value === null) return null;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
};

const numberOrZero = (value: NumericFormValue): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const openCreateGroup = () => {
  editingGroup.value = null;
  groupForm.value = {
    name: "",
    publicId: "",
    kind: "choice",
    type: "single",
    required: false,
    maxSelections: "",
  };
  initialForms.group = JSON.stringify(groupForm.value);
  showGroupModal.value = true;
};

const openEditGroup = (group: OptionGroupData) => {
  editingGroup.value = group;
  groupForm.value = {
    name: group.name,
    publicId: group.publicId,
    kind: group.kind,
    type: group.type,
    required: group.required,
    maxSelections: group.maxSelections ?? "",
  };
  initialForms.group = JSON.stringify(groupForm.value);
  showGroupModal.value = true;
};

const saveGroup = async () => {
  if (isSaving.value) return;
  isSaving.value = true;
  try {
    const form = groupForm.value;
    // A single-choice group cannot hold a cap; sending a leftover value would
    // put a self-contradicting field into the menu.
    const maxSelections =
      form.type === "multiple" ? nullableCount(form.maxSelections) : null;

    const ok = editingGroup.value
      ? await updateGroup(editingGroup.value.id, {
          name: form.name,
          type: form.type,
          required: form.required,
          maxSelections,
        })
      : await createGroup({
          publicId: form.publicId,
          kind: form.kind,
          name: form.name,
          type: form.type,
          required: form.required,
          maxSelections,
        });

    if (ok) showGroupModal.value = false;
  } finally {
    isSaving.value = false;
  }
};

const confirmDeleteGroup = async (group: OptionGroupData) => {
  if (
    await confirmModal({
      type: "danger",
      title: t("common.delete"),
      message: t("optionGroups.deleteAffects", { count: group.usageCount }),
      confirmLabel: t("common.delete"),
    })
  ) {
    await deleteGroup(group.id);
  }
};

const openCreateChoice = (group: OptionGroupData) => {
  editingChoice.value = null;
  choiceGroupId.value = group.id;
  choiceGroupKind.value = group.kind;
  choiceForm.value = {
    name: "",
    publicId: "",
    priceAdjustment: 0,
    maxQuantity: "",
    isDefault: false,
  };
  initialForms.choice = JSON.stringify(choiceForm.value);
  showChoiceModal.value = true;
};

const openEditChoice = (
  group: OptionGroupData,
  choice: OptionGroupData["choices"][number],
) => {
  editingChoice.value = choice.id;
  choiceGroupId.value = group.id;
  choiceGroupKind.value = group.kind;
  choiceForm.value = {
    name: choice.name,
    publicId: choice.publicId,
    priceAdjustment: choice.priceAdjustment,
    maxQuantity: choice.maxQuantity,
    isDefault: choice.isDefault,
  };
  initialForms.choice = JSON.stringify(choiceForm.value);
  showChoiceModal.value = true;
};

const saveChoice = async () => {
  if (isSaving.value) return;
  isSaving.value = true;
  try {
    const form = choiceForm.value;
    const input = {
      name: form.name,
      priceAdjustment: numberOrZero(form.priceAdjustment),
      isDefault: form.isDefault,
      maxQuantity:
        choiceGroupKind.value === "addon"
          ? nullableCount(form.maxQuantity)
          : null,
    };
    // Availability belongs to the 標記售完 toggle on the row, not to this form.
    // Sending `isAvailable: true` on the update path silently put a sold-out
    // choice back on sale whenever the owner edited its name or price.
    const ok = editingChoice.value
      ? await updateChoice(editingChoice.value, input)
      : await createChoice(choiceGroupId.value, {
          publicId: form.publicId,
          isAvailable: true,
          ...input,
        });
    if (ok) showChoiceModal.value = false;
  } finally {
    isSaving.value = false;
  }
};

const confirmDeleteChoice = async (choiceId: string) => {
  if (
    await confirmModal({
      type: "danger",
      title: t("common.delete"),
      message: t("optionGroups.deleteChoiceConfirm"),
      confirmLabel: t("common.delete"),
    })
  ) {
    await deleteChoice(choiceId);
  }
};

onMounted(fetchGroups);

defineExpose({ groupForm, choiceForm, showGroupModal, showChoiceModal });
</script>
