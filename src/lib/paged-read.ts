type Page<T> = { data: T[] | null; error: unknown; count?: number | null };

/** Complete, ordered read. Counted, uniquely sorted queries load up to four pages concurrently. */
export async function readAllPages<T>(page: (from: number, to: number) => PromiseLike<Page<T>>, size = 1000): Promise<T[]> {
  const take = (result: Page<T>) => { if (result.error) throw result.error; return result.data ?? []; };
  const first = await page(0, size - 1);
  const rows = [...take(first)];
  if (rows.length < size) return rows;
  let from = size;
  if (first.count != null) {
    while (from < first.count) {
      const starts: number[] = [];
      for (let i = 0; i < 4 && from < first.count; i++, from += size) starts.push(from);
      const results = await Promise.all(starts.map(start => page(start, start + size - 1)));
      for (const result of results) rows.push(...take(result));
    }
    if (rows.length % size !== 0) return rows;
  }
  // Unknown count, or additions during the read: continue to the first short page.
  for (;;) {
    const data = take(await page(from, from + size - 1));
    rows.push(...data);
    if (data.length < size) return rows;
    from += size;
  }
}