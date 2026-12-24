<template>
  <div class="ui-page pos-management">
    <dialog
      ref="reportDialog"
      class="ui-panel m-auto rounded-lg p-6"
      aria-labelledby="report-title"
    >
      <h2 id="report-title" class="font-semibold">
        {{ t("cashier.shiftReport") }} {{ report?.shift.id }}
      </h2>
      <dl v-if="report" class="my-4 grid grid-cols-2 gap-3">
        <dt>{{ t("cashier.totalOrders") }}</dt>
        <dd>{{ report.orderStats.totalOrders }}</dd>
        <dt>{{ t("cashier.total") }}</dt>
        <dd>
          {{
            formatPrice(
              report.breakdown.cashSales +
                report.breakdown.cardSales +
                report.breakdown.digitalSales,
            )
          }}
        </dd>
        <dt>{{ t("cashier.refundAmount") }}</dt>
        <dd>{{ formatPrice(report.summary.totalRefunds) }}</dd>
        <dt>{{ t("cashier.systemAmount") }}</dt>
        <dd>{{ formatPrice(report.summary.expectedCashAmount) }}</dd>
      </dl>
      <form method="dialog">
        <button>{{ t("common.close") }}</button>
      </form>
    </dialog>
    <!-- 收銀櫃管理操作列 -->
    <div
      class="mb-6 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between"
    >
      <div class="flex flex-wrap items-center gap-3">
        <!-- 收銀櫃狀態 -->
        <div class="bg-green-50 px-4 py-2 rounded-2xl">
          <p class="text-sm text-green-800 font-medium">
            {{ t("pos.register") }}:
            {{ currentRegister?.name || t("pos.notSelected") }}
          </p>
          <p class="text-xs text-green-700">
            {{ t("pos.balance") }}:
            {{ formatDrawerBalance(currentRegister) }}
          </p>
        </div>

        <!-- 班次資訊 -->
        <div class="bg-blue-50 px-4 py-2 rounded-2xl">
          <p class="text-sm text-blue-800 font-medium">
            {{ t("pos.shift") }}:
            {{
              currentShift?.name ||
              (currentShift ? t("pos.shiftActive") : t("pos.notStarted"))
            }}
          </p>
          <p class="text-xs text-blue-700">
            {{
              currentShift
                ? `${formatClockTime(currentShift.startTime)} - ${formatClockTime(currentShift.endTime || "")}`
                : t("pos.pleaseStartShift")
            }}
          </p>
        </div>
      </div>

      <!-- 功能按鈕 -->
      <div class="flex flex-wrap items-center gap-2">
        <button
          v-if="!currentShift"
          data-testid="pos-start-shift"
          :disabled="isSelectingRegister"
          class="px-4 py-2 disabled:opacity-50 bg-ios-green text-white rounded-full hover:bg-green-600 transition-colors text-sm"
          @click="startShift"
        >
          {{ t("pos.startShift") }}
        </button>
        <button
          v-else
          data-testid="pos-open-end-shift"
          class="px-4 py-2 bg-ios-red text-white rounded-full hover:bg-red-600 transition-colors text-sm"
          @click="endShift"
        >
          {{ t("pos.endShift") }}
        </button>

        <button
          class="px-3 py-2 bg-primary-700 text-white rounded-full hover:bg-primary-800 transition-colors text-sm"
          @click="openRegisterManagement"
        >
          {{ t("pos.registerManagement") }}
        </button>

        <button
          v-if="canManagePromotions"
          class="px-3 py-2 bg-ios-orange text-white rounded-full hover:bg-orange-600 transition-colors text-sm"
          @click="openPromotionsDialog"
        >
          {{ t("pos.promotionManagement") }}
        </button>
      </div>
    </div>

    <!-- 統計卡片 -->
    <div class="admin-stat-strip grid grid-cols-1 md:grid-cols-4 gap-6 mb-8">
      <div class="ui-panel bg-white rounded-lg shadow p-6">
        <div class="flex items-center">
          <div class="p-3 rounded-full bg-blue-100">
            <BanknotesIcon class="h-6 w-6 text-blue-700" />
          </div>
          <div class="ml-4">
            <p class="text-sm font-medium text-gray-500">
              {{ t("pos.todayRevenue") }}
            </p>
            <p class="text-2xl font-semibold text-gray-900">
              {{ formatPrice(todayStats.revenue) }}
            </p>
          </div>
        </div>
      </div>

      <div class="ui-panel bg-white rounded-lg shadow p-6">
        <div class="flex items-center">
          <div class="p-3 rounded-full bg-green-100">
            <ShoppingCartIcon class="h-6 w-6 text-green-700" />
          </div>
          <div class="ml-4">
            <p class="text-sm font-medium text-gray-500">
              {{ t("pos.orderCount") }}
            </p>
            <p class="text-2xl font-semibold text-gray-900">
              {{ todayStats.orders }}
            </p>
          </div>
        </div>
      </div>

      <div class="ui-panel bg-white rounded-lg shadow p-6">
        <div class="flex items-center">
          <div class="p-3 rounded-full bg-teal-100">
            <UserGroupIcon class="h-6 w-6 text-teal-700" />
          </div>
          <div class="ml-4">
            <p class="text-sm font-medium text-gray-500">
              {{ t("pos.activeRegisters") }}
            </p>
            <p class="text-2xl font-semibold text-gray-900">
              {{ registers.filter((r) => r.status === "active").length }}
            </p>
          </div>
        </div>
      </div>

      <div class="ui-panel bg-white rounded-lg shadow p-6">
        <div class="flex items-center">
          <div class="p-3 rounded-full bg-yellow-100">
            <ClockIcon class="h-6 w-6 text-yellow-700" />
          </div>
          <div class="ml-4">
            <p class="text-sm font-medium text-gray-500">
              {{ t("dashboard.averageOrderValue") }}
            </p>
            <p class="text-2xl font-semibold text-gray-900">
              {{ formatPrice(todayStats.avgOrderValue) }}
            </p>
          </div>
        </div>
      </div>
    </div>

    <!-- 主要內容區 -->
    <div class="grid grid-cols-1 lg:grid-cols-3 gap-8">
      <!-- 左側：現金櫃管理 -->
      <div class="lg:col-span-2 space-y-6">
        <!-- 收銀櫃列表 -->
        <div class="ui-panel bg-white rounded-lg shadow">
          <div class="p-6 border-b border-gray-200">
            <div class="ui-toolbar flex items-center justify-between">
              <h2 class="text-xl font-semibold text-gray-900">
                {{ t("pos.registerList") }}
              </h2>
              <!-- Creating a register is owner/admin only on the API. -->
              <button
                v-if="canManageRegisters"
                class="px-4 py-2 bg-primary-700 text-white rounded-lg hover:bg-primary-800 transition-colors text-sm"
                data-testid="pos-add-register"
                @click="createRegister"
              >
                {{ t("pos.addRegister") }}
              </button>
            </div>
          </div>

          <div class="p-6">
            <p
              v-if="registers.length === 0 && !canManageRegisters"
              data-testid="pos-no-register"
              class="text-sm text-gray-600"
            >
              {{ t("pos.noRegisterAskOwner") }}
            </p>
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div
                v-for="register in registers"
                :key="register.id"
                :aria-busy="selectingRegisterId === register.id"
                :class="[
                  'relative border-2 rounded-lg p-4 cursor-pointer transition-all',
                  currentRegister?.id === register.id
                    ? 'border-blue-500 bg-blue-50'
                    : 'border-gray-200 hover:border-gray-300',
                ]"
                @click="selectRegister(register)"
              >
                <div class="ui-toolbar flex items-center justify-between mb-3">
                  <h3 class="font-medium text-gray-900">{{ register.name }}</h3>
                  <span class="flex items-center gap-2">
                    <span
                      v-if="selectingRegisterId === register.id"
                      data-testid="pos-register-loading"
                    >
                      <ArrowPathIcon
                        class="h-4 w-4 animate-spin text-ios-blue"
                        aria-hidden="true"
                      />
                    </span>
                    <span
                      :class="getRegisterStatusClass(register.status)"
                      class="px-2 py-1 text-xs font-medium rounded-full"
                    >
                      {{ getRegisterStatusText(register.status) }}
                    </span>
                  </span>
                </div>

                <div class="space-y-2 text-sm">
                  <div class="ui-toolbar flex justify-between">
                    <span class="text-gray-600"
                      >{{ t("pos.currentBalance") }}:</span
                    >
                    <span class="font-semibold">{{
                      formatDrawerBalance(register)
                    }}</span>
                  </div>
                  <div class="ui-toolbar flex justify-between">
                    <span class="text-gray-600"
                      >{{ t("pos.todayTransactions") }}:</span
                    >
                    <span>{{ register.todayTransactions }}</span>
                  </div>
                  <div class="ui-toolbar flex justify-between">
                    <span class="text-gray-600"
                      >{{ t("pos.lastActivity") }}:</span
                    >
                    <span>{{ formatClockTime(register.lastActivity) }}</span>
                  </div>
                </div>

                <div class="mt-4 flex space-x-2">
                  <button
                    v-if="register.status === 'inactive'"
                    :data-testid="`pos-activate-${register.id}`"
                    :disabled="isProcessing"
                    class="flex-1 py-2 bg-green-600 text-white rounded text-xs hover:bg-green-700 transition-colors disabled:opacity-50"
                    @click.stop="activateRegister(register.id)"
                  >
                    {{ t("pos.activate") }}
                  </button>
                  <button
                    v-else
                    :data-testid="`pos-deactivate-${register.id}`"
                    :disabled="isProcessing"
                    class="flex-1 py-2 bg-gray-600 text-white rounded text-xs hover:bg-gray-700 transition-colors disabled:opacity-50"
                    @click.stop="deactivateRegister(register.id)"
                  >
                    {{ t("pos.deactivate") }}
                  </button>

                  <button
                    class="flex-1 py-2 bg-primary-700 text-white rounded text-xs hover:bg-primary-800 transition-colors"
                    @click.stop="openCashMovement(register)"
                  >
                    {{ t("pos.cashManagement") }}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- 最近交易 -->
        <div class="ui-panel bg-white rounded-lg shadow">
          <div class="p-6 border-b border-gray-200">
            <div class="ui-toolbar flex items-center justify-between">
              <h2 class="text-xl font-semibold text-gray-900">
                {{ t("pos.recentTransactions") }}
              </h2>
              <div class="flex space-x-2">
                <button
                  v-if="canExportTransactions"
                  data-testid="pos-export-transactions"
                  class="px-3 py-1 bg-gray-100 text-gray-600 rounded text-sm hover:bg-gray-200 transition-colors"
                  @click="exportTransactions"
                >
                  {{ t("pos.export") }}
                </button>
                <button
                  data-testid="refresh-btn"
                  :aria-label="t('orders.refresh')"
                  :title="t('orders.refresh')"
                  class="p-2 bg-gray-100 rounded hover:bg-gray-200 transition-colors"
                  @click="refreshTransactions"
                >
                  <ArrowPathIcon class="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>

          <div class="divide-y divide-gray-200">
            <div
              v-for="transaction in recentTransactions"
              :key="transaction.id"
              class="p-4 hover:bg-gray-50"
            >
              <div class="ui-toolbar flex items-center justify-between">
                <div class="flex items-center">
                  <div class="flex-shrink-0">
                    <div
                      :class="[
                        'w-10 h-10 rounded-full flex items-center justify-center',
                        getTransactionTypeColor(transaction.type),
                      ]"
                    >
                      <component
                        :is="getTransactionIcon(transaction.type)"
                        class="w-5 h-5"
                      />
                    </div>
                  </div>
                  <div class="ml-4">
                    <p class="text-sm font-medium text-gray-900">
                      {{ getTransactionTypeText(transaction.type) }}
                    </p>
                    <p class="text-xs text-gray-500">
                      {{ transaction.description }} -
                      {{ formatDateTime(transaction.createdAt) }}
                    </p>
                  </div>
                </div>
                <div class="text-right">
                  <p
                    :class="[
                      'text-sm font-semibold',
                      transaction.amount >= 0
                        ? 'text-green-700'
                        : 'text-red-700',
                    ]"
                  >
                    {{ transaction.amount >= 0 ? "+" : "-"
                    }}{{ formatPrice(Math.abs(transaction.amount)) }}
                  </p>
                  <p class="text-xs text-gray-500">
                    {{ transaction.registerId }}
                  </p>
                </div>
              </div>
            </div>

            <!-- 空狀態 -->
            <div
              v-if="recentTransactions.length === 0"
              class="p-12 text-center"
            >
              <DocumentTextIcon class="mx-auto h-12 w-12 text-gray-400 mb-4" />
              <h3 class="text-lg font-medium text-gray-900 mb-2">
                {{ t("pos.noTransactions") }}
              </h3>
              <p class="text-gray-500">{{ t("pos.noTransactionsHint") }}</p>
            </div>
          </div>
        </div>
      </div>

      <!-- 右側：快速操作 -->
      <div class="space-y-6">
        <!-- 快速收款 -->
        <div class="ui-panel bg-white rounded-lg shadow">
          <div class="p-6">
            <h3 class="text-lg font-semibold text-gray-900 mb-4">
              {{ t("pos.quickPayment") }}
            </h3>

            <div class="space-y-4">
              <div>
                <label
                  for="posmanagementview-field-1"
                  class="block text-sm font-medium text-gray-700 mb-2"
                  >{{ t("pos.orderNumber") }}</label
                >
                <input
                  id="posmanagementview-field-1"
                  v-model="quickPayment.orderNumber"
                  :disabled="quickPaymentAction.pending.value"
                  type="text"
                  class="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                  :placeholder="t('pos.orderNumberPlaceholder')"
                />
              </div>

              <div>
                <label class="block text-sm font-medium text-gray-700 mb-2">{{
                  t("pos.amount")
                }}</label>
                <div class="relative">
                  <span class="absolute left-3 top-3 text-gray-500">{{
                    currencySymbol
                  }}</span>
                  <input
                    v-model.number="quickPayment.amount"
                    :disabled="quickPaymentAction.pending.value"
                    data-testid="pos-quick-payment-amount"
                    type="number"
                    :step="inputStep"
                    min="0"
                    class="w-full pl-10 pr-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                    :placeholder="inputPlaceholder"
                  />
                </div>
              </div>

              <div>
                <label
                  for="posmanagementview-field-2"
                  class="block text-sm font-medium text-gray-700 mb-2"
                  >{{ t("pos.paymentMethod") }}</label
                >
                <select
                  id="posmanagementview-field-2"
                  v-model="quickPayment.paymentMethod"
                  :disabled="quickPaymentAction.pending.value"
                  class="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                >
                  <option value="">{{ t("pos.selectMethod") }}</option>
                  <option value="cash">{{ t("pos.methods.cash") }}</option>
                  <option value="card">{{ t("pos.methods.card") }}</option>
                </select>
              </div>

              <button
                :disabled="
                  !canProcessQuickPayment || quickPaymentAction.pending.value
                "
                class="w-full py-3 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed font-medium"
                @click="processQuickPayment"
              >
                {{
                  quickPaymentAction.pending.value
                    ? t("common.processing")
                    : t("pos.confirmPayment")
                }}
              </button>
            </div>
          </div>
        </div>

        <!-- 市場結帳收款 -->
        <div
          v-if="!isDisabled('marketCheckouts')"
          class="ui-panel bg-white rounded-lg shadow"
        >
          <div class="p-6">
            <h3 class="text-lg font-semibold text-gray-900 mb-4">
              {{ t("pos.marketCheckoutPayment") }}
            </h3>

            <div class="space-y-4">
              <div>
                <label
                  for="posmanagementview-field-3"
                  class="block text-sm font-medium text-gray-700 mb-2"
                  >{{ t("pos.marketCheckoutId") }}</label
                >
                <input
                  id="posmanagementview-field-3"
                  v-model="marketCheckoutPayment.checkoutId"
                  data-testid="pos-market-checkout-id"
                  type="text"
                  class="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                  :placeholder="t('pos.marketCheckoutIdPlaceholder')"
                />
              </div>

              <div>
                <label
                  for="posmanagementview-field-4"
                  class="block text-sm font-medium text-gray-700 mb-2"
                  >{{ t("pos.paymentMethod") }}</label
                >
                <select
                  id="posmanagementview-field-4"
                  v-model="marketCheckoutPayment.paymentMethod"
                  data-testid="pos-market-checkout-payment-method"
                  class="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                >
                  <option value="cash">{{ t("pos.methods.cash") }}</option>
                  <option value="card">{{ t("pos.methods.card") }}</option>
                </select>
              </div>

              <p class="text-xs text-gray-500">
                {{ t("pos.marketCheckoutPaymentHint") }}
              </p>

              <button
                data-testid="pos-market-checkout-pay"
                :disabled="
                  !canProcessMarketCheckoutPayment ||
                  marketPaymentAction.pending.value
                "
                class="w-full py-3 bg-primary-700 text-white rounded-lg hover:bg-primary-800 transition-colors disabled:opacity-50 disabled:cursor-not-allowed font-medium"
                @click="processMarketCheckoutPayment"
              >
                {{
                  marketPaymentAction.pending.value
                    ? t("common.processing")
                    : t("pos.confirmMarketCheckoutPayment")
                }}
              </button>
            </div>
          </div>
        </div>

        <!-- 促銷活動 -->
        <div v-if="hasPromotions" class="ui-panel bg-white rounded-lg shadow">
          <div class="p-6">
            <div class="ui-toolbar flex items-center justify-between mb-4">
              <h3 class="text-lg font-semibold text-gray-900">
                {{ t("pos.activePromotions") }}
              </h3>
              <button
                v-if="canManagePromotions"
                class="text-blue-700 hover:text-blue-700 text-sm font-medium"
                @click="openPromotionsDialog"
              >
                {{ t("pos.managePromotions") }}
              </button>
            </div>

            <div class="space-y-3">
              <div
                v-for="promotion in activePromotions"
                :key="promotion.id"
                class="p-3 bg-teal-50 rounded-lg border border-teal-200"
              >
                <div class="ui-toolbar flex items-center justify-between">
                  <div>
                    <p class="text-sm font-medium text-teal-900">
                      {{ promotion.name }}
                    </p>
                    <p class="text-xs text-teal-700">
                      {{ promotion.description }} · {{ promotion.code }}
                    </p>
                  </div>
                  <span class="text-sm font-bold text-teal-900">
                    {{
                      promotion.discountType === "percentage"
                        ? `${promotion.discountValue}%`
                        : formatPrice(promotion.discountValue)
                    }}
                  </span>
                </div>
              </div>

              <div
                v-if="activePromotions.length === 0"
                class="text-center py-4"
              >
                <p class="text-sm text-gray-500">{{ t("pos.noPromotions") }}</p>
              </div>
              <div
                v-if="promotionPages > 1"
                class="ui-toolbar flex justify-between gap-2"
              >
                <button
                  :disabled="promotionPage <= 1 || isLoadingPromotions"
                  @click="changePromotionPage(promotionPage - 1)"
                >
                  {{ t("coupons.pagination.previous") }}
                </button>
                <span>{{ promotionPage }} / {{ promotionPages }}</span>
                <button
                  :disabled="
                    promotionPage >= promotionPages || isLoadingPromotions
                  "
                  @click="changePromotionPage(promotionPage + 1)"
                >
                  {{ t("coupons.pagination.next") }}
                </button>
              </div>
            </div>
          </div>
        </div>

        <!-- 今日班次狀況 -->
        <div class="ui-panel bg-white rounded-lg shadow">
          <div class="p-6">
            <div class="ui-toolbar flex items-center justify-between mb-4">
              <h3 class="text-lg font-semibold text-gray-900">
                {{ t("pos.todayShift") }}
              </h3>
              <button
                class="text-blue-700 hover:text-blue-700 text-sm font-medium"
                @click="generateShiftReport"
              >
                {{ t("pos.generateReport") }}
              </button>
            </div>

            <div v-if="currentShift" class="space-y-3">
              <div class="ui-toolbar flex justify-between text-sm">
                <span class="text-gray-600">{{ t("pos.startTime") }}:</span>
                <span class="font-medium">{{
                  formatClockTime(currentShift.startTime)
                }}</span>
              </div>
              <div class="ui-toolbar flex justify-between text-sm">
                <span class="text-gray-600">{{ t("pos.workHours") }}:</span>
                <span class="font-medium"
                  >{{ getShiftDuration() }}{{ t("pos.hours") }}</span
                >
              </div>
              <div class="ui-toolbar flex justify-between text-sm">
                <span class="text-gray-600"
                  >{{ t("pos.processedOrders") }}:</span
                >
                <span class="font-medium">{{
                  currentShift.processedOrders
                }}</span>
              </div>
              <div class="ui-toolbar flex justify-between text-sm">
                <span class="text-gray-600">{{ t("pos.totalRevenue") }}:</span>
                <span class="font-medium text-green-700">{{
                  formatPrice(currentShift.totalRevenue)
                }}</span>
              </div>
            </div>

            <div v-else class="text-center py-4">
              <p class="text-sm text-gray-500 mb-3">{{ t("pos.noShift") }}</p>
              <button
                class="w-full py-2 bg-primary-700 text-white rounded-lg hover:bg-primary-800 transition-colors text-sm"
                @click="startShift"
              >
                {{ t("pos.startShift") }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- 現金管理模態框 -->
    <div
      v-if="showCashMovementDialog"
      class="fixed inset-0 z-50 overflow-y-auto"
    >
      <div class="flex items-center justify-center min-h-screen px-4">
        <div
          class="fixed inset-0 bg-black opacity-30"
          @click="closeCashMovementDialog"
        />
        <div
          class="ui-panel relative bg-white rounded-lg shadow-xl max-w-md w-full p-6"
        >
          <div class="ui-toolbar flex items-center justify-between mb-6">
            <h3 class="text-xl font-semibold text-gray-900">
              {{ t("pos.cashManagement") }}
            </h3>
            <button
              class="text-gray-400 hover:text-gray-600"
              :aria-label="t('common.close')"
              @click="closeCashMovementDialog"
            >
              <XMarkIcon class="w-6 h-6" />
            </button>
          </div>

          <div class="space-y-4">
            <div>
              <label
                for="posmanagementview-field-5"
                class="block text-sm font-medium text-gray-700 mb-2"
                >{{ t("pos.operationType") }}</label
              >
              <select
                id="posmanagementview-field-5"
                v-model="cashMovement.type"
                class="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              >
                <option value="">{{ t("pos.selectMethod") }}</option>
                <option value="cash_in">{{ t("pos.cashIn") }}</option>
                <option value="cash_out">{{ t("pos.cashOut") }}</option>
                <option value="count">{{ t("pos.drawerCount") }}</option>
                <option value="refund">{{ t("pos.refund") }}</option>
              </select>
            </div>

            <div>
              <label
                for="cash-movement-amount"
                class="block text-sm font-medium text-gray-700 mb-2"
                >{{ t("pos.amount") }}</label
              >
              <div class="relative">
                <span class="absolute left-3 top-3 text-gray-500">{{
                  currencySymbol
                }}</span>
                <input
                  id="cash-movement-amount"
                  v-model.number="cashMovement.amount"
                  type="number"
                  :step="inputStep"
                  min="0"
                  class="w-full pl-10 pr-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                  :placeholder="inputPlaceholder"
                />
              </div>
            </div>

            <div>
              <label
                for="posmanagementview-field-6"
                class="block text-sm font-medium text-gray-700 mb-2"
                >{{ t("pos.description") }}</label
              >
              <textarea
                id="posmanagementview-field-6"
                v-model="cashMovement.description"
                rows="3"
                class="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                :placeholder="t('pos.descriptionPlaceholder')"
              />
            </div>
          </div>

          <div class="ui-toolbar flex justify-end space-x-3 mt-6">
            <button
              class="px-4 py-2 bg-gray-100 text-gray-800 rounded-lg hover:bg-gray-200 transition-colors"
              @click="closeCashMovementDialog"
            >
              {{ t("pos.cancel") }}
            </button>
            <button
              :disabled="
                !canProcessCashMovement || cashMovementAction.pending.value
              "
              class="px-4 py-2 bg-primary-700 text-white rounded-lg hover:bg-primary-800 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              @click="processCashMovement"
            >
              {{
                cashMovementAction.pending.value
                  ? t("common.processing")
                  : t("pos.confirmOperation")
              }}
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- 促銷管理模態框 -->
    <div
      v-if="showPromotionsDialog && canManagePromotions"
      class="fixed inset-0 z-50 overflow-y-auto"
    >
      <div class="flex items-center justify-center min-h-screen px-4">
        <div
          class="fixed inset-0 bg-black opacity-30"
          @click="closePromotionsDialog"
        />
        <div
          class="ui-panel relative bg-white rounded-lg shadow-xl max-w-4xl w-full p-6"
        >
          <div class="ui-toolbar flex items-center justify-between mb-6">
            <h3 class="text-xl font-semibold text-gray-900">
              {{ t("pos.promotionManagementTitle") }}
            </h3>
            <button
              class="text-gray-400 hover:text-gray-600"
              :aria-label="t('common.close')"
              @click="closePromotionsDialog"
            >
              <XMarkIcon class="w-6 h-6" />
            </button>
          </div>

          <div class="mb-6">
            <button
              class="px-4 py-2 bg-primary-700 text-white rounded-lg hover:bg-primary-800 transition-colors"
              @click="createPromotion"
            >
              {{ t("pos.addPromotion") }}
            </button>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div
              v-for="promotion in allPromotions"
              :key="promotion.id"
              class="border rounded-lg p-4"
            >
              <div class="ui-toolbar flex items-center justify-between mb-2">
                <h4 class="font-medium text-gray-900">{{ promotion.name }}</h4>
                <span
                  :class="[
                    'px-2 py-1 text-xs font-medium rounded-full',
                    promotion.isActive
                      ? 'bg-green-100 text-green-800'
                      : 'bg-gray-100 text-gray-800',
                  ]"
                >
                  {{ promotion.isActive ? t("pos.enabled") : t("pos.paused") }}
                </span>
              </div>
              <p class="text-sm text-gray-600 mb-3">
                {{ promotion.description }} · {{ promotion.code }}
              </p>

              <div class="ui-toolbar flex items-center justify-between">
                <span class="text-lg font-bold text-teal-700">
                  {{
                    promotion.discountType === "percentage"
                      ? `${promotion.discountValue}%`
                      : formatPrice(promotion.discountValue)
                  }}
                </span>

                <div class="flex space-x-2">
                  <button
                    class="px-3 py-1 bg-gray-100 text-gray-600 rounded text-sm hover:bg-gray-200 transition-colors"
                    :disabled="isProcessing"
                    @click="editPromotion(promotion)"
                  >
                    {{ t("pos.edit") }}
                  </button>
                  <button
                    :class="[
                      'px-3 py-1 rounded text-sm transition-colors',
                      promotion.isActive
                        ? 'bg-red-100 text-red-700 hover:bg-red-200'
                        : 'bg-green-100 text-green-700 hover:bg-green-200',
                    ]"
                    :disabled="isProcessing"
                    @click="togglePromotion(promotion)"
                  >
                    {{ promotion.isActive ? t("pos.pause") : t("pos.enable") }}
                  </button>
                  <button
                    class="px-3 py-1 bg-red-100 text-red-700 rounded-full text-sm"
                    :disabled="isProcessing"
                    @click="deletePromotion(promotion)"
                  >
                    {{ t("common.delete") }}
                  </button>
                </div>
              </div>
            </div>
          </div>
          <div
            v-if="promotionPages > 1"
            class="ui-toolbar mt-4 flex justify-between gap-2"
          >
            <button
              data-testid="pos-promotions-prev"
              :disabled="promotionPage <= 1 || isLoadingPromotions"
              @click="changePromotionPage(promotionPage - 1)"
            >
              {{ t("coupons.pagination.previous") }}
            </button>
            <span>{{ promotionPage }} / {{ promotionPages }}</span>
            <button
              data-testid="pos-promotions-next"
              :disabled="promotionPage >= promotionPages || isLoadingPromotions"
              @click="changePromotionPage(promotionPage + 1)"
            >
              {{ t("coupons.pagination.next") }}
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- 新增收銀櫃 Modal -->
    <div
      v-if="showCreateRegisterModal"
      class="fixed inset-0 z-50 overflow-y-auto"
    >
      <div class="flex items-center justify-center min-h-screen px-4">
        <div
          class="fixed inset-0 bg-black opacity-30"
          @click="showCreateRegisterModal = false"
        />
        <div
          class="ui-panel relative bg-white rounded-2xl shadow-xl max-w-md w-full p-6"
        >
          <div class="ui-toolbar flex items-center justify-between mb-6">
            <h3 class="text-xl font-semibold text-ios-text">
              {{ t("pos.createRegister") || "新增收銀櫃" }}
            </h3>
            <button
              class="text-gray-400 hover:text-gray-600"
              :aria-label="t('common.close')"
              @click="showCreateRegisterModal = false"
            >
              <XMarkIcon class="w-6 h-6" />
            </button>
          </div>
          <div>
            <label
              for="posmanagementview-field-7"
              class="block text-sm font-medium text-gray-700 mb-2"
            >
              {{ t("pos.prompts.registerName") || "收銀櫃名稱" }}
            </label>
            <input
              id="posmanagementview-field-7"
              v-model="newRegisterName"
              data-testid="pos-register-name"
              type="text"
              class="w-full px-3 py-2 border border-gray-300 rounded-xl focus:ring-2 focus:ring-ios-blue focus:border-ios-blue"
              :placeholder="
                t('pos.prompts.registerNamePlaceholder') || '例如: 一號收銀櫃'
              "
              @keyup.enter="confirmCreateRegister"
            />
          </div>
          <div class="ui-toolbar flex justify-end space-x-3 mt-6">
            <button
              class="px-4 py-2 bg-gray-100 text-gray-800 rounded-full hover:bg-gray-200 transition-colors"
              @click="showCreateRegisterModal = false"
            >
              {{ t("common.cancel") || "取消" }}
            </button>
            <button
              data-testid="pos-confirm-create-register"
              :disabled="
                !newRegisterName.trim() || createRegisterAction.pending.value
              "
              class="px-4 py-2 bg-primary-700 text-white rounded-full hover:bg-primary-800 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              @click="confirmCreateRegister"
            >
              {{ t("common.confirm") || "確認" }}
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- 開始班次 Modal -->
    <div v-if="showStartShiftModal" class="fixed inset-0 z-50 overflow-y-auto">
      <div class="flex items-center justify-center min-h-screen px-4">
        <div
          class="fixed inset-0 bg-black opacity-30"
          @click="showStartShiftModal = false"
        />
        <div
          class="ui-panel relative bg-white rounded-2xl shadow-xl max-w-md w-full p-6"
        >
          <div class="ui-toolbar flex items-center justify-between mb-6">
            <h3 class="text-xl font-semibold text-ios-text">
              {{ t("pos.startShift") || "開始班次" }}
            </h3>
            <button
              class="text-gray-400 hover:text-gray-600"
              :aria-label="t('common.close')"
              @click="showStartShiftModal = false"
            >
              <XMarkIcon class="w-6 h-6" />
            </button>
          </div>
          <div>
            <label
              for="starting-cash-amount"
              class="block text-sm font-medium text-gray-700 mb-2"
            >
              {{ t("pos.prompts.startingCash") || "初始現金金額" }}
            </label>
            <div class="relative">
              <span class="absolute left-3 top-3 text-gray-500">{{
                currencySymbol
              }}</span>
              <input
                id="starting-cash-amount"
                v-model.number="startingCashAmount"
                type="number"
                :step="inputStep"
                min="0"
                class="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-xl focus:ring-2 focus:ring-ios-blue focus:border-ios-blue"
                :placeholder="inputPlaceholder"
                @keyup.enter="confirmStartShift"
              />
            </div>
          </div>
          <div class="ui-toolbar flex justify-end space-x-3 mt-6">
            <button
              class="px-4 py-2 bg-gray-100 text-gray-800 rounded-full hover:bg-gray-200 transition-colors"
              @click="showStartShiftModal = false"
            >
              {{ t("common.cancel") || "取消" }}
            </button>
            <button
              data-testid="pos-confirm-start-shift"
              :disabled="
                startingCashAmount < 0 || startShiftAction.pending.value
              "
              class="px-4 py-2 bg-ios-green text-white rounded-full hover:bg-green-600 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              @click="confirmStartShift"
            >
              {{
                startShiftAction.pending.value
                  ? t("common.processing")
                  : t("pos.startShift") || "開始班次"
              }}
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- 結束班次確認 Modal -->
    <div v-if="showEndShiftModal" class="fixed inset-0 z-50 overflow-y-auto">
      <div class="flex items-center justify-center min-h-screen px-4">
        <div
          class="fixed inset-0 bg-black opacity-30"
          @click="showEndShiftModal = false"
        />
        <div
          class="ui-panel relative bg-white rounded-2xl shadow-xl max-w-md w-full p-6"
        >
          <div class="ui-toolbar flex items-center justify-between mb-6">
            <h3 class="text-xl font-semibold text-ios-text">
              {{ t("pos.endShift") || "結束班次" }}
            </h3>
            <button
              class="text-gray-400 hover:text-gray-600"
              :aria-label="t('common.close')"
              @click="showEndShiftModal = false"
            >
              <XMarkIcon class="w-6 h-6" />
            </button>
          </div>
          <p class="text-gray-600 mb-6">
            {{
              t("pos.confirms.endShift") ||
              "確定要結束當前班次嗎？結束後將無法繼續記錄交易。"
            }}
          </p>
          <label class="mb-6 block">
            <span class="mb-2 block text-sm font-medium text-gray-700">
              {{ t("cashier.actualAmount") || "實際清點現金" }}
            </span>
            <input
              v-model.number="endingCashAmount"
              data-testid="pos-ending-cash-amount"
              type="number"
              min="0"
              :step="inputStep"
              :placeholder="inputPlaceholder"
              class="w-full rounded-lg border border-gray-300 px-3 py-2 focus:border-blue-500 focus:ring-2 focus:ring-blue-500"
            />
          </label>
          <div class="ui-toolbar flex justify-end space-x-3">
            <button
              class="px-4 py-2 bg-gray-100 text-gray-800 rounded-full hover:bg-gray-200 transition-colors"
              @click="showEndShiftModal = false"
            >
              {{ t("common.cancel") || "取消" }}
            </button>
            <button
              :disabled="!hasValidEndingCash || endShiftAction.pending.value"
              data-testid="pos-confirm-end-shift"
              class="px-4 py-2 bg-ios-red text-white rounded-full hover:bg-red-600 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              @click="confirmEndShift"
            >
              {{
                endShiftAction.pending.value
                  ? t("common.processing")
                  : t("pos.endShift") || "結束班次"
              }}
            </button>
          </div>
        </div>
      </div>
    </div>

    <CouponFormModal
      v-if="showCreatePromotionModal && canManagePromotions"
      :coupon="editingPromotion"
      :restaurant-id="
        editingPromotion?.restaurantId ||
        authStore.user?.restaurantId ||
        undefined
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
  ShoppingCartIcon,
  UserGroupIcon,
  ClockIcon,
  DocumentTextIcon,
  ArrowPathIcon,
  XMarkIcon,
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
import CouponFormModal from "@/components/coupons/CouponFormModal.vue";
import { getCouponStatus } from "@/utils/couponStatus";
import { useModuleAccessStore } from "@makanmasak/shared/stores/moduleAccess";
import { useAuthStore } from "@/stores/auth";
import { useToast } from "vue-toastification";
import { useAsyncAction } from "@/composables/useAsyncAction";

const { t } = useI18n();
const { formatPrice, currencySymbol, inputStep, inputPlaceholder } =
  useCurrency();
const { formatDateTime, formatTime } = useDateFormatter();
const authStore = useAuthStore();
const { isDisabled } = useFeatureAvailability();
const toast = useToast();
const operationFailed = () => t("pos.alerts.operationFailed");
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

// Loading states — assigned in async operations, read via template bindings
const isLoadingRegisters = ref(false);
const isLoadingTransactions = ref(false);
const isLoadingPromotions = ref(false);
const isLoadingStats = ref(false);
// Which register card is fetching its shift and totals, for an in-place spinner.
const selectingRegisterId = ref<string | null>(null);
const isSelectingRegister = computed(() => selectingRegisterId.value !== null);

// Mark as used for TS — these are consumed in async functions below
// and will be wired to template loading indicators
void api;
void authStore;
void isLoadingRegisters.value;
void isLoadingTransactions.value;
void isLoadingPromotions.value;
void isLoadingStats.value;

// 類型定義
interface CashRegister {
  id: string;
  name: string;
  status: "active" | "inactive" | "maintenance";
  // cash_registers has no currentBalance column.  A drawer balance belongs
  // to an open shift's reconciliation, not to the register configuration.
  currentBalance?: number;
  todayTransactions: number;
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
const todayStats = ref({
  revenue: 0,
  orders: 0,
  avgOrderValue: 0,
});

// 收銀櫃列表
const registers = ref<CashRegister[]>([]);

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
        : 0,
    lastActivity:
      validIsoDate(register.lastActivity ?? register.updatedAt) ?? "",
    location: typeof register.location === "string" ? register.location : "",
  };
};

const getRegisterStatusClass = (status: string) => {
  const classes: Record<string, string> = {
    active: "bg-green-100 text-green-800",
    inactive: "bg-gray-100 text-gray-800",
    maintenance: "bg-yellow-100 text-yellow-800",
  };
  return classes[status] || "bg-gray-100 text-gray-800";
};

const getRegisterStatusText = (status: string) => {
  const texts: Record<string, string> = {
    active: t("pos.registerStatus.active"),
    inactive: t("pos.registerStatus.inactive"),
    maintenance: t("pos.registerStatus.maintenance"),
  };
  return texts[status] || status;
};

const getTransactionTypeColor = (type: string) => {
  const colors: Record<string, string> = {
    sale: "bg-green-100",
    refund: "bg-red-100",
    cash_in: "bg-blue-100",
    cash_out: "bg-orange-100",
    count: "bg-teal-100",
  };
  return colors[type] || "bg-gray-100";
};

const getTransactionIcon = (type: string) => {
  const icons: Record<string, Component> = {
    sale: BanknotesIcon,
    refund: MinusIcon,
    cash_in: PlusIcon,
    cash_out: MinusIcon,
    count: AdjustmentsHorizontalIcon,
  };
  return icons[type] || DocumentTextIcon;
};

const getTransactionTypeText = (type: string) => {
  const texts: Record<string, string> = {
    sale: t("pos.transactionType.sale"),
    refund: t("pos.transactionType.refund"),
    cash_in: t("pos.transactionType.cashIn"),
    cash_out: t("pos.transactionType.cashOut"),
    count: t("pos.transactionType.drawerCount"),
  };
  return texts[type] || type;
};

const selectRegister = async (register: CashRegister) => {
  currentRegister.value = register;
  currentShift.value = null;
  recentTransactions.value = [];
  latestShiftId.value = undefined;
  register.currentBalance = undefined;
  todayStats.value = { revenue: 0, orders: 0, avgOrderValue: 0 };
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
  async (name: string) => {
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
  },
  { fallbackError: operationFailed() },
);

const confirmCreateRegister = async () => {
  const name = newRegisterName.value.trim();
  if (name) await createRegisterAction.run(name);
};

const activateRegisterAction = useAsyncAction(
  async (registerId: string) => {
    await api.post(`/pos/registers/${registerId}/activate`);
    const register = registers.value.find((r) => r.id === registerId);
    if (register) {
      register.status = "active";
      register.lastActivity = new Date().toISOString();
    }
  },
  { fallbackError: operationFailed() },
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
// instead of asking first. The row flips before the request and flips back if
// the server refuses.
const deactivateRegisterAction = useAsyncAction(
  async (registerId: string) => {
    const register = registers.value.find((r) => r.id === registerId);
    const previous = register?.status;
    if (register) register.status = "inactive";
    try {
      await api.post(`/pos/registers/${registerId}/deactivate`);
    } catch (error) {
      if (register && previous) register.status = previous;
      throw error;
    }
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
  },
  { fallbackError: operationFailed() },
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
  async (amount: number) => {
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
  },
  { fallbackError: operationFailed() },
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
  async (shiftId: string, actualAmount: number | null) => {
    await api.post(`/pos/shifts/${shiftId}/end`, { actualAmount });
    showEndShiftModal.value = false;
    latestShiftId.value = shiftId;
    currentShift.value = null;
    if (currentRegister.value) currentRegister.value.currentBalance = undefined;
    await Promise.all([loadDailyStats(), refreshTransactions()]);
  },
  { fallbackError: operationFailed() },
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
      await refreshRegister();

      // 重置表單
      quickPayment.value = {
        orderNumber: "",
        amount: 0,
        paymentMethod: "",
      };
    }
  },
  { fallbackError: operationFailed() },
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
    await refreshRegister();

    marketCheckoutPayment.value = {
      checkoutId: "",
      paymentMethod: "cash",
    };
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

      await refreshRegister();
      closeCashMovementDialog();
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
    await posService.updatePromotion(String(promotion.id), {
      isActive: !promotion.isActive,
    });
    await loadPromotions();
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
const deletePromotion = (promotion: Promotion) =>
  window.confirm(t("coupons.messages.deleteConfirm", { name: promotion.name }))
    ? deletePromotionAction.run(promotion)
    : Promise.resolve(undefined);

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

const openRegisterManagement = () => {
  loadRegisters();
};

const refreshTransactions = async () => {
  const registerId = currentRegister.value?.id;
  const shiftId = currentShift.value?.id ?? latestShiftId.value;
  if (!registerId || !shiftId) {
    recentTransactions.value = [];
    return;
  }
  isLoadingTransactions.value = true;
  try {
    const movements = await posService.getCashMovements(shiftId);
    if (
      currentRegister.value?.id === registerId &&
      (currentShift.value?.id ?? latestShiftId.value) === shiftId
    ) {
      recentTransactions.value = movements;
    }
  } catch (error) {
    console.error("Failed to load transactions:", error);
  } finally {
    isLoadingTransactions.value = false;
  }
};

const exportTransactions = async () => {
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
};

const reportDialog = ref<HTMLDialogElement>();
const report = ref<Awaited<ReturnType<typeof loadShiftReport>>>();
const generateShiftReport = async () => {
  const id = currentShift.value?.id;
  if (!id) return;
  try {
    const result = await loadShiftReport(id);
    if (currentShift.value?.id !== id) return;
    report.value = result;
    reportDialog.value?.showModal();
  } catch {
    toast.error(operationFailed());
  }
};

// --- Data loading functions ---
const loadRegisters = async () => {
  isLoadingRegisters.value = true;
  try {
    const params: Record<string, string> = {};
    if (authStore.restaurantId) {
      params.restaurantId = authStore.restaurantId;
    }
    const response = await api.get("/pos/registers", params);
    if (response.data.success && response.data.data) {
      registers.value = unwrapApiList<unknown>(response.data.data).map(
        normalizeRegister,
      );
    }
  } catch (error) {
    console.error("Failed to load registers:", error);
  } finally {
    isLoadingRegisters.value = false;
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
    if (currentRegister.value?.id === registerId) currentShift.value = null;
  }
};

const loadDailyStats = async () => {
  const register = currentRegister.value;
  if (!register) return;
  isLoadingStats.value = true;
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
  } finally {
    isLoadingStats.value = false;
  }
};

const loadPromotions = async () => {
  if (!hasPromotions.value) return;
  isLoadingPromotions.value = true;
  try {
    const result = await posService.getPromotions(
      promotionPage.value,
      authStore.restaurantId ?? undefined,
    );
    promotionPages.value = result.pagination.pages;
    if (promotionPage.value > Math.max(1, promotionPages.value)) {
      promotionPage.value = Math.max(1, promotionPages.value);
      await loadPromotions();
      return;
    }
    allPromotions.value = result.promotions;
  } catch (error) {
    console.error("Failed to load promotions:", error);
  } finally {
    isLoadingPromotions.value = false;
  }
};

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
  await loadRegisters();

  // A deactivated register must not become the default: Start Shift would then
  // offer to open a shift on a register the owner turned off.
  const firstActive = registers.value.find((r) => r.status === "active");
  if (firstActive) await selectRegister(firstActive);
});
</script>

<style scoped>
.pos-management {
  /* Inherits padding from parent POSView container */
}
</style>
