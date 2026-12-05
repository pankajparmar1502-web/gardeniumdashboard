import { z } from 'zod';
import { skuIdentity } from './sku-resolution';
import { packagingCost, type Material, type RecipeItem } from './packaging';
import { listedSellingPrice, skuTax, type PricingInput, type PricingSources } from './sku-pricing';
import { skuSources, type ImageFolderIndex } from './listing-images';

const size = z.number().finite().positive().max(100000).nullable();
export const listingSchema = z.object({
  sku: z.string().trim().min(1).max(300),
  product_title: z.string().trim().max(1000),
  description: z.string().trim().max(10000),
  keywords: z.string().trim().max(3000),
  listing_category: z.string().trim().max(200),
  length_cm: size, width_cm: size, height_cm: size, weight_g: size,
});
export type Listing = z.infer<typeof listingSchema>;
export const emptyListing = (sku: string): Listing => ({ sku, product_title: '', description: '', keywords: '', listing_category: '', length_cm: null, width_cm: null, height_cm: null, weight_g: null });

const INCH_CM = 2.54;
// User rule: a bag-only parcel is 5–8 cm high; 5 cm is the starting value, editable per SKU.
export const BAG_PARCEL_HEIGHT_CM = 5;
const round1 = (v: number) => Math.round((v + Number.EPSILON) * 10) / 10;
/** "5*3*3", "6.5 × 8" → numbers; anything unreadable gives none rather than a guess. */
export function parseSize(text: string | null | undefined): number[] {
  const parts = (text ?? '').replace(/cm|inch(es)?|in\b|"/gi, '').split(/[*×xX]/).map(p => p.trim());
  const nums = parts.map(Number);
  return parts.every(p => p !== '') && nums.every(n => Number.isFinite(n) && n > 0) ? nums : [];
}
export type PackageSize = { length_cm: number | null; width_cm: number | null; height_cm: number | null; source: string | null };
/**
 * Parcel size from the SKU's packaging: the box when one is used, otherwise the
 * marketplace bag with the default bag-parcel height. Supplied sizes are inches unless they say cm.
 */
export function packagingSize(items: RecipeItem[], materials: Material[], platform: 'meesho' | 'flipkart'): PackageSize {
  const used = items.flatMap(i => { const m = materials.find(x => x.id === i.material_id); return m ? [m] : []; });
  const toCm = (n: number, text: string | null | undefined) => round1(/cm/i.test(text ?? '') ? n : n * INCH_CM);
  const boxes = used.filter(m => m.kind === 'box').map(m => ({ m, d: parseSize(m.size) })).filter(b => b.d.length === 3)
    .sort((a, b) => b.d.reduce((x, y) => x * y, 1) - a.d.reduce((x, y) => x * y, 1));
  const box = boxes[0];
  if (box) {
    const [l, w, h] = box.d.map(n => toCm(n, box.m.size));
    return { length_cm: l ?? null, width_cm: w ?? null, height_cm: h ?? null, source: `Box ${box.m.size.replaceAll('*', ' × ')}` };
  }
  const bag = used.find(m => m.kind === platform);
  const d = parseSize(bag?.bag_size);
  if (bag && d.length === 2) {
    const [a, b] = d.map(n => toCm(n, bag.bag_size)).sort((x, y) => y - x);
    return { length_cm: a ?? null, width_cm: b ?? null, height_cm: BAG_PARCEL_HEIGHT_CM, source: `Bag ${bag.size}` };
  }
  return { length_cm: null, width_cm: null, height_cm: null, source: null };
}

/** Media SKUs carry their weight in the name: up to 20 means KG, above means grams; "EACH" combos add up. */
export function skuNameWeightGrams(code: string, category: string): number | null {
  if (category.trim().toLowerCase() !== 'media') return null;
  const body = code.replace(/^\s*\([^)]*\)/, '');
  const nums = body.match(/\d+(?:\.\d+)?/g);
  const n = Number(nums?.[nums.length - 1]);
  if (!Number.isFinite(n) || n <= 0) return null;
  const packs = /\bEACH\b/i.test(body) ? body.split('+').length : 1;
  return Math.round((n <= 20 ? n * 1000 : n) * packs);
}
/** Courier rule: L × W × H (cm) ÷ 5000 = KG. */
export function volumetricWeightGrams(l: number | null, w: number | null, h: number | null): number | null {
  return l && w && h ? Math.round(l * w * h / 5000 * 1000) : null;
}

export function listingPackage(master: { code: string; category: string }, listing: Listing | null, items: RecipeItem[] | null, materials: Material[], platform: 'meesho' | 'flipkart') {
  const auto = items ? packagingSize(items, materials, platform) : { length_cm: null, width_cm: null, height_cm: null, source: null };
  const length_cm = listing?.length_cm ?? auto.length_cm, width_cm = listing?.width_cm ?? auto.width_cm, height_cm = listing?.height_cm ?? auto.height_cm;
  const volumetric_g = volumetricWeightGrams(length_cm, width_cm, height_cm);
  const actual_g = listing?.weight_g ?? skuNameWeightGrams(master.code, master.category);
  // Marketplaces charge on the higher of actual and volumetric weight.
  const listing_g = actual_g === null ? volumetric_g : volumetric_g === null ? actual_g : Math.max(actual_g, volumetric_g);
  return { length_cm, width_cm, height_cm, source: auto.source, volumetric_g, actual_g, listing_g };
}
export const formatSize = (p: { length_cm: number | null; width_cm: number | null; height_cm: number | null }) => [p.length_cm, p.width_cm, p.height_cm].map(v => v ?? '?').join(' × ') + ' cm';
export const formatWeight = (g: number | null) => g === null ? 'Not available' : g >= 1000 ? `${g} g (${Math.round(g / 10) / 100} kg)` : `${g} g`;

/** Reads the user's listing sheet; rows match Master SKUs ignoring only case and spacing. */
export function matchListingRows(rows: Record<string, unknown>[], masters: { code: string }[]) {
  const byIdentity = new Map(masters.map(m => [skuIdentity(m.code), m.code]));
  const headers = Object.keys(rows[0] ?? {});
  const find = (re: RegExp) => headers.find(h => re.test(h));
  const cols = { sku: find(/sku/i), title: find(/title|product name/i), description: find(/description/i), keywords: find(/keyword/i), category: find(/category/i) };
  const missing = (['sku', 'title', 'description', 'keywords'] as const).filter(k => !cols[k]);
  const matched = new Map<string, Pick<Listing, 'sku' | 'product_title' | 'description' | 'keywords' | 'listing_category'>>();
  const unmatched: string[] = []; const invalid: string[] = [];
  if (missing.length) return { missing, matched: [], unmatched, invalid };
  const text = (row: Record<string, unknown>, col: string | undefined) => col ? String(row[col] ?? '').trim() : '';
  for (const row of rows) {
    const raw = text(row, cols.sku);
    if (!raw) continue;
    const code = byIdentity.get(skuIdentity(raw));
    if (!code) { unmatched.push(raw); continue; }
    const parsed = listingSchema.pick({ sku: true, product_title: true, description: true, keywords: true, listing_category: true }).safeParse({ sku: code, product_title: text(row, cols.title), description: text(row, cols.description), keywords: text(row, cols.keywords), listing_category: text(row, cols.category) });
    if (!parsed.success) { invalid.push(raw); continue; }
    matched.set(code, parsed.data);
  }
  return { missing, matched: [...matched.values()], unmatched, invalid };
}

export type KitCard = 'content' | 'tax' | 'meesho' | 'flipkart' | 'photos';
export type KitGapInput = {
  shopOnly?: boolean;
  listing: Pick<Listing, 'product_title' | 'description' | 'keywords'> | null;
  /** Left out while Finance pricing is still loading, so nothing is flagged early. */
  tax?: { hsn: string | null; gst: number | null };
  platforms?: { card: 'meesho' | 'flipkart'; price: number | null; sizeComplete: boolean; weight_g: number | null }[];
  /** Whether Drive has a photo folder for this SKU; left out while Drive is still being read. */
  hasPhotos?: boolean;
};
/**
 * What is still to be filled in a SKU's Listing Kit, per card. An empty list means the card is
 * complete and shows normally. Shop/B2B Only SKUs are never listed online, so nothing is pending for them.
 */
export function listingGaps(input: KitGapInput): Record<KitCard, string[]> {
  const gaps: Record<KitCard, string[]> = { content: [], tax: [], meesho: [], flipkart: [], photos: [] };
  if (input.shopOnly) return gaps;
  const text = input.listing;
  if (!text?.product_title.trim()) gaps.content.push('Product title');
  if (!text?.description.trim()) gaps.content.push('Description');
  if (!text?.keywords.trim()) gaps.content.push('Keywords');
  if (input.tax) {
    if (!input.tax.hsn) gaps.tax.push('HSN code');
    if (input.tax.gst === null) gaps.tax.push('GST %');
  }
  for (const p of input.platforms ?? []) {
    if (p.price === null) gaps[p.card].push('Selling price');
    if (!p.sizeComplete) gaps[p.card].push('Parcel size');
    if (p.weight_g === null) gaps[p.card].push('Weight');
  }
  if (input.hasPhotos === false) gaps.photos.push('Product photos');
  return gaps;
}

export type KitPricing = { inputs: Map<string, PricingInput>; recipes: Map<string, { items: RecipeItem[] }>; materials: Material[]; sources: Map<string, PricingSources> };
const KIT_PLATFORMS = [['Meesho', 'meesho'], ['Flipkart', 'flipkart']] as const;
/**
 * The pending list of one Master SKU, from the values the Listing Kit shows. The popup and the SKU's
 * table both call this, so they can never disagree. A source passed as undefined is still loading
 * and flags nothing.
 */
export function masterListingGaps(master: { code: string; category: string; shop_only?: boolean | null }, listing: Listing | null | undefined, pricing: KitPricing | undefined, folders: ImageFolderIndex | undefined) {
  const input = pricing?.inputs.get(master.code);
  const recipe = pricing?.recipes.get(master.code) ?? null;
  const photos = folders ? skuSources(folders, master.code) : null;
  return listingGaps({
    shopOnly: master.shop_only === true,
    listing: listing === undefined ? { product_title: '-', description: '-', keywords: '-' } : listing,
    ...(pricing ? {
      tax: skuTax(input, master.category),
      platforms: KIT_PLATFORMS.map(([name, card]) => {
        const pack = listingPackage(master, listing ?? null, recipe?.items ?? null, pricing.materials, card);
        const price = listedSellingPrice(input, master.category, recipe ? packagingCost(recipe.items, pricing.materials, card) : null, pricing.sources, name);
        return { card, price, sizeComplete: pack.length_cm !== null && pack.width_cm !== null && pack.height_cm !== null, weight_g: pack.listing_g };
      }),
    } : {}),
    ...(photos ? { hasPhotos: photos.firms.length > 0 || Boolean(photos.commonSkuFolderId) } : {}),
  });
}
/** Short lines for a table cell: marketplace values carry the marketplace name, the rest name themselves. */
export function gapLines(gaps: Record<KitCard, string[]>): string[] {
  return [
    ...(gaps.content.length ? [gaps.content.join(', ')] : []),
    ...(gaps.tax.length ? [gaps.tax.join(', ')] : []),
    ...(gaps.meesho.length ? [`Meesho: ${gaps.meesho.join(', ')}`] : []),
    ...(gaps.flipkart.length ? [`Flipkart: ${gaps.flipkart.join(', ')}`] : []),
    ...gaps.photos,
  ];
}
export const gapCount = (gaps: Record<KitCard, string[]>) => Object.values(gaps).reduce((n, items) => n + items.length, 0);
