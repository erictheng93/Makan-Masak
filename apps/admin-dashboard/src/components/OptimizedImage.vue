<template>
  <img
    v-if="!error"
    :src="computedImageUrl"
    :srcset="computedSrcset"
    :sizes="computedSizes"
    :alt="alt"
    :loading="lazy ? 'lazy' : 'eager'"
    :class="[
      'optimized-image',
      imageClass,
      {
        'animate-pulse': isLoading && showLoadingState,
        'opacity-0': isLoading && fadeIn,
        'opacity-100 transition-opacity duration-300': !isLoading && fadeIn,
      },
    ]"
    :style="imageStyle"
    @load="handleLoad"
    @error="handleError"
  />

  <!-- Error fallback -->
  <div
    v-else
    :class="['optimized-image-error', errorClass]"
    :style="{
      width: width ? `${width}px` : '100%',
      height: height ? `${height}px` : 'auto',
    }"
  >
    <slot name="error">
      <div
        class="flex h-full w-full items-center justify-center bg-ios-bg text-ios-tertiary"
        role="img"
        :aria-label="alt"
      >
        <PhotoIcon class="h-10 w-10" aria-hidden="true" />
      </div>
    </slot>
  </div>
</template>

<script setup lang="ts">
import type { CSSProperties } from "vue";
import { PhotoIcon } from "@heroicons/vue/24/outline";
import { computed, ref } from "vue";
import {
  useOptimizedImage,
  type ImageOptimizationOptions,
  type ImageFormat,
  type ImageFit,
  type ImageGravity,
} from "@/composables/useOptimizedImage";

// ============================================================================
// Props
// ============================================================================

interface Props {
  /**
   * 直接 URL 或本地路徑
   */
  src?: string;

  /** Alt text */
  alt: string;

  /** 目標寬度 */
  width?: number;

  /** 目標高度 */
  height?: number;

  /** 圖片質量 (0-100) */
  quality?: number;

  /** 圖片格式 ('auto' 自動檢測最佳格式) */
  format?: ImageFormat;

  /** 適應模式 */
  fit?: ImageFit;

  /** 裁切重力 */
  gravity?: ImageGravity;

  /** DPR (Device Pixel Ratio) */
  dpr?: number;

  /** 是否生成 srcset (響應式圖片) */
  generateSrcset?: boolean;

  /** 背景顏色（用於 pad 模式） */
  background?: string;

  /** 是否啟用銳化 */
  sharpen?: number;

  /** 是否懶加載 */
  lazy?: boolean;

  /** 是否淡入效果 */
  fadeIn?: boolean;

  /** 是否顯示加載狀態 */
  showLoadingState?: boolean;

  /** 圖片類名 */
  imageClass?: string;

  /** 錯誤狀態類名 */
  errorClass?: string;

  /** 自定義樣式 */
  imageStyle?: CSSProperties;
}

const props = withDefaults(defineProps<Props>(), {
  format: "auto",
  fit: "scale-down",
  gravity: "auto",
  dpr: 1,
  generateSrcset: true,
  lazy: true,
  fadeIn: true,
  showLoadingState: false,
  imageClass: "",
  errorClass: "",
  imageStyle: () => ({}),
});

// ============================================================================
// 發射事件
// ============================================================================

const emit = defineEmits<{
  load: [event: Event];
  error: [event: Event];
  formatDetected: [format: ImageFormat];
}>();

// ============================================================================
// 圖片優化
// ============================================================================

const imageOptions = computed<ImageOptimizationOptions>(() => ({
  src: props.src,
  width: props.width,
  height: props.height,
  quality: props.quality,
  format: props.format,
  fit: props.fit,
  gravity: props.gravity,
  dpr: props.dpr,
  generateSrcset: props.generateSrcset,
  background: props.background,
  sharpen: props.sharpen,
}));

const {
  imageUrl: optimizedImageUrl,
  srcset: optimizedSrcset,
  sizes: optimizedSizes,
  detectedFormat,
  isLoading: optimizedIsLoading,
  error: optimizedError,
} = useOptimizedImage(imageOptions.value);

// ========================================
// 狀態管理
// ========================================

const localIsLoading = ref(true);
const localError = ref(false);

const isLoading = computed(() => {
  return localIsLoading.value || optimizedIsLoading.value;
});

const error = computed(() => {
  return localError.value || !!optimizedError.value;
});

// ========================================
// 計算屬性
// ========================================

/**
 * 最終圖片 URL
 */
const computedImageUrl = computed(() => {
  return optimizedImageUrl.value;
});

/**
 * 最終 srcset
 */
const computedSrcset = computed(() => {
  if (!props.generateSrcset) {
    return undefined;
  }
  return optimizedSrcset.value;
});

/**
 * 最終 sizes
 */
const computedSizes = computed(() => {
  if (!props.generateSrcset) {
    return undefined;
  }
  return optimizedSizes.value;
});

// ========================================
// 事件處理
// ========================================

const handleLoad = (event: Event) => {
  localIsLoading.value = false;
  emit("load", event);

  // 發射檢測到的格式
  if (detectedFormat.value) {
    emit("formatDetected", detectedFormat.value);
  }
};

const handleError = (event: Event) => {
  localIsLoading.value = false;
  localError.value = true;
  emit("error", event);
  console.error("Image failed to load:", computedImageUrl.value);
};
</script>

<style scoped>
.optimized-image {
  display: block;
  max-width: 100%;
}
</style>
