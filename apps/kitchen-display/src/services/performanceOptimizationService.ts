import { ref, computed, type App, type DirectiveBinding } from "vue";

/**
 * Sanitizes a URL string for safe use as an image src.
 * Returns a sanitized URL string, or null if the value is not allowed.
 * Only permits http(s) URLs and same-origin relative paths.
 */
function sanitizeImageSrc(src: string): string | null {
  // Relative paths starting with "/" but not "//" (protocol-relative)
  if (src.startsWith("/") && !src.startsWith("//")) {
    return new URL(src, window.location.origin).href;
  }

  try {
    const url = new URL(src);
    if (url.protocol === "https:" || url.protocol === "http:") {
      return url.href;
    }
    return null;
  } catch {
    return null;
  }
}

interface PerformanceMetrics {
  bundleSize: number;
  loadTime: number;
  memoryUsage: number;
  renderTime: number;
  resourceCount: number;
  cachedResources: number;
}

interface OptimizationConfig {
  enableLazyLoading: boolean;
  enableServiceWorker: boolean;
  enableResourceHints: boolean;
  enableImageOptimization: boolean;
  enableComponentCache: boolean;
}

class PerformanceOptimizationService {
  private metrics = ref<PerformanceMetrics>({
    bundleSize: 0,
    loadTime: 0,
    memoryUsage: 0,
    renderTime: 0,
    resourceCount: 0,
    cachedResources: 0,
  });

  private config = ref<OptimizationConfig>({
    enableLazyLoading: true,
    // Service worker only exists in production build (public/sw.js is not
    // shipped in dev). In dev, `/sw.js` falls through to SPA index.html and
    // the browser rejects registration with "unsupported MIME type (text/html)".
    enableServiceWorker: !import.meta.env.DEV,
    enableResourceHints: true,
    enableImageOptimization: true,
    enableComponentCache: true,
  });

  private componentCache = new Map<string, unknown>();

  constructor() {
    this.initializePerformanceMonitoring();
    this.setupLazyLoading();
    this.setupResourceHints();
  }

  // Performance Monitoring
  private initializePerformanceMonitoring(): void {
    if (typeof window === "undefined") return;

    // Monitor initial load performance
    window.addEventListener("load", () => {
      this.collectLoadMetrics();
    });

    // Monitor render performance
    this.setupRenderMetrics();
  }

  private collectLoadMetrics(): void {
    if (!performance || !performance.timing) return;

    const timing = performance.timing;
    const loadTime = timing.loadEventEnd - timing.navigationStart;

    this.metrics.value.loadTime = loadTime;

    // Get resource count
    const resources = performance.getEntriesByType("resource");
    this.metrics.value.resourceCount = resources.length;

    // Estimate bundle size from transferred bytes
    let totalSize = 0;
    resources.forEach((resource) => {
      if (
        "transferSize" in resource &&
        typeof resource.transferSize === "number"
      ) {
        totalSize += resource.transferSize;
      }
    });
    this.metrics.value.bundleSize = totalSize;
  }

  startMemoryMonitoring() {
    if (!performance.memory) return;

    const updateMemory = () => {
      this.metrics.value.memoryUsage = performance.memory?.usedJSHeapSize ?? 0;
    };

    updateMemory();
    const timer = setInterval(updateMemory, 30000);
    return () => clearInterval(timer);
  }

  private setupRenderMetrics(): void {
    if (!window.PerformanceObserver) return;

    const observer = new PerformanceObserver((list) => {
      const entries = list.getEntries();
      entries.forEach((entry) => {
        if (
          entry.entryType === "measure" &&
          entry.name.includes("vue-render")
        ) {
          this.metrics.value.renderTime = entry.duration;
        }
      });
    });

    observer.observe({ entryTypes: ["measure"] });
  }

  // Lazy Loading Implementation
  private setupLazyLoading(): void {
    if (!this.config.value.enableLazyLoading) return;

    this.setupIntersectionObserver();
    this.setupComponentLazyLoading();
  }

  private setupIntersectionObserver(): void {
    if (typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            const element = entry.target as HTMLElement;
            const lazyComponent = element.getAttribute("data-lazy-component");

            if (lazyComponent && !this.componentCache.has(lazyComponent)) {
              this.loadComponent(lazyComponent);
            }
          }
        });
      },
      { rootMargin: "50px" },
    );

    // Observe elements with data-lazy-component attribute
    document.addEventListener("DOMContentLoaded", () => {
      const lazyElements = document.querySelectorAll("[data-lazy-component]");
      lazyElements.forEach((element) => observer.observe(element));
    });
  }

  private setupComponentLazyLoading(): void {
    // Create a Vue plugin for lazy component loading
    const lazyComponentPlugin = {
      install: (app: App) => {
        app.directive("lazy-component", {
          mounted: (el: HTMLElement, binding: DirectiveBinding<string>) => {
            el.setAttribute("data-lazy-component", binding.value);
          },
        });
      },
    };

    // Store plugin reference for use in main.ts
    window.__lazyComponentPlugin = lazyComponentPlugin;
  }

  // Resource Hints and Preloading
  private setupResourceHints(): void {
    if (!this.config.value.enableResourceHints) return;

    this.addDNSPrefetch();
  }

  private addDNSPrefetch(): void {
    const domains = [
      "fonts.googleapis.com",
      "fonts.gstatic.com",
      // Add your API domains here
    ];

    domains.forEach((domain) => {
      const link = document.createElement("link");
      link.rel = "dns-prefetch";
      link.href = `//${domain}`;
      document.head.appendChild(link);
    });
  }

  // Component Cache Management
  async loadComponent(componentPath: string): Promise<unknown> {
    if (this.componentCache.has(componentPath)) {
      return this.componentCache.get(componentPath);
    }

    try {
      const component = await import(/* @vite-ignore */ componentPath);

      if (this.config.value.enableComponentCache) {
        this.componentCache.set(componentPath, component);
      }

      return component;
    } catch (error) {
      console.error(`Failed to load component: ${componentPath}`, error);
      throw error;
    }
  }

  // Image Optimization
  setupImageOptimization(): void {
    if (!this.config.value.enableImageOptimization) return;

    // Add intersection observer for lazy image loading
    const imageObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            const img = entry.target as HTMLImageElement;
            const src = img.getAttribute("data-src");

            const safeSrc = src ? sanitizeImageSrc(src) : null;
            if (safeSrc) {
              img.src = safeSrc;
              img.removeAttribute("data-src");
              imageObserver.unobserve(img);
            }
          }
        });
      },
      { rootMargin: "50px" },
    );

    // Observe all images with data-src
    document.addEventListener("DOMContentLoaded", () => {
      const lazyImages = document.querySelectorAll("img[data-src]");
      lazyImages.forEach((img) => imageObserver.observe(img));
    });
  }

  // Service Worker Registration
  async registerServiceWorker(): Promise<void> {
    if (
      !this.config.value.enableServiceWorker ||
      !("serviceWorker" in navigator)
    ) {
      return;
    }

    try {
      const registration = await navigator.serviceWorker.register("/sw.js");
      console.log("Service Worker registered:", registration);
    } catch (error) {
      console.error("Service Worker registration failed:", error);
    }
  }

  // Bundle Analysis
  analyzeBundlePerformance(): {
    score: number;
    recommendations: string[];
    metrics: PerformanceMetrics;
  } {
    const metrics = this.metrics.value;
    const recommendations: string[] = [];
    let score = 100;

    // Bundle size analysis
    if (metrics.bundleSize > 1024 * 1024) {
      // 1MB
      score -= 20;
      recommendations.push("考慮進一步分割代碼包，當前大小超過 1MB");
    }

    // Load time analysis
    if (metrics.loadTime > 3000) {
      // 3 seconds
      score -= 25;
      recommendations.push("加載時間過長，建議優化關鍵資源載入");
    }

    // Memory usage analysis
    if (metrics.memoryUsage > 50 * 1024 * 1024) {
      // 50MB
      score -= 15;
      recommendations.push("內存使用過高，考慮清理未使用的組件");
    }

    // Resource count analysis
    if (metrics.resourceCount > 100) {
      score -= 10;
      recommendations.push("資源文件過多，考慮合併或延遲載入");
    }

    // Render time analysis
    if (metrics.renderTime > 16) {
      // 60fps threshold
      score -= 10;
      recommendations.push("渲染時間過長，優化組件渲染邏輯");
    }

    return {
      score: Math.max(0, score),
      recommendations,
      metrics,
    };
  }

  // Configuration Management
  updateConfig(newConfig: Partial<OptimizationConfig>): void {
    this.config.value = { ...this.config.value, ...newConfig };
    localStorage.setItem(
      "performance-config",
      JSON.stringify(this.config.value),
    );
  }

  // Getters
  get performanceMetrics() {
    return computed(() => this.metrics.value);
  }

  get optimizationConfig() {
    return computed(() => this.config.value);
  }

  get cacheStats() {
    return computed(() => ({
      componentsCached: this.componentCache.size,
    }));
  }
}

export const performanceOptimizationService =
  new PerformanceOptimizationService();
export type { PerformanceMetrics, OptimizationConfig };
