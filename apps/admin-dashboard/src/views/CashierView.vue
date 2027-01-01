<template>
  <div class="flex min-w-0 flex-col gap-4">
    <div class="ui-toolbar justify-between">
      <dl class="flex min-w-0 flex-wrap gap-x-8 gap-y-2">
        <div data-testid="cashier-shift">
          <dt class="text-xs text-ios-secondary">{{ t("cashier.shift") }}</dt>
          <dd class="text-base font-semibold">
            <template v-if="currentShift.id">
              {{ currentShift.registerName || t("pos.register") }}
              <span
                class="text-sm font-normal text-ios-secondary"
                data-testid="cashier-shift-times"
              >
                {{ t("cashier.shiftStarted") }} {{ shiftStartedAt }}
              </span>
            </template>
            <template v-else>—</template>
          </dd>
        </div>
        <div>
          <dt class="text-xs text-ios-secondary">
            {{ t("cashier.todayPerformance") }}
          </dt>
          <dd
            data-testid="cashier-today-revenue"
            class="text-base font-semibold tabular-nums"
            role="status"
            :aria-label="todayRevenueUnavailableLabel"
            :title="todayRevenueUnavailableLabel"
          >
            {{ todayRevenue === null ? "—" : formatPrice(todayRevenue) }}
          </dd>
        </div>
      </dl>
      <div class="flex flex-wrap items-center gap-2">
        <select
          v-if="openShifts.length > 1"
          data-testid="cashier-register-select"
          :aria-label="t('pos.register')"
          :value="currentShift.id ? currentShift.registerId : ''"
          :disabled="isProcessing"
          @change="chooseRegister(($event.target as HTMLSelectElement).value)"
        >
          <option value="" disabled>{{ t("cashier.chooseRegister") }}</option>
          <option
            v-for="open in openShifts"
            :key="open.registerId"
            :value="open.registerId"
          >
            {{ open.registerName }}
          </option>
        </select>
        <button
          type="button"
          data-testid="cashier-open-shift-report"
          :disabled="isProcessing || !currentShift.id"
          class="btn-secondary"
          @click="openShiftReport"
        >
          {{ t("cashier.shiftReport") }}
        </button>
        <button
          type="button"
          data-testid="cashier-open-refund"
          :disabled="isProcessing"
          class="btn-secondary"
          @click="openRefundDialog"
        >
          {{ t("cashier.refundProcess") }}
        </button>
      </div>
    </div>
    <p v-if="reportError" role="alert" class="ui-field-error">
      {{ reportError }}
    </p>

    <section
      v-if="pendingRefunds.length"
      class="ui-panel"
      data-testid="pending-refunds"
    >
      <h2 class="p-4 pb-2 text-base font-semibold">
        {{ t("cashier.pendingRefunds.title") }}
      </h2>
      <ul class="divide-y divide-ios-separator">
        <li
          v-for="refund in pendingRefunds"
          :key="refund.id"
          :data-testid="`pending-refund-${refund.id}`"
          :aria-busy="decidingRefundId === refund.id"
          class="flex flex-wrap items-center justify-between gap-3 p-4"
        >
          <div class="min-w-0">
            <p class="text-base font-semibold tabular-nums">
              {{ refund.orderNumber }} · {{ formatPrice(refund.amount) }}
            </p>
            <p class="text-sm text-ios-secondary">
              {{ refundMethodText(refund.refundMethod) }} ·
              {{ refundReasonText(refund.reasonCode) }}
              <template v-if="refund.reasonDescription">
                · {{ refund.reasonDescription }}
              </template>
            </p>
            <p class="text-sm text-ios-secondary">
              {{ refund.requestedBy }} · {{ formatWhen(refund.requestedAt) }}
            </p>
          </div>
          <div class="flex gap-2">
            <button
              type="button"
              class="btn-ghost btn-sm text-ios-red"
              :data-testid="`reject-refund-${refund.id}`"
              :disabled="decidingRefundId !== null"
              @click="decideRefund(refund, 'reject')"
            >
              {{ t("cashier.pendingRefunds.reject") }}
            </button>
            <button
              type="button"
              class="btn-primary btn-sm"
              :data-testid="`approve-refund-${refund.id}`"
              :disabled="decidingRefundId !== null"
              @click="decideRefund(refund, 'approve')"
            >
              {{
                decidingRefundId === refund.id
                  ? t("common.processing")
                  : t("cashier.pendingRefunds.approve")
              }}
            </button>
          </div>
        </li>
      </ul>
    </section>

    <div class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_23rem] lg:items-start">
      <section class="ui-panel" data-testid="cashier-pending-orders">
        <div class="ui-toolbar justify-between p-4">
          <h2 class="text-base font-semibold">
            {{ t("cashier.pendingOrders") }}
          </h2>
          <div class="flex min-w-0 flex-1 items-center justify-end gap-2">
            <div class="relative min-w-0 max-w-64 flex-1">
              <MagnifyingGlassIcon
                class="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-ios-tertiary"
                aria-hidden="true"
              />
              <input
                v-model="searchQuery"
                type="search"
                :aria-label="t('cashier.searchPlaceholder')"
                :placeholder="t('cashier.searchPlaceholder')"
                class="w-full pl-10"
              />
            </div>
            <button
              type="button"
              :aria-label="t('common.refresh')"
              class="btn-secondary btn-icon"
              @click="refreshOrders"
            >
              <ArrowPathIcon class="h-5 w-5" />
            </button>
          </div>
        </div>

        <div v-if="!ordersLoaded" class="space-y-3 p-4" aria-busy="true">
          <div v-for="n in 4" :key="n" class="ui-skeleton h-14" />
        </div>
        <LoadError
          v-else-if="ordersFailed && orders.length === 0"
          :title="t('cashier.ordersLoadFailed')"
          @retry="refreshOrders"
        />
        <div v-else-if="filteredOrders.length === 0" class="ui-empty-state">
          <ShoppingBagIcon aria-hidden="true" />
          <template v-if="searchQuery">
            <h3>{{ t("cashier.noMatches") }}</h3>
            <p>{{ t("cashier.noMatchesHint") }}</p>
            <button
              type="button"
              class="btn-secondary"
              data-testid="cashier-clear-search"
              @click="searchQuery = ''"
            >
              {{ t("cashier.clearSearch") }}
            </button>
          </template>
          <template v-else>
            <h3>{{ t("cashier.noPendingOrders") }}</h3>
            <p>{{ t("cashier.noOrdersHint") }}</p>
          </template>
        </div>
        <ul v-else class="divide-y divide-ios-separator">
          <li v-for="order in filteredOrders" :key="order.id">
            <div
              class="flex min-h-16 cursor-pointer items-center justify-between gap-3 p-4"
              :class="selectedOrder?.id === order.id && 'bg-primary-50'"
              role="button"
              tabindex="0"
              :aria-disabled="isProcessing"
              :aria-pressed="selectedOrder?.id === order.id"
              @click="selectOrder(order)"
              @keydown.enter.prevent="selectOrder(order)"
              @keydown.space.prevent="selectOrder(order)"
            >
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-2">
                  <h3 class="text-base font-semibold">
                    {{ order.orderNumber }}
                  </h3>
                  <span :class="orderStatusBadge(order.status)">
                    {{ getOrderStatusText(order.status) }}
                  </span>
                </div>
                <p class="mt-1 text-sm text-ios-secondary">
                  {{ tableLabel(order) }} · {{ formatWhen(order.createdAt) }}
                </p>
              </div>
              <div class="shrink-0 text-end tabular-nums">
                <p class="text-lg font-semibold">
                  {{ formatPrice(order.totalAmount) }}
                </p>
                <p class="text-xs text-ios-secondary">
                  {{ t("cashier.itemCount", { count: order.items.length }) }}
                </p>
              </div>
            </div>
          </li>
        </ul>
      </section>

      <!-- A column beside the list on wide screens, a sheet on phones. -->
      <component
        :is="isCompact ? AppDialog : 'section'"
        v-bind="paymentPanel"
        @close="closeOrder"
      >
        <template v-if="selectedOrder">
          <div
            class="min-h-28 space-y-2 lg:flex-1 lg:overflow-y-auto lg:p-4 lg:pb-2"
            data-testid="cashier-order-details"
          >
            <div
              v-if="!isCompact"
              class="flex items-center justify-between gap-2"
            >
              <h2 class="text-base font-semibold">
                {{ selectedOrder.orderNumber }}
              </h2>
              <span :class="orderStatusBadge(selectedOrder.status)">
                {{ getOrderStatusText(selectedOrder.status) }}
              </span>
            </div>
            <p class="text-sm text-ios-secondary">
              {{ tableLabel(selectedOrder) }} ·
              {{ formatWhen(selectedOrder.createdAt) }}
              <template v-if="selectedOrder.customerName">
                · {{ selectedOrder.customerName }}
              </template>
            </p>
            <ul class="space-y-1 text-sm">
              <li
                v-for="item in selectedOrder.items"
                :key="item.id"
                class="flex justify-between gap-3"
              >
                <span>{{ item.menuItemName }} × {{ item.quantity }}</span>
                <span class="tabular-nums">{{
                  formatPrice(item.totalPrice)
                }}</span>
              </li>
            </ul>
            <dl
              class="space-y-1 border-t border-ios-separator pt-2 text-sm text-ios-secondary"
            >
              <div class="flex justify-between gap-3">
                <dt>{{ t("cashier.subtotal") }}</dt>
                <dd>{{ formatPrice(selectedOrder.subtotal) }}</dd>
              </div>
              <div
                v-if="selectedOrder.serviceCharge"
                class="flex justify-between gap-3"
              >
                <dt>{{ t("cashier.serviceCharge") }}</dt>
                <dd>{{ formatPrice(selectedOrder.serviceCharge) }}</dd>
              </div>
              <div
                v-if="selectedOrder.taxAmount"
                class="flex justify-between gap-3"
              >
                <dt>{{ t("cashier.tax") }}</dt>
                <dd>{{ formatPrice(selectedOrder.taxAmount) }}</dd>
              </div>
              <div
                v-for="coupon in selectedOrder.appliedCoupons"
                :key="coupon.couponId"
                data-testid="applied-coupon"
                class="flex justify-between gap-3 text-ios-green"
              >
                <dt>{{ coupon.name }} ({{ coupon.code }})</dt>
                <dd>-{{ formatPrice(coupon.discountAmount) }}</dd>
              </div>
              <div
                v-if="
                  selectedOrder.discountAmount > 0 &&
                  !selectedOrder.appliedCoupons?.length
                "
                class="flex justify-between gap-3 text-ios-green"
              >
                <dt>
                  {{ t("cashier.discount")
                  }}<template v-if="selectedOrder.couponCode">
                    ({{ selectedOrder.couponCode }})</template
                  >
                </dt>
                <dd>-{{ formatPrice(selectedOrder.discountAmount) }}</dd>
              </div>
            </dl>
          </div>

          <div
            class="space-y-3 border-t border-ios-separator pt-3 max-lg:mt-3 lg:p-4"
          >
            <!--
              現金進位（#405）。馬幣現金收到最接近的 5 sen，所以應付跟訂單總額
              差最多 2 sen；把訂單總額與調整值攤開，收銀員才看得出應付金額是
              怎麼來的。沒有調整時只印「應付金額」。
            -->
            <dl
              v-if="cashRoundingAdjustmentCents !== 0"
              class="space-y-1 text-sm text-ios-secondary"
            >
              <div class="flex justify-between gap-3">
                <dt>{{ t("cashier.orderTotal") }}</dt>
                <dd>{{ formatPrice(selectedOrder.totalAmount) }}</dd>
              </div>
              <div class="flex justify-between gap-3">
                <dt>{{ t("cashier.cashRounding") }}</dt>
                <dd data-testid="cash-rounding-adjustment">
                  {{ formattedCashRoundingAdjustment }}
                </dd>
              </div>
            </dl>
            <div class="flex flex-wrap items-baseline justify-between gap-x-3">
              <span class="text-sm font-medium">{{
                t("cashier.amountDue")
              }}</span>
              <span
                data-testid="cash-amount-due"
                class="text-4xl font-bold tracking-tight tabular-nums"
                >{{ formatPrice(amountDueCents / 100) }}</span
              >
            </div>

            <div
              class="ui-tabs !w-full"
              role="group"
              :aria-label="t('cashier.paymentMethod')"
            >
              <button
                v-for="method in paymentMethods"
                :key="method.id"
                type="button"
                class="flex-1"
                :aria-pressed="selectedPaymentMethod === method.id"
                :data-selected="selectedPaymentMethod === method.id"
                :disabled="isProcessing"
                @click="selectedPaymentMethod = method.id"
              >
                <component :is="method.icon" class="h-4 w-4" />
                {{ method.name }}
              </button>
            </div>

            <div v-if="selectedPaymentMethod === 'cash'" class="space-y-2">
              <label for="cash-received" class="label">{{
                t("cashier.amountReceived")
              }}</label>
              <div class="relative">
                <span
                  class="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ios-secondary"
                  >{{ currencySymbol }}</span
                >
                <input
                  id="cash-received"
                  v-model.number="cashReceived"
                  data-testid="received-amount"
                  :disabled="isProcessing"
                  type="number"
                  inputmode="decimal"
                  :step="inputStep"
                  min="0"
                  class="w-full pl-14 !text-lg tabular-nums"
                  :placeholder="inputPlaceholder"
                  @keydown.enter.prevent="processPayment"
                />
              </div>
              <div class="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  class="btn-secondary btn-sm"
                  data-testid="cash-quick-exact"
                  :disabled="isProcessing"
                  @click="cashReceived = amountDueCents / 100"
                >
                  {{ t("cashier.exact") }}
                </button>
                <button
                  v-for="note in quickNotes"
                  :key="note"
                  type="button"
                  class="btn-secondary btn-sm tabular-nums"
                  :data-testid="`cash-quick-${note}`"
                  :disabled="isProcessing || toCents(note) < amountDueCents"
                  @click="cashReceived = note"
                >
                  {{ formatPrice(note) }}
                </button>
              </div>
              <!-- Fixed height: the pay button must not move while typing. -->
              <div class="flex min-h-9 items-center">
                <p
                  v-if="cashPaymentBlockedReason"
                  data-testid="cash-insufficient"
                  role="status"
                  class="text-sm font-medium text-ios-red"
                >
                  {{ cashPaymentBlockedReason }}
                </p>
                <p v-else class="flex w-full items-baseline justify-between">
                  <span class="text-sm font-medium">{{
                    t("cashier.change")
                  }}</span>
                  <span
                    data-testid="cash-change"
                    class="text-2xl font-bold tabular-nums"
                    >{{ formatPrice(change) }}</span
                  >
                </p>
              </div>
            </div>

            <p
              v-if="!currentShift.id && openShifts.length > 1"
              role="status"
              class="text-sm font-semibold text-ios-orange"
            >
              {{ t("cashier.chooseRegisterHint") }}
            </p>
            <div v-else-if="shiftError" role="alert" class="space-y-2">
              <p class="text-sm text-ios-red">
                {{ t("cashier.shiftLoadFailed") }}
              </p>
              <button
                type="button"
                class="btn-secondary w-full"
                @click="loadCurrentShift"
              >
                {{ t("common.retry") }}
              </button>
            </div>
            <div
              v-else-if="shiftRequired"
              data-testid="shift-required"
              role="status"
              class="space-y-2"
            >
              <p class="text-sm font-semibold text-ios-orange">
                {{ t("cashier.noShiftOpen") }}
              </p>
              <p v-if="needsRegister && !canManageRegisters" class="text-sm">
                {{ t("pos.noRegisterAskOwner") }}
              </p>
              <router-link
                v-else-if="!currentShift.registerId && !needsRegister"
                to="/dashboard/pos/management"
                class="btn-secondary w-full"
              >
                {{ t("pos.tabs.management") }}
              </router-link>
              <button
                v-else
                type="button"
                class="btn-primary btn-lg w-full"
                data-testid="cashier-open-shift"
                @click="startOpeningShift"
              >
                {{ t("cashier.openShift") }}
              </button>
            </div>

            <button
              type="button"
              :disabled="!canProcessPayment || isProcessing"
              data-testid="pay-btn"
              class="btn-primary btn-lg w-full"
              @click="processPayment"
            >
              {{
                isProcessing
                  ? t("common.processing")
                  : t("cashier.confirmPayment")
              }}
            </button>
            <p
              v-if="paymentError"
              data-testid="payment-error"
              role="alert"
              class="text-sm text-ios-red"
            >
              {{ paymentError }}
            </p>
            <div class="grid grid-cols-2 gap-2">
              <button
                type="button"
                :disabled="isProcessing"
                class="btn-ghost btn-sm"
                @click="applyDiscount"
              >
                {{ t("cashier.applyDiscount") }}
              </button>
              <button
                type="button"
                data-testid="cashier-print-receipt"
                :disabled="isProcessing"
                class="btn-ghost btn-sm"
                @click="printReceipt"
              >
                {{ t("cashier.printReceipt") }}
              </button>
            </div>
          </div>
        </template>
        <div v-else class="ui-empty-state">
          <CursorArrowRaysIcon aria-hidden="true" />
          <h2>{{ t("cashier.selectOrder") }}</h2>
          <p>{{ t("cashier.pleaseSelectOrder") }}</p>
        </div>
      </component>
    </div>

    <AppDialog
      :open="showShiftReport"
      :title="t('cashier.shiftReport')"
      class="shift-print"
      @close="closeShiftReport"
    >
      <p class="mb-3 text-sm text-ios-secondary">
        {{ shiftReport.name }} · {{ shiftReport.startTime }}
        <template v-if="shiftReport.endTime">
          - {{ shiftReport.endTime }}
        </template>
        · {{ t("cashier.cashierName") }} {{ shiftReport.cashierName }}
      </p>
      <dl class="divide-y divide-ios-separator text-sm">
        <div
          v-for="row in shiftReportRows"
          :key="row.label"
          class="flex justify-between gap-3 py-2"
          :class="row.strong && 'text-base font-semibold'"
        >
          <dt>{{ row.label }}</dt>
          <dd class="tabular-nums">{{ row.value }}</dd>
        </div>
      </dl>
      <div class="mt-4">
        <label for="report-actual-cash" class="label">{{
          t("cashier.actualAmount")
        }}</label>
        <input
          id="report-actual-cash"
          v-model.number="actualCashAmount"
          type="number"
          inputmode="decimal"
          :step="inputStep"
          class="w-full"
          :placeholder="inputPlaceholder"
        />
        <p
          v-if="cashDifference !== null"
          class="mt-2 text-sm font-medium"
          :class="cashDifference === 0 ? 'text-ios-green' : 'text-ios-red'"
          role="status"
        >
          {{
            cashDifference === 0
              ? t("cashier.cashMatch")
              : t(
                  cashDifference > 0 ? "cashier.cashOver" : "cashier.cashShort",
                  { amount: formatPrice(Math.abs(cashDifference)) },
                )
          }}
        </p>
      </div>
      <template #footer>
        <button
          type="button"
          data-testid="cashier-open-end-shift"
          class="btn-secondary text-ios-red"
          @click="endShift"
        >
          {{ t("cashier.endShift") }}
        </button>
        <button type="button" class="btn-primary" @click="printShiftReport">
          {{ t("cashier.printReport") }}
        </button>
      </template>
    </AppDialog>

    <AppDialog
      :open="showRefundDialog"
      :title="t('cashier.refundProcess')"
      form
      persistent
      @close="closeRefundDialog"
      @submit="processRefund"
    >
      <div class="space-y-4">
        <p
          data-testid="refund-record-only"
          class="text-sm font-medium text-ios-orange"
        >
          {{ t("cashier.refundRecordOnly") }}
        </p>
        <p
          v-if="refundError"
          data-testid="refund-error"
          role="alert"
          class="text-sm text-ios-red"
        >
          {{ refundError }}
        </p>
        <p
          v-if="refundNotice"
          data-testid="refund-pending-notice"
          role="status"
          class="text-sm font-medium text-ios-orange"
        >
          {{ refundNotice }}
        </p>
        <div>
          <label for="refund-order-number" class="label">{{
            t("cashier.orderNumber")
          }}</label>
          <input
            id="refund-order-number"
            v-model="refundData.orderNumber"
            data-testid="cashier-refund-order-number"
            type="text"
            class="w-full"
            :placeholder="t('cashier.enterOrderNumber')"
            @change="lookupRefundOrder"
          />
        </div>
        <div>
          <label for="refund-amount" class="label">{{
            t("cashier.refundAmount")
          }}</label>
          <div class="relative">
            <span
              class="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ios-secondary"
              >{{ currencySymbol }}</span
            >
            <input
              id="refund-amount"
              v-model.number="refundData.amount"
              data-testid="cashier-refund-amount"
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
          <label for="refund-type" class="label">{{
            t("cashier.refundType")
          }}</label>
          <select
            id="refund-type"
            v-model="refundData.refundType"
            class="w-full"
          >
            <option
              v-for="type in ['full', 'partial', 'item', 'service']"
              :key="type"
              :value="type"
            >
              {{ t(`cashier.refundTypes.${type}`) }}
            </option>
          </select>
        </div>
        <div>
          <label for="refund-method" class="label">{{
            t("cashier.refundMethod")
          }}</label>
          <select
            id="refund-method"
            v-model="refundData.refundMethod"
            class="w-full"
          >
            <option value="cash">
              {{ t("cashier.paymentMethods.cash") }}
            </option>
            <option value="card">
              {{ t("cashier.paymentMethods.card") }}
            </option>
            <option value="digital_wallet">
              {{ t("cashier.paymentMethods.digitalWallet") }}
            </option>
            <option value="bank_transfer">
              {{ t("cashier.paymentMethods.bankTransfer") }}
            </option>
          </select>
        </div>
        <div>
          <label for="refund-reason" class="label">{{
            t("cashier.refundReason")
          }}</label>
          <select
            id="refund-reason"
            v-model="refundData.reason"
            data-testid="cashier-refund-reason"
            class="w-full"
          >
            <option value="">{{ t("cashier.selectReason") }}</option>
            <option value="quality_issue">
              {{ t("cashier.reasons.qualityIssue") }}
            </option>
            <option value="wrong_order">
              {{ t("cashier.reasons.wrongOrder") }}
            </option>
            <option value="customer_change">
              {{ t("cashier.reasons.customerChange") }}
            </option>
            <option value="service_issue">
              {{ t("cashier.reasons.serviceIssue") }}
            </option>
            <option value="other">{{ t("cashier.reasons.other") }}</option>
          </select>
        </div>
        <div>
          <label for="refund-notes" class="label">{{
            t("cashier.notes")
          }}</label>
          <textarea
            id="refund-notes"
            v-model="refundData.notes"
            rows="3"
            class="w-full"
            :placeholder="t('cashier.optionalNotes')"
          />
        </div>
      </div>
      <template #footer>
        <button type="button" class="btn-secondary" @click="closeRefundDialog">
          {{ t("common.cancel") }}
        </button>
        <button
          type="submit"
          :disabled="
            !canProcessRefund ||
            refundAction.pending.value ||
            refundNotice !== null
          "
          data-testid="cashier-confirm-refund"
          class="btn-danger"
        >
          {{
            refundAction.pending.value
              ? t("common.processing")
              : t("cashier.confirmRefund")
          }}
        </button>
      </template>
    </AppDialog>

    <AppDialog
      :open="showPaymentSuccess"
      :title="t('cashier.paymentSuccess')"
      size="sm"
      persistent
      data-testid="payment-success"
      @close="closePaymentSuccess"
    >
      <div class="space-y-3 text-center">
        <CheckCircleIcon
          class="mx-auto h-12 w-12 text-ios-green"
          aria-hidden="true"
        />
        <p>
          {{
            t("cashier.orderCompleted", {
              orderNumber: completedOrder?.orderNumber ?? "",
            })
          }}
        </p>
        <p
          v-if="completedChange !== null"
          class="flex items-baseline justify-between"
        >
          <span class="text-sm font-medium">{{ t("cashier.change") }}</span>
          <span class="text-4xl font-bold tabular-nums">{{
            formatPrice(completedChange)
          }}</span>
        </p>
        <p
          v-if="receiptError"
          data-testid="receipt-error"
          role="alert"
          class="text-sm text-ios-red"
        >
          {{ receiptError }}
        </p>
      </div>
      <template #footer>
        <button
          type="button"
          data-testid="print-final-receipt"
          class="btn-secondary"
          :disabled="isProcessing"
          @click="printFinalReceipt"
        >
          {{ t("cashier.printReceipt") }}
        </button>
        <button
          type="button"
          class="btn-primary"
          data-testid="payment-done"
          autofocus
          @click="closePaymentSuccess"
        >
          {{ t("cashier.done") }}
        </button>
      </template>
    </AppDialog>

    <AppDialog
      :open="showDiscountModal"
      :title="t('cashier.applyDiscount')"
      size="sm"
      form
      persistent
      @close="showDiscountModal = false"
      @submit="confirmApplyDiscount"
    >
      <label for="discount-percent" class="label">{{
        t("cashier.prompts.discountPercent")
      }}</label>
      <div class="relative">
        <input
          id="discount-percent"
          v-model.number="discountPercentInput"
          type="number"
          inputmode="decimal"
          step="1"
          min="0"
          max="100"
          class="w-full pr-10"
          placeholder="0"
        />
        <span
          class="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-ios-secondary"
          >%</span
        >
      </div>
      <p
        v-if="discountError"
        data-testid="discount-error"
        role="alert"
        class="ui-field-error"
      >
        {{ discountError }}
      </p>
      <button
        v-if="canRemoveDiscount"
        type="button"
        data-testid="remove-discount"
        class="btn-ghost btn-sm mt-3 text-ios-red"
        :disabled="isProcessing"
        @click="sendDiscount(0)"
      >
        {{ t("cashier.removeDiscount") }}
      </button>
      <template #footer>
        <button
          type="button"
          class="btn-secondary"
          @click="showDiscountModal = false"
        >
          {{ t("common.cancel") }}
        </button>
        <button
          type="submit"
          :disabled="
            isProcessing ||
            !discountPercentInput ||
            discountPercentInput <= 0 ||
            discountPercentInput > 100
          "
          class="btn-primary"
        >
          {{ t("common.confirm") }}
        </button>
      </template>
    </AppDialog>

    <AppDialog
      :open="showEndShiftModal"
      :title="t('cashier.endShift')"
      size="sm"
      form
      persistent
      @close="showEndShiftModal = false"
      @submit="confirmEndShift"
    >
      <p class="mb-4 text-sm">{{ t("cashier.confirms.endShift") }}</p>
      <label for="ending-cash" class="label">{{
        t("cashier.actualAmount")
      }}</label>
      <input
        id="ending-cash"
        v-model.number="actualCashAmount"
        data-testid="cashier-ending-cash-amount"
        type="number"
        inputmode="decimal"
        min="0"
        :step="inputStep"
        :placeholder="inputPlaceholder"
        class="w-full"
      />
      <p
        v-if="hasValidActualCashAmount"
        class="mt-3 flex items-baseline justify-between"
      >
        <span class="text-sm">{{ t("cashier.countedCash") }}</span>
        <span class="text-2xl font-bold tabular-nums">{{
          formatPrice(actualCashAmount ?? 0)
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
          :disabled="!hasValidActualCashAmount || endShiftAction.pending.value"
          data-testid="cashier-confirm-end-shift"
          class="btn-danger"
        >
          {{
            endShiftAction.pending.value
              ? t("common.processing")
              : t("cashier.endShift")
          }}
        </button>
      </template>
    </AppDialog>

    <AppDialog
      :open="showOpenShift"
      :title="t('cashier.openShift')"
      size="sm"
      form
      persistent
      @close="showOpenShift = false"
      @submit="openShiftAction.run()"
    >
      <div class="space-y-4">
        <div v-if="!currentShift.registerId">
          <label for="new-register-name" class="label">{{
            t("pos.prompts.registerName")
          }}</label>
          <input
            id="new-register-name"
            v-model="newRegisterName"
            data-testid="cashier-register-name"
            type="text"
            class="w-full"
            :placeholder="t('pos.prompts.registerNamePlaceholder')"
          />
        </div>
        <div>
          <label for="opening-cash" class="label">{{
            t("pos.prompts.startingCash")
          }}</label>
          <div class="relative">
            <span
              class="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ios-secondary"
              >{{ currencySymbol }}</span
            >
            <input
              id="opening-cash"
              v-model.number="startingCash"
              data-testid="cashier-starting-cash"
              type="number"
              inputmode="decimal"
              :step="inputStep"
              min="0"
              class="w-full pl-14"
              :placeholder="inputPlaceholder"
            />
          </div>
        </div>
      </div>
      <template #footer>
        <button
          type="button"
          class="btn-secondary"
          @click="showOpenShift = false"
        >
          {{ t("common.cancel") }}
        </button>
        <button
          type="submit"
          class="btn-primary"
          data-testid="cashier-confirm-open-shift"
          :disabled="!canOpenShift || openShiftAction.pending.value"
        >
          {{
            openShiftAction.pending.value
              ? t("common.processing")
              : t("cashier.openShift")
          }}
        </button>
      </template>
    </AppDialog>
  </div>
</template>

<script setup lang="ts">
import { loadShiftReport } from "@/services/shiftReport";
import { ref, computed, onBeforeUnmount, onMounted, watch } from "vue";
import {
  MagnifyingGlassIcon,
  ArrowPathIcon,
  ShoppingBagIcon,
  CursorArrowRaysIcon,
  CheckCircleIcon,
} from "@heroicons/vue/24/outline";
import { useToast } from "vue-toastification";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import LoadError from "@makanmasak/shared/components/LoadError.vue";
import { orderStatusBadge } from "@makanmasak/shared/utils/order-status";
import { useIsCompactViewport } from "@/composables/useIsCompactViewport";
import { CreditCardIcon, BanknotesIcon } from "@heroicons/vue/24/solid";
import { posService } from "@/services/posService";
import { withShiftErrors } from "@/utils/shiftErrors";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import { collectableAmount } from "@makanmasak/utils";
import { useI18n } from "@/i18n";
import { useCurrency } from "@/composables/useCurrency";
import { useDateFormatter } from "@/composables/useDateFormatter";
import { api, unwrapApiList, unwrapApiPayload } from "@/services/api";
import { extractApiErrorCode, markErrorHandled } from "@/utils/errorHandler";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";
import { toLocalDateStr } from "@/utils/dateUtils";
import { useAuthStore } from "@/stores/auth";
import { useAsyncAction } from "@/composables/useAsyncAction";
import { useRowWrites } from "@/composables/useRowWrites";
import { createVisibilityAwarePoller } from "@/services/visibilityAwarePoller";
import { useLiveOrderRefresh } from "@/composables/useLiveOrderRefresh";
import type {
  Order as ApiOrder,
  OrderItem as ApiOrderItem,
  OrderPaymentStatus,
  OrderStatus,
} from "@makanmasak/shared-types";

const { t } = useI18n();
const {
  formatPrice,
  currencySymbol,
  currencyCode,
  inputStep,
  inputPlaceholder,
  majorToCents,
} = useCurrency();
const { formatDateTime, formatTime } = useDateFormatter();
const authStore = useAuthStore();
const toast = useToast();
const isCompact = useIsCompactViewport();

// Loading states
const ordersLoaded = ref(false);
const ordersFailed = ref(false);
const shiftError = ref(false);
const isLoadingOrders = ref(false);
const isLoadingShift = ref(false);
const isProcessing = ref(false);
// A poll sent before a payment must not list the order as unpaid again.
const { track, read } = useRowWrites<string>();

// Type definitions
interface CashierOrderItem {
  id: string;
  menuItemName: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
}

interface CashierOrder {
  id: string;
  orderNumber: string;
  tableNumber: string;
  customerName: string;
  status: OrderStatus;
  paymentStatus: OrderPaymentStatus;
  createdAt: number;
  subtotal: number;
  serviceCharge: number;
  taxAmount: number;
  discountAmount: number;
  couponCode?: string;
  appliedCoupons?: ApiOrder["appliedCoupons"];
  totalAmount: number;
  paymentMethod?: string;
  // Set by a real payment. `canRefund` on the orders screen requires it, which
  // is why a checkout that never wrote a transaction row left the order
  // unrefundable (#310).
  paymentTransactionId?: string;
  items: CashierOrderItem[];
}

interface RegisterPayload {
  id: string;
  name?: string;
  isActive: boolean;
}

interface ShiftPayload {
  id?: string;
  name?: string;
  startTime?: string;
  endTime?: string;
  startedAt?: string | Date;
  endedAt?: string | Date;
  operatorName?: string;
}

interface DailyReportPayload {
  summary?: {
    totalSales?: number;
    netSales?: number;
  };
  totalSales?: number;
  netSales?: number;
}

// 響應式數據
const searchQuery = ref("");
const selectedOrder = ref<CashierOrder | null>(null);
const selectedPaymentMethod = ref("cash");
const cashReceived = ref(0);
const paymentError = ref("");
const showPaymentSuccess = ref(false);
const receiptError = ref("");
const completedOrder = ref<CashierOrder | null>(null);
const completedChange = ref<number | null>(null);

// 新增的狀態
const showShiftReport = ref(false);
const showRefundDialog = ref(false);
const refundNotice = ref<string | null>(null);
const refundIdempotencyKey = ref<string | null>(null);
// A count has to be entered by the cashier; 0 is a valid count, but it must
// never be the implicit default used to close a shift.
const actualCashAmount = ref<number | null>(null);
// `null` means the daily report is still untrusted (loading or unavailable),
// while 0 is a confirmed day with no sales.
const todayRevenue = ref<number | null>(null);
const todayRevenueUnavailableLabel = computed(() =>
  todayRevenue.value === null ? t("cashier.revenueUnavailable") : undefined,
);

// Modal 狀態
const showDiscountModal = ref(false);
const discountPercentInput = ref(0);
const showEndShiftModal = ref(false);

// 班次資訊
const currentShift = ref({
  id: "",
  name: "",
  startTime: "",
  endTime: "",
  cashierName: "",
  registerId: "",
  registerName: "",
});

// Time only for today, with the date otherwise. formatTime treats a bare string
// as an "HH:mm" time-of-day, so datetimes go in as a Date.
const formatWhen = (value: string | number) => {
  const date = new Date(value);
  return toLocalDateStr(date) === toLocalDateStr(new Date())
    ? formatTime(date)
    : formatDateTime(date);
};
// currentShift keeps the API's ISO strings (other code compares them).
const shiftStartedAt = computed(() =>
  currentShift.value.startTime ? formatWhen(currentShift.value.startTime) : "",
);

// 班次報告數據
const shiftReport = ref({
  name: "",
  startTime: "",
  endTime: "",
  cashierName: "",
  cashTotal: 0,
  cardTotal: 0,
  digitalTotal: 0,
  totalRevenue: 0,
  totalOrders: 0,
  avgOrderValue: 0,
  refundAmount: 0,
  systemCashAmount: 0,
});

// 退款數據
const refundData = ref({
  orderNumber: "",
  amount: 0,
  reason: "",
  notes: "",
  refundType: "partial" as "full" | "partial" | "item" | "service",
  refundMethod: "cash",
});
const refundError = ref<string | null>(null);

// 付款方式
const paymentMethods = computed(() => [
  { id: "cash", name: t("cashier.paymentMethods.cash"), icon: BanknotesIcon },
  { id: "card", name: t("cashier.paymentMethods.card"), icon: CreditCardIcon },
]);

// 待結帳訂單 (loaded from API)
const orders = ref<CashierOrder[]>([]);

// 計算屬性
const filteredOrders = computed(() => {
  let filtered = orders.value.filter(
    (order) =>
      ["ready", "delivered"].includes(order.status) &&
      order.paymentStatus === "pending",
  );

  if (searchQuery.value) {
    const query = searchQuery.value.toLowerCase();
    filtered = filtered.filter(
      (order) =>
        order.orderNumber.toLowerCase().includes(query) ||
        order.tableNumber?.toLowerCase().includes(query) ||
        order.customerName?.toLowerCase().includes(query),
    );
  }

  return filtered.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
});

// Money is compared in integer cents on the currency's step: 100.1 - 100 in
// floats is 0.09999999999999432, and in TWD a shortfall below one dollar
// formatted with no decimals as "NT$-0", reading as if nothing were owed.
const toCents = (major: unknown): number => {
  const amount = Number(major);
  return Number.isFinite(amount) ? majorToCents(amount) : 0;
};

/**
 * What may actually be collected, and the 5 sen rounding that got it there
 * (#405). For everything but an MYR cash payment this is the order total with
 * a 0 adjustment, so the TWD and VND cashier screens are unchanged.
 *
 * The server recomputes both of these and is the authority; this is the
 * cashier's view of the same rule, so the figure on screen is the figure the
 * customer is asked for.
 */
const cashSettlement = computed(() => {
  const totalCents = selectedOrder.value
    ? toCents(selectedOrder.value.totalAmount)
    : 0;
  return collectableAmount(totalCents, {
    currency: currencyCode.value,
    paymentMethod: selectedPaymentMethod.value,
  });
});

const amountDueCents = computed(() => cashSettlement.value.collectableCents);
const cashRoundingAdjustmentCents = computed(
  () => cashSettlement.value.roundingAdjustmentCents,
);

/** "+RM 0.02" / "-RM 0.02" — the sign is the point, so it is written out. */
const formattedCashRoundingAdjustment = computed(() => {
  const cents = cashRoundingAdjustmentCents.value;
  return `${cents > 0 ? "+" : "-"}${formatPrice(Math.abs(cents) / 100)}`;
});

// The two notes a cashier is most often handed, per currency.
const QUICK_NOTES = {
  TWD: [500, 1000],
  MYR: [50, 100],
  VND: [200_000, 500_000],
};
const quickNotes = computed(() => QUICK_NOTES[currencyCode.value]);

const changeCents = computed(() => {
  if (!selectedOrder.value || selectedPaymentMethod.value !== "cash") return 0;
  return toCents(cashReceived.value) - amountDueCents.value;
});

const change = computed(() => changeCents.value / 100);

const canProcessPayment = computed(() => {
  if (
    !selectedOrder.value ||
    !selectedPaymentMethod.value ||
    !currentShift.value.id ||
    !currentShift.value.registerId
  ) {
    return false;
  }

  if (selectedPaymentMethod.value === "cash") {
    return changeCents.value >= 0;
  }

  return true;
});

/** Payment needs an open shift on a register; say so instead of a dead button. */
const shiftRequired = computed(
  () =>
    !isLoadingShift.value &&
    (!currentShift.value.id || !currentShift.value.registerId),
);

/** Why the confirm button is disabled for a cash payment, if it is. */
const cashPaymentBlockedReason = computed(() => {
  if (
    !selectedOrder.value ||
    selectedPaymentMethod.value !== "cash" ||
    changeCents.value >= 0
  ) {
    return "";
  }
  if (toCents(cashReceived.value) <= 0) return t("cashier.cashNotEntered");
  return t("cashier.cashInsufficient", {
    amount: formatPrice(-changeCents.value / 100),
  });
});

const canProcessRefund = computed(() => {
  return (
    refundData.value.orderNumber &&
    refundData.value.amount > 0 &&
    refundData.value.reason
  );
});

const cashDifference = computed(() => {
  if (
    typeof actualCashAmount.value !== "number" ||
    !Number.isFinite(actualCashAmount.value)
  ) {
    return null;
  }
  return actualCashAmount.value - shiftReport.value.systemCashAmount;
});

const hasValidActualCashAmount = computed(
  () =>
    typeof actualCashAmount.value === "number" &&
    Number.isFinite(actualCashAmount.value) &&
    actualCashAmount.value >= 0,
);

const validIsoDate = (value: unknown): string | undefined => {
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value.toISOString() : undefined;
  }
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : undefined;
};

// --- Data loading functions ---
const loadOrders = async () => {
  isLoadingOrders.value = true;
  try {
    const response = await read(() =>
      api.get("/orders", {
        status: "ready,delivered",
        paymentStatus: "pending",
        restaurantId: authStore.restaurantId,
        limit: 50,
      }),
    );
    if (response.data.success && response.data.data) {
      const payload = response.data.data;
      const rawOrders = unwrapApiList<ApiOrder>(payload);
      orders.value = rawOrders.map((order) => ({
        id: order.id,
        orderNumber: order.orderNumber,
        tableNumber: order.table?.number ?? "",
        customerName: order.customerInfo?.name ?? "",
        status: order.status,
        paymentStatus: order.paymentStatus,
        createdAt: order.createdAt,
        subtotal: order.subtotal,
        serviceCharge: order.serviceCharge ?? 0,
        taxAmount: order.taxAmount ?? 0,
        discountAmount: order.discountAmount ?? 0,
        couponCode: order.couponCode,
        appliedCoupons: order.appliedCoupons,
        totalAmount: order.totalAmount,
        paymentMethod: order.paymentMethod,
        items: (order.items ?? []).map((item: ApiOrderItem) => ({
          id: String(item.id),
          menuItemName: item.itemSnapshot?.name ?? item.menuItem?.name ?? "",
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          totalPrice: item.totalPrice,
        })),
      }));
    }
    ordersFailed.value = false;
  } catch (error) {
    console.error("Failed to load orders:", error);
    ordersFailed.value = true;
  } finally {
    isLoadingOrders.value = false;
    ordersLoaded.value = true;
  }
};

const needsRegister = ref(false);
const canManageRegisters = computed(() =>
  [0, 1].includes(authStore.user?.role ?? 1),
);
/** Every register with a shift running; the cashier picks when there are two. */
const openShifts = ref<Array<typeof currentShift.value>>([]);
const registerChoiceKey = () => `cashier:register:${authStore.restaurantId}`;
const noShift = (registerId = "", registerName = "") => ({
  id: "",
  name: "",
  startTime: "",
  endTime: "",
  cashierName: "",
  registerId,
  registerName,
});
const chooseRegister = (registerId: string) => {
  const chosen = openShifts.value.find((s) => s.registerId === registerId);
  if (!chosen) return;
  localStorage.setItem(registerChoiceKey(), registerId);
  currentShift.value = { ...chosen };
  reportError.value = "";
};
const loadCurrentShift = async () => {
  isLoadingShift.value = true;
  shiftError.value = false;
  try {
    const regResponse = await api.get("/pos/registers", {
      restaurantId: authStore.restaurantId,
    });
    if (regResponse.data.success && regResponse.data.data) {
      const registers = unwrapApiList<RegisterPayload>(regResponse.data.data);
      needsRegister.value = registers.length === 0;
      const active = registers.filter((r) => r.isActive === true);
      const shifts = await Promise.all(
        active.map(async (register) => {
          const response = await api.get(`/pos/shifts/current/${register.id}`);
          if (!response.data.success || !response.data.data) return null;
          const shift = unwrapApiPayload<ShiftPayload>(response.data.data);
          return {
            id: shift.id || "",
            name: shift.name || "",
            startTime: validIsoDate(shift.startedAt ?? shift.startTime) ?? "",
            endTime: validIsoDate(shift.endedAt ?? shift.endTime) ?? "",
            cashierName: shift.operatorName || authStore.user?.username || "",
            registerId: register.id,
            registerName: register.name ?? "",
          };
        }),
      );
      openShifts.value = shifts.filter((s) => s !== null);
      const remembered = localStorage.getItem(registerChoiceKey());
      const chosen =
        openShifts.value.length === 1
          ? openShifts.value[0]
          : openShifts.value.find((s) => s.registerId === remembered);
      // Several open and none remembered: wait for the cashier rather than
      // posting money to a drawer nobody chose.
      currentShift.value = chosen
        ? { ...chosen }
        : openShifts.value.length
          ? noShift()
          : noShift(active[0]?.id, active[0]?.name ?? "");
    }
  } catch (error) {
    console.error("Failed to load the current shift:", error);
    shiftError.value = true;
  } finally {
    isLoadingShift.value = false;
  }
};

// Refunds a cashier sent, waiting for an owner or admin.
interface PendingRefund {
  id: string;
  orderNumber: string;
  amount: number;
  refundMethod: string;
  reasonCode: string;
  reasonDescription?: string | null;
  requestedBy: string;
  requestedAt: string;
  shiftClosed: boolean;
  registerName?: string | null;
}
const pendingRefunds = ref<PendingRefund[]>([]);
const decidingRefundId = ref<string | null>(null);
const { confirm } = useConfirmModal();
const loadPendingRefunds = async () => {
  if (!canManageRegisters.value) return;
  try {
    const response = await api.get("/pos/refunds/pending", {
      restaurantId: authStore.restaurantId,
    });
    const rows = response.data.success
      ? unwrapApiList<PendingRefund>(response.data.data)
      : undefined;
    if (Array.isArray(rows)) pendingRefunds.value = rows;
  } catch (error) {
    // Keep what is on screen; the next poll tries again.
    markErrorHandled(error);
    console.error("Failed to load pending refunds:", error);
  }
};
const REFUND_METHOD_KEYS: Record<string, string> = {
  cash: "cash",
  card: "card",
  digital_wallet: "digitalWallet",
  bank_transfer: "bankTransfer",
};
const REFUND_REASON_KEYS: Record<string, string> = {
  quality_issue: "qualityIssue",
  wrong_order: "wrongOrder",
  customer_change: "customerChange",
  service_issue: "serviceIssue",
  other: "other",
};
const refundMethodText = (method: string) =>
  REFUND_METHOD_KEYS[method]
    ? t(`cashier.paymentMethods.${REFUND_METHOD_KEYS[method]}`)
    : method;
const refundReasonText = (code: string) =>
  REFUND_REASON_KEYS[code]
    ? t(`cashier.reasons.${REFUND_REASON_KEYS[code]}`)
    : code;

const decideRefund = async (
  refund: PendingRefund,
  decision: "approve" | "reject",
) => {
  if (decidingRefundId.value) return;
  decidingRefundId.value = refund.id;
  try {
    const params = {
      number: refund.orderNumber,
      amount: formatPrice(refund.amount),
      method: refundMethodText(refund.refundMethod),
      register: refund.registerName ?? "",
    };
    const confirmed = await confirm({
      type: "danger",
      title: t(`cashier.pendingRefunds.${decision}`),
      message:
        decision === "reject"
          ? t("cashier.pendingRefunds.confirmReject", params)
          : t(
              // A closed shift's ledger is never rewritten: today's pays.
              refund.shiftClosed && refund.refundMethod === "cash"
                ? "cashier.pendingRefunds.confirmApproveClosed"
                : "cashier.pendingRefunds.confirmApprove",
              params,
            ),
      confirmLabel: t(`cashier.pendingRefunds.${decision}`),
    });
    if (!confirmed) return;
    await track(() => api.post(`/pos/refunds/${refund.id}/${decision}`, {}));
    toast.success(
      t(
        decision === "approve"
          ? "cashier.pendingRefunds.approved"
          : "cashier.pendingRefunds.rejected",
      ),
    );
  } catch (error) {
    markErrorHandled(error);
    console.error("Failed to decide the refund:", error);
    const { code, message } = resolveUserFacingError(error, t, {
      fallbackKey: "cashier.pendingRefunds.failed",
    });
    // Another register may well be open, so name the one that must pay.
    toast.error(
      code === "SHIFT_REQUIRED"
        ? t("cashier.pendingRefunds.needsShift", {
            register: refund.registerName ?? "",
          })
        : message,
    );
  } finally {
    await Promise.all([loadPendingRefunds(), loadTodayRevenue()]);
    decidingRefundId.value = null;
  }
};

const loadTodayRevenue = async () => {
  try {
    // The shop's calendar day, not UTC's: toISOString() gave Taipei the
    // previous day's takings from midnight until 08:00.
    const today = toLocalDateStr(new Date());
    const response = await api.get("/pos/reports/daily", {
      date: today,
      restaurantId: authStore.restaurantId,
    });
    if (response.data.success && response.data.data) {
      const report = unwrapApiPayload<DailyReportPayload>(response.data.data);
      todayRevenue.value =
        report.summary?.netSales ??
        report.netSales ??
        report.summary?.totalSales ??
        report.totalSales ??
        0;
    } else {
      todayRevenue.value = null;
    }
  } catch {
    todayRevenue.value = null;
  }
};

// 方法
const refreshOrders = async () => {
  await loadOrders();
};

const selectOrder = (order: CashierOrder) => {
  if (isProcessing.value) return;
  // Tapping the same order again must not wipe the cash already counted.
  const same = selectedOrder.value?.id === order.id;
  selectedOrder.value = order;
  if (same) return;
  paymentError.value = "";
  cashReceived.value = 0;
  selectedPaymentMethod.value = "cash";
};

const closeOrder = () => {
  if (!isProcessing.value) selectedOrder.value = null;
};

const tableLabel = (order: CashierOrder) =>
  order.tableNumber
    ? `${t("cashier.tableNumber")} ${order.tableNumber}`
    : t("cashier.takeaway");

const paymentPanel = computed(() =>
  isCompact.value
    ? {
        open: Boolean(selectedOrder.value),
        title: selectedOrder.value?.orderNumber ?? "",
      }
    : {
        class:
          "ui-panel flex flex-col lg:sticky lg:top-3 lg:max-h-[calc(100dvh-1.5rem)] lg:overflow-y-auto",
      },
);

// 開班：收銀台上直接完成，沒有收銀櫃就先建一台。
const showOpenShift = ref(false);
const newRegisterName = ref("");
const startingCash = ref<number | "">(0);
const canOpenShift = computed(
  () =>
    typeof startingCash.value === "number" &&
    startingCash.value >= 0 &&
    Boolean(currentShift.value.registerId || newRegisterName.value.trim()),
);
const startOpeningShift = () => {
  newRegisterName.value = "";
  startingCash.value = 0;
  showOpenShift.value = true;
};
const showShiftError = (key: string) => toast.error(t(key));
const openShiftAction = useAsyncAction(
  withShiftErrors(async () => {
    if (!canOpenShift.value) return;
    if (!currentShift.value.registerId) {
      const response = await api.post("/pos/registers", {
        name: newRegisterName.value.trim(),
        restaurantId: authStore.restaurantId,
        location: t("pos.defaults.locationPending"),
      });
      currentShift.value.registerId = unwrapApiPayload<{ id: string }>(
        response.data.data,
      ).id;
      needsRegister.value = false;
    }
    await api.post("/pos/shifts/start", {
      registerId: currentShift.value.registerId,
      startAmount: startingCash.value,
      operatorId: authStore.user?.id ?? "",
    });
    showOpenShift.value = false;
    localStorage.setItem(registerChoiceKey(), currentShift.value.registerId);
    await loadCurrentShift();
  }, showShiftError),
);

const getOrderStatusText = (status: string) => {
  const texts: Record<string, string> = {
    ready: t("cashier.orderStatus.ready"),
    delivered: t("cashier.orderStatus.delivered"),
    paid: t("cashier.orderStatus.paid"),
  };
  return texts[status] || status;
};

const payOrder = posService.createOrderPayment();

const processPayment = async () => {
  if (!canProcessPayment.value || !selectedOrder.value || isProcessing.value)
    return;

  paymentError.value = "";
  isProcessing.value = true;

  try {
    const payment = {
      orderId: String(selectedOrder.value.id),
      // MYR cash rounds to five sen. The bill itself stays unrounded.
      amount: amountDueCents.value / 100,
      expectedTotal: selectedOrder.value.totalAmount,
      method: selectedPaymentMethod.value,
      registerId: currentShift.value.registerId,
      shiftId: currentShift.value.id,
    };
    const response = await track(() => payOrder(payment));

    if (response.data.success) {
      const { transactionId } = unwrapApiPayload<{ transactionId?: string }>(
        response.data.data,
      );

      const orderIndex = orders.value.findIndex(
        (o) => o.id === selectedOrder.value!.id,
      );
      if (orderIndex > -1) {
        orders.value[orderIndex].paymentStatus = "completed";
        orders.value[orderIndex].status = "paid";
        orders.value[orderIndex].paymentMethod = selectedPaymentMethod.value;
        orders.value[orderIndex].paymentTransactionId = transactionId;
      }

      completedOrder.value = { ...selectedOrder.value };
      completedChange.value =
        selectedPaymentMethod.value === "cash" ? change.value : null;
      showPaymentSuccess.value = true;
      selectedOrder.value = null;
      searchQuery.value = "";

      // Update today's revenue
      if (todayRevenue.value !== null) {
        todayRevenue.value += completedOrder.value!.totalAmount;
      }
    }
  } catch (error) {
    markErrorHandled(error);
    console.error("Payment processing error:", error);
    // The server prices the order, not this screen. A local discount changes
    // only what is displayed here, so it arrives as a total the server does not
    // recognise. Say that plainly rather than showing "Request failed with
    // status code 400".
    const code = extractApiErrorCode(error);
    paymentError.value =
      code === "PAYMENT_AMOUNT_MISMATCH" || code === "PAYMENT_TOTAL_MISMATCH"
        ? t("cashier.amountMismatch")
        : code === "SHIFT_NOT_ACTIVE"
          ? t("cashier.shiftClosed")
          : (apiErrorMessage(error) ??
            resolveUserFacingError(error, t, {
              fallbackKey: "cashier.paymentFailed",
            }).message);
  } finally {
    isProcessing.value = false;
  }
};

function apiErrorMessage(error: unknown): string | undefined {
  const data = (error as { response?: { data?: unknown } } | null)?.response
    ?.data;
  const apiError = (data as { error?: { message?: unknown } } | null)?.error;
  return typeof apiError?.message === "string" ? apiError.message : undefined;
}

const discountError = ref("");
const canRemoveDiscount = computed(
  () =>
    (selectedOrder.value?.discountAmount ?? 0) > 0 &&
    !selectedOrder.value?.appliedCoupons?.length,
);
const applyDiscount = () => {
  if (!selectedOrder.value) return;
  discountPercentInput.value = 0;
  discountError.value = "";
  showDiscountModal.value = true;
};

/**
 * Send the discount to the server and take its answer as the price.
 *
 * This used to recompute the totals in place and post nothing, which could not
 * work: `PaymentService` prices the order from `orders.total_amount_cents` and
 * refuses any `amount`/`expectedTotal` that disagrees, so a locally discounted
 * order answered PAYMENT_AMOUNT_MISMATCH and simply could not be paid. Worse,
 * `printReceipt` sends whatever total is on screen, so a receipt printed
 * before payment showed a discount the database had never agreed to (#327).
 *
 * Only the percentage is sent. The server derives the money from the order's
 * own stored cents, so this screen never names a price.
 */
const confirmApplyDiscount = async () => {
  if (discountPercentInput.value)
    await sendDiscount(discountPercentInput.value);
};

/** 0 removes the discount. */
const sendDiscount = async (percent: number) => {
  if (!selectedOrder.value || isProcessing.value) return;
  isProcessing.value = true;
  paymentError.value = "";
  discountError.value = "";

  try {
    const orderId = selectedOrder.value.id;
    const response = await track(() =>
      api.post(`/orders/${orderId}/discount`, {
        discountPercent: percent,
        reason: t("cashier.discountReason", { percent }),
      }),
    );
    const updated = unwrapApiPayload<{
      discountAmount?: number;
      taxAmount?: number;
      serviceCharge?: number;
      totalAmount?: number;
    }>(response.data.data);

    selectedOrder.value.discountAmount = updated.discountAmount ?? 0;
    selectedOrder.value.totalAmount =
      updated.totalAmount ?? selectedOrder.value.totalAmount;
    selectedOrder.value.taxAmount =
      updated.taxAmount ?? selectedOrder.value.taxAmount;
    selectedOrder.value.serviceCharge =
      updated.serviceCharge ?? selectedOrder.value.serviceCharge;

    const orderIndex = orders.value.findIndex(
      (o) => o.id === selectedOrder.value!.id,
    );
    if (orderIndex > -1) {
      const { discountAmount, totalAmount, taxAmount, serviceCharge } =
        selectedOrder.value;
      Object.assign(orders.value[orderIndex], {
        discountAmount,
        totalAmount,
        taxAmount,
        serviceCharge,
      });
    }

    showDiscountModal.value = false;
  } catch (error) {
    markErrorHandled(error);
    console.error("Failed to apply discount:", error);
    const code = extractApiErrorCode(error);
    // The dialog stays open with what was typed, so it can be corrected.
    discountError.value =
      code === "ORDER_HAS_COUPON_DISCOUNT"
        ? t("cashier.discountCouponConflict")
        : resolveUserFacingError(error, t, {
            fallbackKey: "cashier.discountFailed",
          }).message;
  } finally {
    isProcessing.value = false;
  }
};

// The receipt route takes the till and shift from headers, like refunds do.
const tillHeaders = () => ({
  headers: {
    "X-Register-Id": currentShift.value.registerId,
    "X-Shift-Id": currentShift.value.id,
  },
});

const printReceipt = async () => {
  if (
    !selectedOrder.value ||
    !currentShift.value.registerId ||
    isProcessing.value
  )
    return;
  isProcessing.value = true;
  paymentError.value = "";
  try {
    await api.post(
      "/pos/receipts/print",
      {
        orderId: String(selectedOrder.value.id),
        items: selectedOrder.value.items,
        totalAmount: selectedOrder.value.totalAmount,
        paymentMethod: selectedPaymentMethod.value,
      },
      tillHeaders(),
    );
    toast.success(t("cashier.receiptPrinted"));
  } catch (error) {
    markErrorHandled(error);
    console.error("Failed to print receipt:", error);
    paymentError.value =
      apiErrorMessage(error) ?? t("cashier.alerts.printFailed");
  } finally {
    isProcessing.value = false;
  }
};

const printFinalReceipt = async () => {
  if (!completedOrder.value || !currentShift.value.registerId) {
    closePaymentSuccess();
    return;
  }
  isProcessing.value = true;
  receiptError.value = "";
  try {
    await api.post(
      "/pos/receipts/print",
      {
        orderId: String(completedOrder.value.id),
        items: completedOrder.value.items,
        totalAmount: completedOrder.value.totalAmount,
        paymentMethod: completedOrder.value.paymentMethod || "cash",
      },
      tillHeaders(),
    );
    toast.success(t("cashier.receiptPrinted"));
    closePaymentSuccess();
  } catch (error) {
    markErrorHandled(error);
    console.error("Failed to print receipt:", error);
    // Stay on the dialog: closing it would hide the failure and the retry.
    receiptError.value =
      apiErrorMessage(error) ?? t("cashier.alerts.printFailed");
  } finally {
    isProcessing.value = false;
  }
};

const closePaymentSuccess = () => {
  showPaymentSuccess.value = false;
  completedOrder.value = null;
  receiptError.value = "";
};

// 班次報告相關方法
const reportError = ref("");
const openShiftReport = async () => {
  reportError.value = "";
  const id = currentShift.value.id;
  if (!id) return;
  isProcessing.value = true;
  try {
    const report = await loadShiftReport(id);
    if (currentShift.value.id !== id) return;
    shiftReport.value = {
      name:
        currentShift.value.name ||
        currentShift.value.registerName ||
        t("pos.register"),
      startTime: formatDateTime(currentShift.value.startTime),
      endTime: currentShift.value.endTime
        ? formatDateTime(currentShift.value.endTime)
        : "",
      cashierName: currentShift.value.cashierName,
      cashTotal: report.breakdown.cashSales,
      cardTotal: report.breakdown.cardSales,
      digitalTotal: report.breakdown.digitalSales,
      // What was collected, so it adds up with the three lines above it;
      // totalSales leaves out orders refunded in full.
      totalRevenue:
        report.breakdown.cashSales +
        report.breakdown.cardSales +
        report.breakdown.digitalSales,
      totalOrders: report.orderStats.totalOrders,
      avgOrderValue: report.orderStats.avgOrderValue,
      refundAmount: report.summary.totalRefunds,
      systemCashAmount: report.summary.expectedCashAmount,
    };
    actualCashAmount.value = null;
    showShiftReport.value = true;
  } catch {
    reportError.value = t("pos.alerts.operationFailed");
  } finally {
    isProcessing.value = false;
  }
};

const shiftReportRows = computed(() => {
  const report = shiftReport.value;
  const money = (key: string, amount: number, strong = false) => ({
    label: t(`cashier.${key}`),
    value: formatPrice(amount),
    strong,
  });
  return [
    money("cash", report.cashTotal),
    money("card", report.cardTotal),
    money("digitalPayment", report.digitalTotal),
    money("total", report.totalRevenue, true),
    {
      label: t("cashier.totalOrders"),
      value: String(report.totalOrders),
      strong: false,
    },
    money("avgOrderValue", report.avgOrderValue),
    money("refundAmount", report.refundAmount),
    money("systemAmount", report.systemCashAmount),
  ];
});

const closeShiftReport = () => {
  showShiftReport.value = false;
};

const printShiftReport = () => {
  window.print();
};

const endShift = () => {
  if (!currentShift.value.id) return;
  // Keeps the count already typed into the report.
  showEndShiftModal.value = true;
};

const endShiftAction = useAsyncAction(
  withShiftErrors(async () => {
    await api.post(`/pos/shifts/${currentShift.value.id}/end`, {
      actualAmount: actualCashAmount.value,
    });
    showEndShiftModal.value = false;
    closeShiftReport();
    toast.success(t("cashier.alerts.shiftEnded"));
    currentShift.value = noShift(
      currentShift.value.registerId,
      currentShift.value.registerName,
    );
    await Promise.all([loadCurrentShift(), loadPendingRefunds()]);
  }, showShiftError),
);

const confirmEndShift = () =>
  currentShift.value.id && hasValidActualCashAmount.value
    ? endShiftAction.run()
    : Promise.resolve(undefined);

// 退款相關方法
const generateRefundIdempotencyKey = () =>
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `refund-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

const openRefundDialog = () => {
  refundError.value = null;
  refundNotice.value = null;
  refundTarget.value = null;
  refundIdempotencyKey.value = generateRefundIdempotencyKey();
  showRefundDialog.value = true;
  refundData.value = {
    orderNumber: "",
    amount: 0,
    reason: "",
    notes: "",
    refundType: "partial",
    refundMethod: "cash",
  };
};

watch(
  refundData,
  () => {
    refundIdempotencyKey.value = generateRefundIdempotencyKey();
  },
  { deep: true },
);

const closeRefundDialog = () => {
  showRefundDialog.value = false;
  refundIdempotencyKey.value = null;
};

const refundTarget = ref<{
  typed: string;
  orderNumber: string;
  refundable: number;
} | null>(null);

/** Finds the order however its number was typed: upper or lower case. */
const lookupRefundOrder = async () => {
  const typed = refundData.value.orderNumber.trim();
  refundTarget.value = null;
  if (!typed) return;
  try {
    // GET /orders/:id takes only an id, so the number goes through the search.
    const response = await api.get("/orders", {
      restaurantId: authStore.restaurantId,
      search: typed,
      limit: 20,
    });
    if (refundData.value.orderNumber.trim() !== typed) return;
    const order = unwrapApiList<ApiOrder>(response.data.data).find(
      (o) => o.orderNumber?.toUpperCase() === typed.toUpperCase(),
    );
    if (!order?.orderNumber) return;
    refundTarget.value = {
      typed,
      orderNumber: order.orderNumber,
      refundable:
        (toCents(order.totalAmount) - toCents(order.refundAmount ?? 0)) / 100,
    };
  } catch (error) {
    // Submitting reports an unknown order; the lookup stays quiet.
    markErrorHandled(error);
  }
};
watch([() => refundData.value.refundType, refundTarget], ([type, target]) => {
  if (type === "full" && target) refundData.value.amount = target.refundable;
});

const REFUND_ERROR_CODES = [
  "ORDER_NOT_FOUND",
  "ORDER_ALREADY_REFUNDED",
  "PAYMENT_NOT_REFUNDABLE",
  "REFUND_AMOUNT_EXCEEDS_PAYMENT",
  "CURRENCY_PRECISION",
  "SHIFT_REQUIRED",
];

const refundAction = useAsyncAction(async () => {
  isProcessing.value = true;
  try {
    if (!refundIdempotencyKey.value) {
      refundIdempotencyKey.value = generateRefundIdempotencyKey();
    }
    const response = await api.post(
      "/pos/refunds/create",
      {
        originalOrderId:
          refundTarget.value?.typed === refundData.value.orderNumber.trim()
            ? refundTarget.value.orderNumber
            : refundData.value.orderNumber.trim(),
        refundType: refundData.value.refundType,
        refundAmount: refundData.value.amount,
        refundMethod: refundData.value.refundMethod,
        reasonCode: refundData.value.reason,
        reasonDescription: refundData.value.notes || undefined,
      },
      {
        headers: {
          "X-Register-Id": currentShift.value.registerId,
          "X-Shift-Id": currentShift.value.id,
          "Idempotency-Key": refundIdempotencyKey.value,
        },
      },
    );

    const result = unwrapApiPayload<{ approvalRequired?: boolean }>(
      response.data.data,
    );
    if (result.approvalRequired) {
      // The cashier's record is deliberately not a completed refund. Do not
      // make the local totals look settled before an Admin/Owner approves it.
      refundNotice.value = t("cashier.refundPendingApproval");
      void loadPendingRefunds();
      return;
    }

    // 更新統計數據

    if (todayRevenue.value !== null) {
      todayRevenue.value -= refundData.value.amount;
    }

    closeRefundDialog();
    toast.success(t("cashier.alerts.refundRecorded"));
  } catch (error) {
    markErrorHandled(error);
    console.error("Refund processing error:", error);
    // axios's own message is only the HTTP status line; the reason is below.
    const code = extractApiErrorCode(error) ?? "";
    refundError.value = REFUND_ERROR_CODES.includes(code)
      ? t(`cashier.refundErrors.${code}`)
      : code === "MARKET_CHECKOUT_REFUND_UNASSIGNED"
        ? t("orders.refundMarketUnassigned")
        : (apiErrorMessage(error) ?? t("cashier.alerts.refundFailed"));
  } finally {
    isProcessing.value = false;
  }
});

// The failure is shown inline in the dialog, so the action handles it itself.
// Once a request is waiting for approval, sending it again would file a second
// one; reopening the dialog clears the notice.
const processRefund = () =>
  canProcessRefund.value && refundNotice.value === null
    ? refundAction.run()
    : Promise.resolve(undefined);

// 生命週期
// Orders become payable when the kitchen and floor staff move them along, not
// from anything done here, so the list has to refresh on its own. Skip a tick
// mid-load or mid-payment so a settled order does not flicker back in.
// Order events refetch at once. The poll keeps its pace while the socket is up,
// since a payment taken on another device sends no event.
const { load } = useLiveOrderRefresh(() => {
  if (!isProcessing.value) return loadOrders();
});
const ordersPoller = createVisibilityAwarePoller({
  intervalMs: 15_000,
  onTick: () => {
    if (isLoadingOrders.value || isProcessing.value) return;
    void loadPendingRefunds();
    return loadOrders();
  },
});

onMounted(async () => {
  ordersPoller.start();
  load(loadOrders);
  await Promise.all([
    loadCurrentShift(),
    loadTodayRevenue(),
    loadPendingRefunds(),
  ]);
});
onBeforeUnmount(() => ordersPoller.stop());
</script>

<!-- Not scoped: the report dialog is teleported to <body>. -->
<style>
@media print {
  body:has(.shift-print) * {
    visibility: hidden;
  }
  .shift-print,
  .shift-print * {
    visibility: visible !important;
  }
  body .shift-print {
    position: absolute;
    inset-block-end: auto;
  }
  body .shift-print [class*="ui-dialog-"] {
    max-block-size: none;
    overflow: visible;
    box-shadow: none;
  }
  body .shift-print button,
  body .shift-print .ui-dialog-backdrop,
  body .shift-print footer {
    display: none;
  }
}
</style>
