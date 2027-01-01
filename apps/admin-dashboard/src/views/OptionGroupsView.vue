<template>
  <div class="ui-page max-w-4xl">
    <div class="ui-page-heading">
      <h1>{{ t("optionGroups.title") }}</h1>
      <button
        type="button"
        data-testid="add-group"
        class="btn-primary"
        @click="openCreateGroup"
      >
        <PlusIcon class="h-4 w-4" aria-hidden="true" />
        {{ t("optionGroups.addGroup") }}
      </button>
      <p>{{ t("optionGroups.description") }}</p>
    </div>

    <div
      v-if="isLoading && !groups.length"
      class="space-y-4"
      role="status"
      :aria-label="t('common.loading')"
    >
      <div v-for="n in 3" :key="n" class="ui-skeleton h-40" />
    </div>

    <LoadError
      v-else-if="loadFailed && !groups.length"
      class="ui-panel"
      :title="t('optionGroups.errors.fetchFailed')"
      @retry="fetchGroups"
    />

    <div
      v-else-if="groups.length === 0"
      data-testid="option-groups-empty"
      class="ui-panel ui-empty-state"
    >
      <QueueListIcon aria-hidden="true" />
      <h2>{{ t("optionGroups.emptyTitle") }}</h2>
      <p class="text-sm text-ios-secondary">
        {{ t("optionGroups.emptyHint") }}
      </p>
    </div>

    <template v-else>
      <section
        v-for="group in groups"
        :key="group.id"
        :data-testid="`option-group-${group.id}`"
        class="ui-panel"
      >
        <div class="flex flex-wrap items-start justify-between gap-2 p-4">
          <div class="min-w-0">
            <h2 class="text-base font-semibold">{{ group.name }}</h2>
            <p class="mt-0.5 text-xs text-ios-secondary">
              {{ t(`optionGroups.kind.${group.kind}`) }} ·
              {{ t(`menu.form.${group.type}Choice`) }}
              <span v-if="group.required">
                · {{ t("menu.form.requiredOption") }}</span
              >
              <span v-if="group.maxSelections != null">
                · {{ t("menu.form.optionMaxSelections") }}
                {{ group.maxSelections }}</span
              >
              ·
              <span :data-testid="`usage-${group.id}`">{{
                t("optionGroups.usedByItems", { count: group.usageCount })
              }}</span>
            </p>
          </div>
          <div class="flex gap-1">
            <button
              type="button"
              :data-testid="`edit-group-${group.id}`"
              class="btn-ghost btn-sm"
              @click="openEditGroup(group)"
            >
              <PencilIcon class="h-4 w-4" aria-hidden="true" />
              {{ t("common.edit") }}
            </button>
            <button
              type="button"
              :data-testid="`delete-group-${group.id}`"
              :title="
                t('optionGroups.deleteAffects', { count: group.usageCount })
              "
              class="btn-ghost btn-sm text-ios-red"
              @click="confirmDeleteGroup(group)"
            >
              <TrashIcon class="h-4 w-4" aria-hidden="true" />
              {{ t("common.delete") }}
            </button>
          </div>
        </div>

        <ul class="divide-y divide-ios-separator border-t border-ios-separator">
          <li
            v-for="choice in group.choices"
            :key="choice.id"
            :data-testid="`choice-${choice.id}`"
            class="flex flex-wrap items-center justify-end gap-2 py-1 pe-2 ps-4"
          >
            <div class="flex min-w-32 flex-1 flex-wrap items-center gap-x-2">
              <span
                class="break-words text-sm font-medium"
                :class="!choice.isAvailable && 'text-ios-secondary'"
                >{{ choice.name }}</span
              >
              <span
                v-if="choice.isDefault"
                class="text-xs text-ios-secondary"
                >{{ t("menu.form.defaultOption") }}</span
              >
              <span
                v-if="!choice.isAvailable"
                :data-testid="`choice-soldout-${choice.id}`"
                class="badge badge-danger"
                >{{ t("optionGroups.soldOut") }}</span
              >
            </div>
            <div class="ms-auto flex items-center gap-2">
              <span
                v-if="choice.priceAdjustment"
                class="whitespace-nowrap text-sm tabular-nums"
                >{{ choice.priceAdjustment > 0 ? "+" : ""
                }}{{ formatPrice(choice.priceAdjustment) }}</span
              >
              <input
                type="checkbox"
                role="switch"
                class="ui-switch mx-1 shrink-0"
                :checked="choice.isAvailable"
                :disabled="isChoicePending(choice.id)"
                :title="t('menu.available')"
                :aria-label="`${choice.name} ${t('menu.available')}`"
                :data-testid="`toggle-choice-${choice.id}`"
                @change="setChoiceAvailability(choice.id, !choice.isAvailable)"
              />
              <button
                type="button"
                :data-testid="`edit-choice-${choice.id}`"
                class="btn-ghost btn-icon"
                :title="t('common.edit')"
                :aria-label="`${t('common.edit')} ${choice.name}`"
                @click="openEditChoice(group, choice)"
              >
                <PencilIcon class="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                :data-testid="`delete-choice-${choice.id}`"
                class="btn-ghost btn-icon"
                :title="t('common.delete')"
                :aria-label="`${t('common.delete')} ${choice.name}`"
                @click="confirmDeleteChoice(choice.id)"
              >
                <TrashIcon class="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </li>
        </ul>
        <div class="border-t border-ios-separator p-2">
          <button
            type="button"
            :data-testid="`add-choice-${group.id}`"
            class="btn-ghost btn-sm"
            @click="openCreateChoice(group)"
          >
            <PlusIcon class="h-4 w-4" aria-hidden="true" />
            {{ t("menu.form.addChoice") }}
          </button>
        </div>
      </section>
    </template>

    <!-- Group create / edit -->
    <AppDialog
      :open="showGroupModal"
      :title="
        editingGroup ? t('optionGroups.editGroup') : t('optionGroups.addGroup')
      "
      size="sm"
      form
      persistent
      data-testid="group-modal"
      @close="closeEditor('group')"
      @submit="saveGroup"
    >
      <div class="space-y-4" :aria-busy="isSaving">
        <label class="label">
          {{ t("menu.form.optionGroupName") }}
          <input
            v-model="groupForm.name"
            data-testid="group-name-input"
            type="text"
            required
            autofocus
            class="mt-1.5 w-full"
          />
        </label>

        <!-- publicId and kind are fixed once the group exists: the cart
             refers to publicId, and kind decides the container. -->
        <label v-if="!editingGroup" class="label">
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

        <label v-if="!editingGroup" class="label">
          {{ t("optionGroups.kindLabel") }}
          <select
            v-model="groupForm.kind"
            data-testid="group-kind-select"
            class="mt-1.5 w-full"
          >
            <option value="choice">{{ t("optionGroups.kind.choice") }}</option>
            <option value="size">{{ t("optionGroups.kind.size") }}</option>
            <option value="addon">{{ t("optionGroups.kind.addon") }}</option>
          </select>
        </label>

        <label class="label">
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

        <label class="flex items-center justify-between gap-4 text-sm">
          {{ t("menu.form.requiredOption") }}
          <input
            v-model="groupForm.required"
            data-testid="group-required-input"
            type="checkbox"
            role="switch"
            class="ui-switch"
          />
        </label>

        <label v-if="groupForm.type === 'multiple'" class="label">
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

      <template #footer>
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
          {{ isSaving ? t("common.saving") : t("common.save") }}
        </button>
      </template>
    </AppDialog>

    <!-- Choice create / edit -->
    <AppDialog
      :open="showChoiceModal"
      :title="editingChoice ? t('common.edit') : t('menu.form.addChoice')"
      size="sm"
      form
      persistent
      data-testid="choice-modal"
      @close="closeEditor('choice')"
      @submit="saveChoice"
    >
      <div class="space-y-4" :aria-busy="isSaving">
        <label class="label">
          {{ t("menu.form.optionChoiceName") }}
          <input
            v-model="choiceForm.name"
            data-testid="choice-name-input"
            type="text"
            required
            autofocus
            class="mt-1.5 w-full"
          />
        </label>
        <label v-if="!editingChoice" class="label">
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
        <label class="label">
          {{ t("optionGroups.priceAdjustment") }} ({{ currencySymbol }})
          <input
            v-model="choiceForm.priceAdjustment"
            data-testid="choice-price-input"
            type="number"
            :step="inputStep"
            class="mt-1.5 w-full"
          />
        </label>
        <label v-if="choiceGroupKind === 'addon'" class="label">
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
        <label class="flex items-center justify-between gap-4 text-sm">
          {{ t("menu.form.defaultOption") }}
          <input
            v-model="choiceForm.isDefault"
            data-testid="choice-default-input"
            type="checkbox"
            role="switch"
            class="ui-switch"
          />
        </label>
      </div>

      <template #footer>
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
          {{ isSaving ? t("common.saving") : t("common.save") }}
        </button>
      </template>
    </AppDialog>
  </div>
</template>

<script setup lang="ts">
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import LoadError from "@makanmasak/shared/components/LoadError.vue";
import { useDiscardGuard } from "@/components/menu/discardGuard";
import {
  PencilIcon,
  PlusIcon,
  QueueListIcon,
  TrashIcon,
} from "@heroicons/vue/24/outline";
import { onMounted, ref } from "vue";
import { useI18n } from "@/i18n";
import { useCurrency } from "@/composables/useCurrency";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import {
  useOptionGroups,
  type OptionGroupData,
} from "@/composables/useOptionGroups";

const { t } = useI18n();
const { formatPrice, inputStep, currencySymbol } = useCurrency();
const {
  groups,
  isLoading,
  loadFailed,
  fetchGroups,
  createGroup,
  updateGroup,
  deleteGroup,
  createChoice,
  updateChoice,
  deleteChoice,
  setChoiceAvailability,
  isChoicePending,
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

const mayDiscard = useDiscardGuard();
const closeEditor = async (kind: "group" | "choice") => {
  if (isSaving.value) return;
  const form = kind === "group" ? groupForm.value : choiceForm.value;
  if (!(await mayDiscard(JSON.stringify(form) !== initialForms[kind]))) return;
  if (!isSaving.value)
    (kind === "group" ? showGroupModal : showChoiceModal).value = false;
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

// The cart's stable id. Nobody should have to invent one, but it stays editable.
const newPublicId = (prefix: string) =>
  `${prefix}-${crypto.randomUUID().slice(0, 8)}`;

const openCreateGroup = () => {
  editingGroup.value = null;
  groupForm.value = {
    name: "",
    publicId: newPublicId("group"),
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
    publicId: newPublicId("choice"),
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
