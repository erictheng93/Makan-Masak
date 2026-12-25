<template>
  <div class="customer-shell min-h-screen bg-ios-bg">
    <AppBar :title="t('qrScanView.title')" @back="router.back()">
      <template #actions>
        <button
          v-if="flashSupported"
          type="button"
          class="btn-ghost btn-icon"
          :aria-label="t('customerNavigation.flashlight')"
          :aria-pressed="flashOn"
          @click="toggleFlash"
        >
          <BoltIcon v-if="flashOn" class="h-5 w-5" aria-hidden="true" />
          <BoltSlashIcon v-else class="h-5 w-5" aria-hidden="true" />
        </button>
      </template>
    </AppBar>

    <main class="mx-auto flex w-full max-w-md flex-col gap-4 px-4 py-6">
      <!-- v-show: the video element has to exist before the camera starts -->
      <div v-show="!problem">
        <div
          class="relative mx-auto aspect-square w-full max-w-[60vh] overflow-hidden rounded-3xl bg-black"
        >
          <video
            ref="videoElement"
            class="h-full w-full object-cover"
            muted
            playsinline
          />
          <div
            class="pointer-events-none absolute inset-[15%] rounded-2xl border-2 border-white/80"
            aria-hidden="true"
          />
        </div>
        <p class="mt-4 text-center text-sm text-ios-secondary" role="status">
          {{ scanStatus }}
        </p>
      </div>

      <section
        v-if="problem"
        data-testid="camera-problem"
        class="ui-panel p-4"
        role="alert"
      >
        <h2 class="text-base font-semibold">
          {{ t(`qrScanView.camera.${problem}.title`) }}
        </h2>
        <p class="mt-1 text-sm text-ios-secondary">
          {{ t(`qrScanView.camera.${problem}.help`) }}
        </p>
        <button
          type="button"
          data-testid="camera-retry"
          class="btn-primary btn-lg mt-4 w-full"
          :disabled="isLoading"
          @click="startCamera"
        >
          {{ t("common.retry") }}
        </button>
      </section>

      <p
        v-if="error"
        class="rounded-2xl bg-ios-red-soft px-4 py-3 text-sm text-ios-red"
        role="alert"
      >
        {{ error }}
      </p>

      <button
        type="button"
        data-testid="scan-manual-input"
        class="btn-secondary btn-lg w-full"
        @click="showManualInput = true"
      >
        <PencilSquareIcon class="h-5 w-5" aria-hidden="true" />
        {{ t("home.manualInput") }}
      </button>
    </main>

    <ManualInputModal
      v-model:show="showManualInput"
      @restaurant-selected="handleRestaurantSelected"
    />
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted } from "vue";
import { useRouter } from "vue-router";
import { useToast } from "vue-toastification";
import { BrowserQRCodeReader } from "@zxing/library";
import {
  BoltIcon,
  BoltSlashIcon,
  PencilSquareIcon,
} from "@heroicons/vue/24/outline";
import AppBar from "@/components/AppBar.vue";
import ManualInputModal from "@/components/ManualInputModal.vue";
import { menuApi } from "@/services/menuApi";
import { parseQRContent, validateQRData, type QRData } from "@/utils/qr-parser";
import { signedQrApi } from "@/services/signedQrApi";
import { useI18n } from "@/composables/useI18n";
import { isRecord } from "@/utils/unknown";

interface RecentRestaurant {
  id: string;
  name: string;
  address?: string;
  lastVisit: number;
}

const router = useRouter();
const toast = useToast();
const { t, tWithParams } = useI18n();

const videoElement = ref<HTMLVideoElement>();
const qrReader = ref<BrowserQRCodeReader>();
const stream = ref<MediaStream>();
const isLoading = ref(false);
const error = ref<string>("");
const scanStatus = ref("");
const flashSupported = ref(false);
const flashOn = ref(false);
const showManualInput = ref(false);
type CameraProblem = "denied" | "notFound" | "inUse" | "unsupported" | "failed";
const problem = ref<CameraProblem | null>(null);
const CAMERA_PROBLEMS: Record<string, CameraProblem> = {
  NotAllowedError: "denied",
  NotFoundError: "notFound",
  NotReadableError: "inUse",
  NotSupportedError: "unsupported",
};

const startCamera = async () => {
  cleanup();
  problem.value = null;
  await initializeCamera();
  // The reader opens the camera itself: after a refusal it would only ask
  // again and bury the reason under "scan failed".
  if (!problem.value) startScanning();
};

onMounted(startCamera);

onUnmounted(() => {
  cleanup();
});

const initializeCamera = async () => {
  try {
    isLoading.value = true;
    scanStatus.value = t("qrScanView.startingCamera");

    // 檢查相機權限
    const constraints = {
      video: {
        facingMode: "environment", // 後置相機
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
    };

    stream.value = await navigator.mediaDevices.getUserMedia(constraints);

    if (videoElement.value) {
      videoElement.value.srcObject = stream.value;
      await videoElement.value.play();
    }

    // 檢查是否支援閃光燈
    const track = stream.value.getVideoTracks()[0];
    const capabilities = track.getCapabilities();
    flashSupported.value = "torch" in capabilities;

    scanStatus.value = t("qrScanView.instruction");
  } catch (err) {
    console.error("相機初始化失敗:", err);
    handleCameraError(err);
  } finally {
    isLoading.value = false;
  }
};

const startScanning = () => {
  if (!videoElement.value) return;

  qrReader.value = new BrowserQRCodeReader();

  qrReader.value
    .decodeFromVideoDevice(
      null, // 使用預設相機
      videoElement.value,
      (result, error) => {
        if (result) {
          handleQRCodeDetected(result.getText());
        }

        if (error && !(error.name === "NotFoundException")) {
          console.error("QR掃描錯誤:", error);
        }
      },
    )
    .catch((err) => {
      console.error("開始掃描失敗:", err);
      setError(t("toast.scanFailed"));
    });
};

const handleQRCodeDetected = async (qrContent: string) => {
  try {
    isLoading.value = true;
    scanStatus.value = t("qrScanView.processing");

    // 使用增強版 QR parser 解析
    let qrData = parseQRContent(qrContent);

    if (!qrData) {
      throw new Error(t("toast.invalidQRFormat"));
    }

    // 驗證 QR 資料
    if (!validateQRData(qrData)) {
      throw new Error(t("toast.qrValidationFailed"));
    }

    if (
      (qrData.type === "table" || qrData.type === "seat") &&
      qrData.formatVersion !== undefined
    ) {
      const verified = await signedQrApi.verify(qrData.type, qrContent);
      qrData = {
        ...qrData,
        ...verified,
      } as QRData;
    }

    // 根據 QR 類型進行不同的處理
    switch (qrData.type) {
      case "market":
        // 市場 QR - 直接導向夜市／商圈頁面
        toast.success(
          tWithParams("toast.scanTypeDetected", {
            type: t(`qrScanView.type.${qrData.type}`),
          }),
        );
        router.push({
          name: "MarketDetail",
          params: {
            slug: qrData.marketSlug,
          },
          query: {
            qr: qrContent,
          },
        });
        break;

      case "shop":
        // 店家 QR - 導航到取餐方式選擇頁面
        toast.success(
          tWithParams("toast.scanTypeDetected", {
            type: t(`qrScanView.type.${qrData.type}`),
          }),
        );
        router.push({
          name: "OrderTypeLanding",
          params: {
            restaurantId: qrData.restaurantId,
          },
          query: {
            qr: qrData.shopQrCode,
          },
        });
        break;

      case "table":
        localStorage.setItem(
          `makanmakan_table_qr:${qrData.restaurantId}:${qrData.tableId}`,
          qrContent,
        );
        // 桌台 QR - 導航到菜單頁面
        await addToRecentRestaurants({
          restaurantId: qrData.restaurantId,
          tableId: qrData.tableId!,
        });
        toast.success(t("toast.scanSuccess"));
        router.push({
          name: "RestaurantMenu",
          params: {
            restaurantId: qrData.restaurantId,
            tableId: qrData.tableId!,
          },
        });
        break;

      case "seat":
        localStorage.setItem(
          `makanmakan_table_qr:${qrData.restaurantId}:${qrData.tableId}`,
          qrContent,
        );
        // 座位 QR - 導航到菜單頁面（未來可能需要座位專用頁面）
        await addToRecentRestaurants({
          restaurantId: qrData.restaurantId,
          tableId: qrData.tableId!,
        });
        toast.success(
          tWithParams("toast.scanTypeDetected", {
            type: t(`qrScanView.type.${qrData.type}`),
          }),
        );
        router.push({
          name: "RestaurantMenu",
          params: {
            restaurantId: qrData.restaurantId,
            tableId: qrData.tableId!,
          },
          // Signed seat URLs carry the printed seat number as the identifier;
          // legacy JSON payloads only have the row id, and those simply render
          // without a seat label rather than showing an id the diner cannot
          // match against any sticker.
          query: {
            seatId: qrData.seatId,
            ...(qrData.seatNumber ? { seatNumber: qrData.seatNumber } : {}),
          },
        });
        break;

      default:
        throw new Error(t("toast.unsupportedQRType"));
    }
  } catch (err) {
    console.error("QR碼處理失敗:", err);
    setError(t("toast.qrProcessError"));
    scanStatus.value = t("qrScanView.instruction");
  } finally {
    isLoading.value = false;
  }
};

// parseQRCode 已被 parseQRContent (from qr-parser.ts) 取代

const addToRecentRestaurants = async (qrData: {
  restaurantId: string;
  tableId: number;
}) => {
  try {
    const restaurant = await menuApi.getRestaurant(qrData.restaurantId);
    const restaurantInfo = {
      id: restaurant.id,
      name: restaurant.name,
      address: restaurant.address,
      lastVisit: Date.now(),
    };

    const saved = localStorage.getItem("makanmakan_recent_restaurants");
    const parsed = saved ? JSON.parse(saved) : [];
    let recent: RecentRestaurant[] = Array.isArray(parsed) ? parsed : [];

    // 移除重複項目
    recent = recent.filter((item) => item.id !== qrData.restaurantId);

    // 添加到開頭
    recent.unshift(restaurantInfo);

    // 只保留最近10家
    recent = recent.slice(0, 10);

    localStorage.setItem(
      "makanmakan_recent_restaurants",
      JSON.stringify(recent),
    );
  } catch (error) {
    console.warn("儲存最近使用餐廳失敗:", error);
  }
};

const toggleFlash = async () => {
  if (!stream.value || !flashSupported.value) return;

  try {
    const track = stream.value.getVideoTracks()[0];
    await track.applyConstraints({
      advanced: [{ torch: !flashOn.value }],
    });
    flashOn.value = !flashOn.value;
  } catch (error) {
    console.error("切換閃光燈失敗:", error);
    toast.error(t("toast.flashToggleFailed"));
  }
};

const handleCameraError = (err: unknown) => {
  const name = isRecord(err) && typeof err.name === "string" ? err.name : "";
  problem.value = CAMERA_PROBLEMS[name] ?? "failed";
};

const setError = (message: string) => {
  error.value = message;
  setTimeout(() => {
    if (error.value === message) {
      clearError();
    }
  }, 5000);
};

const clearError = () => {
  error.value = "";
};

const handleRestaurantSelected = ({
  restaurantId,
}: {
  restaurantId: string;
}) => {
  router.push(`/restaurant/${restaurantId}/shop/order-type`);
};

const cleanup = () => {
  if (qrReader.value) {
    qrReader.value.reset();
  }

  if (stream.value) {
    stream.value.getTracks().forEach((track) => track.stop());
  }
};
</script>
