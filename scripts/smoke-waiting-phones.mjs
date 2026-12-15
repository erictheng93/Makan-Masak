// A join can send a real SMS. Validate both destinations before either POST.
export function waitingPhones(value) {
  if (!value) return null;
  const phones = value.split(",").map((phone) => phone.trim());
  if (
    phones.length !== 2 ||
    phones[0] === phones[1] ||
    !phones.every((phone) => /^09\d{8}$/.test(phone))
  ) {
    throw new Error(
      "SMOKE_WAITING_PHONES requires two distinct, comma-separated test numbers (09XXXXXXXX).",
    );
  }
  return phones;
}
