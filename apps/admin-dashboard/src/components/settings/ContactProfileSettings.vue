<template>
  <div class="ui-page">
    <section class="ui-panel">
      <header class="p-4 sm:px-6 sm:pt-6">
        <h2 class="text-base font-semibold">
          {{ t("settings.contact.title") }}
        </h2>
        <p class="mt-1 text-sm text-ios-secondary">
          {{ t("settings.contact.subtitle") }}
        </p>
      </header>

      <div
        v-if="loadState === 'loading'"
        class="space-y-4 px-4 pb-6 sm:px-6"
        aria-busy="true"
      >
        <div v-for="i in 4" :key="i" class="ui-skeleton h-11" />
      </div>
      <LoadError
        v-else-if="loadState === 'error'"
        :title="t('settings.contact.loadFailed')"
        @retry="load()"
      />
      <div v-else class="space-y-6 px-4 pb-6 sm:px-6">
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div v-for="channel in contactChannelFields" :key="channel.key">
            <label class="label" :for="`contact-${channel.key}`">
              {{ channel.label }}
            </label>
            <input
              :id="`contact-${channel.key}`"
              v-model="contactProfile.messagingChannels[channel.key]"
              type="url"
              class="w-full"
              :placeholder="channel.placeholder"
              :aria-invalid="!!fieldErrors[`messagingChannels.${channel.key}`]"
            />
            <p
              v-if="fieldErrors[`messagingChannels.${channel.key}`]"
              class="ui-field-error"
            >
              {{ fieldErrors[`messagingChannels.${channel.key}`] }}
            </p>
          </div>
        </div>

        <div>
          <div class="ui-toolbar justify-between">
            <h3 class="text-base font-semibold">
              {{ t("settings.contact.faqTitle") }}
            </h3>
            <button type="button" class="btn-secondary" @click="addFaq">
              {{ t("settings.contact.addFaq") }}
            </button>
          </div>

          <p
            v-if="contactProfile.faqs.length === 0"
            class="mt-2 text-sm text-ios-secondary"
          >
            {{ t("settings.contact.emptyFaq") }}
          </p>
          <ul v-else class="divide-y divide-ios-separator">
            <li
              v-for="(faq, index) in contactProfile.faqs"
              :key="faq.localId"
              class="space-y-4 py-4"
            >
              <div>
                <label class="label" :for="`faq-q-${faq.localId}`">
                  {{ t("settings.contact.question") }}
                </label>
                <input
                  :id="`faq-q-${faq.localId}`"
                  v-model="faq.question"
                  type="text"
                  maxlength="200"
                  class="w-full"
                  :aria-invalid="!!fieldErrors[`${faq.localId}.question`]"
                />
                <p
                  v-if="fieldErrors[`${faq.localId}.question`]"
                  class="ui-field-error"
                >
                  {{ fieldErrors[`${faq.localId}.question`] }}
                </p>
              </div>
              <div>
                <label class="label" :for="`faq-a-${faq.localId}`">
                  {{ t("settings.contact.answer") }}
                </label>
                <textarea
                  :id="`faq-a-${faq.localId}`"
                  v-model="faq.answer"
                  rows="3"
                  maxlength="1000"
                  class="w-full"
                  :aria-invalid="!!fieldErrors[`${faq.localId}.answer`]"
                />
                <p
                  v-if="fieldErrors[`${faq.localId}.answer`]"
                  class="ui-field-error"
                >
                  {{ fieldErrors[`${faq.localId}.answer`] }}
                </p>
              </div>
              <div class="grid grid-cols-[minmax(0,1fr)_6rem] gap-4">
                <div>
                  <label class="label" :for="`faq-k-${faq.localId}`">
                    {{ t("settings.contact.keywords") }}
                  </label>
                  <input
                    :id="`faq-k-${faq.localId}`"
                    v-model="faq.keywordsText"
                    type="text"
                    class="w-full"
                    :placeholder="t('settings.contact.keywordsPlaceholder')"
                  />
                </div>
                <div>
                  <label class="label" :for="`faq-o-${faq.localId}`">
                    {{ t("settings.contact.displayOrder") }}
                  </label>
                  <input
                    :id="`faq-o-${faq.localId}`"
                    v-model.number="faq.displayOrder"
                    type="number"
                    min="0"
                    max="1000"
                    class="w-full"
                    :aria-invalid="!!fieldErrors[`${faq.localId}.displayOrder`]"
                  />
                  <p
                    v-if="fieldErrors[`${faq.localId}.displayOrder`]"
                    class="ui-field-error"
                  >
                    {{ fieldErrors[`${faq.localId}.displayOrder`] }}
                  </p>
                </div>
              </div>
              <div class="flex items-center justify-between gap-4">
                <SettingSwitch
                  v-model="faq.isActive"
                  class="flex-1"
                  :label="t('settings.contact.active')"
                />
                <button
                  type="button"
                  class="btn-ghost btn-sm text-ios-red"
                  @click="contactProfile.faqs.splice(index, 1)"
                >
                  {{ t("settings.contact.removeFaq") }}
                </button>
              </div>
            </li>
          </ul>
        </div>
      </div>
    </section>

    <SettingsSaveBar
      v-if="loadState === 'ready'"
      :dirty="isDirty"
      :saving="isSaving"
      :label="t('settings.contact.save')"
      @save="save"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from "vue";
import { useToast } from "vue-toastification";
import SettingSwitch from "@/components/settings/SettingSwitch.vue";
import SettingsSaveBar from "@/components/settings/SettingsSaveBar.vue";
import { useI18n } from "@/i18n";
import { api } from "@/services/api";
import { parseApiError } from "@/composables/useAsyncAction";
import LoadError from "@makanmasak/shared/components/LoadError.vue";

const props = defineProps<{ restaurantId?: string | null }>();
/** The marketplace readiness checklist counts these. */
const emit = defineEmits<{
  change: [counts: { channels: number; activeFaqs: number }];
}>();

const { t } = useI18n();
const toast = useToast();

type ContactChannelKey = "line" | "whatsapp" | "instagram" | "telegram";

interface ContactFaqForm {
  localId: string;
  question: string;
  answer: string;
  keywordsText: string;
  displayOrder: number;
  isActive: boolean;
}

const contactChannelFields: Array<{
  key: ContactChannelKey;
  label: string;
  placeholder: string;
}> = [
  {
    key: "line",
    label: "LINE",
    placeholder: "https://line.me/ti/p/~your-shop",
  },
  {
    key: "whatsapp",
    label: "WhatsApp",
    placeholder: "https://wa.me/886912345678",
  },
  {
    key: "instagram",
    label: "Instagram",
    placeholder: "https://ig.me/m/your-shop",
  },
  {
    key: "telegram",
    label: "Telegram",
    placeholder: "https://t.me/your-shop",
  },
];

const contactProfile = reactive({
  messagingChannels: {
    line: "",
    whatsapp: "",
    instagram: "",
    telegram: "",
  } as Record<ContactChannelKey, string>,
  faqs: [] as ContactFaqForm[],
});

/** `messagingChannels.<key>`, or `<faq localId>.<field>`. */
const fieldErrors = ref<Record<string, string>>({});

const loadState = ref<"loading" | "ready" | "error">("loading");
const isSaving = ref(false);
const savedSnapshot = ref("");
const isDirty = computed(
  () =>
    loadState.value === "ready" &&
    JSON.stringify(contactProfile) !== savedSnapshot.value,
);
defineExpose({ isDirty });

watch(
  () => ({
    channels: Object.values(contactProfile.messagingChannels).filter((value) =>
      value.trim(),
    ).length,
    activeFaqs: contactProfile.faqs.filter((faq) => faq.isActive).length,
  }),
  (counts) => emit("change", counts),
  { immediate: true },
);

function addFaq() {
  contactProfile.faqs.push({
    localId: crypto.randomUUID(),
    question: "",
    answer: "",
    keywordsText: "",
    displayOrder: contactProfile.faqs.length + 1,
    isActive: true,
  });
}

/** `sent`: what was just saved. Anything typed since then is not reloaded over. */
const load = async (sent?: string) => {
  try {
    const restaurantId = props.restaurantId;
    if (!restaurantId) return;

    const response = await api.get<{
      messagingChannels?: Partial<Record<ContactChannelKey, string>>;
      faqs?: Array<{
        id: number;
        question: string;
        answer: string;
        keywords?: string[];
        displayOrder: number;
        isActive: boolean;
      }>;
    }>(`/restaurants/${restaurantId}/contact-profile`);
    const data = response.data?.data;
    if (sent !== undefined && JSON.stringify(contactProfile) !== sent) {
      savedSnapshot.value = sent;
      return;
    }

    contactChannelFields.forEach((field) => {
      contactProfile.messagingChannels[field.key] =
        data?.messagingChannels?.[field.key] ?? "";
    });
    contactProfile.faqs = (data?.faqs ?? []).map((faq) => ({
      localId: String(faq.id),
      question: faq.question,
      answer: faq.answer,
      keywordsText: (faq.keywords ?? []).join(", "),
      displayOrder: faq.displayOrder,
      isActive: faq.isActive,
    }));
    savedSnapshot.value = JSON.stringify(contactProfile);
    loadState.value = "ready";
  } catch (error) {
    // silent-catch-ok: the section shows the failure with a retry button
    console.error("Failed to load contact profile:", error);
    if (sent === undefined) loadState.value = "error";
    else savedSnapshot.value = sent;
  }
};

const save = async () => {
  // A row with nothing typed in it is dropped; a half-filled one is not.
  const faqs = contactProfile.faqs.filter((faq) =>
    [faq.question, faq.answer, faq.keywordsText].some((text) => text.trim()),
  );
  const errors: Record<string, string> = {};
  for (const faq of faqs) {
    for (const field of ["question", "answer"] as const) {
      if (!faq[field].trim()) {
        errors[`${faq.localId}.${field}`] = t("settings.validation.required");
      }
    }
    const order: unknown = faq.displayOrder;
    if (
      typeof order !== "number" ||
      !Number.isInteger(order) ||
      order < 0 ||
      order > 1000
    ) {
      errors[`${faq.localId}.displayOrder`] = t(
        "settings.validation.displayOrder",
      );
    }
  }
  fieldErrors.value = errors;
  if (Object.keys(errors).length) return;

  try {
    const restaurantId = props.restaurantId;
    if (!restaurantId) return;

    isSaving.value = true;
    const sent = JSON.stringify(contactProfile);
    await api.put(`/restaurants/${restaurantId}/contact-profile`, {
      messagingChannels: Object.fromEntries(
        contactChannelFields
          .map((field) => [
            field.key,
            contactProfile.messagingChannels[field.key].trim(),
          ])
          .filter(([, value]) => value),
      ),
      faqs: faqs.map((faq) => ({
        question: faq.question.trim(),
        answer: faq.answer.trim(),
        keywords: faq.keywordsText
          .split(",")
          .map((keyword) => keyword.trim())
          .filter(Boolean),
        displayOrder: faq.displayOrder,
        isActive: faq.isActive,
      })),
    });
    await load(sent);
    toast.success(t("settings.contact.saveSuccess"));
  } catch (error) {
    console.error("Failed to save contact profile:", error);
    toast.error(t("settings.contact.saveFailed"));
    // The API counts FAQs in the order sent; the rows are known by localId.
    fieldErrors.value = Object.fromEntries(
      Object.entries(parseApiError(error).fieldErrors).map(([field, text]) => [
        field.replace(/^faqs\.(\d+)\./, (whole, index) =>
          faqs[Number(index)] ? `${faqs[Number(index)].localId}.` : whole,
        ),
        text,
      ]),
    );
  } finally {
    isSaving.value = false;
  }
};

onMounted(() => load());
</script>
