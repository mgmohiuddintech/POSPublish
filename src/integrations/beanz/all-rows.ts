/** Supabase answers at most this many rows at a time. */
export const PAGE_ROWS = 1000;

type Answer<T> = { data: T[] | null; error: { message: string } | null };
export type AllRows<T> = { data: T[]; error: null } | { data: null; error: { message: string } };

/**
 * Asks page after page until the list ends, so a long menu is never cut off at the first page.
 * `page` must sort by a unique column, so no row is skipped or repeated between pages.
 */
export async function allRows<T>(page: (from: number, to: number) => PromiseLike<Answer<T>>): Promise<AllRows<T>> {
  const all: T[] = [];
  for (let from = 0; ; from += PAGE_ROWS) {
    const { data, error } = await page(from, from + PAGE_ROWS - 1);
    if (error || !data) return { data: null, error: error ?? { message: "No data" } };
    all.push(...data);
    if (data.length < PAGE_ROWS) return { data: all, error: null };
  }
}
