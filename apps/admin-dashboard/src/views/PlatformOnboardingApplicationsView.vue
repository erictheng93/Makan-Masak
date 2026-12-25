<template>
  <div class="ui-page">
    <header class="ui-page-heading">
      <div>
        <h1>{{ t("platformOnboarding.title") }}</h1>
        <p>{{ t("platformOnboarding.subtitle") }}</p>
      </div>
      <div class="ui-toolbar">
        <button
          type="button"
          data-testid="refresh-onboarding-applications"
          class="btn-secondary"
          :disabled="isLoading"
          @click="loadApplications"
        >
          {{
            isLoading
              ? t("platformOnboarding.loading")
              : t("platformOnboarding.refresh")
          }}
        </button>
        <button
          type="button"
          data-testid="open-operator-onboarding"
          class="btn-primary"
          @click="isCreateDialogOpen = true"
        >
          {{ t("platformOnboarding.create.open") }}
        </button>
      </div>
    </header>

    <dl class="ui-stat-strip !grid-cols-3">
      <div class="ui-stat">
        <dt>{{ t("platformOnboarding.stats.total") }}</dt>
        <dd data-testid="total-count" class="ui-stat-value">{{ total }}</dd>
      </div>
      <div class="ui-stat">
        <dt>{{ t("platformOnboarding.stats.pending") }}</dt>
        <dd
          data-testid="approvable-count"
          class="ui-stat-value"
          :class="approvableCount > 0 && 'text-ios-orange'"
        >
          {{ approvableCount }}
        </dd>
      </div>
      <div class="ui-stat">
        <dt>{{ t("platformOnboarding.stats.rejected") }}</dt>
        <dd data-testid="rejected-count" class="ui-stat-value">
          {{ rejectedCount }}
        </dd>
      </div>
    </dl>

    <p
      v-if="error && !dialogOpen && !loadFailed"
      data-testid="onboarding-error"
      class="ui-field-error"
      role="alert"
    >
      {{ error }}
    </p>

    <section
      v-if="pendingMarket"
      data-testid="market-approval-pending"
      role="alert"
      class="ui-panel flex flex-wrap items-center justify-between gap-3 p-4 text-sm"
    >
      <div class="min-w-0">
        <p class="font-semibold text-ios-orange">
          {{
            t("platformOnboarding.market.provisionedPending", {
              business: pendingMarket.application.businessName,
            })
          }}
        </p>
        <p class="mt-1 text-ios-secondary">
          {{ marketFailureText }}
        </p>
      </div>
      <button
        type="button"
        data-testid="retry-market-approval"
        class="btn-secondary"
        :disabled="Boolean(actionId)"
        @click="approveApplication(pendingMarket.application, true)"
      >
        {{ t("platformOnboarding.market.retry") }}
      </button>
    </section>

    <section class="ui-panel">
      <div class="ui-toolbar p-4">
        <select
          v-model="statusFilter"
          data-testid="onboarding-status-filter"
          :aria-label="t('platformOnboarding.table.status')"
          @change="changeFilter"
        >
          <option value="">{{ t("platformOnboarding.filter.all") }}</option>
          <option v-for="status in STATUSES" :key="status" :value="status">
            {{ statusLabel(status) }}
          </option>
        </select>
      </div>

      <div
        v-if="loadFailed && !applications.length"
        class="ui-empty-state"
        role="alert"
        data-testid="onboarding-load-error"
      >
        <AlertTriangle aria-hidden="true" />
        <h2>{{ t("platformOnboarding.errors.load") }}</h2>
        <button
          type="button"
          class="btn-secondary mt-2"
          @click="loadApplications"
        >
          {{ t("common.retry") }}
        </button>
      </div>

      <div
        v-else-if="isLoading && !applications.length"
        class="space-y-3 p-4 pt-0"
        role="status"
        :aria-label="t('common.loading')"
      >
        <div v-for="n in 4" :key="n" class="ui-skeleton h-14" />
      </div>

      <div
        v-else-if="!applications.length"
        class="ui-empty-state"
        data-testid="onboarding-empty"
      >
        <Inbox aria-hidden="true" />
        <h2>{{ t("platformOnboarding.empty") }}</h2>
        <button
          v-if="statusFilter"
          type="button"
          class="btn-secondary mt-2"
          @click="
            statusFilter = '';
            changeFilter();
          "
        >
          {{ t("platformOnboarding.showAll") }}
        </button>
      </div>

      <ul
        v-else-if="isCompact"
        class="divide-y divide-ios-separator border-t border-ios-separator"
      >
        <li
          v-for="application in applications"
          :key="application.id"
          class="p-4"
        >
          <div class="flex items-center justify-between gap-3">
            <span class="min-w-0 truncate text-sm font-semibold">
              {{ application.businessName }}
            </span>
            <span :class="statusBadge(application.status)">
              {{ statusLabel(application.status) }}
            </span>
          </div>
          <p class="mt-1 text-sm [overflow-wrap:anywhere]">
            {{ application.contactName }} · {{ application.contactPhone }}
          </p>
          <p
            data-testid="application-location"
            class="text-xs text-ios-secondary"
          >
            {{ locationLabel(application) }}
          </p>
          <p class="text-xs text-ios-secondary">
            {{ formatDate(application.createdAt) }}
          </p>
          <p
            v-if="application.rejectionReason"
            data-testid="onboarding-rejection-reason"
            class="mt-1 text-xs text-ios-red"
          >
            {{
              t("platformOnboarding.rejectionReason", {
                reason: application.rejectionReason,
              })
            }}
          </p>
          <button
            type="button"
            class="mt-3 w-full"
            :class="
              isApprovableStatus(application.status)
                ? 'btn-primary'
                : 'btn-secondary'
            "
            :data-testid="`view-onboarding-${application.id}`"
            @click="openDetails(application)"
          >
            {{
              isApprovableStatus(application.status)
                ? t("platformOnboarding.actions.review")
                : t("platformOnboarding.actions.view")
            }}
          </button>
        </li>
      </ul>

      <div
        v-else
        class="ui-table-scroll"
        tabindex="0"
        :aria-label="t('platformOnboarding.title')"
      >
        <table>
          <thead>
            <tr>
              <th>{{ t("platformOnboarding.table.business") }}</th>
              <th>{{ t("platformOnboarding.table.contact") }}</th>
              <th>{{ t("platformOnboarding.market.location") }}</th>
              <th>{{ t("platformOnboarding.table.submittedAt") }}</th>
              <th>{{ t("platformOnboarding.table.status") }}</th>
              <th>
                <span class="sr-only">{{
                  t("platformOnboarding.table.actions")
                }}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="application in applications" :key="application.id">
              <td>
                <p class="font-medium">{{ application.businessName }}</p>
                <p class="text-xs text-ios-secondary">
                  {{ planLabel(application.planId) }}
                </p>
              </td>
              <td>
                <p>{{ application.contactName }}</p>
                <p class="text-xs text-ios-secondary">
                  {{ application.contactPhone }}
                </p>
              </td>
              <td data-testid="application-location">
                {{ locationLabel(application) }}
              </td>
              <td class="whitespace-nowrap text-ios-secondary">
                {{ formatDate(application.createdAt) }}
              </td>
              <td>
                <span :class="statusBadge(application.status)">
                  {{ statusLabel(application.status) }}
                </span>
                <p
                  v-if="application.rejectionReason"
                  data-testid="onboarding-rejection-reason"
                  class="mt-1 max-w-52 text-xs text-ios-red"
                >
                  {{
                    t("platformOnboarding.rejectionReason", {
                      reason: application.rejectionReason,
                    })
                  }}
                </p>
              </td>
              <td class="text-end">
                <button
                  type="button"
                  class="btn-sm whitespace-nowrap"
                  :class="
                    isApprovableStatus(application.status)
                      ? 'btn-primary'
                      : 'btn-secondary'
                  "
                  :data-testid="`view-onboarding-${application.id}`"
                  @click="openDetails(application)"
                >
                  {{
                    isApprovableStatus(application.status)
                      ? t("platformOnboarding.actions.review")
                      : t("platformOnboarding.actions.view")
                  }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <ListPagination
        class="border-t border-ios-separator"
        :page="page"
        :pages="pageCount"
        :total="total"
        test-id="onboarding"
        @change="changePage"
      />
    </section>

    <AppDialog
      :open="selected !== null"
      :title="selected?.businessName ?? ''"
      size="lg"
      data-testid="onboarding-details-dialog"
      @close="selected = null"
    >
      <div v-if="selected" class="space-y-5">
        <span :class="statusBadge(selected.status)">
          {{ statusLabel(selected.status) }}
        </span>
        <p v-if="selected.rejectionReason" class="text-sm text-ios-red">
          {{
            t("platformOnboarding.rejectionReason", {
              reason: selected.rejectionReason,
            })
          }}
        </p>
        <dl class="grid gap-3 text-sm sm:grid-cols-2">
          <div
            v-for="[label, value] in detailRows"
            :key="label"
            class="min-w-0"
          >
            <dt class="text-xs text-ios-secondary">{{ label }}</dt>
            <dd class="mt-0.5 [overflow-wrap:anywhere]">{{ value }}</dd>
          </div>
        </dl>

        <label
          v-if="selected.marketId && isApprovableStatus(selected.status)"
          class="flex min-h-11 items-center gap-2 text-sm"
        >
          <input
            :data-testid="`approve-market-membership-${selected.id}`"
            type="checkbox"
            :checked="marketChoices[selected.id] !== false"
            @change="
              marketChoices[selected.id] = (
                $event.target as HTMLInputElement
              ).checked
            "
          />
          {{ t("platformOnboarding.market.approveTogether") }}
        </label>

        <p
          v-if="error"
          data-testid="onboarding-error"
          class="ui-field-error"
          role="alert"
        >
          {{ error }}
        </p>

        <button
          v-if="!showAudit"
          type="button"
          class="btn-secondary"
          :data-testid="`audit-events-${selected.id}`"
          @click="showAuditEvents(selected)"
        >
          {{ t("platformOnboarding.actions.auditTrail") }}
        </button>
        <section v-else data-testid="onboarding-audit-dialog">
          <h3 class="text-base font-semibold">
            {{ t("platformOnboarding.audit.title") }}
          </h3>
          <div
            v-if="isLoadingAuditEvents"
            class="mt-2 space-y-2"
            role="status"
            :aria-label="t('common.loading')"
          >
            <div v-for="n in 3" :key="n" class="ui-skeleton h-10" />
          </div>
          <div v-else-if="auditEventsError" class="mt-2">
            <p role="alert" class="ui-field-error">
              {{ t("platformOnboarding.errors.audit") }}
            </p>
            <button
              type="button"
              class="btn-secondary mt-2"
              @click="showAuditEvents(selected)"
            >
              {{ t("common.retry") }}
            </button>
          </div>
          <p
            v-else-if="!auditEvents.length"
            class="mt-2 text-sm text-ios-secondary"
          >
            {{ t("platformOnboarding.audit.empty") }}
          </p>
          <ol v-else class="mt-1 divide-y divide-ios-separator">
            <li
              v-for="event in auditEvents"
              :key="event.id"
              data-testid="onboarding-audit-event"
              class="py-2.5 text-sm"
            >
              <p class="font-medium">{{ auditEventLabel(event.eventType) }}</p>
              <p class="text-xs text-ios-secondary [overflow-wrap:anywhere]">
                {{ formatDate(new Date(event.createdAtMs).toISOString()) }} ·
                {{
                  event.actorEmail ||
                  event.actorId ||
                  t("platformOnboarding.audit.system")
                }}
              </p>
              <p
                v-if="event.metadata?.source === 'operator'"
                data-testid="onboarding-audit-operator"
              >
                {{ t("platformOnboarding.audit.byOperator") }}
              </p>
              <p
                v-if="event.metadata?.reason"
                data-testid="onboarding-audit-reason"
              >
                {{
                  t("platformOnboarding.audit.reason", {
                    reason: event.metadata.reason,
                  })
                }}
              </p>
            </li>
          </ol>
        </section>
      </div>

      <template v-if="selected && selected.status !== 'provisioning'" #footer>
        <button
          type="button"
          :data-testid="`purge-onboarding-${selected.id}`"
          class="btn-ghost !basis-full whitespace-nowrap text-ios-red sm:me-auto sm:!basis-auto"
          :disabled="Boolean(actionId)"
          @click="openPurgeDialog(selected)"
        >
          {{ t("platformOnboarding.actions.purge") }}
        </button>
        <template v-if="isApprovableStatus(selected.status)">
          <button
            type="button"
            :data-testid="`reject-onboarding-${selected.id}`"
            class="btn-secondary text-ios-red"
            :disabled="Boolean(actionId)"
            @click="openRejectDialog(selected.id)"
          >
            {{ t("platformOnboarding.actions.reject") }}
          </button>
          <button
            type="button"
            :data-testid="`approve-onboarding-${selected.id}`"
            class="btn-primary"
            :disabled="Boolean(actionId)"
            @click="confirmApprove(selected)"
          >
            {{
              actionId === selected.id
                ? t("platformOnboarding.approve.busy")
                : t("platformOnboarding.actions.approve")
            }}
          </button>
        </template>
        <template v-else-if="selected.status === 'completed'">
          <button
            v-if="selected.marketId"
            type="button"
            :data-testid="`approve-completed-market-${selected.id}`"
            class="btn-secondary"
            :disabled="Boolean(actionId)"
            @click="approveApplication(selected, true)"
          >
            {{ t("platformOnboarding.market.retry") }}
          </button>
          <button
            type="button"
            :data-testid="`owner-handoff-${selected.id}`"
            class="btn-secondary"
            :disabled="Boolean(actionId)"
            @click="showOwnerHandoff(selected)"
          >
            {{ t("platformOnboarding.actions.handoff") }}
          </button>
        </template>
      </template>
    </AppDialog>

    <!-- Credentials are shown once: a stray tap must not close them. -->
    <AppDialog
      :open="ownerHandoff !== null"
      :title="
        ownerHandoff
          ? t('platformOnboarding.handoff.title', {
              business: ownerHandoff.businessName,
            })
          : ''
      "
      size="lg"
      persistent
      data-testid="approved-owner-account"
      @close="closeOwnerHandoff"
    >
      <div v-if="ownerHandoff" class="space-y-4 text-sm">
        <p data-testid="owner-handoff-note">{{ handoffNote }}</p>
        <p data-testid="handoff-location" class="text-ios-secondary">
          {{ t("platformOnboarding.market.location") }}:
          {{ locationLabel(ownerHandoff.application) }}
        </p>
        <p v-if="pendingMarket" class="text-ios-orange">
          {{ marketFailureText }}
        </p>
        <p
          v-if="ownerHandoff.delivery"
          data-testid="owner-handoff-delivery"
          :class="
            ownerHandoff.delivery.status === 'failed'
              ? 'text-ios-red'
              : 'text-ios-secondary'
          "
        >
          {{
            t("platformOnboarding.handoff.delivery", {
              channel: deliveryChannelLabel(ownerHandoff.delivery.channel),
              status: deliveryStatusLabel(ownerHandoff.delivery.status),
            })
          }}
          <span v-if="ownerHandoff.delivery.errorMessage" class="break-all">
            — {{ ownerHandoff.delivery.errorMessage }}
          </span>
        </p>

        <p
          v-if="!ownerHandoff.account"
          data-testid="owner-handoff-unavailable"
          class="text-ios-orange"
        >
          {{ t("platformOnboarding.handoff.unavailable") }}
        </p>
        <template v-else>
          <p
            v-if="isLinkExpired"
            data-testid="owner-link-expired"
            class="text-ios-orange"
          >
            {{ t("platformOnboarding.handoff.expired") }}
          </p>
          <dl class="divide-y divide-ios-separator">
            <div class="py-3">
              <dt class="text-xs text-ios-secondary">
                {{ t("platformOnboarding.handoff.username") }}
              </dt>
              <dd class="flex items-center justify-between gap-3">
                <span
                  data-testid="owner-handoff-username"
                  class="break-all font-mono"
                >
                  {{ ownerHandoff.account.username }}
                </span>
                <button
                  type="button"
                  data-testid="copy-owner-username"
                  class="btn-secondary btn-sm shrink-0"
                  @click="copyField('username', ownerHandoff.account.username)"
                >
                  {{
                    copiedField === "username"
                      ? t("platformOnboarding.handoff.copied")
                      : t("platformOnboarding.handoff.copy")
                  }}
                </button>
              </dd>
            </div>
            <div class="py-3">
              <dt class="text-xs text-ios-secondary">
                {{ t("platformOnboarding.handoff.setupLink") }}
              </dt>
              <dd class="flex items-center justify-between gap-3">
                <span
                  data-testid="owner-handoff-setup-link"
                  class="break-all font-mono"
                >
                  {{ ownerHandoff.account.setupPasswordLink }}
                </span>
                <button
                  type="button"
                  data-testid="copy-owner-setup-link"
                  class="btn-secondary btn-sm shrink-0"
                  :disabled="isLinkExpired"
                  @click="
                    copyField('link', ownerHandoff.account.setupPasswordLink)
                  "
                >
                  {{
                    copiedField === "link"
                      ? t("platformOnboarding.handoff.copied")
                      : t("platformOnboarding.handoff.copy")
                  }}
                </button>
              </dd>
            </div>
            <div class="py-3">
              <dt class="text-xs text-ios-secondary">
                {{ t("platformOnboarding.handoff.expiresAt") }}
              </dt>
              <dd data-testid="owner-handoff-expires-at">
                {{ formatDate(ownerHandoff.account.setupPasswordExpiresAt) }}
              </dd>
            </div>
            <div class="py-3">
              <dt class="text-xs text-ios-secondary">
                {{ t("platformOnboarding.handoff.ids") }}
              </dt>
              <dd class="break-all font-mono text-xs">
                {{ ownerHandoff.account.restaurantId }} /
                {{ ownerHandoff.account.userId }}
              </dd>
            </div>
          </dl>
        </template>

        <!--
          Regenerating rotates the owner's token, so any link already handed over
          stops working. It is offered only when there is nothing usable left to
          hand over, and still asks for confirmation first.
        -->
        <button
          v-if="canRegenerateSetupLink"
          type="button"
          data-testid="regenerate-setup-link"
          class="btn-secondary"
          :disabled="actionId === ownerHandoff.applicationId"
          @click="regenerateSetupLink"
        >
          {{
            actionId === ownerHandoff.applicationId
              ? t("platformOnboarding.handoff.regenerating")
              : t("platformOnboarding.handoff.regenerate")
          }}
        </button>

        <p
          v-if="error"
          data-testid="onboarding-error"
          class="ui-field-error"
          role="alert"
        >
          {{ error }}
        </p>
      </div>
      <template #footer>
        <button
          type="button"
          data-testid="dismiss-approved-owner-account"
          class="btn-secondary"
          @click="closeOwnerHandoff"
        >
          {{ t("platformOnboarding.handoff.dismiss") }}
        </button>
      </template>
    </AppDialog>

    <AppDialog
      :open="rejectingApplicationId !== ''"
      :title="t('platformOnboarding.reject.title')"
      size="sm"
      form
      persistent
      @close="closeRejectDialog"
      @submit="rejectApplication"
    >
      <p class="text-sm text-ios-secondary">
        {{ t("platformOnboarding.reject.description") }}
      </p>
      <label for="onboarding-rejection-reason" class="label mt-4">
        {{ t("platformOnboarding.reject.reasonLabel") }}
      </label>
      <textarea
        id="onboarding-rejection-reason"
        v-model="rejectionReason"
        data-testid="onboarding-rejection-reason-input"
        required
        minlength="2"
        maxlength="500"
        rows="3"
        class="w-full"
      />
      <p v-if="error" class="ui-field-error" role="alert">{{ error }}</p>
      <template #footer>
        <button type="button" class="btn-secondary" @click="closeRejectDialog">
          {{ t("common.cancel") }}
        </button>
        <button
          type="submit"
          data-testid="confirm-reject-onboarding"
          class="btn-danger"
          :disabled="rejectionReason.trim().length < 2 || Boolean(actionId)"
        >
          {{
            actionId
              ? t("platformOnboarding.reject.busy")
              : t("platformOnboarding.reject.confirm")
          }}
        </button>
      </template>
    </AppDialog>

    <AppDialog
      :open="purgeTarget !== null"
      :title="t('platformOnboarding.purge.title')"
      size="sm"
      form
      persistent
      data-testid="purge-onboarding-dialog"
      @close="closePurgeDialog"
      @submit="purgeApplication"
    >
      <template v-if="purgeTarget">
        <p class="text-sm text-ios-secondary">
          {{
            t("platformOnboarding.purge.description", {
              business: purgeTarget.businessName,
            })
          }}
        </p>
        <label for="onboarding-purge-confirm" class="label mt-4">
          {{ t("platformOnboarding.purge.confirmLabel") }}
        </label>
        <input
          id="onboarding-purge-confirm"
          v-model="purgeConfirmation"
          data-testid="onboarding-purge-confirm-input"
          autocomplete="off"
          :placeholder="purgeTarget.businessName"
          :aria-describedby="purgeError ? 'onboarding-purge-error' : undefined"
          class="w-full"
        />
        <p
          v-if="purgeError"
          id="onboarding-purge-error"
          role="alert"
          class="ui-field-error"
        >
          {{ purgeError }}
        </p>
      </template>
      <template #footer>
        <button type="button" class="btn-secondary" @click="closePurgeDialog">
          {{ t("common.cancel") }}
        </button>
        <button
          type="submit"
          data-testid="confirm-purge-onboarding"
          class="btn-danger"
          :disabled="
            purgeConfirmation.trim() !== purgeTarget?.businessName ||
            Boolean(actionId)
          "
        >
          {{
            actionId
              ? t("platformOnboarding.purge.busy")
              : t("platformOnboarding.purge.confirm")
          }}
        </button>
      </template>
    </AppDialog>

    <OperatorOnboardingDialog
      v-if="isCreateDialogOpen"
      @close="isCreateDialogOpen = false"
      @created="onOperatorCreated"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { AlertTriangle, Inbox } from "lucide-vue-next";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import ListPagination from "@/components/common/ListPagination.vue";
import { useIsCompactViewport } from "@/composables/useIsCompactViewport";
import {
  onboardingApplicationsService,
  ONBOARDING_APPLICATIONS_CHANGED,
  ONBOARDING_POLL_INTERVAL_MS,
  type CredentialDelivery,
  type OnboardingApplicationAuditEvent,
  type OnboardingApplication,
  type OnboardingApplicationStatus,
  type OperatorApplicationResult,
  type ProvisionedOwnerAccount,
} from "@/services/onboardingApplicationsService";
import OperatorOnboardingDialog from "@/components/onboarding/OperatorOnboardingDialog.vue";
import { createVisibilityAwarePoller } from "@/services/visibilityAwarePoller";
import { useDateFormatter } from "@/composables/useDateFormatter";
import { useI18n } from "@/i18n";

const { t } = useI18n();
const { formatDateTime } = useDateFormatter();
const { confirm } = useConfirmModal();
const isCompact = useIsCompactViewport();

interface OwnerHandoff {
  applicationId: string;
  application: OnboardingApplication;
  businessName: string;
  /** null when the server has no unused setup link left for this owner. */
  account: ProvisionedOwnerAccount | null;
  /** How the credentials were delivered, so a failed email is visible here. */
  delivery: CredentialDelivery | null;
}

type CopyableField = "username" | "link";

const statusFilter = ref<"" | OnboardingApplicationStatus>("submitted");
const applications = ref<OnboardingApplication[]>([]);
const total = ref(0);
const PAGE_SIZE = 50;
const page = ref(1);
const pageCount = computed(() => Math.ceil(total.value / PAGE_SIZE));
const isLoading = ref(false);
const actionId = ref("");
const error = ref("");
const marketChoices = ref<Record<string, boolean>>({});
const pendingMarket = ref<{
  application: OnboardingApplication;
  errorCode: string;
} | null>(null);

function locationLabel(application: OnboardingApplication) {
  return [
    application.countryCode ?? "—",
    application.city ?? "—",
    application.marketName || application.marketId,
    application.stallNumber
      ? `${t("platformOnboarding.market.stall")} ${application.stallNumber}`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");
}
const ownerHandoff = ref<OwnerHandoff | null>(null);
const copiedField = ref<"" | CopyableField>("");
const rejectingApplicationId = ref("");
const rejectionReason = ref("");
/** The application whose details dialog is open. */
const selected = ref<OnboardingApplication | null>(null);
const loadFailed = ref(false);
const purgeTarget = ref<OnboardingApplication | null>(null);
const purgeConfirmation = ref("");
const purgeError = ref("");
const showAudit = ref(false);
const auditEvents = ref<OnboardingApplicationAuditEvent[]>([]);
const isLoadingAuditEvents = ref(false);
const auditEventsError = ref(false);
const isCreateDialogOpen = ref(false);
let copiedResetTimer: ReturnType<typeof setTimeout> | undefined;

const approvableCount = computed(
  () =>
    applications.value.filter((application) =>
      isApprovableStatus(application.status),
    ).length,
);
const rejectedCount = computed(
  () =>
    applications.value.filter(
      (application) => application.status === "rejected",
    ).length,
);

// Evaluated when the panel opens, not ticking: the link lives for 24 hours, so
// a panel left open across expiry is not worth a timer.
const isLinkExpired = computed(() => {
  const expiresAt = ownerHandoff.value?.account?.setupPasswordExpiresAt;
  if (!expiresAt) return false;
  const expiresAtMs = new Date(expiresAt).getTime();
  return Number.isFinite(expiresAtMs) && expiresAtMs <= Date.now();
});

const canRegenerateSetupLink = computed(
  () =>
    Boolean(ownerHandoff.value) &&
    (!ownerHandoff.value?.account || isLinkExpired.value),
);

// Only the newest load may write: a poll that started before a delete and
// resolves after it would otherwise put the old rows and counts back.
let latestLoad = 0;
async function loadApplications() {
  const load = ++latestLoad;
  isLoading.value = true;
  error.value = "";
  loadFailed.value = false;
  try {
    const result = await onboardingApplicationsService.list({
      status: statusFilter.value || undefined,
      page: page.value,
      limit: PAGE_SIZE,
    });
    if (load !== latestLoad) return;
    // The last row of a later page was just handled: step back.
    if (!result.applications.length && page.value > 1) {
      page.value -= 1;
      return loadApplications();
    }
    applications.value = result.applications;
    total.value = result.total;
  } catch (loadError) {
    if (load !== latestLoad) return;
    console.error("Failed to load onboarding applications:", loadError);
    loadFailed.value = true;
    error.value = t("platformOnboarding.errors.load");
  } finally {
    if (load === latestLoad) isLoading.value = false;
  }
}

function changePage(next: number) {
  page.value = next;
  void loadApplications();
}

function changeFilter() {
  changePage(1);
}

function notifyApplicationsChanged() {
  window.dispatchEvent(new Event(ONBOARDING_APPLICATIONS_CHANGED));
}

// New applications arrive from the onboarding app, so the list goes stale
// while this page sits open. Skip a tick while a load or an action is running.
const applicationsPoller = createVisibilityAwarePoller({
  intervalMs: ONBOARDING_POLL_INTERVAL_MS,
  onTick: () => {
    if (isLoading.value || actionId.value) return;
    return loadApplications();
  },
});

function openDetails(application: OnboardingApplication) {
  selected.value = application;
  showAudit.value = false;
  error.value = "";
}

async function showAuditEvents(application: OnboardingApplication) {
  showAudit.value = true;
  auditEvents.value = [];
  isLoadingAuditEvents.value = true;
  auditEventsError.value = false;
  try {
    const events = await onboardingApplicationsService.auditEvents(
      application.id,
    );
    if (selected.value?.id === application.id) auditEvents.value = events;
  } catch (loadError) {
    console.error("Failed to load onboarding audit events:", loadError);
    auditEventsError.value = true;
  } finally {
    isLoadingAuditEvents.value = false;
  }
}

function auditEventLabel(eventType: string) {
  if (eventType === "submitted") return t("platformOnboarding.audit.submitted");
  if (eventType === "approved") return t("platformOnboarding.audit.approved");
  if (eventType === "rejected") return t("platformOnboarding.audit.rejected");
  if (eventType === "setup_link_regenerated")
    return t("platformOnboarding.audit.setupLinkRegenerated");
  return eventType;
}

function openOwnerHandoff(
  application: OnboardingApplication,
  account: ProvisionedOwnerAccount | undefined,
  delivery: CredentialDelivery | undefined,
) {
  copiedField.value = "";
  ownerHandoff.value = {
    applicationId: application.id,
    application,
    businessName: application.businessName,
    account: account ?? null,
    delivery: delivery ?? null,
  };
}

function closeOwnerHandoff() {
  ownerHandoff.value = null;
  copiedField.value = "";
}

async function approveApplication(
  application: OnboardingApplication,
  retryMarket = false,
) {
  actionId.value = application.id;
  error.value = "";
  try {
    const result = application.marketId
      ? await onboardingApplicationsService.approve(application.id, {
          approveMarketMembership:
            retryMarket || marketChoices.value[application.id] !== false,
        })
      : await onboardingApplicationsService.approve(application.id);
    pendingMarket.value =
      result.marketApproval?.status === "pending"
        ? {
            application: { ...application, status: "completed" },
            errorCode: result.marketApproval.errorCode,
          }
        : null;
    selected.value = null;
    openOwnerHandoff(
      application,
      result.ownerAccount,
      result.credentialDelivery,
    );
    notifyApplicationsChanged();
    await loadApplications();
  } catch (approveError) {
    console.error("Failed to approve onboarding application:", approveError);
    error.value = t("platformOnboarding.errors.approve");
  } finally {
    actionId.value = "";
  }
}

async function onOperatorCreated(result: OperatorApplicationResult) {
  isCreateDialogOpen.value = false;
  if (result.approval) {
    pendingMarket.value = null;
    // An operator-created shop skips review, so its market membership is
    // approved too. Re-approving a completed application is idempotent and
    // runs the same market step as the row's approve button.
    if (result.application.marketId) {
      try {
        const marketResult = await onboardingApplicationsService.approve(
          result.application.id,
          { approveMarketMembership: true },
        );
        if (marketResult.marketApproval?.status === "pending") {
          pendingMarket.value = {
            application: result.application,
            errorCode: marketResult.marketApproval.errorCode,
          };
        }
      } catch (marketError) {
        console.error("Failed to approve market membership:", marketError);
        pendingMarket.value = {
          application: result.application,
          errorCode: "MARKET_APPROVAL_FAILED",
        };
      }
    }
    openOwnerHandoff(
      result.application,
      result.approval.ownerAccount,
      result.approval.credentialDelivery,
    );
  }
  notifyApplicationsChanged();
  await loadApplications();
  // After the reload, which clears `error`: the application exists and stays
  // submitted, so the operator retries approval from its row.
  if (result.approvalError) {
    error.value = t("platformOnboarding.create.approvalFailed", {
      business: result.application.businessName,
      message: result.approvalError.message,
    });
  }
}

/**
 * Approving a completed application is idempotent on the server: it returns
 * the owner account that was already provisioned instead of creating another.
 * That is what lets the handoff panel be reopened after it was dismissed.
 */
async function showOwnerHandoff(application: OnboardingApplication) {
  actionId.value = application.id;
  error.value = "";
  try {
    const result = await onboardingApplicationsService.approve(application.id);
    selected.value = null;
    openOwnerHandoff(
      application,
      result.ownerAccount,
      result.credentialDelivery,
    );
  } catch (handoffError) {
    console.error("Failed to load onboarding owner handoff:", handoffError);
    error.value = t("platformOnboarding.errors.handoff");
  } finally {
    actionId.value = "";
  }
}

async function copyField(field: CopyableField, value: string) {
  try {
    if (!navigator.clipboard) {
      throw new Error("Clipboard API is unavailable");
    }
    await navigator.clipboard.writeText(value);
    copiedField.value = field;
    clearTimeout(copiedResetTimer);
    copiedResetTimer = setTimeout(() => {
      copiedField.value = "";
    }, 2000);
  } catch (copyError) {
    console.error("Failed to copy onboarding handoff field:", copyError);
    error.value = t("platformOnboarding.errors.copy");
  }
}

async function confirmApprove(application: OnboardingApplication) {
  const confirmed = await confirm({
    type: "warning",
    title: t("platformOnboarding.approve.title"),
    message: t("platformOnboarding.approve.description", {
      business: application.businessName,
      email: application.contactEmail,
    }),
    confirmLabel: t("platformOnboarding.approve.confirm"),
  });
  if (confirmed) await approveApplication(application);
}

function openRejectDialog(applicationId: string) {
  error.value = "";
  rejectingApplicationId.value = applicationId;
  rejectionReason.value = "";
}

function closeRejectDialog() {
  rejectingApplicationId.value = "";
  rejectionReason.value = "";
}

async function rejectApplication() {
  const applicationId = rejectingApplicationId.value;
  const reason = rejectionReason.value.trim();
  if (!applicationId || !reason) return;
  actionId.value = applicationId;
  error.value = "";
  try {
    await onboardingApplicationsService.reject(applicationId, reason);
    closeRejectDialog();
    selected.value = null;
    notifyApplicationsChanged();
    await loadApplications();
  } catch (rejectError) {
    console.error("Failed to reject onboarding application:", rejectError);
    error.value = t("platformOnboarding.errors.reject");
  } finally {
    actionId.value = "";
  }
}

function openPurgeDialog(application: OnboardingApplication) {
  purgeTarget.value = application;
  purgeConfirmation.value = "";
  purgeError.value = "";
}

function closePurgeDialog() {
  purgeTarget.value = null;
  purgeConfirmation.value = "";
  purgeError.value = "";
}

async function purgeApplication() {
  const application = purgeTarget.value;
  if (!application) return;
  // Typing the shop name is the guard against purging the wrong row.
  if (purgeConfirmation.value.trim() !== application.businessName) return;
  actionId.value = application.id;
  purgeError.value = "";
  try {
    await onboardingApplicationsService.purge(application.id);
    closePurgeDialog();
    selected.value = null;
    notifyApplicationsChanged();
    await loadApplications();
  } catch (purgeFailure) {
    console.error("Failed to purge onboarding application:", purgeFailure);
    const code = (
      purgeFailure as { response?: { data?: { error?: { code?: string } } } }
    )?.response?.data?.error?.code;
    purgeError.value =
      code === "RESTAURANT_HAS_ORDERS"
        ? t("platformOnboarding.purge.errors.hasOrders")
        : code === "RESTAURANT_IN_USE"
          ? t("platformOnboarding.purge.errors.inUse")
          : t("platformOnboarding.purge.errors.failed");
  } finally {
    actionId.value = "";
  }
}

async function regenerateSetupLink() {
  const handoff = ownerHandoff.value;
  if (!handoff) return;
  const confirmed = await confirm({
    type: "warning",
    title: t("platformOnboarding.regenerate.title"),
    message: t("platformOnboarding.regenerate.description"),
    confirmLabel: t("platformOnboarding.regenerate.confirm"),
  });
  if (!confirmed) return;
  actionId.value = handoff.applicationId;
  error.value = "";
  try {
    const result = await onboardingApplicationsService.regenerateSetupLink(
      handoff.applicationId,
    );
    ownerHandoff.value = {
      ...handoff,
      account: result.ownerAccount,
      delivery: result.credentialDelivery ?? null,
    };
    copiedField.value = "";
  } catch (setupLinkError) {
    console.error(
      "Failed to regenerate onboarding setup link:",
      setupLinkError,
    );
    error.value = t("platformOnboarding.errors.regenerate");
  } finally {
    actionId.value = "";
  }
}

function isApprovableStatus(status: OnboardingApplicationStatus) {
  return status === "submitted";
}

function statusLabel(status: OnboardingApplicationStatus) {
  return t(`platformOnboarding.status.${status}`);
}

// Derived from the recorded delivery, so the note cannot contradict the status line.
const handoffNote = computed(() => {
  const delivery = ownerHandoff.value?.delivery;
  return delivery?.channel === "email" && delivery.status === "sent"
    ? t("platformOnboarding.handoff.sentNote", {
        email: delivery.recipientEmail,
      })
    : t("platformOnboarding.handoff.manualNote");
});

const marketFailureText = computed(() =>
  t(
    pendingMarket.value?.errorCode === "MARKET_VENDOR_CURRENCY_MISMATCH"
      ? "platformOnboarding.market.currencyMismatch"
      : "platformOnboarding.market.failed",
  ),
);

function deliveryChannelLabel(channel: CredentialDelivery["channel"]) {
  return t(`platformOnboarding.deliveryChannel.${channel}`);
}

function deliveryStatusLabel(status: CredentialDelivery["status"]) {
  return t(`platformOnboarding.deliveryStatus.${status}`);
}

function statusBadge(status: OnboardingApplicationStatus) {
  return `badge badge-${
    (
      {
        submitted: "warning",
        provisioning: "info",
        completed: "success",
        rejected: "danger",
      } satisfies Record<OnboardingApplicationStatus, string>
    )[status]
  }`;
}

/** An error raised while a dialog is up belongs inside it, not behind it. */
const dialogOpen = computed(() =>
  Boolean(
    selected.value ||
    ownerHandoff.value ||
    rejectingApplicationId.value ||
    purgeTarget.value,
  ),
);

const STATUSES: OnboardingApplicationStatus[] = [
  "submitted",
  "provisioning",
  "completed",
  "rejected",
];

const detailRows = computed(() => {
  const a = selected.value;
  if (!a) return [];
  const table = (key: string) => t(`platformOnboarding.table.${key}`);
  return [
    [t("platformOnboarding.create.contactName"), a.contactName],
    [t("platformOnboarding.create.contactEmail"), a.contactEmail],
    [t("platformOnboarding.create.contactPhone"), a.contactPhone],
    [t("platformOnboarding.market.location"), locationLabel(a)],
    [
      t("platformOnboarding.details.coordinates"),
      a.latitude && a.longitude
        ? `${a.latitude.toFixed(5)}, ${a.longitude.toFixed(5)}`
        : "-",
    ],
    [
      table("planDomain"),
      `${planLabel(a.planId)} / ${a.assignedSubdomain || "-"}`,
    ],
    [table("submittedAt"), formatDate(a.createdAt)],
    [t("platformOnboarding.details.reference"), a.id],
  ];
});

function planLabel(planId: OnboardingApplication["planId"]) {
  return (
    {
      trial: t("platformOnboarding.plan.trial"),
      standard: "Standard",
      professional: "Professional",
      enterprise: "Enterprise",
    }[planId ?? "trial"] ?? t("platformOnboarding.plan.trial")
  );
}

function formatDate(value?: string | null) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return formatDateTime(date);
}

onMounted(() => {
  void loadApplications();
  applicationsPoller.start();
});
onBeforeUnmount(() => {
  applicationsPoller.stop();
  clearTimeout(copiedResetTimer);
});
</script>
