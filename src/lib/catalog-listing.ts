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

/** A variation row is still one listing; never collapse V or * rows. */
export const listingCount = (rows: { sku: string }[]) => rows.length;