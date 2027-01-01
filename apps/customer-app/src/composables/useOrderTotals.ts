import { computed, toValue, type MaybeRefOrGetter } from "vue";
import {
  DEFAULT_CURRENCY,
  floorToCurrencyCents,
  normalizeCurrencyCode,
  paysServiceCharge,
  roundToCurrencyCents,
} from "@makanmasak/utils";

/** The part of `restaurants.settings` that prices an order. */
interface ChargeSettings {
  currency?: unknown;
  taxRate?: unknown;
  serviceChargeRate?: unknown;
  serviceChargeOnTakeaway?: unknown;
  serviceChargeOnDelivery?: unknown;
  deliveryFee?: unknown;
  minOrderAmount?: unknown;
}

const toCents = (amount: number) => Math.round(amount * 100);
const toNumber = (value: unknown) =>
  Number.isFinite(Number(value)) ? Number(value) : 0;

/**
 * What an order will cost, from the shop's settings and by the rules of
 * `computeOrderTotals` on the server, so the diner agrees to the amount that
 * is charged: tax and service charge are taken after the discount and each
 * rounded to the currency's step, discount and delivery fee are floored to it.
 * Amounts are in major units.
 */
export function useOrderTotals(order: {
  settings: MaybeRefOrGetter<unknown>;
  subtotal: MaybeRefOrGetter<number>;
  discount?: MaybeRefOrGetter<number>;
  /** How the diner gets the food; dine-in when left out. */
  fulfillment?: MaybeRefOrGetter<string>;
}) {
  const settings = computed(
    () => (toValue(order.settings) ?? {}) as ChargeSettings,
  );
  const currency = computed(
    () => normalizeCurrencyCode(settings.value.currency) ?? DEFAULT_CURRENCY,
  );
  const subtotal = computed(() => toValue(order.subtotal));

  const whole = (amount: number) =>
    floorToCurrencyCents(toCents(amount), currency.value) / 100;
  const discount = computed(() =>
    whole(Math.min(toValue(order.discount) ?? 0, subtotal.value)),
  );
  const charge = (rate: unknown) =>
    roundToCurrencyCents(
      (toCents(subtotal.value) - toCents(discount.value)) * toNumber(rate),
      currency.value,
    ) / 100;

  const serviceCharge = computed(() =>
    paysServiceCharge(settings.value, toValue(order.fulfillment))
      ? charge(settings.value.serviceChargeRate)
      : 0,
  );
  const tax = computed(() => charge(settings.value.taxRate));
  const deliveryFee = computed(() =>
    toValue(order.fulfillment) === "delivery"
      ? whole(toNumber(settings.value.deliveryFee))
      : 0,
  );
  const total = computed(
    () =>
      roundToCurrencyCents(
        toCents(subtotal.value) +
          toCents(serviceCharge.value) +
          toCents(tax.value) +
          toCents(deliveryFee.value) -
          toCents(discount.value),
        currency.value,
      ) / 100,
  );
  const minimum = computed(() => toNumber(settings.value.minOrderAmount));
  /** How much is missing from the shop's minimum; 0 when it is met. */
  const shortfall = computed(() =>
    Math.max(0, minimum.value - (subtotal.value - discount.value)),
  );

  return {
    serviceCharge,
    tax,
    discount,
    deliveryFee,
    total,
    minimum,
    shortfall,
  };
}
