<template>
  <div class="customer-shell min-h-screen bg-ios-bg">
    <AppBar
      :title="
        t(errorMessage ? 'toast.qrValidationFailed' : 'qrScanView.processing')
      "
      @back="router.push('/')"
    />
    <main
      class="mx-auto w-full max-w-md space-y-6 px-4 py-6"
      aria-live="polite"
    >
      <div v-if="!errorMessage" class="space-y-3" aria-busy="true">
        <div class="ui-skeleton h-24 w-full" />
        <div class="ui-skeleton h-24 w-full" />
      </div>

      <template v-else>
        <p class="text-sm text-ios-secondary" role="alert">
          {{ errorMessage }}
        </p>
        <div class="space-y-3">
          <button
            class="btn-primary btn-lg w-full"
            type="button"
            @click="processQrCode"
          >
            {{ t("common.retry") }}
          </button>
          <button
            type="button"
            class="btn-secondary btn-lg w-full"
            @click="router.push('/scan')"
          >
            {{ t("home.scanQR") }}
          </button>
        </div>
      </template>
    </main>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import AppBar from "@/components/AppBar.vue";
import { useI18n } from "@/composables/useI18n";
import { prepareMenu } from "@/services/prefetchMenu";
import { signedQrApi } from "@/services/signedQrApi";
import { parseQRContent, validateQRData } from "@/utils/qr-parser";

const route = useRoute();
const router = useRouter();
const { t } = useI18n();
const errorMessage = ref("");

async function processQrCode() {
  errorMessage.value = "";

  try {
    const qrCode = new URL(route.fullPath, window.location.origin).toString();
    const qrData = parseQRContent(qrCode);

    if (
      !qrData ||
      (qrData.type !== "table" && qrData.type !== "seat") ||
      !validateQRData(qrData)
    ) {
      throw new Error(t("toast.qrValidationFailed"));
    }

    // A menu is public, so it can load while the server checks the code.
    prepareMenu(qrData.restaurantId, qrData.tableId);
    const verified = await signedQrApi.verify(qrData.type, qrCode);
    localStorage.setItem(
      `makanmakan_table_qr:${verified.restaurantId}:${verified.tableId}`,
      qrCode,
    );

    await router.replace({
      name: "RestaurantMenu",
      params: {
        restaurantId: verified.restaurantId,
        tableId: verified.tableId,
      },
      // seatNumber rides along so the menu can show the label printed on the
      // sticker. The id alone is not displayable: it is a global row id, not
      // the seat's number on this table.
      ...(verified.type === "seat"
        ? {
            query: {
              seatId: String(verified.seatId),
              seatNumber: verified.seatNumber,
            },
          }
        : {}),
    });
  } catch {
    errorMessage.value = t("toast.qrProcessError");
  }
}

onMounted(processQrCode);
</script>
