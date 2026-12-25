<template>
  <div class="ui-page">
    <header class="ui-page-heading">
      <h1>{{ t("feedback.title") }}</h1>
      <button
        v-if="!isAdmin"
        type="button"
        class="btn-primary"
        data-testid="open-feedback-form"
        @click="showForm = true"
      >
        <Plus class="h-4 w-4" aria-hidden="true" />
        {{ t("feedback.submit") }}
      </button>
      <p>
        {{
          isAdmin ? t("feedback.adminSubtitle") : t("feedback.ownerSubtitle")
        }}
      </p>
    </header>

    <FeedbackForm
      v-if="showForm && !isAdmin"
      @cancel="showForm = false"
      @submitted="onSubmitted"
    />

    <!-- Scoped stats: platform-wide for admins, own support tickets for owners -->
    <FeedbackStats v-if="stats" :stats="stats" />

    <section class="ui-panel">
      <div class="ui-toolbar p-4">
        <div class="relative min-w-60 flex-1">
          <Search
            class="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-ios-tertiary"
            aria-hidden="true"
          />
          <input
            v-model="filters.search"
            type="search"
            class="w-full pl-10"
            :placeholder="t('feedback.searchPlaceholder')"
            :aria-label="t('feedback.searchPlaceholder')"
            @input="debouncedFetch"
          />
        </div>
        <select
          v-for="filter in FILTERS"
          :key="filter.key"
          v-model="filters[filter.key]"
          class="min-w-0 flex-1 sm:flex-none"
          :aria-label="t(filter.all)"
          @change="applyFilters"
        >
          <option value="">{{ t(filter.all) }}</option>
          <option v-for="value in filter.values" :key="value" :value="value">
            {{ t(`feedback.${filter.messages}.${value}`) }}
          </option>
        </select>
        <button
          v-if="hasFilters"
          type="button"
          data-testid="clear-feedback-filters"
          class="btn-ghost"
          @click="clearFilters"
        >
          {{ t("common.reset") }}
        </button>
      </div>

      <div v-if="loadFailed" role="alert" class="ui-empty-state">
        <AlertCircle aria-hidden="true" />
        <p>{{ t("feedback.loadError") }}</p>
        <button
          type="button"
          class="btn-secondary"
          data-testid="feedback-retry"
          @click="loadFeedback"
        >
          {{ t("common.retry") }}
        </button>
      </div>

      <div
        v-else-if="isLoading && !feedbackList.length"
        class="space-y-3 p-4 pt-0"
        role="status"
        :aria-label="t('common.loading')"
      >
        <div v-for="n in 4" :key="n" class="ui-skeleton h-14" />
      </div>

      <div v-else-if="!feedbackList.length" class="ui-empty-state">
        <MessageSquare aria-hidden="true" />
        <h2>{{ t("feedback.noFeedback") }}</h2>
        <button
          v-if="hasFilters"
          type="button"
          class="btn-secondary mt-2"
          @click="clearFilters"
        >
          {{ t("common.reset") }}
        </button>
        <button
          v-else-if="!isAdmin"
          type="button"
          class="btn-secondary mt-2"
          @click="showForm = true"
        >
          {{ t("feedback.submit") }}
        </button>
      </div>

      <ul
        v-else
        class="divide-y divide-ios-separator border-t border-ios-separator"
      >
        <li v-for="item in feedbackList" :key="item.id">
          <button
            type="button"
            class="block w-full p-4 text-start hover:bg-ios-bg"
            @click="openDetail(item)"
          >
            <span class="flex items-center justify-between gap-3">
              <span class="min-w-0 truncate text-sm font-semibold">
                {{ item.subject }}
              </span>
              <span class="flex shrink-0 gap-2">
                <span
                  v-if="item.priority === 'high' || item.priority === 'urgent'"
                  :class="priorityBadge(item.priority)"
                >
                  {{ t(`feedback.priorities.${item.priority}`) }}
                </span>
                <span :class="statusBadge(item.status)">
                  {{ t(`feedback.statuses.${item.status}`) }}
                </span>
              </span>
            </span>
            <span class="mt-1 line-clamp-1 text-sm text-ios-secondary">
              {{ item.description }}
            </span>
            <span class="mt-1 block text-xs text-ios-secondary">
              {{ t(`feedback.categories.${item.category}`) }} ·
              <template v-if="isAdmin && item.restaurant">
                {{ item.restaurant.name }} ·
              </template>
              {{ formatDateTime(item.createdAt) }}
            </span>
          </button>
        </li>
      </ul>

      <ListPagination
        v-if="pagination && !loadFailed"
        class="border-t border-ios-separator"
        :page="pagination.page"
        :pages="pagination.totalPages"
        :total="pagination.total"
        @change="changePage"
      />
    </section>

    <!-- !z-40: the delete confirmation (z-50) is earlier in the body and would
         otherwise open behind this dialog. -->
    <AppDialog
      class="!z-40"
      :open="selectedFeedback !== null"
      :title="selectedFeedback?.subject ?? ''"
      size="lg"
      persistent
      @close="selectedFeedback = null"
    >
      <FeedbackDetail
        v-if="selectedFeedback"
        :feedback="selectedFeedback"
        @status-changed="onStatusChanged"
        @reply-added="onReplyAdded"
        @reply-updated="onReplyUpdated"
        @reply-deleted="onReplyDeleted"
        @feedback-updated="onFeedbackUpdated"
        @feedback-deleted="onFeedbackDeleted"
      />
    </AppDialog>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, reactive } from "vue";
import { Plus, MessageSquare, Search, AlertCircle } from "lucide-vue-next";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import ListPagination from "@/components/common/ListPagination.vue";
import { useDateFormatter } from "@/composables/useDateFormatter";
import { priorityBadge, statusBadge } from "@/components/feedback/badges";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth";
import { UserRole } from "@/types";
import { useFeedback } from "@/composables/useFeedback";
import FeedbackForm from "@/components/feedback/FeedbackForm.vue";
import FeedbackDetail from "@/components/feedback/FeedbackDetail.vue";
import FeedbackStats from "@/components/feedback/FeedbackStats.vue";
import type {
  FeedbackItem,
  FeedbackFilters,
  FeedbackStats as FeedbackStatsType,
} from "@/composables/useFeedback";

const { t } = useI18n();
const { formatDateTime } = useDateFormatter();
const authStore = useAuthStore();
const { isLoading, fetchFeedback, fetchFeedbackById, fetchStats } =
  useFeedback();

const isAdmin = computed(() => authStore.user?.role === UserRole.ADMIN);
const showForm = ref(false);
const feedbackList = ref<FeedbackItem[]>([]);
const selectedFeedback = ref<FeedbackItem | null>(null);
const stats = ref<FeedbackStatsType | null>(null);
const pagination = ref<{
  page: number;
  limit: number;
  total: number;
  totalPages: number;
} | null>(null);

const filters = reactive({
  search: "",
  status: "",
  category: "",
  priority: "",
  page: 1,
});

const FILTERS = [
  {
    key: "status",
    all: "feedback.allStatuses",
    messages: "statuses",
    values: ["open", "in_progress", "resolved", "closed"],
  },
  {
    key: "category",
    all: "feedback.allCategories",
    messages: "categories",
    values: [
      "bug_report",
      "feature_request",
      "usability",
      "performance",
      "billing",
      "other",
    ],
  },
  {
    key: "priority",
    all: "feedback.allPriorities",
    messages: "priorities",
    values: ["low", "medium", "high", "urgent"],
  },
] as const;

const loadFailed = ref(false);
const hasFilters = computed(() =>
  Boolean(
    filters.search || filters.status || filters.category || filters.priority,
  ),
);

let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;
function debouncedFetch() {
  if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
  filters.page = 1;
  searchDebounceTimer = setTimeout(() => loadFeedback(), 400);
}

function clearFilters() {
  if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
  Object.assign(filters, {
    search: "",
    status: "",
    category: "",
    priority: "",
    page: 1,
  });
  loadFeedback();
}

function applyFilters() {
  filters.page = 1;
  loadFeedback();
}

async function loadFeedback() {
  const params: FeedbackFilters = { page: filters.page, limit: 20 };
  if (filters.search) params.search = filters.search;
  if (filters.status) params.status = filters.status;
  if (filters.category) params.category = filters.category;
  if (filters.priority) params.priority = filters.priority;

  loadFailed.value = false;
  try {
    const result = await fetchFeedback(params);
    feedbackList.value = result.feedback;
    pagination.value = result.pagination;
  } catch {
    loadFailed.value = true; // useFeedback has already said why
  }
}

async function loadStats() {
  stats.value = await fetchStats();
}

function changePage(page: number) {
  filters.page = page;
  loadFeedback();
}

async function openDetail(item: FeedbackItem) {
  selectedFeedback.value = await fetchFeedbackById(item.id);
}

async function onSubmitted() {
  showForm.value = false;
  await Promise.all([loadFeedback(), loadStats()]);
}

function onStatusChanged(status: string) {
  if (selectedFeedback.value) {
    selectedFeedback.value = { ...selectedFeedback.value, status };
    const idx = feedbackList.value.findIndex(
      (f) => f.id === selectedFeedback.value!.id,
    );
    if (idx !== -1)
      feedbackList.value[idx] = { ...feedbackList.value[idx], status };
    loadStats();
  }
}

async function onReplyAdded() {
  if (selectedFeedback.value) {
    selectedFeedback.value = await fetchFeedbackById(selectedFeedback.value.id);
  }
}

function onReplyUpdated(responseId: number, message: string) {
  if (!selectedFeedback.value?.responses) return;
  const responses = selectedFeedback.value.responses.map((r) =>
    r.id === responseId ? { ...r, message } : r,
  );
  selectedFeedback.value = { ...selectedFeedback.value, responses };
}

function onReplyDeleted(responseId: number) {
  if (!selectedFeedback.value?.responses) return;
  const responses = selectedFeedback.value.responses.filter(
    (r) => r.id !== responseId,
  );
  selectedFeedback.value = { ...selectedFeedback.value, responses };
}

function onFeedbackUpdated(updated: FeedbackItem) {
  selectedFeedback.value = { ...selectedFeedback.value!, ...updated };
  const idx = feedbackList.value.findIndex((f) => f.id === updated.id);
  if (idx !== -1) {
    feedbackList.value[idx] = { ...feedbackList.value[idx], ...updated };
  }
}

function onFeedbackDeleted() {
  if (!selectedFeedback.value) return;
  feedbackList.value = feedbackList.value.filter(
    (f) => f.id !== selectedFeedback.value!.id,
  );
  selectedFeedback.value = null;
}

onMounted(() => {
  loadFeedback();
  loadStats();
});
</script>
