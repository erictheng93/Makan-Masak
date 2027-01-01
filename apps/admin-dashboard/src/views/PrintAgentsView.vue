<template>
  <div class="ui-page max-w-3xl">
    <header class="ui-page-heading">
      <h1>{{ t("printAgents.title") }}</h1>
      <button
        v-if="canManagePrintAgents"
        type="button"
        data-testid="issue-agent"
        class="btn-primary"
        @click="isIssuing = true"
      >
        {{ t("printAgents.issue") }}
      </button>
      <p>{{ t("printAgents.description") }}</p>
    </header>

    <section v-if="canManagePrintAgents" class="ui-panel p-4 sm:p-6">
      <h2 class="text-base font-semibold">
        {{ t("printAgents.setup.title") }}
      </h2>
      <ol class="mt-2 list-decimal space-y-1 ps-5 text-sm leading-6">
        <li>{{ t("printAgents.setup.issue") }}</li>
        <li>
          {{ t("printAgents.setup.paste") }}
          <span class="flex items-center gap-1">
            <code class="break-all">{{ ENV_NAME }}</code>
            <button
              type="button"
              class="btn-ghost btn-icon"
              data-testid="copy-env-name"
              :aria-label="t('printAgents.setup.copyName')"
              :title="t('printAgents.setup.copyName')"
              @click="copy(ENV_NAME)"
            >
              <ClipboardIcon class="h-4 w-4" aria-hidden="true" />
            </button>
          </span>
        </li>
        <li>{{ t("printAgents.setup.check") }}</li>
      </ol>
    </section>

    <div v-if="isLoading" class="ui-panel space-y-3 p-4" aria-busy="true">
      <div v-for="i in 2" :key="i" class="ui-skeleton h-16" />
    </div>

    <LoadError
      v-else-if="error"
      class="ui-panel"
      data-testid="print-agents-error"
      :title="t('printAgents.loadFailed')"
      :hint="error"
      @retry="load()"
    />

    <div
      v-else-if="agents.length === 0"
      data-testid="print-agents-empty"
      class="ui-panel ui-empty-state"
    >
      <PrinterIcon aria-hidden="true" />
      <h2>{{ t("printAgents.empty.title") }}</h2>
      <p>{{ t("printAgents.empty.hint") }}</p>
    </div>

    <ul v-else class="ui-panel divide-y divide-ios-separator">
      <li
        v-for="agent in agents"
        :key="agent.id"
        :data-status="agent.status"
        data-testid="print-agent-row"
        class="flex flex-wrap items-center justify-between gap-3 p-4 sm:px-6"
      >
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <p class="break-words text-sm font-semibold">{{ agent.label }}</p>
            <span class="badge" :class="STATUS_BADGE[agent.status]">
              {{ t(`printAgents.status.${agent.status}`) }}
            </span>
          </div>
          <p class="mt-1 text-xs text-ios-secondary">
            {{ scopeLabel(agent) }} · {{ printerLabel(agent) }} ·
            {{ lastSeenLabel(agent) }}
          </p>
        </div>
        <button
          v-if="canManagePrintAgents"
          type="button"
          data-testid="revoke-agent"
          class="btn-ghost btn-sm text-ios-red"
          :disabled="rows.isPending(agent.id)"
          @click="revoke(agent)"
        >
          {{
            rows.isPending(agent.id)
              ? t("common.processing")
              : t("printAgents.revoke")
          }}
        </button>
      </li>
    </ul>

    <AppDialog
      :open="isIssuing"
      :title="t('printAgents.issue')"
      size="sm"
      form
      persistent
      data-testid="issue-form"
      @close="isIssuing = false"
      @submit="issue"
    >
      <label for="print-agent-label" class="label">
        {{ t("printAgents.form.label") }}
      </label>
      <input
        id="print-agent-label"
        v-model="form.label"
        data-testid="agent-label"
        required
        autofocus
        maxlength="100"
        class="w-full"
        :placeholder="t('printAgents.form.labelPlaceholder')"
      />

      <label for="print-agent-register" class="label mt-4">
        {{ t("printAgents.form.register") }}
      </label>
      <select
        id="print-agent-register"
        v-model="form.registerId"
        data-testid="agent-register"
        class="w-full"
      >
        <!-- 預設不綁：廚房出單機沒有收銀台，而那正是自動出單票的收件人 -->
        <option value="">{{ t("printAgents.form.registerNone") }}</option>
        <option
          v-for="register in registers"
          :key="register.id"
          :value="register.id"
        >
          {{ register.name }}
        </option>
      </select>
      <p class="mt-1 text-xs text-ios-secondary">
        {{ t("printAgents.form.registerHint") }}
      </p>
      <p v-if="issueError" class="mt-3 text-sm text-ios-red" role="alert">
        {{ issueError }}
      </p>

      <template #footer>
        <button type="button" class="btn-secondary" @click="isIssuing = false">
          {{ t("common.cancel") }}
        </button>
        <button
          type="submit"
          data-testid="issue-submit"
          class="btn-primary"
          :disabled="isSubmitting"
        >
          {{ t("printAgents.form.submit") }}
        </button>
      </template>
    </AppDialog>

    <!-- 核發結果：明文金鑰只在這一次拿得到，關掉就沒了，所以 Esc 與 X 先問。 -->
    <AppDialog
      :open="issuedKey !== null"
      :title="t('printAgents.issued.title')"
      persistent
      data-testid="issued-key"
      @close="closeIssuedKey"
    >
      <p class="text-sm text-ios-orange">
        {{ t("printAgents.issued.warning") }}
      </p>
      <code class="mt-3 block break-all text-sm">{{ issuedKey }}</code>
      <template #footer>
        <button type="button" class="btn-secondary" @click="copy(issuedKey!)">
          <ClipboardIcon class="h-4 w-4" aria-hidden="true" />
          {{ t("printAgents.issued.copy") }}
        </button>
        <button type="button" class="btn-primary" @click="issuedKey = null">
          {{ t("printAgents.issued.done") }}
        </button>
      </template>
    </AppDialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useToast } from "vue-toastification";
import { ClipboardIcon, PrinterIcon } from "@heroicons/vue/24/outline";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import LoadError from "@makanmasak/shared/components/LoadError.vue";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import { useRowWrites } from "@/composables/useRowWrites";
import { useI18n } from "@/i18n";
import { posService } from "@/services/posService";
import { createVisibilityAwarePoller } from "@/services/visibilityAwarePoller";
import { useAuthStore } from "@/stores/auth";
import { UserRole } from "@/types";
import type {
  CashRegister,
  PrintAgent,
  PrintAgentStatus,
} from "@/services/posService";

const { t } = useI18n();
const toast = useToast();
const { confirm } = useConfirmModal();
const ENV_NAME = "PRINT_AGENT_CLOUD_KEY";
/** `no_printer` is a warning, not an error: the agent is alive and queueing. */
const STATUS_BADGE: Record<PrintAgentStatus, string> = {
  online: "badge-success",
  no_printer: "badge-warning",
  offline: "badge-danger",
  never_seen: "",
};
const authStore = useAuthStore();
const canManagePrintAgents = computed(() =>
  authStore.hasPermission([UserRole.ADMIN, UserRole.OWNER]),
);

const agents = ref<PrintAgent[]>([]);
const registers = ref<CashRegister[]>([]);
const isLoading = ref(true);
const isIssuing = ref(false);
const error = ref<string | null>(null);
const issuedKey = ref<string | null>(null);

async function closeIssuedKey() {
  const saved = await confirm({
    type: "warning",
    title: t("printAgents.issued.title"),
    message: t("printAgents.issued.warning"),
    confirmLabel: t("printAgents.issued.done"),
    cancelLabel: t("common.cancel"),
  });
  if (saved) issuedKey.value = null;
}
const isSubmitting = ref(false);
const issueError = ref("");
const rows = useRowWrites<PrintAgent["id"]>();
const form = ref({ label: "", registerId: "" });

async function copy(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(t("printAgents.copied"));
  } catch {
    toast.error(t("printAgents.copyFailed"));
  }
}

function scopeLabel(agent: PrintAgent): string {
  return agent.registerId
    ? t("printAgents.scope.register", {
        name: agent.registerName ?? agent.registerId,
      })
    : t("printAgents.scope.shop");
}

function printerLabel(agent: PrintAgent): string {
  if (agent.printersTotal === null) {
    return t("printAgents.printers.unknown");
  }
  return t("printAgents.printers.count", {
    online: agent.printersOnline ?? 0,
    total: agent.printersTotal,
  });
}

function lastSeenLabel(agent: PrintAgent): string {
  return agent.lastSeenAt
    ? t("printAgents.lastSeen", {
        time: new Date(agent.lastSeenAt).toLocaleString(),
      })
    : t("printAgents.status.never_seen");
}

/**
 * A background refresh keeps the rows on screen: it does not swap in the
 * loading card, and a failed tick does not replace the list with an error.
 */
async function load({ background = false } = {}): Promise<void> {
  if (!background) {
    isLoading.value = true;
    error.value = null;
  }
  try {
    agents.value = await rows.read(() =>
      posService.getPrintAgents(authStore.restaurantId ?? undefined),
    );
  } catch (cause) {
    if (background) {
      console.error("Background print agent refresh failed:", cause);
      return;
    }
    error.value = resolveUserFacingError(cause, t, {
      fallbackKey: "printAgents.loadFailed",
    }).message;
  } finally {
    if (!background) isLoading.value = false;
  }
}

// Online / no-printer / offline and last-seen move with each agent's
// heartbeat, not with anything done on this page.
const agentsPoller = createVisibilityAwarePoller({
  intervalMs: 30_000,
  onTick: () => {
    if (isLoading.value) return;
    return load({ background: true });
  },
});

async function issue(): Promise<void> {
  if (!canManagePrintAgents.value || isSubmitting.value) return;

  isSubmitting.value = true;
  issueError.value = "";
  try {
    const issued = await rows.track(() =>
      posService.issuePrintAgent(
        {
          label: form.value.label,
          registerId: form.value.registerId || undefined,
        },
        authStore.restaurantId ?? undefined,
      ),
    );
    issuedKey.value = issued.key;
    form.value = { label: "", registerId: "" };
    isIssuing.value = false;
    void load({ background: !error.value });
  } catch (cause) {
    // In the dialog, so the typed name and the list both stay.
    issueError.value = resolveUserFacingError(cause, t, {
      fallbackKey: "printAgents.issueFailed",
    }).message;
  } finally {
    isSubmitting.value = false;
  }
}

async function revoke(agent: PrintAgent): Promise<void> {
  if (!canManagePrintAgents.value) return;

  const confirmed = await confirm({
    type: "danger",
    title: t("printAgents.revoke"),
    message: t("printAgents.revokeConfirm", { label: agent.label }),
    confirmLabel: t("printAgents.revoke"),
  });
  if (!confirmed) return;

  await rows.run(agent.id, async () => {
    try {
      await rows.track(() =>
        posService.revokePrintAgent(
          agent.id,
          authStore.restaurantId ?? undefined,
        ),
      );
    } catch (cause) {
      toast.error(
        resolveUserFacingError(cause, t, {
          fallbackKey: "printAgents.revokeFailed",
        }).message,
      );
      return;
    }
    // The list never includes revoked agents.
    agents.value = agents.value.filter((a) => a.id !== agent.id);
    void load({ background: true });
  });
}

onBeforeUnmount(() => agentsPoller.stop());
onMounted(async () => {
  agentsPoller.start();
  await load();
  try {
    registers.value = await posService.getRegisters();
  } catch {
    // 收銀機清單只是核發表單的下拉選項。取不到時仍然可以核發全店代理，
    // 不該讓整頁的代理狀態因此顯示成錯誤。
    registers.value = [];
  }
});
</script>
