<template>
  <div class="flex min-w-0 flex-col gap-4">
    <div class="ui-toolbar justify-between">
      <dl class="flex min-w-0 flex-wrap gap-x-8 gap-y-2">
        <div>
          <dt class="text-xs text-ios-secondary">{{ t("pos.register") }}</dt>
          <dd class="text-base font-semibold">
            {{ currentRegister?.name || t("pos.notSelected") }}
            <span
              v-if="currentRegister"
              class="text-sm font-normal text-ios-secondary"
            >
              {{ t("pos.balance") }} {{ formatDrawerBalance(currentRegister) }}
            </span>
          </dd>
        </div>
        <div>
          <dt class="text-xs text-ios-secondary">{{ t("pos.shift") }}</dt>
          <dd class="text-base font-semibold">
            {{
              shiftUnknown
                ? "–"
                : currentShift?.name ||
                  (currentShift ? t("pos.shiftActive") : t("pos.notStarted"))
            }}
            <span class="text-sm font-normal text-ios-secondary">
              {{
                shiftUnknown
                  ? t("cashier.shiftLoadFailed")
                  : !currentShift
                    ? t("pos.pleaseStartShift")
                    : currentShift.endTime
                      ? `${formatClockTime(currentShift.startTime)} - ${formatClockTime(currentShift.endTime)}`
                      : `${t("cashier.shiftStarted")} ${formatClockTime(currentShift.startTime)}`
              }}
            </span>
          </dd>
        </div>
      </dl>
      <div class="flex flex-wrap items-center gap-2">
        <button
          v-if="!currentShift && !shiftUnknown"
          type="button"
          data-testid="pos-start-shift"
          :disabled="isSelectingRegister"
          class="btn-primary"
          @click="startShift"
        >
          {{ t("pos.startShift") }}
        </button>
        <button
          v-else-if="currentShift"
          type="button"
          data-testid="pos-open-end-shift"
          class="btn-secondary text-ios-red"
          @click="endShift"
        >
          {{ t("pos.endShift") }}
        </button>
        <button
          v-if="canManagePromotions"
          type="button"
          class="btn-secondary"
          @click="openPromotionsDialog"
        >
          {{ t("pos.promotionManagement") }}
        </button>
        <button
          type="button"
          class="btn-secondary"
          data-testid="pos-reload"
          @click="reload"
        >
          <ArrowPathIcon class="h-4 w-4" aria-hidden="true" />
          {{ t("common.refresh") }}
        </button>
      </div>
    </div>

    <dl class="ui-stat-strip">
      <div class="ui-stat">
        <dt>{{ t("pos.todayRevenue") }}</dt>
        <dd class="ui-stat-value">
          {{ todayStats ? formatPrice(todayStats.revenue) : "–" }}
        </dd>
      </div>
      <div class="ui-stat">
        <dt>{{ t("pos.orderCount") }}</dt>
        <dd class="ui-stat-value">
          {{ todayStats ? todayStats.orders : "–" }}
        </dd>
      </div>
      <div class="ui-stat">
        <dt>{{ t("dashboard.averageOrderValue") }}</dt>
        <dd class="ui-stat-value">
          {{ todayStats ? formatPrice(todayStats.avgOrderValue) : "–" }}
        </dd>
      </div>
      <div class="ui-stat">
        <dt>{{ t("pos.activeRegisters") }}</dt>
        <dd class="ui-stat-value">
          {{
            registersUnknown
              ? "–"
              : registers.filter((r) => r.status === "active").length
          }}
        </dd>
      </div>
    </dl>

    <div class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_23rem] lg:items-start">
      <div class="flex min-w-0 flex-col gap-4">
        <section class="ui-panel" data-testid="pos-card">
          <div class="ui-toolbar justify-between p-4">
            <h2 class="text-base font-semibold">{{ t("pos.registerList") }}</h2>
            <!-- Creating a register is owner/admin only on the API. -->
            <button
              v-if="canManageRegisters"
              type="button"
              class="btn-secondary btn-sm"
              data-testid="pos-add-register"
              @click="createRegister"
            >
              {{ t("pos.addRegister") }}
            </button>
          </div>

          <div v-if="!registersLoaded" class="space-y-3 p-4" aria-busy="true">
            <div class="ui-skeleton h-16" />
          </div>
          <LoadError
            v-else-if="registersUnknown"
            :title="t('pos.registersLoadFailed')"
            @retry="reload"
          />
          <p
            v-else-if="registers.length === 0 && !canManageRegisters"
            data-testid="pos-no-register"
            class="p-4 pt-0 text-sm text-ios-secondary"
          >
            {{ t("pos.noRegisterAskOwner") }}
          </p>
          <ul v-else class="divide-y divide-ios-separator">
            <li
              v-for="register in registers"
              :key="register.id"
              data-testid="pos-card"
              :aria-busy="selectingRegisterId === register.id"
              class="flex cursor-pointer flex-wrap items-center justify-between gap-3 p-4"
              :class="currentRegister?.id === register.id && 'bg-primary-50'"
              @click="selectRegister(register)"
            >
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-2">
                  <h3 class="text-base font-semibold">
                    <!-- The row's click does the selecting; this is its keyboard way in. -->
                    <button
                      type="button"
                      class="text-start"
                      :aria-pressed="currentRegister?.id === register.id"
                    >
                      {{ register.name }}
                    </button>
                  </h3>
                  <span :class="getRegisterStatusClass(register.status)">
                    {{ t(`pos.registerStatus.${register.status}`) }}
                  </span>
                  <span
                    v-if="selectingRegisterId === register.id"
                    data-testid="pos-register-loading"
                  >
                    <ArrowPathIcon
                      class="h-4 w-4 animate-spin text-ios-secondary"
                      aria-hidden="true"
                    />
                  </span>
                </div>
                <p class="mt-1 text-sm text-ios-secondary">
                  {{ t("pos.currentBalance") }}
                  {{ formatDrawerBalance(register) }} ·
                  {{ t("pos.todayTransactions") }}
                  {{ register.todayTransactions ?? "—" }} ·
                  {{ t("pos.lastActivity") }}
                  {{ formatClockTime(register.lastActivity) }}
                </p>
              </div>
              <div class="flex gap-2">
                <button
                  v-if="register.status === 'inactive'"
                  type="button"
                  :data-testid="`pos-activate-${register.id}`"
                  :disabled="isProcessing"
                  class="btn-secondary btn-sm"
                  @click.stop="activateRegister(register.id)"
                >
                  {{ t("pos.activate") }}
                </button>
                <button
                  v-else
                  type="button"
                  :data-testid="`pos-deactivate-${register.id}`"
                  :disabled="isProcessing"
                  class="btn-ghost btn-sm"
                  @click.stop="deactivateRegister(register.id)"
                >
                  {{ t("pos.deactivate") }}
                </button>
                <button
                  type="button"
                  class="btn-secondary btn-sm"
                  @click.stop="openCashMovement(register)"
                >
                  {{ t("pos.cashManagement") }}
                </button>
              </div>
            </li>
          </ul>
        </section>

        <section class="ui-panel">
          <div class="ui-toolbar justify-between p-4">
            <h2 class="text-base font-semibold">
              {{ t("pos.recentTransactions") }}
            </h2>
            <div class="flex gap-2">
              <button
                v-if="canExportTransactions"
                type="button"
                data-testid="pos-export-transactions"
                class="btn-secondary btn-sm"
                :disabled="exportAction.pending.value"
                :aria-busy="exportAction.pending.value"
                @click="exportAction.run()"
              >
                {{ t("pos.export") }}
              </button>
              <button
                type="button"
                data-testid="refresh-btn"
                :aria-label="t('orders.refresh')"
                :title="t('orders.refresh')"
                class="btn-secondary btn-icon"
                :disabled="transactionsAction.pending.value"
                :aria-busy="transactionsAction.pending.value"
                @click="transactionsAction.run()"
              >
                <ArrowPathIcon
                  class="h-4 w-4"
                  :class="transactionsAction.pending.value && 'animate-spin'"
                />
              </button>
            </div>
          </div>

          <ul
            v-if="recentTransactions.length"
            class="divide-y divide-ios-separator"
          >
            <li
              v-for="transaction in recentTransactions"
              :key="transaction.id"
              class="flex items-center gap-3 px-4 py-3"
            >
              <component
                :is="getTransactionIcon(transaction.type)"
                class="h-5 w-5 shrink-0 text-ios-secondary"
                aria-hidden="true"
              />
              <div class="min-w-0 flex-1">
                <p class="text-sm font-medium">
                  {{ getTransactionTypeText(transaction.type) }}
                </p>
                <p class="text-xs text-ios-secondary">
                  {{ transactionNote(transaction.description) }} -
                  {{ formatDateTime(transaction.createdAt) }}
                </p>
              </div>
              <p
                class="text-sm font-semibold tabular-nums"
                :class="transaction.amount < 0 && 'text-ios-red'"
              >
                {{ transaction.amount >= 0 ? "+" : "-"
                }}{{ formatPrice(Math.abs(transaction.amount)) }}
              </p>
            </li>
          </ul>
          <p
            v-else-if="transactionsFailed || registersUnknown"
            class="px-4 pb-4 text-sm text-ios-secondary"
          >
            {{ t("common.loadFailed") }}
          </p>
          <div v-else class="ui-empty-state">
            <DocumentTextIcon aria-hidden="true" />
            <h3>{{ t("pos.noTransactions") }}</h3>
            <p>{{ t("pos.noTransactionsHint") }}</p>
          </div>
        </section>
      </div>

      <div class="flex min-w-0 flex-col gap-4">
        <section class="ui-panel" data-testid="pos-card">
          <form class="space-y-4 p-4" @submit.prevent="processQuickPayment">
            <h2 class="text-base font-semibold">{{ t("pos.quickPayment") }}</h2>
            <div>
              <label for="quick-order-number" class="label">{{
                t("pos.orderNumber")
              }}</label>
              <input
                id="quick-order-number"
                v-model="quickPayment.orderNumber"
                :disabled="quickPaymentAction.pending.value"
                type="text"
                class="w-full"
                :placeholder="t('pos.orderNumberPlaceholder')"
              />
            </div>
            <div>
              <label for="quick-amount" class="label">{{
                t("pos.amount")
              }}</label>
              <div class="relative">
                <span
                  class="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ios-secondary"
                  >{{ currencySymbol }}</span
                >
                <input
                  id="quick-amount"
                  v-model.number="quickPayment.amount"
                  :disabled="quickPaymentAction.pending.value"
                  data-testid="pos-quick-payment-amount"
                  type="number"
                  inputmode="decimal"
                  :step="inputStep"
                  min="0"
                  class="w-full pl-14"
                  :placeholder="inputPlaceholder"
                />
              </div>
            </div>
            <div>
              <label for="quick-method" class="label">{{
                t("pos.paymentMethod")
              }}</label>
              <select
                id="quick-method"
                v-model="quickPayment.paymentMethod"
                :disabled="quickPaymentAction.pending.value"
                class="w-full"
              >
                <option value="">{{ t("pos.selectMethod") }}</option>
                <option value="cash">{{ t("pos.methods.cash") }}</option>
                <option value="card">{{ t("pos.methods.card") }}</option>
              </select>
            </div>
            <button
              type="submit"
              :disabled="
                !canProcessQuickPayment || quickPaymentAction.pending.value
              "
              class="btn-secondary w-full"
            >
              {{
                quickPaymentAction.pending.value
                  ? t("common.processing")
                  : t("pos.confirmPayment")
              }}
            </button>
          </form>
        </section>

        <section v-if="!isDisabled('marketCheckouts')" class="ui-panel">
          <div class="space-y-4 p-4">
            <h2 class="text-base font-semibold">
              {{ t("pos.marketCheckoutPayment") }}
            </h2>
            <div>
              <label for="market-checkout-id" class="label">{{
                t("pos.marketCheckoutId")
              }}</label>
              <input
                id="market-checkout-id"
                v-model="marketCheckoutPayment.checkoutId"
                data-testid="pos-market-checkout-id"
                type="text"
                class="w-full"
                :placeholder="t('pos.marketCheckoutIdPlaceholder')"
              />
            </div>
            <div>
              <label for="market-method" class="label">{{
                t("pos.paymentMethod")
              }}</label>
              <select
                id="market-method"
                v-model="marketCheckoutPayment.paymentMethod"
                data-testid="pos-market-checkout-payment-method"
                class="w-full"
              >
                <option value="cash">{{ t("pos.methods.cash") }}</option>
                <option value="card">{{ t("pos.methods.card") }}</option>
              </select>
              <p class="mt-1.5 text-xs text-ios-secondary">
                {{ t("pos.marketCheckoutPaymentHint") }}
              </p>
            </div>
            <button
              type="button"
              data-testid="pos-market-checkout-pay"
              :disabled="
                !canProcessMarketCheckoutPayment ||
                marketPaymentAction.pending.value
              "
              class="btn-secondary w-full"
              @click="processMarketCheckoutPayment"
            >
              {{
                marketPaymentAction.pending.value
                  ? t("common.processing")
                  : t("pos.confirmMarketCheckoutPayment")
              }}
            </button>
          </div>
        </section>

        <section class="ui-panel">
          <div class="ui-toolbar justify-between p-4">
            <h2 class="text-base font-semibold">{{ t("pos.todayShift") }}</h2>
            <button
              type="button"
              class="btn-ghost btn-sm"
              data-testid="pos-generate-report"
              :disabled="!currentShift || reportAction.pending.value"
              :aria-busy="reportAction.pending.value"
              @click="reportAction.run()"
            >
              {{ t("pos.generateReport") }}
            </button>
          </div>
          <dl
            v-if="currentShift"
            class="divide-y divide-ios-separator px-4 pb-2 text-sm"
          >
            <div class="flex justify-between gap-3 py-2">
              <dt>{{ t("pos.startTime") }}</dt>
              <dd>{{ formatClockTime(currentShift.startTime) }}</dd>
            </div>
            <div class="flex justify-between gap-3 py-2">
              <dt>{{ t("pos.workHours") }}</dt>
              <dd>{{ getShiftDuration() }} {{ t("pos.hours") }}</dd>
            </div>
            <div class="flex justify-between gap-3 py-2">
              <dt>{{ t("pos.processedOrders") }}</dt>
              <dd>{{ currentShift.processedOrders }}</dd>
            </div>
            <div class="flex justify-between gap-3 py-2 font-semibold">
              <dt>{{ t("pos.totalRevenue") }}</dt>
              <dd class="tabular-nums">
                {{ formatPrice(currentShift.totalRevenue) }}
              </dd>
            </div>
          </dl>
          <p v-else class="px-4 pb-4 text-sm text-ios-secondary">
            {{ shiftUnknown ? t("common.loadFailed") : t("pos.noShift") }}
          </p>
        </section>

        <section v-if="hasPromotions" class="ui-panel">
          <div class="ui-toolbar justify-between p-4">
            <h2 class="text-base font-semibold">
              {{ t("pos.activePromotions") }}
            </h2>
            <button
              v-if="canManagePromotions"
              type="button"
              class="btn-ghost btn-sm"
              @click="openPromotionsDialog"
            >
              {{ t("pos.managePromotions") }}
            </button>
          </div>
          <ul class="divide-y divide-ios-separator px-4 pb-2">
            <li
              v-for="promotion in activePromotions"
              :key="promotion.id"
              class="flex items-center justify-between gap-3 py-2"
            >
              <div class="min-w-0">
                <p class="text-sm font-medium">{{ promotion.name }}</p>
                <p class="text-xs text-ios-secondary">
                  {{ promotion.description }} · {{ promotion.code }}
                </p>
              </div>
              <span class="text-sm font-semibold tabular-nums">
                {{ discountText(promotion) }}
              </span>
            </li>
            <li
              v-if="activePromotions.length === 0"
              class="py-2 text-sm text-ios-secondary"
            >
              {{
                promotionsFailed
                  ? t("common.loadFailed")
                  : t("pos.noPromotions")
              }}
            </li>
          </ul>
          <div
            v-if="promotionPages > 1"
            class="ui-toolbar justify-between px-4 pb-3 text-sm"
          >
            <button
              type="button"
              class="btn-ghost btn-sm"
              :disabled="promotionPage <= 1 || isLoadingPromotions"
              @click="changePromotionPage(promotionPage - 1)"
            >
              {{ t("coupons.pagination.previous") }}
            </button>
            <span>{{ promotionPage }} / {{ promotionPages }}</span>
            <button
              type="button"
              class="btn-ghost btn-sm"
              :disabled="promotionPage >= promotionPages || isLoadingPromotions"
              @click="changePromotionPage(promotionPage + 1)"
            >
              {{ t("coupons.pagination.next") }}
            </button>
          </div>
        </section>
      </div>
    </div>

    <AppDialog
      :open="Boolean(report)"
      :title="t('cashier.shiftReport')"
      size="sm"
      @close="report = undefined"
    >
      <dl v-if="report" class="divide-y divide-ios-separator text-sm">
        <div
          v-for="row in reportRows"
          :key="row.label"
          class="flex justify-between gap-3 py-2"
        >
          <dt>{{ row.label }}</dt>
          <dd class="font-medium tabular-nums">{{ row.value }}</dd>
        </div>
      </dl>
    </AppDialog>

    <AppDialog
      :open="showCashMovementDialog"
      :title="t('pos.cashManagement')"
      form
      persistent
      @close="closeCashMovementDialog"
      @submit="processCashMovement"
    >
      <div class="space-y-4">
        <div>
          <label for="cash-movement-type" class="label">{{
            t("pos.operationType")
          }}</label>
          <select
            id="cash-movement-type"
            v-model="cashMovement.type"
            class="w-full"
          >
            <option value="">{{ t("pos.selectMethod") }}</option>
            <option value="cash_in">{{ t("pos.cashIn") }}</option>
            <option value="cash_out">{{ t("pos.cashOut") }}</option>
            <option value="count">{{ t("pos.drawerCount") }}</option>
            <option value="refund">{{ t("pos.refund") }}</option>
          </select>
          <p
            v-if="cashMovement.type === 'count'"
            data-testid="pos-count-hint"
            class="mt-1.5 text-xs text-ios-secondary"
          >
            {{ t("pos.drawerCountHint") }}
          </p>
        </div>
        <div>
          <label for="cash-movement-amount" class="label">{{
            t("pos.amount")
          }}</label>
          <div class="relative">
            <span
              class="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ios-secondary"
              >{{ currencySymbol }}</span
            >
            <input
              id="cash-movement-amount"
              v-model.number="cashMovement.amount"
              type="number"
              inputmode="decimal"
              :step="inputStep"
              min="0"
              class="w-full pl-14"
              :placeholder="inputPlaceholder"
            />
          </div>
        </div>
        <div>
          <label for="cash-movement-description" class="label">{{
            t("pos.description")
          }}</label>
          <textarea
            id="cash-movement-description"
            v-model="cashMovement.description"
            rows="3"
            class="w-full"
            :placeholder="t('pos.descriptionPlaceholder')"
          />
        </div>
      </div>
      <template #footer>
        <button
          type="button"
          class="btn-secondary"
          @click="closeCashMovementDialog"
        >
          {{ t("pos.cancel") }}
        </button>
        <button
          type="submit"
          :disabled="
            !canProcessCashMovement || cashMovementAction.pending.value
          "
          class="btn-primary"
        >
          {{
            cashMovementAction.pending.value
              ? t("common.processing")
              : t("pos.confirmOperation")
          }}
        </button>
      </template>
    </AppDialog>

    <!-- Steps aside while the coupon form is open, so it can take the keyboard. -->
    <AppDialog
      :open="
        showPromotionsDialog && canManagePromotions && !showCreatePromotionModal
      "
      :title="t('pos.promotionManagementTitle')"
      size="lg"
      @close="closePromotionsDialog"
    >
      <button type="button" class="btn-primary" @click="createPromotion">
        {{ t("pos.addPromotion") }}
      </button>
      <p
        v-if="allPromotions.length === 0"
        class="mt-4 text-sm text-ios-secondary"
      >
        {{ t("pos.noPromotions") }}
      </p>
      <ul class="mt-2 divide-y divide-ios-separator">
        <li
          v-for="promotion in allPromotions"
          :key="promotion.id"
          data-testid="pos-promotion"
          class="flex flex-wrap items-center justify-between gap-3 py-3"
        >
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <h3 class="text-sm font-semibold">{{ promotion.name }}</h3>
              <span
                :class="promotion.isActive ? 'badge badge-success' : 'badge'"
              >
                {{ promotion.isActive ? t("pos.enabled") : t("pos.paused") }}
              </span>
              <span class="text-sm font-semibold tabular-nums">
                {{ discountText(promotion) }}
              </span>
            </div>
            <p class="text-xs text-ios-secondary">
              {{ promotion.description }} · {{ promotion.code }}
            </p>
          </div>
          <div class="flex gap-2">
            <button
              type="button"
              class="btn-secondary btn-sm"
              :disabled="isProcessing"
              @click="editPromotion(promotion)"
            >
              {{ t("pos.edit") }}
            </button>
            <button
              type="button"
              class="btn-secondary btn-sm"
              :disabled="isProcessing"
              @click="togglePromotion(promotion)"
            >
              {{ promotion.isActive ? t("pos.pause") : t("pos.enable") }}
            </button>
            <button
              type="button"
              class="btn-ghost btn-sm text-ios-red"
              :disabled="isProcessing"
              @click="deletePromotion(promotion)"
            >
              {{ t("common.delete") }}
            </button>
          </div>
        </li>
      </ul>
      <div
        v-if="promotionPages > 1"
        class="ui-toolbar mt-4 justify-between text-sm"
      >
        <button
          type="button"
          class="btn-secondary btn-sm"
          data-testid="pos-promotions-prev"
          :disabled="promotionPage <= 1 || isLoadingPromotions"
          @click="changePromotionPage(promotionPage - 1)"
        >
          {{ t("coupons.pagination.previous") }}
        </button>
        <span>{{ promotionPage }} / {{ promotionPages }}</span>
        <button
          type="button"
          class="btn-secondary btn-sm"
          data-testid="pos-promotions-next"
          :disabled="promotionPage >= promotionPages || isLoadingPromotions"
          @click="changePromotionPage(promotionPage + 1)"
        >
          {{ t("coupons.pagination.next") }}
        </button>
      </div>
    </AppDialog>

    <AppDialog
      :open="showCreateRegisterModal"
      :title="t('pos.createRegister')"
      size="sm"
      form
      persistent
      @close="showCreateRegisterModal = false"
      @submit="confirmCreateRegister"
    >
      <label for="register-name" class="label">{{
        t("pos.prompts.registerName")
      }}</label>
      <input
        id="register-name"
        v-model="newRegisterName"
        data-testid="pos-register-name"
        type="text"
        class="w-full"
        :placeholder="t('pos.prompts.registerNamePlaceholder')"
      />
      <template #footer>
        <button
          type="button"
          class="btn-secondary"
          @click="showCreateRegisterModal = false"
        >
          {{ t("common.cancel") }}
        </button>
        <button
          type="submit"
          data-testid="pos-confirm-create-register"
          :disabled="
            !newRegisterName.trim() || createRegisterAction.pending.value
          "
          class="btn-primary"
        >
          {{
            createRegisterAction.pending.value
              ? t("common.processing")
              : t("common.confirm")
          }}
        </button>
      </template>
    </AppDialog>

    <AppDialog
      :open="showStartShiftModal"
      :title="t('pos.startShift')"
      size="sm"
      form
      persistent
      @close="showStartShiftModal = false"
      @submit="confirmStartShift"
    >
      <label for="starting-cash-amount" class="label">{{
        t("pos.prompts.startingCash")
      }}</label>
      <div class="relative">
        <span
          class="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ios-secondary"
          >{{ currencySymbol }}</span
        >
        <input
          id="starting-cash-amount"
          v-model.number="startingCashAmount"
          type="number"
          inputmode="decimal"
          :step="inputStep"
          min="0"
          class="w-full pl-14"
          :placeholder="inputPlaceholder"
        />
      </div>
      <template #footer>
        <button
          type="button"
          class="btn-secondary"
          @click="showStartShiftModal = false"
        >
          {{ t("common.cancel") }}
        </button>
        <button
          type="submit"
          data-testid="pos-confirm-start-shift"
          :disabled="startingCashAmount < 0 || startShiftAction.pending.value"
          class="btn-primary"
        >
          {{
            startShiftAction.pending.value
              ? t("common.processing")
              : t("pos.startShift")
          }}
        </button>
      </template>
    </AppDialog>

    <AppDialog
      :open="showEndShiftModal"
      :title="t('pos.endShift')"
      size="sm"
      form
      persistent
      @close="showEndShiftModal = false"
      @submit="confirmEndShift"
    >
      <p class="mb-4 text-sm">{{ t("pos.confirms.endShift") }}</p>
      <label for="ending-cash" class="label">{{
        t("cashier.actualAmount")
      }}</label>
      <input
        id="ending-cash"
        v-model.number="endingCashAmount"
        data-testid="pos-ending-cash-amount"
        type="number"
        inputmode="decimal"
        min="0"
        :step="inputStep"
        :placeholder="inputPlaceholder"
        class="w-full"
      />
      <p
        v-if="hasValidEndingCash"
        class="mt-3 flex items-baseline justify-between"
        data-testid="pos-counted-cash"
      >
        <span class="text-sm">{{ t("cashier.countedCash") }}</span>
        <span class="text-2xl font-bold tabular-nums">{{
          formatPrice(endingCashAmount ?? 0)
        }}</span>
      </p>
      <template #footer>
        <button
          type="button"
          class="btn-secondary"
          @click="showEndShiftModal = false"
        >
          {{ t("common.cancel") }}
        </button>
        <button
          type="submit"
          :disabled="!hasValidEndingCash || endShiftAction.pending.value"
          data-testid="pos-confirm-end-shift"
          class="btn-danger"
        >
          {{
            endShiftAction.pending.value
              ? t("common.processing")
              : t("pos.endShift")
          }}
        </button>
      </template>
    </AppDialog>

    <CouponFormModal
      v-if="showCreatePromotionModal && canManagePromotions"
      :coupon="editingPromotion"
      :restaurant-id="
        (editingPromotion
          ? editingPromotion.restaurantId
          : authStore.restaurantId) ?? undefined
      "
      @close="showCreatePromotionModal = false"
      @save="savePromotion"
    />
  </div>
</template>

<script setup lang="ts">
import { toLocalDateStr } from "@/utils/dateUtils";
import { useFeatureAvailability } from "@/composables/useFeatureAvailability";
import { loadShiftReport } from "@/services/shiftReport";
import {
  ref,
  computed,
  defineComponent,
  h,
  onMounted,
  watch,
  type Component,
} from "vue";
import type { UserId } from "@/types/api-user";
import {
  BanknotesIcon,
  DocumentTextIcon,
  ArrowPathIcon,
} from "@heroicons/vue/24/outline";
import PlusIcon from "@heroicons/vue/24/solid/PlusIcon";
import MinusIcon from "@heroicons/vue/24/solid/MinusIcon";
import AdjustmentsHorizontalIcon from "@heroicons/vue/24/solid/AdjustmentsHorizontalIcon";
import { useI18n } from "@/i18n";
import { useCurrency } from "@/composables/useCurrency";
import { useDateFormatter } from "@/composables/useDateFormatter";
import { api, unwrapApiList, unwrapApiPayload } from "@/services/api";
import {
  posService,
  type MarketCheckoutPosPaymentMethod,
  type CashMovement,
  type Promotion,
  type PromotionInput,
} from "@/services/posService";
import { withShiftErrors } from "@/utils/shiftErrors";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import LoadError from "@makanmasak/shared/components/LoadError.vue";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import CouponFormModal from "@/components/coupons/CouponFormModal.vue";
import { getCouponStatus } from "@/utils/couponStatus";
import { useModuleAccessStore } from "@makanmasak/shared/stores/moduleAccess";
import { useAuthStore } from "@/stores/auth";
import { useToast } from "vue-toastification";
import { useAsyncAction } from "@/composables/useAsyncAction";
import { useRowWrites } from "@/composables/useRowWrites";

const { t } = useI18n();
const { formatPrice, currencySymbol, inputStep, inputPlaceholder } =
  useCurrency();
const { formatDateTime, formatTime } = useDateFormatter();
const authStore = useAuthStore();
const { isDisabled } = useFeatureAvailability();
const toast = useToast();
const operationFailed = () => t("pos.alerts.operationFailed");
const showShiftError = (key: string) => toast.error(t(key));
const moduleAccess = useModuleAccessStore();
const hasPromotions = computed(
  () =>
    moduleAccess.isLoaded && moduleAccess.effectiveModules?.coupons === true,
);
const canManageRegisters = computed(() =>
  [0, 1].includes(authStore.user?.role ?? -1),
);
// GET /pos/reports/export is admin and owner only.
const canExportTransactions = computed(() =>
  [0, 1].includes(authStore.user?.role ?? -1),
);
const canManagePromotions = computed(
  () => hasPromotions.value && [0, 1].includes(authStore.user?.role ?? -1),
);

const registersLoaded = ref(false);
const registersFailed = ref(false);
const isLoadingPromotions = ref(false);
// Which register card is fetching its shift and totals, for an in-place spinner.
const selectingRegisterId = ref<string | null>(null);
const isSelectingRegister = computed(() => selectingRegisterId.value !== null);

// 類型定義
interface CashRegister {
  id: string;
  name: string;
  status: "active" | "inactive" | "maintenance";
  // cash_registers has no currentBalance column.  A drawer balance belongs
  // to an open shift's reconciliation, not to the register configuration.
  currentBalance?: number;
  /** Unknown until this register's daily report has loaded. */
  todayTransactions?: number;
  lastActivity: string;
  location: string;
}

interface CashShift {
  id: string;
  name: string;
  startTime: string;
  endTime?: string;
  registerId: string;
  operatorId: UserId;
  startingCash: number;
  expectedAmount?: number;
  totalRevenue: number;
  processedOrders: number;
  status: "active" | "ended" | "closed";
  /** Actual API fields retained while mapping the display model below. */
  startedAt?: string | Date;
  endedAt?: string | Date;
  startAmount?: number;
  totalTransactions?: number;
}

// 響應式狀態
const currentRegister = ref<CashRegister | null>(null);
const currentShift = ref<CashShift | null>(null);
const showCashMovementDialog = ref(false);
const showPromotionsDialog = ref(false);

// 統計數據
/** Null until the daily report of the selected register has loaded. */
const todayStats = ref<{
  revenue: number;
  orders: number;
  avgOrderValue: number;
} | null>(null);
const shiftFailed = ref(false);
const transactionsFailed = ref(false);
const promotionsFailed = ref(false);
// Lists asked for before an optimistic toggle finished must not undo it.
const { track, read } = useRowWrites<string>();

// 收銀櫃列表
const registers = ref<CashRegister[]>([]);
const registersUnknown = computed(
  () => registersFailed.value && !registers.value.length,
);
const shiftUnknown = computed(
  () => shiftFailed.value || registersUnknown.value,
);

// 最近交易
const recentTransactions = ref<CashMovement[]>([]);
const latestShiftId = ref<string>();

// 促銷活動
const activePromotions = computed(() =>
  allPromotions.value.filter((p) => getCouponStatus(p) === "active"),
);

const allPromotions = ref<Promotion[]>([]);
const promotionPage = ref(1);
const promotionPages = ref(1);
const editingPromotion = ref<Promotion>();

// 快速收款
const quickPayment = ref({
  orderNumber: "",
  amount: 0,
  paymentMethod: "",
});

const marketCheckoutPayment = ref<{
  checkoutId: string;
  paymentMethod: MarketCheckoutPosPaymentMethod;
}>({
  checkoutId: "",
  paymentMethod: "cash",
});

// 現金管理
const cashMovement = ref({
  type: "",
  amount: 0,
  description: "",
});

// Modal 狀態
const showCreateRegisterModal = ref(false);
const newRegisterName = ref("");
const showStartShiftModal = ref(false);
const startingCashAmount = ref(0);
const showEndShiftModal = ref(false);
// `null`, not 0, means the cashier has not performed a physical count yet.
const endingCashAmount = ref<number | null>(null);
const showCreatePromotionModal = ref(false);

// 計算屬性
const canProcessQuickPayment = computed(() => {
  return (
    quickPayment.value.orderNumber.trim() &&
    quickPayment.value.amount > 0 &&
    quickPayment.value.paymentMethod &&
    authStore.restaurantId &&
    currentRegister.value?.id &&
    currentShift.value?.id
  );
});

const canProcessMarketCheckoutPayment = computed(() => {
  return (
    marketCheckoutPayment.value.checkoutId.trim().length > 0 &&
    marketCheckoutPayment.value.paymentMethod &&
    currentRegister.value &&
    currentShift.value
  );
});

const canProcessCashMovement = computed(() => {
  return (
    cashMovement.value.type &&
    cashMovement.value.amount > 0 &&
    cashMovement.value.description
  );
});

const hasValidEndingCash = computed(
  () =>
    typeof endingCashAmount.value === "number" &&
    Number.isFinite(endingCashAmount.value) &&
    endingCashAmount.value >= 0,
);

// 輔助函數
// formatTime treats a bare string as an "HH:mm" time-of-day, so ISO datetimes
// must be converted to a Date first. A missing end time is normal for an open
// shift; never leak "Invalid Date" into the cashier UI.
const formatClockTime = (dateTime?: string) => {
  const date = new Date(dateTime ?? "");
  return Number.isFinite(date.getTime()) ? formatTime(date) : "—";
};

const validIsoDate = (value: unknown): string | undefined => {
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value.toISOString() : undefined;
  }
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : undefined;
};

const formatDrawerBalance = (register: CashRegister | null | undefined) =>
  typeof register?.currentBalance === "number" &&
  Number.isFinite(register.currentBalance)
    ? formatPrice(register.currentBalance)
    : "—";

const normalizeRegister = (value: unknown): CashRegister => {
  const register = (value ?? {}) as Record<string, unknown>;
  const status =
    register.status === "active" ||
    register.status === "inactive" ||
    register.status === "maintenance"
      ? register.status
      : register.isActive === false
        ? "inactive"
        : "active";
  const todayTransactions = register.todayTransactions;

  return {
    id: typeof register.id === "string" ? register.id : "",
    name: typeof register.name === "string" ? register.name : "",
    status,
    // Deliberately do not copy a non-contract `currentBalance` property.
    // The dashboard cannot safely infer a drawer total from register config.
    todayTransactions:
      typeof todayTransactions === "number" &&
      Number.isFinite(todayTransactions)
        ? todayTransactions
        : undefined,
    lastActivity:
      validIsoDate(register.lastActivity ?? register.updatedAt) ?? "",
    location: typeof register.location === "string" ? register.location : "",
  };
};

const getRegisterStatusClass = (status: CashRegister["status"]) =>
  ({
    active: "badge badge-success",
    inactive: "badge",
    maintenance: "badge badge-warning",
  })[status];

const discountText = (promotion: Promotion) =>
  promotion.discountType === "percentage"
    ? `${promotion.discountValue}%`
    : formatPrice(promotion.discountValue);

const getTransactionIcon = (type: string) => {
  const icons: Record<string, Component> = {
    sale: BanknotesIcon,
    refund: MinusIcon,
    cash_in: PlusIcon,
    cash_out: MinusIcon,
    count: AdjustmentsHorizontalIcon,
    closing: BanknotesIcon,
  };
  return icons[type] || DocumentTextIcon;
};

// The server describes a counter sale by its payment id, which says nothing.
const transactionNote = (description: string) =>
  description.startsWith("POS payment pay_")
    ? t("pos.tabs.checkout")
    : description;

const getTransactionTypeText = (type: string) => {
  const texts: Record<string, string> = {
    opening: t("pos.transactionType.opening"),
    sale: t("pos.transactionType.sale"),
    refund: t("pos.transactionType.refund"),
    cash_in: t("pos.transactionType.cashIn"),
    cash_out: t("pos.transactionType.cashOut"),
    count: t("pos.transactionType.drawerCount"),
    closing: t("pos.transactionType.closing"),
  };
  return texts[type] || type;
};

const selectRegister = async (register: CashRegister) => {
  // The same register refreshes in place; only a switch blanks the panel.
  if (currentRegister.value?.id === register.id) {
    register.currentBalance ??= currentRegister.value.currentBalance;
  } else {
    currentShift.value = null;
    recentTransactions.value = [];
    latestShiftId.value = undefined;
    register.currentBalance = undefined;
    todayStats.value = null;
  }
  currentRegister.value = register;
  shiftFailed.value = false;
  transactionsFailed.value = false;
  selectingRegisterId.value = register.id;
  try {
    await Promise.all([loadCurrentShift(register.id), loadDailyStats()]);
    if (currentRegister.value?.id === register.id) await refreshTransactions();
  } finally {
    if (selectingRegisterId.value === register.id) {
      selectingRegisterId.value = null;
    }
  }
};

const refreshRegister = async () => {
  if (currentRegister.value) await selectRegister(currentRegister.value);
};

const createRegister = () => {
  newRegisterName.value = "";
  showCreateRegisterModal.value = true;
};

const createRegisterAction = useAsyncAction(
  withShiftErrors(async (name: string) => {
    const response = await api.post("/pos/registers", {
      name,
      restaurantId: authStore.restaurantId,
      location: t("pos.defaults.locationPending"),
    });
    if (response.data.success) {
      showCreateRegisterModal.value = false;
      await loadRegisters();
      // loadRegisters replaces the list with fresh objects, so match by id.
      const created = registers.value.find(
        (r) => r.id === (response.data.data as { id?: string } | undefined)?.id,
      );
      if (created) await selectRegister(created);
    }
  }, showShiftError),
);

const confirmCreateRegister = async () => {
  const name = newRegisterName.value.trim();
  if (name) await createRegisterAction.run(name);
};

// Both directions flip the row before the request and flip it back if the
// server refuses.
const setRegisterStatus = async (
  registerId: string,
  status: "active" | "inactive",
) => {
  const findRow = () => registers.value.find((r) => r.id === registerId);
  const row = findRow();
  const previous = row?.status;
  if (row) row.status = status;
  try {
    await track(() =>
      api.post(
        `/pos/registers/${registerId}/${status === "active" ? "activate" : "deactivate"}`,
      ),
    );
  } catch (error) {
    const current = findRow();
    if (previous && current?.status === status) current.status = previous;
    throw error;
  }
  return findRow();
};

const activateRegisterAction = useAsyncAction(
  withShiftErrors(async (registerId: string) => {
    const register = await setRegisterStatus(registerId, "active");
    if (register) register.lastActivity = new Date().toISOString();
  }, showShiftError),
);
const activateRegister = (registerId: string) =>
  activateRegisterAction.run(registerId);

// Toast body with an Undo button; vue-toastification renders it as a component.
const UndoToast = defineComponent({
  props: { message: String, label: String },
  emits: ["undo"],
  setup:
    (props, { emit }) =>
    () =>
      h("div", { class: "flex items-center justify-between gap-4" }, [
        h("span", props.message),
        h(
          "button",
          {
            type: "button",
            "data-testid": "pos-undo-deactivate",
            class: "font-semibold underline",
            onClick: () => emit("undo"),
          },
          props.label,
        ),
      ]),
});

// Turning a register off is reversible, so apply it at once and offer Undo
// instead of asking first.
const deactivateRegisterAction = useAsyncAction(
  withShiftErrors(async (registerId: string) => {
    const register = await setRegisterStatus(registerId, "inactive");
    toast(
      {
        component: UndoToast,
        props: {
          message: t("pos.registerDeactivated", { name: register?.name ?? "" }),
          label: t("pos.undo"),
        },
        listeners: { undo: () => void activateRegister(registerId) },
      },
      { timeout: 8000 },
    );
  }, showShiftError),
);
const deactivateRegister = (registerId: string) =>
  deactivateRegisterAction.run(registerId);

const startShift = async () => {
  if (currentRegister.value?.status !== "active") {
    const active = registers.value.filter((r) => r.status === "active");
    if (active.length !== 1) {
      toast.warning(t("pos.selectRegisterFirst"));
      return;
    }
    await selectRegister(active[0]);
  }
  startingCashAmount.value = 0;
  showStartShiftModal.value = true;
};

// Starting a shift returns the shift itself, so show it from that response and
// let the totals refresh alongside rather than re-reading what we just wrote.
const startShiftAction = useAsyncAction(
  withShiftErrors(async (amount: number) => {
    const register = currentRegister.value;
    if (!register) return;
    const response = await api.post("/pos/shifts/start", {
      registerId: register.id,
      startAmount: amount,
      operatorId: authStore.user?.id ?? "",
    });
    if (!(response.data.success && response.data.data)) return;
    showStartShiftModal.value = false;
    const shift = unwrapApiPayload<ShiftPayload>(response.data.data);
    if (shift.id && (shift.startedAt ?? shift.startTime)) {
      applyShift(shift, register, amount);
      latestShiftId.value = shift.id;
      recentTransactions.value = [];
      void loadDailyStats();
    } else {
      await refreshRegister();
    }
  }, showShiftError),
);

const confirmStartShift = () => {
  if (!currentRegister.value) return Promise.resolve();
  return startShiftAction.run(startingCashAmount.value);
};

const endShift = () => {
  if (!currentShift.value) return;
  endingCashAmount.value = null;
  showEndShiftModal.value = true;
};

// The shift is over once the POST returns; the register's totals and its last
// movements are independent reads, so fetch them together.
const endShiftAction = useAsyncAction(
  withShiftErrors(async (shiftId: string, actualAmount: number | null) => {
    await api.post(`/pos/shifts/${shiftId}/end`, { actualAmount });
    showEndShiftModal.value = false;
    latestShiftId.value = shiftId;
    currentShift.value = null;
    if (currentRegister.value) currentRegister.value.currentBalance = undefined;
    await Promise.all([loadDailyStats(), refreshTransactions()]);
  }, showShiftError),
);

const confirmEndShift = () => {
  if (!currentShift.value || !hasValidEndingCash.value) {
    return Promise.resolve();
  }
  return endShiftAction.run(currentShift.value.id, endingCashAmount.value);
};

const getShiftDuration = () => {
  if (!currentShift.value) return "0";
  const start = new Date(currentShift.value.startTime);
  if (!Number.isFinite(start.getTime())) return "0";
  const now = new Date();
  const hours = Math.floor(
    (now.getTime() - start.getTime()) / (1000 * 60 * 60),
  );
  return hours.toString();
};

const payOrder = posService.createOrderPayment();
const quickPaymentAction = useAsyncAction(
  async () => {
    const { orderNumber, amount, paymentMethod } = quickPayment.value;
    const response = await payOrder({
      orderId: orderNumber.trim(),
      restaurantId: authStore.restaurantId!,
      registerId: currentRegister.value!.id,
      shiftId: currentShift.value!.id,
      amount,
      expectedTotal: amount,
      method: paymentMethod,
    });

    if (response.data.success) {
      toast.success(t("cashier.alerts.paymentSuccess"));
      // 重置表單
      quickPayment.value = {
        orderNumber: "",
        amount: 0,
        paymentMethod: "",
      };
      await refreshRegister();
    }
  },
  {
    fallbackError: operationFailed(),
    codeMessages: { ORDER_NOT_FOUND: () => t("pos.orderNotFound") },
  },
);
const processQuickPayment = () =>
  canProcessQuickPayment.value
    ? quickPaymentAction.run()
    : Promise.resolve(undefined);

const marketPaymentAction = useAsyncAction(
  async () => {
    await posService.payMarketCheckout({
      checkoutId: marketCheckoutPayment.value.checkoutId.trim(),
      registerId: currentRegister.value!.id,
      shiftId: currentShift.value!.id,
      paymentMethod: marketCheckoutPayment.value.paymentMethod,
    });
    toast.success(t("cashier.alerts.paymentSuccess"));
    marketCheckoutPayment.value = {
      checkoutId: "",
      paymentMethod: "cash",
    };
    await refreshRegister();
  },
  {
    fallbackError: operationFailed(),
    codeMessages: Object.fromEntries(
      [
        "MARKET_CHECKOUT_NOT_PAYABLE",
        "MARKET_CHECKOUT_REFUNDED",
        "MARKET_CHECKOUT_ORDER_CANCELLED",
        "MARKET_CHECKOUT_ORDER_ALREADY_PAID",
        "MARKET_CHECKOUT_ALREADY_PAID",
      ].map((code) => [code, () => t(`pos.marketCheckoutErrors.${code}`)]),
    ),
  },
);
const processMarketCheckoutPayment = () =>
  canProcessMarketCheckoutPayment.value
    ? marketPaymentAction.run()
    : Promise.resolve(undefined);

const openCashMovement = async (register: CashRegister) => {
  await selectRegister(register);
  if (!currentShift.value) return;
  showCashMovementDialog.value = true;
  cashMovement.value = { type: "", amount: 0, description: "" };
};

const closeCashMovementDialog = () => {
  showCashMovementDialog.value = false;
};

const cashMovementAction = useAsyncAction(
  async () => {
    if (!currentRegister.value || !currentShift.value) return;
    const { type, amount } = cashMovement.value;
    if (type === "cash_out" || type === "refund") {
      const { summary } = await loadShiftReport(currentShift.value.id);
      if (amount > summary.expectedCashAmount) {
        const confirmed = await confirm({
          type: "danger",
          title: t("pos.cashOutOverTitle"),
          message: t("pos.cashOutOverMessage", {
            amount: formatPrice(amount),
            expected: formatPrice(summary.expectedCashAmount),
          }),
          confirmLabel: t("pos.confirmOperation"),
        });
        if (!confirmed) return;
      }
    }
    const response = await api.post(
      `/pos/shifts/${currentShift.value.id}/cash-movements`,
      {
        type: cashMovement.value.type,
        amount: cashMovement.value.amount,
        description: cashMovement.value.description,
      },
    );

    if (response.data.success) {
      currentRegister.value.lastActivity = new Date().toISOString();

      closeCashMovementDialog();
      await refreshRegister();
    }
  },
  { fallbackError: operationFailed() },
);
const processCashMovement = () =>
  canProcessCashMovement.value
    ? cashMovementAction.run()
    : Promise.resolve(undefined);

const openPromotionsDialog = () => {
  showPromotionsDialog.value = true;
};

const closePromotionsDialog = () => {
  showPromotionsDialog.value = false;
};

const createPromotion = () => {
  editingPromotion.value = undefined;
  showCreatePromotionModal.value = true;
};

const editPromotion = (promotion: Promotion) => {
  editingPromotion.value = promotion;
  showCreatePromotionModal.value = true;
};

const savePromotionAction = useAsyncAction(
  async (data: PromotionInput) => {
    if (editingPromotion.value)
      await posService.updatePromotion(String(editingPromotion.value.id), data);
    else
      await posService.createPromotion({
        ...data,
        restaurantId: authStore.restaurantId ?? undefined,
      });
    showCreatePromotionModal.value = false;
    await loadPromotions();
  },
  { fallbackError: operationFailed() },
);
const savePromotion = (data: PromotionInput) =>
  canManagePromotions.value
    ? savePromotionAction.run(data)
    : Promise.resolve(undefined);

const togglePromotionAction = useAsyncAction(
  async (promotion: Promotion) => {
    const next = !promotion.isActive;
    const findRow = () =>
      allPromotions.value.find((p) => p.id === promotion.id);
    const row = findRow();
    if (row) row.isActive = next;
    try {
      await track(() =>
        posService.updatePromotion(String(promotion.id), { isActive: next }),
      );
    } catch (error) {
      const current = findRow();
      if (current?.isActive === next) current.isActive = !next;
      throw error;
    }
  },
  { fallbackError: operationFailed() },
);
const togglePromotion = (promotion: Promotion) =>
  togglePromotionAction.run(promotion);

const deletePromotionAction = useAsyncAction(
  async (promotion: Promotion) => {
    await posService.deletePromotion(String(promotion.id));
    await loadPromotions();
  },
  { fallbackError: operationFailed() },
);
// Deleting cannot be undone, so it keeps its confirmation.
const { confirm } = useConfirmModal();
const deletePromotion = async (promotion: Promotion) => {
  const confirmed = await confirm({
    type: "danger",
    title: t("common.delete"),
    message: t("coupons.messages.deleteConfirm", { name: promotion.name }),
    confirmLabel: t("common.delete"),
  });
  if (confirmed) await deletePromotionAction.run(promotion);
};

const isProcessing = computed(() =>
  [
    createRegisterAction,
    activateRegisterAction,
    deactivateRegisterAction,
    startShiftAction,
    endShiftAction,
    quickPaymentAction,
    marketPaymentAction,
    cashMovementAction,
    savePromotionAction,
    togglePromotionAction,
    deletePromotionAction,
  ].some((action) => action.pending.value),
);

const changePromotionPage = async (page: number) => {
  promotionPage.value = page;
  await loadPromotions();
};

const refreshTransactions = async () => {
  const registerId = currentRegister.value?.id;
  const shiftId = currentShift.value?.id ?? latestShiftId.value;
  if (!registerId || !shiftId) {
    recentTransactions.value = [];
    // Only a shift and a daily report that did load prove there are none.
    transactionsFailed.value = shiftFailed.value || !todayStats.value;
    return;
  }
  try {
    const movements = await posService.getCashMovements(shiftId);
    if (
      currentRegister.value?.id === registerId &&
      (currentShift.value?.id ?? latestShiftId.value) === shiftId
    ) {
      recentTransactions.value = movements;
      transactionsFailed.value = false;
    }
  } catch (error) {
    console.error("Failed to load transactions:", error);
    transactionsFailed.value = true;
  }
};

const exportAction = useAsyncAction(async () => {
  try {
    const today = toLocalDateStr(new Date());
    const response = await api.get<string>("/pos/reports/export", {
      type: "daily",
      format: "csv",
      startDate: today,
      restaurantId: authStore.restaurantId ?? undefined,
    });
    // The body is the CSV text itself, not the JSON envelope. The BOM makes
    // Excel read the Chinese headers as UTF-8.
    const csv = response.data as unknown as string;
    const blob = new Blob([`\uFEFF${csv}`], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `transactions-${today}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  } catch (error) {
    console.error("Failed to export transactions:", error);
    toast.error(operationFailed());
  }
});

const report = ref<Awaited<ReturnType<typeof loadShiftReport>>>();
const reportAction = useAsyncAction(async () => {
  const id = currentShift.value?.id;
  if (!id) return;
  try {
    const result = await loadShiftReport(id);
    if (currentShift.value?.id !== id) return;
    report.value = result;
  } catch {
    toast.error(operationFailed());
  }
});
const transactionsAction = useAsyncAction(() => refreshTransactions());

const reportRows = computed(() => {
  const data = report.value;
  if (!data) return [];
  const { cashSales, cardSales, digitalSales } = data.breakdown;
  return [
    {
      label: t("cashier.totalOrders"),
      value: String(data.orderStats.totalOrders),
    },
    {
      label: t("cashier.total"),
      value: formatPrice(cashSales + cardSales + digitalSales),
    },
    {
      label: t("cashier.refundAmount"),
      value: formatPrice(data.summary.totalRefunds),
    },
    {
      label: t("cashier.systemAmount"),
      value: formatPrice(data.summary.expectedCashAmount),
    },
  ];
});

// --- Data loading functions ---
const loadRegisters = async () => {
  try {
    const params: Record<string, string> = {};
    if (authStore.restaurantId) {
      params.restaurantId = authStore.restaurantId;
    }
    const response = await read(() => api.get("/pos/registers", params));
    if (response.data.success && response.data.data) {
      const known = new Map(
        registers.value.map((r) => [r.id, r.todayTransactions]),
      );
      registers.value = unwrapApiList<unknown>(response.data.data).map(
        (value) => {
          const register = normalizeRegister(value);
          register.todayTransactions ??= known.get(register.id);
          return register;
        },
      );
    }
    registersFailed.value = false;
  } catch (error) {
    console.error("Failed to load registers:", error);
    registersFailed.value = true;
  } finally {
    registersLoaded.value = true;
  }
};

type ShiftPayload = Partial<CashShift> & {
  totalSales?: number;
  startedAt?: string | Date;
  endedAt?: string | Date;
  startAmount?: number;
  totalTransactions?: number;
};

const applyShift = (
  shiftData: ShiftPayload,
  register: CashRegister,
  fallbackBalance?: number,
) => {
  currentShift.value = {
    id: shiftData.id || "",
    name: shiftData.name || "",
    startTime: validIsoDate(shiftData.startedAt ?? shiftData.startTime) ?? "",
    endTime: validIsoDate(shiftData.endedAt ?? shiftData.endTime),
    registerId: shiftData.registerId || register.id,
    operatorId: shiftData.operatorId || "",
    startingCash: shiftData.startAmount ?? shiftData.startingCash ?? 0,
    expectedAmount: shiftData.expectedAmount,
    totalRevenue: shiftData.totalSales || 0,
    processedOrders:
      shiftData.totalTransactions ?? shiftData.processedOrders ?? 0,
    status:
      shiftData.status === "ended" || shiftData.status === "closed"
        ? "ended"
        : "active",
  };
  // A just-opened shift expects exactly its opening cash.
  register.currentBalance = shiftData.expectedAmount ?? fallbackBalance;
};

const loadCurrentShift = async (registerId: string) => {
  try {
    const response = await api.get(`/pos/shifts/current/${registerId}`);
    if (currentRegister.value?.id !== registerId) return;
    if (response.data.success && response.data.data) {
      applyShift(
        unwrapApiPayload<ShiftPayload>(response.data.data),
        currentRegister.value,
      );
    } else {
      currentShift.value = null;
    }
  } catch {
    if (currentRegister.value?.id !== registerId) return;
    // A failed re-read keeps the shift already on screen.
    if (!currentShift.value) shiftFailed.value = true;
  }
};

const loadDailyStats = async () => {
  const register = currentRegister.value;
  if (!register) return;
  try {
    const stats = await posService.getDailyStats(
      register.id,
      undefined,
      authStore.restaurantId ?? undefined,
    );
    if (currentRegister.value?.id !== register.id) return;
    todayStats.value = {
      revenue: stats.totalSales,
      orders: stats.totalOrders,
      avgOrderValue: stats.avgOrderValue,
    };
    register.todayTransactions = stats.totalOrders;
    latestShiftId.value = stats.latestShiftId;
  } catch (error) {
    console.error("Failed to load daily stats:", error);
  }
};

const loadPromotions = async () => {
  if (!hasPromotions.value) return;
  isLoadingPromotions.value = true;
  try {
    const result = await read(() =>
      posService.getPromotions(
        promotionPage.value,
        authStore.restaurantId ?? undefined,
      ),
    );
    promotionPages.value = result.pagination.pages;
    if (promotionPage.value > Math.max(1, promotionPages.value)) {
      promotionPage.value = Math.max(1, promotionPages.value);
      await loadPromotions();
      return;
    }
    allPromotions.value = result.promotions;
    promotionsFailed.value = false;
  } catch (error) {
    console.error("Failed to load promotions:", error);
    promotionsFailed.value = true;
  } finally {
    isLoadingPromotions.value = false;
  }
};

const loadRegister = async () => {
  await loadRegisters();
  // The list is made of fresh objects, so the selected one is matched by id.
  // A deactivated register must not become the default: Start Shift would then
  // offer to open a shift on a register the owner turned off.
  const selected =
    registers.value.find((r) => r.id === currentRegister.value?.id) ??
    registers.value.find((r) => r.status === "active");
  if (selected) await selectRegister(selected);
};

const reload = () => Promise.all([loadRegister(), loadPromotions()]);

// 生命週期
onMounted(async () => {
  // Promotions do not depend on the register list; start both requests now.
  watch(
    hasPromotions,
    (ready) => {
      if (ready) void loadPromotions();
      else allPromotions.value = [];
    },
    { immediate: true },
  );
  await loadRegister();
});
</script>
