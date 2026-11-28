import { resolveListingSku } from "./catalog-listing";
import { createCaseSkuResolver } from "./sku-resolution";
import { CATEGORIES, categoryOf, type Category } from "./meesho-import";

type CatalogRow = { id: string; sku: string; category?: string | null; is_manual_category?: boolean };
type Master = { code: string; category: string };
type Mapping = { raw_sku: string; master_code: string };
export type CategoryChange = { id: string; sku: string; category: Category };

export function categoryPatch(category: string) {
  if (!(CATEGORIES as readonly string[]).includes(category)) throw new Error("Choose a valid category.");
  return { category: category as Category, is_manual_category: true };
}

/** Category enrichment never changes seller SKU validity or Pending matching. */
export function autoCategoryChanges(rows: CatalogRow[], masters: Master[], mappings: Mapping[]): CategoryChange[] {
  const resolve = createCaseSkuResolver(masters, mappings);
  return rows.flatMap(row => {
    if (row.is_manual_category || categoryOf(row) !== "Uncategorized") return [];
    const listingMaster = resolveListingSku(row.sku, masters).master;
    const master = listingMaster ?? masters.find(m => m.code === resolve(row.sku).code);
    if (!master || master.category === "Uncategorized" || !(CATEGORIES as readonly string[]).includes(master.category)) return [];
    return [{ id: row.id, sku: row.sku, category: master.category as Category }];
  });
}

export function selectedCategoryChanges(rows: CatalogRow[], selected: ReadonlySet<string>, category: string): CategoryChange[] {
  const patch = categoryPatch(category);
  return rows.filter(row => selected.has(row.id)).map(row => ({ id: row.id, sku: row.sku, category: patch.category }));
}