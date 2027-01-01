<template>
  <div ref="root" class="ui-page">
    <header class="ui-page-heading">
      <div>
        <h1>{{ t("settings.title") }}</h1>
        <p>{{ t("settings.subtitle") }}</p>
      </div>
    </header>

    <div
      class="flex min-w-0 flex-col gap-4 lg:grid lg:grid-cols-[13rem_minmax(0,46rem)] lg:items-start lg:gap-6"
    >
      <nav
        :class="isCompact ? 'ui-tabs' : 'sticky top-0 space-y-1'"
        :aria-label="t('settings.sections')"
      >
        <button
          v-for="tab in tabs"
          :key="tab.id"
          type="button"
          :class="{ 'ui-nav-item': !isCompact }"
          :aria-current="activeTab === tab.id ? 'page' : undefined"
          :data-testid="`settings-tab-${tab.id}`"
          @click="openTab(tab.id)"
        >
          {{ tab.name }}
        </button>
      </nav>

      <div class="min-w-0">
        <div
          v-if="loadState === 'loading' && isFormTab"
          class="ui-panel space-y-4 p-4 sm:p-6"
          aria-busy="true"
        >
          <div v-for="i in 5" :key="i" class="ui-skeleton h-11" />
        </div>
        <LoadError
          v-else-if="loadState === 'error' && isFormTab"
          class="ui-panel"
          data-testid="settings-load-error"
          :title="t('settings.loadFailed')"
          @retry="loadSettings"
        />

        <div v-show="activeTab === 'security'" class="ui-page mb-6">
          <ChangePasswordCard />
          <SignInMethodsCard v-if="authStore.user?.role === UserRole.OWNER" />
        </div>

        <!-- One form across four sections: it keeps what was typed while the
             owner moves between them, and one button saves it all. -->
        <div
          v-show="loadState === 'ready' && isFormTab"
          class="ui-page"
          :class="{ 'mb-6': activeTab === 'general' }"
        >
          <div v-show="activeTab === 'general'" class="ui-page">
            <section class="ui-panel space-y-4 p-4 sm:p-6">
              <h2 class="text-base font-semibold">
                {{ t("settings.general.restaurantInfo") }}
              </h2>
              <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label class="label" for="settings-name">
                    {{ t("settings.general.restaurantName") }}
                  </label>
                  <input
                    id="settings-name"
                    v-model="settings.restaurant.name"
                    data-testid="settings-restaurant-name"
                    type="text"
                    class="w-full"
                    :aria-invalid="!!fieldErrors['name']"
                  />
                  <p v-if="fieldErrors['name']" class="ui-field-error">
                    {{ fieldErrors["name"] }}
                  </p>
                </div>
                <div>
                  <label class="label" for="settings-phone">
                    {{ t("settings.general.contactPhone") }}
                  </label>
                  <input
                    id="settings-phone"
                    v-model="settings.restaurant.phone"
                    type="tel"
                    class="w-full"
                    :aria-invalid="!!fieldErrors['phone']"
                  />
                  <p v-if="fieldErrors['phone']" class="ui-field-error">
                    {{ fieldErrors["phone"] }}
                  </p>
                </div>
              </div>
              <div>
                <label class="label" for="settings-address">
                  {{ t("settings.general.restaurantAddress") }}
                </label>
                <textarea
                  id="settings-address"
                  v-model="settings.restaurant.address"
                  rows="2"
                  :placeholder="
                    t('settings.general.restaurantAddressPlaceholder')
                  "
                  class="w-full"
                  :aria-invalid="!!fieldErrors['address']"
                />
                <p v-if="fieldErrors['address']" class="ui-field-error">
                  {{ fieldErrors["address"] }}
                </p>
                <p
                  v-if="hasTemporaryAddress"
                  class="mt-1 text-xs text-ios-orange"
                >
                  {{ t("settings.general.onboardingPlaceholderHint") }}
                </p>
              </div>
              <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label class="label" for="settings-city">
                    {{ t("settings.general.city") }}
                  </label>
                  <input
                    id="settings-city"
                    v-model="settings.restaurant.city"
                    data-testid="settings-city"
                    type="text"
                    maxlength="50"
                    :placeholder="t('settings.general.cityPlaceholder')"
                    class="w-full"
                    :aria-invalid="!!fieldErrors['city']"
                  />
                  <p v-if="fieldErrors['city']" class="ui-field-error">
                    {{ fieldErrors["city"] }}
                  </p>
                </div>
                <div>
                  <label class="label" for="settings-district">
                    {{ t("settings.general.district") }}
                  </label>
                  <input
                    id="settings-district"
                    v-model="settings.restaurant.district"
                    data-testid="settings-district"
                    type="text"
                    maxlength="50"
                    required
                    :aria-invalid="!settings.restaurant.district.trim()"
                    :aria-describedby="
                      !settings.restaurant.district.trim()
                        ? 'settings-district-error'
                        : undefined
                    "
                    :placeholder="t('settings.general.districtPlaceholder')"
                    class="w-full"
                  />
                  <p v-if="fieldErrors.district" class="ui-field-error">
                    {{ fieldErrors.district }}
                  </p>
                  <p
                    v-if="!settings.restaurant.district.trim()"
                    id="settings-district-error"
                    class="ui-field-error"
                  >
                    {{ t("settings.general.districtRequired") }}
                  </p>
                  <p
                    v-else-if="hasTemporaryDistrict"
                    class="mt-1 text-xs text-ios-orange"
                  >
                    {{ t("settings.general.onboardingPlaceholderHint") }}
                  </p>
                </div>
              </div>
              <fieldset>
                <legend class="label">
                  {{ t("settings.general.businessHours") }}
                </legend>
                <div class="flex items-center gap-2">
                  <input
                    v-model="settings.restaurant.openTime"
                    type="time"
                    class="min-w-0"
                    :aria-label="t('settings.general.openTime')"
                  />
                  <span class="text-sm text-ios-secondary">
                    {{ t("settings.general.to") }}
                  </span>
                  <input
                    v-model="settings.restaurant.closeTime"
                    type="time"
                    class="min-w-0"
                    :aria-label="t('settings.general.closeTime')"
                  />
                </div>
              </fieldset>
              <div>
                <label class="label" for="settings-timezone">
                  {{ t("settings.general.timezone") }}
                </label>
                <!-- Honoured again as of #329: the choice here is stored on
                     `restaurants.timezone` and every business-day bucket
                     derives its SQL offset from it. Only fixed-offset zones
                     are listed -- SQLite takes a constant date modifier, so a
                     zone whose offset moves twice a year would bucket half its
                     year into the wrong day. -->
                <select
                  id="settings-timezone"
                  v-model="settings.restaurant.timezone"
                  data-testid="settings-timezone"
                  class="w-full"
                >
                  <option
                    v-for="(key, zone) in TIMEZONES"
                    :key="zone"
                    :value="zone"
                  >
                    {{ t(`settings.general.timezones.${key}`) }}
                  </option>
                </select>
              </div>
            </section>

            <section class="ui-panel space-y-4 p-4 sm:p-6">
              <h2 class="text-base font-semibold">
                {{ t("settings.general.systemPreferences") }}
              </h2>
              <div>
                <label class="label" for="settings-language">
                  {{ t("settings.general.language") }}
                </label>
                <select
                  id="settings-language"
                  v-model="settings.system.language"
                  class="w-full"
                >
                  <option
                    v-for="(name, code) in LANGUAGES"
                    :key="code"
                    :value="code"
                  >
                    {{ name }}
                  </option>
                </select>
                <p class="mt-1 text-xs text-ios-secondary">
                  {{ t("settings.general.languageDesc") }}
                </p>
              </div>
              <div>
                <label class="label" for="settings-currency">
                  {{ t("settings.general.currency") }}
                </label>
                <select
                  id="settings-currency"
                  v-model="settings.system.currency"
                  data-testid="settings-currency"
                  class="w-full"
                >
                  <option
                    v-for="code in ['MYR', 'TWD', 'VND']"
                    :key="code"
                    :value="code"
                  >
                    {{ t(`settings.general.currencies.${code.toLowerCase()}`) }}
                  </option>
                </select>
                <p class="mt-1 text-xs text-ios-secondary">
                  {{ t("settings.general.currencyDesc") }}
                </p>
              </div>
              <div>
                <label class="label" for="settings-logout">
                  {{ t("settings.general.autoLogout") }}
                </label>
                <select
                  id="settings-logout"
                  v-model.number="settings.system.autoLogoutMinutes"
                  class="w-full"
                >
                  <option
                    v-for="(key, minutes) in LOGOUT_OPTIONS"
                    :key="minutes"
                    :value="Number(minutes)"
                  >
                    {{ t(`settings.general.${key}`) }}
                  </option>
                </select>
                <p class="mt-1 text-xs text-ios-secondary">
                  {{ t("settings.general.autoLogoutDesc") }}
                </p>
              </div>
            </section>
          </div>
          <div v-show="activeTab === 'orders'" class="ui-page">
            <section class="ui-panel p-4 sm:p-6">
              <h2 class="text-base font-semibold">
                {{ t("settings.orders.title") }}
              </h2>

              <div class="mt-1 divide-y divide-ios-separator">
                <SettingSwitch
                  v-model="settings.orders.acceptGuestOrders"
                  :label="t('settings.orders.acceptGuestOrders')"
                  :hint="t('settings.orders.acceptGuestOrdersDesc')"
                  data-testid="settings-accept-guest-orders"
                />
                <SettingSwitch
                  v-model="settings.orders.autoConfirm"
                  :label="t('settings.orders.autoConfirm')"
                  :hint="t('settings.orders.autoConfirmDesc')"
                  data-testid="settings-auto-confirm"
                />
                <SettingSwitch
                  v-model="settings.orders.preparationTimeAlert"
                  :label="t('settings.orders.prepTimeAlert')"
                  :hint="t('settings.orders.prepTimeAlertDesc')"
                />
                <div class="space-y-4 py-4">
                  <div>
                    <label class="label" for="settings-default-prep">
                      {{ t("settings.orders.defaultPrepTime") }}
                    </label>
                    <div class="flex items-center gap-2">
                      <input
                        id="settings-default-prep"
                        v-model.number="settings.orders.defaultPreparationTime"
                        type="number"
                        min="5"
                        max="60"
                        class="w-28"
                      />
                    </div>
                  </div>
                </div>
                <SettingSwitch
                  v-model="settings.orders.minimumOrderEnabled"
                  :label="t('settings.orders.enableMinOrder')"
                  :hint="t('settings.orders.enableMinOrderDesc')"
                  data-testid="settings-min-order-enabled"
                />
                <div v-show="settings.orders.minimumOrderEnabled" class="py-4">
                  <label class="label" for="settings-min-order">
                    {{ t("settings.orders.minOrderAmount") }} ({{
                      settings.system.currency
                    }})
                  </label>
                  <div class="flex items-center gap-2">
                    <span
                      class="text-sm text-ios-secondary"
                      data-testid="settings-min-order-currency"
                      >{{ formCurrencySymbol }}</span
                    >
                    <input
                      id="settings-min-order"
                      v-model.number="settings.orders.minimumOrderAmount"
                      data-testid="settings-min-order-amount"
                      type="number"
                      min="0"
                      :step="formCurrencyStep"
                      class="w-32"
                      :placeholder="formCurrencyPlaceholder"
                      :aria-invalid="!!fieldErrors['settings.minOrderAmount']"
                    />
                  </div>
                  <p
                    v-if="fieldErrors['settings.minOrderAmount']"
                    class="ui-field-error"
                  >
                    {{ fieldErrors["settings.minOrderAmount"] }}
                  </p>
                  <p class="mt-1 text-xs text-ios-secondary">
                    {{ t("settings.orders.minOrderHint") }}
                    {{ t("settings.orders.minOrderWarning") }}
                  </p>
                </div>
                <div class="grid grid-cols-1 gap-4 py-4 sm:grid-cols-2">
                  <div>
                    <label class="label" for="settings-tax">
                      {{ t("settings.orders.taxRate") }}
                    </label>
                    <div class="flex items-center gap-2">
                      <input
                        id="settings-tax"
                        v-model.number="settings.orders.taxRatePercent"
                        data-testid="settings-tax-rate"
                        type="number"
                        min="0"
                        max="100"
                        step="0.1"
                        class="w-28"
                        :aria-invalid="!!fieldErrors['settings.taxRate']"
                      />
                      <span class="text-sm text-ios-secondary">%</span>
                    </div>
                    <p
                      v-if="fieldErrors['settings.taxRate']"
                      class="ui-field-error"
                    >
                      {{ fieldErrors["settings.taxRate"] }}
                    </p>
                    <p class="mt-1 text-xs text-ios-secondary">
                      {{ t("settings.orders.taxRateHint") }}
                    </p>
                  </div>
                  <div>
                    <label class="label" for="settings-service-charge">
                      {{ t("settings.orders.serviceChargeRate") }}
                    </label>
                    <div class="flex items-center gap-2">
                      <input
                        id="settings-service-charge"
                        v-model.number="
                          settings.orders.serviceChargeRatePercent
                        "
                        data-testid="settings-service-charge-rate"
                        type="number"
                        min="0"
                        max="100"
                        step="0.1"
                        class="w-28"
                        :aria-invalid="
                          !!fieldErrors['settings.serviceChargeRate']
                        "
                      />
                      <span class="text-sm text-ios-secondary">%</span>
                    </div>
                    <p
                      v-if="fieldErrors['settings.serviceChargeRate']"
                      class="ui-field-error"
                    >
                      {{ fieldErrors["settings.serviceChargeRate"] }}
                    </p>
                    <p class="mt-1 text-xs text-ios-secondary">
                      {{ t("settings.orders.serviceChargeHint") }}
                    </p>
                  </div>
                </div>
                <SettingSwitch
                  v-model="settings.orders.serviceChargeOnTakeaway"
                  data-testid="settings-service-charge-on-takeaway"
                  :label="t('settings.orders.serviceChargeOnTakeaway')"
                />
                <SettingSwitch
                  v-model="settings.orders.serviceChargeOnDelivery"
                  data-testid="settings-service-charge-on-delivery"
                  :label="t('settings.orders.serviceChargeOnDelivery')"
                />
                <div class="pt-4">
                  <label class="label" for="settings-retention">
                    {{ t("settings.orders.retentionDays") }}
                  </label>
                  <select
                    id="settings-retention"
                    v-model.number="settings.orders.retentionDays"
                    class="w-48"
                  >
                    <option value="30">30 {{ t("settings.days") }}</option>
                    <option value="90">90 {{ t("settings.days") }}</option>
                    <option value="180">180 {{ t("settings.days") }}</option>
                    <option value="365">1 {{ t("settings.year") }}</option>
                  </select>
                </div>
              </div>
            </section>
            <section class="ui-panel p-4 sm:p-6">
              <h2 class="text-base font-semibold">
                {{ t("settings.delivery.title") }}
              </h2>
              <p class="mt-1 text-sm text-ios-secondary">
                {{ t("settings.delivery.subtitle") }}
              </p>
              <div class="mt-1 divide-y divide-ios-separator">
                <SettingSwitch
                  v-model="deliverySettings.enableDineIn"
                  :label="t('settings.delivery.enableDineIn')"
                  :hint="t('settings.delivery.enableDineInDesc')"
                />
                <SettingSwitch
                  v-model="deliverySettings.enableTakeaway"
                  :label="t('settings.delivery.enableTakeaway')"
                  :hint="t('settings.delivery.enableTakeawayDesc')"
                />
                <SettingSwitch
                  v-model="deliverySettings.enableDelivery"
                  :label="t('settings.delivery.enableDelivery')"
                  :hint="t('settings.delivery.enableDeliveryDesc')"
                />
                <div class="py-4">
                  <label class="label" for="settings-delivery-fee">
                    {{ t("settings.delivery.deliveryFee") }}
                  </label>
                  <div class="flex items-center gap-2">
                    <span
                      class="text-sm text-ios-secondary"
                      data-testid="settings-delivery-fee-currency"
                      >{{ formCurrencySymbol }}</span
                    >
                    <input
                      id="settings-delivery-fee"
                      v-model.number="deliverySettings.deliveryFee"
                      data-testid="settings-delivery-fee"
                      type="number"
                      min="0"
                      :step="formCurrencyStep"
                      :placeholder="formCurrencyPlaceholder"
                      class="w-32"
                      :aria-invalid="!!fieldErrors['settings.deliveryFee']"
                    />
                  </div>
                  <p
                    v-if="fieldErrors['settings.deliveryFee']"
                    class="ui-field-error"
                  >
                    {{ fieldErrors["settings.deliveryFee"] }}
                  </p>
                  <p class="mt-1 text-xs text-ios-secondary">
                    {{ t("settings.delivery.freeDeliveryHint") }}
                  </p>
                </div>
                <div
                  class="pt-4"
                  role="group"
                  aria-labelledby="settings-prep-label"
                >
                  <p id="settings-prep-label" class="label">
                    {{ t("settings.delivery.estimatedPrepTime") }}
                  </p>
                  <div class="flex items-center gap-2">
                    <input
                      v-model.number="deliverySettings.estimatedPrepTimeMin"
                      type="number"
                      min="1"
                      max="120"
                      class="w-20"
                      :aria-label="t('settings.delivery.prepMin')"
                      :aria-invalid="
                        !!fieldErrors['settings.estimatedPrepTimeMin']
                      "
                    />
                    <span class="text-sm text-ios-secondary">~</span>
                    <input
                      v-model.number="deliverySettings.estimatedPrepTimeMax"
                      type="number"
                      min="1"
                      max="120"
                      class="w-20"
                      :aria-label="t('settings.delivery.prepMax')"
                      :aria-invalid="
                        !!fieldErrors['settings.estimatedPrepTimeMax']
                      "
                    />
                    <span class="text-sm text-ios-secondary">
                      {{ t("settings.minutes") }}
                    </span>
                  </div>
                  <p
                    v-if="
                      fieldErrors['settings.estimatedPrepTimeMin'] ||
                      fieldErrors['settings.estimatedPrepTimeMax']
                    "
                    class="ui-field-error"
                  >
                    {{
                      fieldErrors["settings.estimatedPrepTimeMin"] ||
                      fieldErrors["settings.estimatedPrepTimeMax"]
                    }}
                  </p>
                </div>
              </div>
            </section>
            <section class="ui-panel p-4 sm:p-6">
              <h2 class="text-base font-semibold">
                {{ t("settings.tables.title") }}
              </h2>

              <div class="mt-1 divide-y divide-ios-separator">
                <div class="py-4">
                  <label class="label" for="settings-table-prefix">
                    {{ t("settings.tables.prefix") }}
                  </label>
                  <input
                    id="settings-table-prefix"
                    v-model="settings.tables.prefix"
                    type="text"
                    maxlength="5"
                    class="w-28"
                    placeholder="T"
                  />
                </div>
                <SettingSwitch
                  v-model="settings.tables.autoClean"
                  :label="t('settings.tables.autoClean')"
                  :hint="t('settings.tables.autoCleanDesc')"
                />
                <div class="pt-4">
                  <div>
                    <label class="label" for="settings-clean-delay">
                      {{ t("settings.tables.cleanDelay") }}
                    </label>
                    <div class="flex items-center gap-2">
                      <input
                        id="settings-clean-delay"
                        v-model.number="settings.tables.cleanDelay"
                        type="number"
                        min="0"
                        max="30"
                        class="w-28"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </section>
          </div>
          <div v-show="activeTab === 'notifications'" class="ui-page">
            <section class="ui-panel p-4 sm:p-6">
              <h2 class="text-base font-semibold">
                {{ t("settings.notifications.soundTitle") }}
              </h2>

              <div class="mt-1 divide-y divide-ios-separator">
                <SettingSwitch
                  v-model="settings.notifications.sound.enabled"
                  :label="t('settings.notifications.enableSound')"
                  :hint="t('settings.notifications.enableSoundDesc')"
                />
                <div v-if="settings.notifications.sound.enabled" class="py-4">
                  <label class="label" for="settings-volume">
                    {{ t("settings.notifications.volume") }}
                    <span class="text-ios-secondary">
                      {{ settings.notifications.sound.volume }}%
                    </span>
                  </label>
                  <input
                    id="settings-volume"
                    v-model.number="settings.notifications.sound.volume"
                    type="range"
                    min="0"
                    max="100"
                    class="w-full"
                  />
                </div>
                <div class="grid grid-cols-1 gap-4 pt-4 sm:grid-cols-2">
                  <div>
                    <label class="label" for="settings-sound-new">
                      {{ t("settings.notifications.newOrderSound") }}
                    </label>
                    <select
                      id="settings-sound-new"
                      v-model="settings.notifications.sound.newOrder"
                      class="w-full"
                    >
                      <option
                        v-for="sound in [
                          'bell',
                          'chime',
                          'notification',
                          'custom',
                        ]"
                        :key="sound"
                        :value="sound"
                      >
                        {{ t(`settings.notifications.sounds.${sound}`) }}
                      </option>
                    </select>
                  </div>
                  <div>
                    <label class="label" for="settings-sound-done">
                      {{ t("settings.notifications.completeSound") }}
                    </label>
                    <select
                      id="settings-sound-done"
                      v-model="settings.notifications.sound.complete"
                      class="w-full"
                    >
                      <option
                        v-for="sound in ['success', 'ding', 'chime', 'custom']"
                        :key="sound"
                        :value="sound"
                      >
                        {{ t(`settings.notifications.sounds.${sound}`) }}
                      </option>
                    </select>
                  </div>
                </div>
              </div>
            </section>
            <section class="ui-panel p-4 sm:p-6">
              <h2 class="text-base font-semibold">
                {{ t("settings.notifications.desktopTitle") }}
              </h2>

              <div class="mt-1 divide-y divide-ios-separator">
                <SettingSwitch
                  v-model="settings.notifications.desktop.enabled"
                  :label="t('settings.notifications.enableDesktop')"
                  :hint="t('settings.notifications.enableDesktopDesc')"
                />
                <div v-if="settings.notifications.desktop.enabled" class="pt-4">
                  <div>
                    <label class="label" for="settings-duration">
                      {{ t("settings.notifications.duration") }}
                    </label>
                    <div class="flex items-center gap-2">
                      <input
                        id="settings-duration"
                        v-model.number="settings.notifications.desktop.duration"
                        type="number"
                        min="3"
                        max="30"
                        class="w-28"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </section>
          </div>
          <div v-show="activeTab === 'security'" class="ui-page">
            <section class="ui-panel p-4 sm:p-6">
              <h2 class="text-base font-semibold">
                {{ t("settings.security.passwordTitle") }}
              </h2>

              <div class="mt-1 divide-y divide-ios-separator">
                <div class="py-4">
                  <div>
                    <label class="label" for="settings-min-length">
                      {{ t("settings.security.minLength") }}
                    </label>
                    <div class="flex items-center gap-2">
                      <input
                        id="settings-min-length"
                        v-model.number="settings.security.password.minLength"
                        data-testid="settings-password-min-length"
                        type="number"
                        min="6"
                        max="32"
                        class="w-28"
                      />
                    </div>
                  </div>
                </div>
                <SettingSwitch
                  v-model="settings.security.password.requireNumbers"
                  :label="t('settings.security.requireNumbers')"
                  :hint="t('settings.security.requireNumbersDesc')"
                />
                <SettingSwitch
                  v-model="settings.security.password.requireSymbols"
                  :label="t('settings.security.requireSymbols')"
                  :hint="t('settings.security.requireSymbolsDesc')"
                />
                <div class="pt-4">
                  <label class="label" for="settings-expire">
                    {{ t("settings.security.expireDays") }}
                  </label>
                  <select
                    id="settings-expire"
                    v-model.number="settings.security.password.expireDays"
                    class="w-48"
                  >
                    <option value="0">
                      {{ t("settings.security.neverExpire") }}
                    </option>
                    <option value="30">30 {{ t("settings.days") }}</option>
                    <option value="60">60 {{ t("settings.days") }}</option>
                    <option value="90">90 {{ t("settings.days") }}</option>
                    <option value="180">180 {{ t("settings.days") }}</option>
                  </select>
                </div>
              </div>
            </section>
            <section class="ui-panel p-4 sm:p-6">
              <h2 class="text-base font-semibold">
                {{ t("settings.security.loginTitle") }}
              </h2>

              <div class="mt-1 divide-y divide-ios-separator">
                <div class="grid grid-cols-1 gap-4 py-4 sm:grid-cols-2">
                  <div>
                    <label class="label" for="settings-max-attempts">
                      {{ t("settings.security.maxAttempts") }}
                    </label>
                    <div class="flex items-center gap-2">
                      <input
                        id="settings-max-attempts"
                        v-model.number="settings.security.login.maxAttempts"
                        type="number"
                        min="3"
                        max="10"
                        class="w-28"
                      />
                    </div>
                  </div>
                  <div>
                    <label class="label" for="settings-lockout">
                      {{ t("settings.security.lockoutMinutes") }}
                    </label>
                    <div class="flex items-center gap-2">
                      <input
                        id="settings-lockout"
                        v-model.number="settings.security.login.lockoutMinutes"
                        type="number"
                        min="5"
                        max="120"
                        class="w-28"
                      />
                    </div>
                  </div>
                </div>
                <SettingSwitch
                  v-model="settings.security.login.logActivity"
                  :label="t('settings.security.logActivity')"
                  :hint="t('settings.security.logActivityDesc')"
                />
              </div>
            </section>
          </div>

          <button
            v-if="loadState === 'ready'"
            type="button"
            class="btn-ghost btn-sm self-end"
            data-testid="settings-reset"
            @click="resetToDefaults"
          >
            {{ t("settings.resetDefaults") }}
          </button>

          <SettingsSaveBar
            v-if="loadState === 'ready'"
            :dirty="isDirty"
            :saving="isSavingSettings"
            :label="t('settings.saveSettings')"
            testid="settings-save"
            @save="saveSettings"
          />
        </div>

        <!-- Saves on its own, so it sits outside the shared form. -->
        <StaffLoginLinkCard
          v-if="
            loadState === 'ready' &&
            authStore.user?.role === UserRole.OWNER &&
            authStore.restaurantId
          "
          v-show="activeTab === 'general'"
          ref="staffLoginSection"
          :restaurant-id="authStore.restaurantId"
          :login-slug="staffLoginSlug"
          @saved="(slug) => (staffLoginSlug = slug)"
        />

        <MarketSettings
          v-show="activeTab === 'markets'"
          :restaurant-id="authStore.restaurantId"
          :shop="marketShop"
        />

        <div v-show="activeTab === 'contact'" class="ui-page">
          <ContactProfileSettings
            ref="contactSection"
            :restaurant-id="authStore.restaurantId"
            @change="(counts) => (contactCounts = counts)"
          />
          <div
            ref="serviceItemsSection"
            data-testid="settings-service-items-section"
            class="ui-page"
          >
            <RestaurantServiceItemsManager
              :restaurant-id="authStore.restaurantId"
              :is-market-service-gap-context="isMarketServiceGapContext"
              :market-gap-name="marketServiceGapName"
              :market-gap-slug="marketServiceGapSlug"
              :market-gap-area-city="marketServiceGapAreaCity"
              :market-gap-area-district="marketServiceGapAreaDistrict"
              @changed="bookingSlots?.loadData()"
            />
            <ServiceBookingSlotsManager
              ref="bookingSlots"
              :restaurant-id="authStore.restaurantId"
            />
          </div>
        </div>

        <ShopQrSettings
          v-show="activeTab === 'qrcode'"
          ref="shopSection"
          :restaurant-id="authStore.restaurantId"
          :can-enable="canEnableShopMode"
          @change="(shop) => (shopQr = shop)"
        />

        <!-- Mounted on first visit, then kept so typed text survives. -->
        <IntegrationsSettings
          v-if="opened.has('integrations') && !isDisabled('integrations')"
          v-show="activeTab === 'integrations'"
        />
        <ShopWalletSettings
          v-if="opened.has('payments') && !isDisabled('shopPayments')"
          v-show="activeTab === 'payments'"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import {
  computed,
  nextTick,
  ref,
  reactive,
  toRaw,
  onMounted,
  onBeforeUnmount,
  watch,
} from "vue";
import { onBeforeRouteLeave, useRoute, useRouter } from "vue-router";
import ChangePasswordCard from "@/components/settings/ChangePasswordCard.vue";
import SignInMethodsCard from "@/components/settings/SignInMethodsCard.vue";
import { useFeatureAvailability } from "@/composables/useFeatureAvailability";
import IntegrationsSettings from "@/components/settings/IntegrationsSettings.vue";
import StaffLoginLinkCard from "@/components/settings/StaffLoginLinkCard.vue";
import { UserRole } from "@/types";
import ShopWalletSettings from "@/components/settings/ShopWalletSettings.vue";
import RestaurantServiceItemsManager from "@/components/settings/RestaurantServiceItemsManager.vue";
import ServiceBookingSlotsManager from "@/components/settings/ServiceBookingSlotsManager.vue";
import ContactProfileSettings from "@/components/settings/ContactProfileSettings.vue";
import MarketSettings from "@/components/settings/MarketSettings.vue";
import SettingSwitch from "@/components/settings/SettingSwitch.vue";
import SettingsSaveBar from "@/components/settings/SettingsSaveBar.vue";
import ShopQrSettings from "@/components/settings/ShopQrSettings.vue";
import { useIsCompactViewport } from "@/composables/useIsCompactViewport";
import { useI18n } from "@/i18n";
import { useToast } from "vue-toastification";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import LoadError from "@makanmasak/shared/components/LoadError.vue";
import { useAuthStore } from "@/stores/auth";
import { api } from "@/services/api";
import { setRestaurantCurrency } from "@/composables/useCurrency";
import { parseApiError } from "@/composables/useAsyncAction";
import type { CurrencyCode } from "@makanmasak/shared-types";
import {
  getCurrencySymbol,
  getCurrencyConfig,
  isCurrencyAlignedCents,
  normalizeCurrencyCode,
  DEFAULT_CURRENCY,
} from "@makanmasak/utils";

/**
 * The currency a shop with no saved `settings.currency` is shown in, from the
 * restaurant's business timezone. Guessing a fixed code here is how a new
 * Taichung shop got saved as MYR on its first settings save (#394).
 */
const CURRENCY_BY_TIMEZONE: Record<string, CurrencyCode> = {
  "Asia/Taipei": "TWD",
  "Asia/Kuala_Lumpur": "MYR",
  "Asia/Ho_Chi_Minh": "VND",
};

const { t } = useI18n();
const toast = useToast();
const { confirm: confirmModal } = useConfirmModal();
const authStore = useAuthStore();
const route = useRoute();
const router = useRouter();
const isCompact = useIsCompactViewport();

const LANGUAGES = {
  "zh-TW": "繁體中文",
  "zh-CN": "简体中文",
  "en-US": "English",
  "ja-JP": "日本語",
  "vi-VN": "Tiếng Việt",
  "id-ID": "Bahasa Indonesia",
};
const LOGOUT_OPTIONS = {
  30: "minutes30",
  60: "hour1",
  120: "hours2",
  240: "hours4",
  0: "neverLogout",
};
const TIMEZONES = {
  "Asia/Taipei": "taiwan",
  "Asia/Kuala_Lumpur": "malaysia",
  "Asia/Singapore": "singapore",
  "Asia/Shanghai": "china",
  "Asia/Tokyo": "japan",
  "Asia/Ho_Chi_Minh": "vietnam",
  "Asia/Jakarta": "indonesia",
};

const { isDisabled } = useFeatureAvailability();
const tabIds = [
  "general",
  "markets",
  "contact",
  "orders",
  "qrcode",
  "notifications",
  "security",
  "integrations",
  "payments",
];
const tabs = computed(() =>
  tabIds
    .filter((id) =>
      id === "integrations"
        ? !isDisabled("integrations")
        : id !== "payments" || !isDisabled("shopPayments"),
    )
    .map((id) => ({ id, name: t(`settings.tabs.${id}`) })),
);
const activeTab = ref(
  typeof route.query.tab === "string" && tabIds.includes(route.query.tab)
    ? route.query.tab
    : "general",
);
/** The sections that share the restaurant form and its save button. */
const isFormTab = computed(() =>
  ["general", "orders", "notifications", "security"].includes(activeTab.value),
);
const opened = reactive(new Set<string>());
watch(activeTab, (id) => opened.add(id), { immediate: true });
watch(
  activeTab,
  async (id) => {
    if (!isCompact.value) return;
    await nextTick();
    document
      .querySelector(`[data-testid="settings-tab-${id}"]`)
      ?.scrollIntoView?.({ block: "nearest", inline: "center" });
  },
  { immediate: true },
);
function openTab(id: string) {
  activeTab.value = id;
  router.replace({ query: { ...route.query, tab: id, section: undefined } });
}
const root = ref<HTMLElement>();
const serviceItemsSection = ref<HTMLElement | null>(null);
const isSavingSettings = ref(false);
const isMarketServiceGapContext = computed(
  () => route.query.source === "market-gap" && route.query.gap === "services",
);
const marketServiceGapName = computed(() =>
  firstQueryString(route.query.marketName),
);
const marketServiceGapSlug = computed(() =>
  firstQueryString(route.query.marketSlug),
);
const marketServiceGapAreaCity = computed(() =>
  firstQueryString(route.query.areaCity),
);
const marketServiceGapAreaDistrict = computed(() =>
  firstQueryString(route.query.areaDistrict),
);

const contactSection = ref<InstanceType<typeof ContactProfileSettings>>();
const shopSection = ref<InstanceType<typeof ShopQrSettings>>();
const staffLoginSection = ref<InstanceType<typeof StaffLoginLinkCard>>();
const bookingSlots = ref<InstanceType<typeof ServiceBookingSlotsManager>>();
const contactCounts = ref({ channels: 0, activeFaqs: 0 });
const shopQr = ref({ enabled: false, qrCode: "" });

// 設定數據
const settings = reactive({
  restaurant: {
    name: "",
    phone: "",
    address: "",
    city: "",
    district: "",
    latitude: null as number | null,
    longitude: null as number | null,
    openTime: "08:00",
    closeTime: "22:00",
    timezone: "Asia/Taipei",
  },
  system: {
    language: "zh-TW",
    currency: DEFAULT_CURRENCY as CurrencyCode,
    autoLogoutMinutes: 60,
  },
  orders: {
    acceptGuestOrders: false,
    autoConfirm: false,
    preparationTimeAlert: true,
    defaultPreparationTime: 15,
    retentionDays: 90,
    minimumOrderEnabled: false,
    minimumOrderAmount: 0,
    // Held as percentages because that is what a shop owner types. The server
    // stores fractions -- calculateOrderTotal does `subtotalCents * taxRate`,
    // so 5% has to reach it as 0.05. The conversion happens at the payload
    // boundary in both directions; nothing else in this file divides by 100.
    taxRatePercent: 0,
    serviceChargeRatePercent: 0,
    serviceChargeOnTakeaway: false,
    serviceChargeOnDelivery: false,
  },
  tables: {
    prefix: "T",
    autoClean: true,
    cleanDelay: 5,
  },
  notifications: {
    sound: {
      enabled: true,
      volume: 75,
      newOrder: "bell",
      complete: "success",
    },
    desktop: {
      enabled: true,
      duration: 5,
    },
  },
  security: {
    password: {
      minLength: 8,
      requireNumbers: true,
      requireSymbols: false,
      expireDays: 90,
    },
    login: {
      maxAttempts: 5,
      lockoutMinutes: 15,
      logActivity: true,
    },
  },
});

// Money inputs on this screen follow the currency selected in the form, which
// is what the amounts will be saved in — not the one the console last loaded.
const formCurrencyDecimals = computed(
  () =>
    getCurrencyConfig(
      normalizeCurrencyCode(settings.system.currency) ?? DEFAULT_CURRENCY,
    )?.decimals ?? 0,
);
const formCurrencySymbol = computed(() =>
  getCurrencySymbol(
    normalizeCurrencyCode(settings.system.currency) ?? DEFAULT_CURRENCY,
  ),
);
const formCurrencyStep = computed(() =>
  formCurrencyDecimals.value > 0
    ? (1 / 10 ** formCurrencyDecimals.value).toFixed(formCurrencyDecimals.value)
    : "1",
);
const formCurrencyPlaceholder = computed(() =>
  (0).toFixed(formCurrencyDecimals.value),
);
const hasTemporaryAddress = computed(
  () =>
    settings.restaurant.address.startsWith("Onboarding GPS ") ||
    settings.restaurant.address.startsWith("Onboarding application "),
);
const hasTemporaryDistrict = computed(() =>
  settings.restaurant.district.startsWith("onboarding-"),
);

watch(
  () => route.query.tab,
  (tab) => {
    if (typeof tab === "string" && tabIds.includes(tab)) {
      activeTab.value = tab;
      focusRequestedSection();
    }
  },
);
watch(
  () => route.query.section,
  () => focusRequestedSection(),
);

async function focusRequestedSection() {
  if (route.query.section !== "services") return;
  if (activeTab.value !== "contact") return;

  await nextTick();
  serviceItemsSection.value?.scrollIntoView({
    block: "start",
    behavior: "smooth",
  });
}

function firstQueryString(value: unknown) {
  if (Array.isArray(value)) {
    return value.find((item) => typeof item === "string") ?? "";
  }
  return typeof value === "string" ? value : "";
}

// 外帶/外送設定
const deliverySettings = reactive({
  enableDineIn: true,
  enableTakeaway: true,
  enableDelivery: false,
  deliveryFee: 0,
  estimatedPrepTimeMin: 15,
  estimatedPrepTimeMax: 20,
});

const canEnableShopMode = computed(
  () =>
    deliverySettings.enableDineIn ||
    deliverySettings.enableTakeaway ||
    deliverySettings.enableDelivery,
);

const marketShop = computed(() => ({
  city: settings.restaurant.city,
  district: settings.restaurant.district,
  address: settings.restaurant.address,
  latitude: settings.restaurant.latitude,
  longitude: settings.restaurant.longitude,
  takeawayEnabled: deliverySettings.enableTakeaway,
  shopModeEnabled: shopQr.value.enabled,
  shopQrCode: shopQr.value.qrCode,
  contactChannelCount: contactCounts.value.channels,
  activeFaqCount: contactCounts.value.activeFaqs,
}));

// 預設設定
// A deep snapshot, taken before anything mutates `settings`. `{ ...settings }`
// only copied the six top-level keys, so `defaultSettings.orders` stayed the
// *same object* as `settings.orders` — editing a field edited the "default"
// too, and resetToDefaults assigned those identical references back over
// themselves. The reset button did nothing at all.
/**
 * The form takes a percentage; OrderService multiplies the subtotal by a
 * fraction. Both directions round, because neither division nor multiplication
 * by 100 is exact in binary floating point: 0.7% becomes 0.006999999999999999
 * going in, and 7% comes back as 7.000000000000001. Of the 1001 rates a
 * 0.1-step input can produce between 0 and 100, 93 change value across an
 * unrounded round trip, so the owner would watch the figure grow a tail every
 * time the page reloaded.
 */
function percentToRate(percent: number): number {
  if (!Number.isFinite(percent) || percent <= 0) return 0;
  return Math.round((percent / 100) * 1e6) / 1e6;
}

function rateToPercent(rate: number): number {
  if (!Number.isFinite(rate) || rate <= 0) return 0;
  return Math.round(rate * 100 * 1e4) / 1e4;
}

const defaultSettings = structuredClone(toRaw(settings));

const loadState = ref<"loading" | "ready" | "error">("loading");
const formSnapshot = () => JSON.stringify([settings, deliverySettings]);
const savedSnapshot = ref("");
const isDirty = computed(
  () => loadState.value === "ready" && formSnapshot() !== savedSnapshot.value,
);

// Signed out means the changes are already gone with the session.
const hasUnsaved = () =>
  Boolean(
    authStore.restaurantId &&
    (isDirty.value ||
      contactSection.value?.isDirty ||
      shopSection.value?.isDirty ||
      staffLoginSection.value?.isDirty),
  );

const warnBeforeUnload = (event: BeforeUnloadEvent) => {
  if (hasUnsaved()) event.preventDefault();
};
onMounted(() => window.addEventListener("beforeunload", warnBeforeUnload));
onBeforeUnmount(() =>
  window.removeEventListener("beforeunload", warnBeforeUnload),
);

onBeforeRouteLeave(() => {
  if (!hasUnsaved()) return true;
  return confirmModal({
    type: "warning",
    title: t("settings.leave.title"),
    message: t("settings.leave.message"),
    confirmLabel: t("settings.leave.confirm"),
    cancelLabel: t("settings.leave.stay"),
  });
});

// 方法
// What the server last told us, so a field the user did not touch is not
// resent. Only business hours need this today -- see buildBusinessHours.
const loadedBusinessHours = reactive({ openTime: "", closeTime: "" });

const WEEKDAY_KEYS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;

/**
 * businessHours is Record<day, {open, close, isOpen}> and the customer app
 * renders it per day (formatBusinessHours). This screen offers a single
 * open/close pair for the whole week, so writing it always would flatten any
 * per-day hours set elsewhere, silently and with nothing on screen to warn the
 * owner. Return undefined when the pair is unchanged since load: the server
 * merges settings and skips absent columns, so omitting the field leaves the
 * stored hours exactly as they were.
 *
 * isOpen is carried over per day rather than forced true, so a shop that is
 * closed on Mondays stays closed on Mondays after an hours edit.
 */
function buildBusinessHours() {
  const { openTime, closeTime } = settings.restaurant;
  if (
    openTime === loadedBusinessHours.openTime &&
    closeTime === loadedBusinessHours.closeTime
  ) {
    return undefined;
  }
  return Object.fromEntries(
    WEEKDAY_KEYS.map((day) => [
      day,
      {
        open: openTime,
        close: closeTime,
        isOpen: currentBusinessHours.value?.[day]?.isOpen ?? true,
      },
    ]),
  );
}

const currentBusinessHours = ref<Record<
  string,
  { open: string; close: string; isOpen: boolean }
> | null>(null);

/** Everything the form would store; `businessHours` is added separately. */
function buildPayload() {
  return {
    // Top-level restaurant columns.
    name: settings.restaurant.name,
    phone: settings.restaurant.phone,
    address: settings.restaurant.address,
    city: settings.restaurant.city,
    district: settings.restaurant.district,
    isAvailable: settings.orders.acceptGuestOrders,
    supportsTakeaway: deliverySettings.enableTakeaway,
    supportsDelivery: deliverySettings.enableDelivery,

    // A column, not a `settings` key: this is where every business-day
    // bucket reads its offset from, and one boundary in two places is how
    // a report ends up disagreeing with the till (#329).
    timezone: settings.restaurant.timezone,
    settings: {
      allowGuestOrders: settings.orders.acceptGuestOrders,
      currency: settings.system.currency,
      enableDineIn: deliverySettings.enableDineIn,
      enableTakeaway: deliverySettings.enableTakeaway,
      enableDelivery: deliverySettings.enableDelivery,
      deliveryFee: deliverySettings.deliveryFee,
      estimatedPrepTimeMin: deliverySettings.estimatedPrepTimeMin,
      estimatedPrepTimeMax: deliverySettings.estimatedPrepTimeMax,

      // Read by the server. restaurantSettingsSchema declares these, and
      // OrderService.createOrder gates on minOrderAmount -- it is compared
      // against a major-unit subtotal, so the figure entered here goes
      // through unconverted.
      //
      // The toggle is not stored: 0 and "disabled" are the same thing to
      // the gate (`minOrderAmount > 0`), so storing both invites them to
      // disagree. It is derived back from the amount on load.
      minOrderAmount: settings.orders.minimumOrderEnabled
        ? settings.orders.minimumOrderAmount
        : 0,
      autoAcceptOrders: settings.orders.autoConfirm,

      // Fractions, not percentages: OrderService computes tax as
      // `subtotalCents * taxRate`, so 5% has to arrive as 0.05. Both rates
      // were unreachable from this screen until now, which is why every
      // order carried taxAmount 0 and serviceCharge 0 (#313).
      taxRate: percentToRate(settings.orders.taxRatePercent),
      serviceChargeRate: percentToRate(
        settings.orders.serviceChargeRatePercent,
      ),
      serviceChargeOnTakeaway: settings.orders.serviceChargeOnTakeaway,
      serviceChargeOnDelivery: settings.orders.serviceChargeOnDelivery,

      // Console preferences with no server behaviour, kept under one key so
      // the flat namespace above stays "settings the server acts on".
      adminConsole: {
        language: settings.system.language,
        autoLogoutMinutes: settings.system.autoLogoutMinutes,
        preparationTimeAlert: settings.orders.preparationTimeAlert,
        defaultPreparationTime: settings.orders.defaultPreparationTime,
        retentionDays: settings.orders.retentionDays,
        tables: { ...settings.tables },
        notifications: structuredClone(toRaw(settings.notifications)),
        security: structuredClone(toRaw(settings.security)),
      },
    },
  };
}

/** What the server holds, so a save sends only what differs from it. */
let baseline: {
  columns: Record<string, unknown>;
  settings: Record<string, unknown>;
} = { columns: {}, settings: {} };

const differing = (
  next: Record<string, unknown>,
  saved: Record<string, unknown>,
) =>
  Object.fromEntries(
    Object.entries(next).filter(
      ([key, value]) => JSON.stringify(value) !== JSON.stringify(saved[key]),
    ),
  );

// The server reads each of these as a column and as a settings key.
const PAIRS = [
  ["isAvailable", "allowGuestOrders"],
  ["supportsTakeaway", "enableTakeaway"],
  ["supportsDelivery", "enableDelivery"],
] as const;

function changesSince(next: ReturnType<typeof buildPayload>) {
  const { settings: nextSettings, ...columns } = next;
  const changedColumns = differing(columns, baseline.columns);
  const changedSettings = differing(nextSettings, baseline.settings);
  for (const [column, key] of PAIRS) {
    if (column in changedColumns || key in changedSettings) {
      changedColumns[column] = next[column];
      changedSettings[key] = nextSettings[key];
    }
  }
  const businessHours = buildBusinessHours();
  return {
    ...changedColumns,
    ...(businessHours ? { businessHours } : {}),
    ...(Object.keys(changedSettings).length
      ? { settings: changedSettings }
      : {}),
  };
}

/** Keyed like the API's `details[].field`, whoever found the problem. */
const fieldErrors = ref<Record<string, string>>({});

/** The API schema's limits, checked only on what is about to be sent. */
function validateNumbers(changed: Record<string, unknown>) {
  const errors: Record<string, string> = {};
  const currency =
    normalizeCurrencyCode(settings.system.currency) ?? DEFAULT_CURRENCY;
  const isNumber = (value: unknown): value is number =>
    typeof value === "number" && Number.isFinite(value);
  for (const key of ["minOrderAmount", "deliveryFee"]) {
    if (!(key in changed)) continue;
    const value = changed[key];
    if (!isNumber(value) || value < 0) {
      errors[`settings.${key}`] = t("settings.validation.nonNegative");
    } else if (!isCurrencyAlignedCents(Math.round(value * 100), currency)) {
      errors[`settings.${key}`] = t("settings.validation.currencyStep", {
        step: formCurrencyStep.value,
      });
    }
  }
  for (const key of ["estimatedPrepTimeMin", "estimatedPrepTimeMax"]) {
    if (!(key in changed)) continue;
    const value = changed[key];
    if (!isNumber(value) || !Number.isInteger(value) || value < 1) {
      errors[`settings.${key}`] = t("settings.validation.positiveInteger");
    }
  }
  // Checked on the typed percentage: percentToRate turns a negative into 0.
  for (const [key, percent] of [
    ["taxRate", settings.orders.taxRatePercent],
    ["serviceChargeRate", settings.orders.serviceChargeRatePercent],
  ] as const) {
    const value: unknown = percent;
    if (!isNumber(value) || value < 0 || value > 100) {
      errors[`settings.${key}`] = t("settings.validation.percent");
    }
  }
  return errors;
}

const ORDER_FIELDS =
  /^(isAvailable|supports|settings\.(?!currency|adminConsole))/;

/** Open the section holding the first bad field and put the cursor there. */
async function showFieldErrors(errors: Record<string, string>) {
  fieldErrors.value = errors;
  const [first] = Object.keys(errors);
  if (!first) return;
  const tab = first.startsWith("settings.adminConsole")
    ? "security"
    : ORDER_FIELDS.test(first)
      ? "orders"
      : "general";
  if (activeTab.value !== tab) openTab(tab);
  await nextTick();
  root.value?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
}

const saveSettings = async () => {
  if (isSavingSettings.value) return;
  isSavingSettings.value = true;
  // What is being sent: anything typed while the request runs stays unsaved.
  const sending = formSnapshot();
  try {
    const restaurantId = authStore.restaurantId;
    if (restaurantId) {
      if (!settings.restaurant.district.trim()) {
        toast.error(t("settings.general.districtRequired"));
        if (activeTab.value !== "general") openTab("general");
        return;
      }
      const next = buildPayload();
      const changes = changesSince(next);
      const invalid = validateNumbers(changes.settings ?? {});
      await showFieldErrors(invalid);
      if (Object.keys(invalid).length) return;

      const { openTime, closeTime } = settings.restaurant;
      if (Object.keys(changes).length) {
        await api.put(`/restaurants/${restaurantId}`, changes);
      }
      const { settings: nextSettings, ...columns } = next;
      baseline = { columns, settings: nextSettings };
      setRestaurantCurrency(nextSettings.currency as CurrencyCode);
      loadedBusinessHours.openTime = openTime;
      loadedBusinessHours.closeTime = closeTime;
    }

    savedSnapshot.value = sending;
    toast.success(t("settings.savedSuccess"));
  } catch (error) {
    console.error("Failed to save settings:", error);
    toast.error(t("settings.alerts.saveFailed"));
    await showFieldErrors(parseApiError(error).fieldErrors);
  } finally {
    isSavingSettings.value = false;
  }
};

const resetToDefaults = async () => {
  const confirmed = await confirmModal({
    type: "danger",
    title: t("settings.confirms.resetDefaultsTitle"),
    message: t("settings.confirms.resetDefaults"),
    confirmLabel: t("settings.confirms.resetDefaultsAction"),
  });
  if (!confirmed) return;

  // Console preferences only: the shop's identity, money and ordering settings
  // are never reset. Clone, or the next edit would corrupt the defaults.
  const defaults = structuredClone(defaultSettings);
  settings.system.language = defaults.system.language;
  settings.system.autoLogoutMinutes = defaults.system.autoLogoutMinutes;
  const { preparationTimeAlert, defaultPreparationTime, retentionDays } =
    defaults.orders;
  Object.assign(settings.orders, {
    preparationTimeAlert,
    defaultPreparationTime,
    retentionDays,
  });
  Object.assign(settings.tables, defaults.tables);
  Object.assign(settings.notifications, defaults.notifications);
  Object.assign(settings.security, defaults.security);
};

const staffLoginSlug = ref<string | null>(null);

const loadSettings = async () => {
  loadState.value = "loading";
  // The stored keys as they are: one the server lacks counts as changed.
  let stored: Record<string, unknown> = {};
  try {
    const restaurantId = authStore.restaurantId;
    if (restaurantId) {
      const response = await api.get<{
        loginSlug?: string | null;
        name?: string;
        phone?: string;
        address?: string;
        city?: string;
        district?: string;
        latitude?: number | null;
        longitude?: number | null;
        isAvailable?: boolean;
        supportsTakeaway?: boolean;
        supportsDelivery?: boolean;
        timezone?: string;
        businessHours?: Record<
          string,
          { open: string; close: string; isOpen: boolean }
        > | null;
        settings?: {
          allowGuestOrders?: boolean;
          currency?: string;
          enableDineIn?: boolean;
          enableTakeaway?: boolean;
          enableDelivery?: boolean;
          deliveryFee?: number;
          estimatedPrepTimeMin?: number;
          estimatedPrepTimeMax?: number;
          minOrderAmount?: number;
          autoAcceptOrders?: boolean;
          taxRate?: number;
          serviceChargeRate?: number;
          serviceChargeOnTakeaway?: boolean;
          serviceChargeOnDelivery?: boolean;
          adminConsole?: {
            language?: string;
            autoLogoutMinutes?: number;
            preparationTimeAlert?: boolean;
            defaultPreparationTime?: number;
            retentionDays?: number;
            tables?: Partial<typeof settings.tables>;
            notifications?: Partial<typeof settings.notifications>;
            security?: Partial<typeof settings.security>;
          };
        };
      }>(`/restaurants/${restaurantId}`);
      const data = response.data?.data;
      stored = { ...data?.settings };
      if (data) {
        staffLoginSlug.value = data.loginSlug ?? null;
        if (data.name) settings.restaurant.name = data.name;
        if (data.phone) settings.restaurant.phone = data.phone;
        if (data.address) settings.restaurant.address = data.address;
        if (data.city) settings.restaurant.city = data.city;
        if (data.district) settings.restaurant.district = data.district;
        if (data.latitude !== undefined) {
          settings.restaurant.latitude = data.latitude;
        }
        if (data.longitude !== undefined) {
          settings.restaurant.longitude = data.longitude;
        }
        if (data.timezone) settings.restaurant.timezone = data.timezone;
        if (!normalizeCurrencyCode(data.settings?.currency)) {
          settings.system.currency =
            CURRENCY_BY_TIMEZONE[settings.restaurant.timezone] ??
            DEFAULT_CURRENCY;
        }
        settings.orders.acceptGuestOrders =
          data.settings?.allowGuestOrders !== false &&
          data.isAvailable !== false;
        // Discovery and order eligibility read columns, not legacy settings JSON.
        deliverySettings.enableTakeaway =
          data.supportsTakeaway ?? data.settings?.enableTakeaway ?? false;
        deliverySettings.enableDelivery =
          data.supportsDelivery ?? data.settings?.enableDelivery ?? false;

        // The screen shows one open/close pair for the week; take it from the
        // first day that has hours. Recording what was loaded is what lets
        // saveSettings leave per-day hours alone when the owner did not touch
        // these two fields.
        currentBusinessHours.value = data.businessHours ?? null;
        const firstDay = Object.values(data.businessHours ?? {}).find(
          (day) => day?.open && day?.close,
        );
        if (firstDay) {
          settings.restaurant.openTime = firstDay.open;
          settings.restaurant.closeTime = firstDay.close;
        }
        loadedBusinessHours.openTime = settings.restaurant.openTime;
        loadedBusinessHours.closeTime = settings.restaurant.closeTime;
      }
      if (data?.settings) {
        const savedCurrency = normalizeCurrencyCode(data.settings.currency);
        if (savedCurrency) {
          settings.system.currency = savedCurrency;
          setRestaurantCurrency(savedCurrency);
        }
        if (data.settings.enableDineIn !== undefined) {
          deliverySettings.enableDineIn = data.settings.enableDineIn;
        }
        if (data.settings.deliveryFee !== undefined) {
          deliverySettings.deliveryFee = data.settings.deliveryFee;
        }
        if (data.settings.estimatedPrepTimeMin !== undefined) {
          deliverySettings.estimatedPrepTimeMin =
            data.settings.estimatedPrepTimeMin;
        }
        if (data.settings.estimatedPrepTimeMax !== undefined) {
          deliverySettings.estimatedPrepTimeMax =
            data.settings.estimatedPrepTimeMax;
        }

        // Server-read settings.
        if (data.settings.minOrderAmount !== undefined) {
          settings.orders.minimumOrderAmount = data.settings.minOrderAmount;
          // Derived, not stored: the order gate gates on `> 0`, so an amount of
          // zero and a disabled toggle are the same thing. Keeping a separate
          // flag would let the two disagree and there would be no way to tell
          // which one the gate was following.
          settings.orders.minimumOrderEnabled =
            data.settings.minOrderAmount > 0;
        }
        if (data.settings.autoAcceptOrders !== undefined) {
          settings.orders.autoConfirm = data.settings.autoAcceptOrders;
        }
        if (data.settings.taxRate !== undefined) {
          settings.orders.taxRatePercent = rateToPercent(data.settings.taxRate);
        }
        if (data.settings.serviceChargeRate !== undefined) {
          settings.orders.serviceChargeRatePercent = rateToPercent(
            data.settings.serviceChargeRate,
          );
        }
        settings.orders.serviceChargeOnTakeaway =
          data.settings.serviceChargeOnTakeaway === true;
        settings.orders.serviceChargeOnDelivery =
          data.settings.serviceChargeOnDelivery === true;
        // Console preferences. Each group is merged rather than assigned so a
        // payload written by an older build, missing keys this one expects,
        // leaves the defaults in place instead of turning them undefined.
        const console = data.settings.adminConsole;
        if (console) {
          if (console.language) settings.system.language = console.language;
          if (console.autoLogoutMinutes !== undefined) {
            settings.system.autoLogoutMinutes = console.autoLogoutMinutes;
          }
          if (console.preparationTimeAlert !== undefined) {
            settings.orders.preparationTimeAlert = console.preparationTimeAlert;
          }
          if (console.defaultPreparationTime !== undefined) {
            settings.orders.defaultPreparationTime =
              console.defaultPreparationTime;
          }
          if (console.retentionDays !== undefined) {
            settings.orders.retentionDays = console.retentionDays;
          }
          if (console.tables) Object.assign(settings.tables, console.tables);
          if (console.notifications?.sound) {
            Object.assign(
              settings.notifications.sound,
              console.notifications.sound,
            );
          }
          if (console.notifications?.desktop) {
            Object.assign(
              settings.notifications.desktop,
              console.notifications.desktop,
            );
          }
          if (console.security?.password) {
            Object.assign(
              settings.security.password,
              console.security.password,
            );
          }
          if (console.security?.login) {
            Object.assign(settings.security.login, console.security.login);
          }
        }
      }
    }
    const { settings: _form, ...columns } = buildPayload();
    baseline = { columns, settings: stored };
    fieldErrors.value = {};
    savedSnapshot.value = formSnapshot();
    loadState.value = "ready";
  } catch (error) {
    console.error("Failed to load settings:", error);
    loadState.value = "error";
  }
};

onMounted(() => {
  loadSettings();
  focusRequestedSection();
});
</script>
