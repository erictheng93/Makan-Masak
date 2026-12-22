const PAGE_LIMIT = 100; // the API's ceiling for `limit`

/**
 * Follow every page of a paginated list. A short page ends it; the page cap
 * only guards against a server that ignores `page`.
 */
export async function fetchAllPages<T>(
  fetchPage: (page: number, limit: number) => Promise<T[]>,
): Promise<T[]> {
  const all: T[] = [];
  for (let page = 1; page <= 100; page += 1) {
    const batch = await fetchPage(page, PAGE_LIMIT);
    all.push(...batch);
    if (batch.length < PAGE_LIMIT) break;
  }
  return all;
}
