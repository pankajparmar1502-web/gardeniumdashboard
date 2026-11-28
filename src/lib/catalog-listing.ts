/** Catalog naming rules only: never use this resolver for dispatch or settlements. */
export function resolveListingSku(sku: string, masters: { code: string; category: string }[]) {
  const exact = masters.find(m => m.code === sku);
  if (exact) return { master: exact, suffix: '', valid: true };
  for (const suffix of ['V*', '*', 'V']) {
    if (!sku.endsWith(suffix)) continue;
    const master = masters.find(m => m.code === sku.slice(0, -suffix.length));
    if (master) return { master, suffix, valid: true };
  }
  return { master: null, suffix: '', valid: false };
}

export function pendingMasters(masters: { code: string; category: string }[], listings: { sku: string; firm_name: string }[], firm: string | null) {
  const listed = new Set(listings.filter(l => !firm || l.firm_name === firm).flatMap(l => {
    const match = resolveListingSku(l.sku, masters);
    return match.master ? [match.master.code] : [];
  }));
  return masters.filter(m => !listed.has(m.code));
}

/** Listing-table filter: status and SKU-mismatch combine instead of replacing each other. */
export function filterCatalogRows<T extends { sku: string; catalog_status?: string | null; catalog_id?: string | null; product_name?: string | null }>(
  rows: T[],
  opts: { status: string; mismatchOnly: boolean; query: string; masters: { code: string; category: string }[] | null },
): T[] {
  const s = opts.query.trim().toLowerCase();
  return rows.filter((r) => {
    if (opts.status !== "ALL" && opts.status !== "Pending" && r.catalog_status !== opts.status) return false;
    if (opts.mismatchOnly && !(opts.masters && !resolveListingSku(r.sku, opts.masters).valid)) return false;
    if (s && ![r.sku, r.catalog_id, r.product_name].some((v) => v?.toLowerCase().includes(s))) return false;
    return true;
  });
}

/** A variation row is still one listing; never collapse V or * rows. */
export const listingCount = (rows: { sku: string }[]) => rows.length;
const squash = (s: string) => s.replace(/\s+/g, ' ').trim();
function distance(a: string, b: string) {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]!; d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cur = d[j]!;
      d[j] = Math.min(d[j]! + 1, d[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
  }
  return d[b.length]!;
}
/** Plain-language reason why a seller SKU breaks the listing naming rules; null when valid. */
export function listingMismatchReason(sku: string, masters: { code: string; category: string }[]): string | null {
  if (resolveListingSku(sku, masters).valid) return null;
  const spaced = sku.match(/^(.*\S)\s+(V\*|\*|V)$/);
  if (spaced && resolveListingSku(spaced[1]! + spaced[2]!, masters).valid) return `Suffix "${spaced[2]}" se pehle space hai — "${spaced[1]}${spaced[2]}" likhein.`;
  if (sku !== sku.trim() || /\s{2,}/.test(sku)) {
    const fixed = squash(sku);
    if (resolveListingSku(fixed, masters).valid) return `Extra space hai — "${fixed}" likhein.`;
  }
  const lower = sku.toLowerCase();
  const caseHit = masters.find(m => lower === m.code.toLowerCase() || ['v*', '*', 'v'].some(x => lower === (m.code + x).toLowerCase()));
  if (caseHit) return `Capital/small letter alag hai — Master SKU "${caseHit.code}" hai.`;
  const base = squash(sku).replace(/\s*(V\*|\*|V)$/, '').replace(/\*/g, '').trim();
  const prefix = base.match(/^\([^)]+\)/)?.[0];
  let best: { code: string; d: number } | null = null;
  for (const m of masters) {
    if (prefix && !m.code.startsWith(prefix)) continue;
    const d = distance(base.toLowerCase(), m.code.toLowerCase());
    if (!best || d < best.d) best = { code: m.code, d };
  }
  if (best && best.d <= Math.max(2, Math.floor(best.code.length * 0.2))) return `Spelling alag hai — milta-julta Master SKU "${best.code}" hai.`;
  if (/\*/.test(sku.replace(/(V\*|\*)$/, ''))) return 'Star (*) sirf aakhir me lag sakta hai (*, V ya V*).';
  return 'Yeh Master SKU list me nahi hai — Master SKU banayein ya sahi SKU likhein.';
}
