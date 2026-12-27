<script setup lang="ts">
import { computed, ref } from "vue";
import VueQrcode from "@chenfengyuan/vue-qrcode";
import { useI18n } from "@/composables/useI18n";

/**
 * The share link was the one piece of the group-order flow with no UI.
 * `useGroupOrder().getShareLink()` has existed and been unit-tested all along,
 * and `/group/:shareCode` resolves, but no view ever called it -- so a host
 * could build a shared cart that nobody could be invited into.
 */
const props = defineProps<{
  shareCode: string;
  shareLink: string;
}>();

const { t } = useI18n();
const feedback = ref<"copied" | "failed" | null>(null);

const canShare = computed(
  () => props.shareCode.length > 0 && props.shareLink.length > 0,
);
// Desktop browsers mostly lack the Web Share API; copy stays the fallback.
const canNativeShare =
  typeof navigator !== "undefined" && typeof navigator.share === "function";

async function openShareSheet(): Promise<void> {
  try {
    await navigator.share({
      title: t("group.inviteTitle"),
      text: t("group.inviteDesc"),
      url: props.shareLink,
    });
  } catch (error) {
    // Dismissing the share sheet rejects with AbortError; that is not a failure.
    if ((error as { name?: string })?.name !== "AbortError") {
      await copyLink();
    }
  }
}

async function copyLink(): Promise<void> {
  try {
    // Clipboard access is unavailable on insecure origins and can be denied
    // outright, so the link stays on screen as the manual fallback.
    await navigator.clipboard.writeText(props.shareLink);
    feedback.value = "copied";
  } catch {
    feedback.value = "failed";
  }
}
</script>

<template>
  <section
    v-if="canShare"
    data-testid="group-order-invite"
    class="ui-panel p-4"
  >
    <h2 class="text-base font-semibold">{{ t("group.inviteTitle") }}</h2>
    <p class="mt-1 text-sm text-ios-secondary">{{ t("group.inviteDesc") }}</p>

    <figure data-testid="invite-qr" class="mt-4 flex flex-col items-center">
      <div class="ui-qr">
        <VueQrcode
          :value="shareLink"
          tag="svg"
          :options="{ type: 'svg', width: 176, margin: 1 }"
          :aria-label="t('group.inviteScanQr')"
          role="img"
        />
      </div>
      <figcaption class="mt-2 text-xs text-ios-secondary">
        {{ t("group.inviteScanQr") }}
      </figcaption>
    </figure>

    <p
      data-testid="invite-link-value"
      class="mt-4 select-all break-all text-center font-mono text-xs"
    >
      {{ shareLink }}
    </p>
    <p class="mt-1 text-center text-xs text-ios-secondary">
      {{ t("group.inviteCodeLabel") }}
      <span data-testid="invite-share-code" class="select-all font-mono">{{
        shareCode
      }}</span>
    </p>

    <div class="mt-4 flex gap-2">
      <button
        data-testid="copy-invite-link"
        type="button"
        class="btn-secondary flex-1"
        @click="copyLink"
      >
        {{ t("group.inviteCopyLink") }}
      </button>
      <button
        v-if="canNativeShare"
        data-testid="native-share-invite"
        type="button"
        class="btn-secondary flex-1"
        @click="openShareSheet"
      >
        {{ t("group.inviteShare") }}
      </button>
    </div>

    <p
      v-if="feedback === 'copied'"
      data-testid="invite-copied"
      role="status"
      class="mt-2 text-center text-sm text-ios-green-deep"
    >
      {{ t("group.inviteCopied") }}
    </p>
    <p
      v-else-if="feedback === 'failed'"
      data-testid="invite-copy-failed"
      role="alert"
      class="mt-2 text-center text-sm text-ios-orange"
    >
      {{ t("group.inviteCopyFailed") }}
    </p>
  </section>
</template>
