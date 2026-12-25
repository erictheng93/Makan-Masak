import { createApp } from "vue";
import { createPinia } from "pinia";
import { VueQueryPlugin } from "@tanstack/vue-query";
import Toast from "vue-toastification";
import { skipRepeatedToast } from "@makanmasak/shared/utils/toast";
import { registerSW } from "virtual:pwa-register";
import "vue-toastification/dist/index.css";

import App from "./App.vue";
import router from "./router";
import { setupI18n } from "./i18n";
import { prefetchMenuOnNavigation } from "./services/prefetchMenu";
import { queryClient } from "./services/queryClient";
import "./assets/css/main.css";
import { initTheme } from "@makanmasak/shared/composables/useTheme";
import { cleanupLegacyPWAStorage } from "./utils/legacy-pwa-storage-cleanup";

// A fresh worker claims this tab under `autoUpdate`; reload its document so
// returning diners do not complete a meal on the prior deployment.
registerSW({ immediate: true });

initTheme();

const app = createApp(App);

// Pinia store
app.use(createPinia());

// Vue Router. The guard goes first: installing starts the first navigation.
prefetchMenuOnNavigation(router);
app.use(router);

// Vue I18n for internationalization
const localeReady = setupI18n(app);

// Vue Query for API state management
app.use(VueQueryPlugin, { queryClient });

// Toast notifications
app.use(Toast, {
  filterBeforeCreate: skipRepeatedToast,
  position: "top-center",
  timeout: 3000,
  closeOnClick: true,
  pauseOnFocusLoss: true,
  pauseOnHover: true,
  draggable: true,
  draggablePercent: 0.6,
  showCloseButtonOnHover: false,
  hideProgressBar: false,
  closeButton: "button",
  icon: true,
  rtl: false,
});

void localeReady.then(() => app.mount("#app"));

void cleanupLegacyPWAStorage();
