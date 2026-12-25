import { nextTick } from "vue";

/** What is wrong with the contact fields of a booking, as text per field. */
export function bookingFieldErrors(
  form: {
    customerName: string;
    customerPhone: string;
    customerEmail: string;
  },
  t: (key: string) => string,
) {
  const phone = form.customerPhone.replace(/[-\s()]/g, "");
  const email = form.customerEmail.trim();
  return {
    name: form.customerName.trim() ? "" : t("serviceBooking.nameRequired"),
    // The API takes any number it can normalise, so only nonsense is refused.
    phone: /^\+?\d{7,15}$/.test(phone) ? "" : t("serviceBooking.phoneInvalid"),
    email:
      !email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
        ? ""
        : t("serviceBooking.emailInvalid"),
  };
}

export async function focusFirstInvalid(form: HTMLElement) {
  await nextTick();
  form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
}
