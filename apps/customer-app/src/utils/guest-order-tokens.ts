/** Guest credentials are order-scoped; the legacy key is only a fallback. */
const LEGACY_KEY = "guest_auth_token";

export function getGuestOrderToken(
  orderId: string | number,
  allowLegacy = true,
): string | null {
  return (
    localStorage.getItem(`${LEGACY_KEY}:${orderId}`) ??
    (allowLegacy ? localStorage.getItem(LEGACY_KEY) : null)
  );
}

/** The orders this device holds a credential for. */
export function guestOrderIds(): string[] {
  return Object.keys(localStorage)
    .filter((key) => key.startsWith(`${LEGACY_KEY}:`))
    .map((key) => key.slice(LEGACY_KEY.length + 1));
}

export function storeGuestOrderToken(
  orderId: string | number,
  token: string,
  makeLatest = true,
): void {
  localStorage.setItem(`${LEGACY_KEY}:${orderId}`, token);
  if (makeLatest) localStorage.setItem(LEGACY_KEY, token);
}
