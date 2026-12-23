function boundedInteger(
  value: string | undefined,
  fallback: number,
  maximum: number,
) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed)
    ? Math.min(maximum, Math.max(parsed, 1))
    : fallback;
}

export function pagination(
  query: Record<string, string | undefined>,
  defaultLimit: number,
) {
  const limit = boundedInteger(query.limit, defaultLimit, 100);
  const maximumPage = Math.floor(Number.MAX_SAFE_INTEGER / limit) + 1;
  const page = boundedInteger(query.page, 1, maximumPage);
  return { page, limit };
}
