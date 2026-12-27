import { formatCurrency, normalizeCurrencyCode } from "@makanmasak/utils";
import type { MarketCheckoutPaymentStatus } from "@/services/marketCheckoutsService";
import { useCurrency } from "@/composables/useCurrency";
import { useDateFormatter } from "@/composables/useDateFormatter";
import { useI18n } from "@/i18n";

export const PAYMENT_STATUSES: MarketCheckoutPaymentStatus[] = [
  "pending",
  "partial_paid",
  "paid",
  "failed",
  "refunded",
  "partial_refunded",
];

export const paymentBadge = (status: string) =>
  `badge ${
    {
      partial_paid: "badge-warning",
      paid: "badge-success",
      failed: "badge-danger",
      partial_refunded: "badge-warning",
    }[status] ?? ""
  }`.trim();

export function useCheckoutFormat() {
  const { t } = useI18n();
  const { formatPrice } = useCurrency();
  const { formatShortDateTime } = useDateFormatter();

  /**
   * Money here belongs to a checkout, a market or a vendor — not to the admin's
   * active restaurant — so it is formatted in its own currency. `null` means the
   * figure adds up more than one currency; `undefined` (no payment yet) falls
   * back to the active currency.
   */
  function money(value: number, currency: string | null | undefined) {
    // Nothing is nothing in every currency; only a real mixed sum has no unit.
    if (currency === null) {
      return value === 0 ? "0" : t("platformCheckouts.multiCurrency");
    }
    const code = normalizeCurrencyCode(currency);
    return code ? formatCurrency(value / 100, code) : formatPrice(value / 100);
  }

  function date(value: string) {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? "-" : formatShortDateTime(parsed);
  }

  const paymentLabel = (status: string) =>
    [...PAYMENT_STATUSES, "review_required"].includes(status)
      ? t(`platformCheckouts.payment.${status}`)
      : status;

  return { t, money, date, paymentLabel };
}
