// Pure helpers for dashboard counts; all dates are IST calendar days (YYYY-MM-DD).
export const IST_OFFSET_MS = 5.5 * 3600e3;

export function istDate(ts: string | null | undefined): string | null {
  if (!ts) return null;
  const t = Date.parse(ts);
  return Number.isNaN(t) ? null : new Date(t + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function inRange(d: string | null, from: string, to: string) {
  return !!d && d >= from && d <= to;
}

/** The `n` calendar days ending on `end` (inclusive), oldest first. */
export function lastDays(end: string, n: number): string[] {
  const base = Date.parse(end + "T00:00:00Z");
  return Array.from({ length: n }, (_, i) => new Date(base - (n - 1 - i) * 864e5).toISOString().slice(0, 10));
}

/** Whole-number percentages that always add up to 100 when total > 0. */
export function sharePercents(values: number[]): number[] {
  const total = values.reduce((a, b) => a + b, 0);
  if (!total) return values.map(() => 0);
  const raw = values.map((v) => (v * 100) / total);
  const out = raw.map(Math.floor);
  let left = 100 - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) { if (left <= 0) break; out[i] = (out[i] ?? 0) + 1; left--; }
  return out;
}

export function tally<T>(rows: T[], key: (r: T) => string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) { const k = key(r); out[k] = (out[k] ?? 0) + 1; }
  return out;
}
