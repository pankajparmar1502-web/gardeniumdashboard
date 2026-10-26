// Official Flipkart Seller API (https://seller.flipkart.com/api-docs/). Never log tokens or secrets.
const BASE = "https://api.flipkart.net";

export class FlipkartError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

export type FlipkartListing = {
  listing_id: string; sku: string; fsn: string | null; product_name: string | null;
  selling_price: number | null; mrp: number | null; listing_status: string | null;
};

async function call(url: string, init: RequestInit, step: string) {
  const res = await fetch(url, init);
  if (!res.ok) {
    let detail = "";
    try { const j = await res.json() as { errors?: { description?: string }[]; error_description?: string };
      detail = j.error_description ?? j.errors?.map((e) => e.description).filter(Boolean).join("; ") ?? ""; } catch { /* non-JSON */ }
    throw new FlipkartError(`${step} failed (HTTP ${res.status})${detail ? `: ${detail.slice(0, 200)}` : ""}`, res.status);
  }
  return res.json();
}

export async function getToken(appId: string, appSecret: string): Promise<string> {
  const basic = btoa(`${appId}:${appSecret}`);
  const j = await call(`${BASE}/oauth-service/oauth/token?grant_type=client_credentials&scope=Seller_Api`,
    { headers: { Authorization: `Basic ${basic}` } }, "Flipkart sign-in") as { access_token?: string };
  if (!j.access_token) throw new FlipkartError("Flipkart sign-in returned no access token", 502);
  return j.access_token;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Lists every listing (500/page via search), then reads details in batches of 10. Throws on any failure. */
export async function fetchAllListings(token: string): Promise<FlipkartListing[]> {
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=utf-8" };
  const ids: { listing_id: string; product_id: string; sku_id: string }[] = [];
  let page: string | null = null;
  for (let i = 0; i < 200; i++) {
    const j = await call(`${BASE}/sellers/listings/v3/search`, { method: "POST", headers, body: JSON.stringify({ page_id: page }) }, "Listing search") as
      { listings?: { listing_id: string; product_id: string; sku_id: string }[]; has_more?: boolean; next_page_id?: string };
    ids.push(...(j.listings ?? []));
    if (!j.has_more || !j.next_page_id) break;
    page = j.next_page_id;
  }
  const out: FlipkartListing[] = [];
  for (let i = 0; i < ids.length; i += 10) {
    const batch = ids.slice(i, i + 10);
    const j = await call(`${BASE}/sellers/listings/v3/details`, { method: "POST", headers, body: JSON.stringify({ sku_ids: batch.map((b) => b.sku_id) }) }, "Listing details") as
      { available?: Record<string, { listing_id?: string; product_id?: string; product_title?: string; listing_status?: string; price?: { mrp?: number; flipkart_selling_price?: number; selling_price?: number } }> };
    for (const b of batch) {
      const d = j.available?.[b.sku_id];
      out.push({
        listing_id: d?.listing_id ?? b.listing_id, sku: b.sku_id, fsn: d?.product_id ?? b.product_id ?? null,
        product_name: d?.product_title ?? null, listing_status: d?.listing_status ?? null,
        selling_price: num(d?.price?.flipkart_selling_price) ?? num(d?.price?.selling_price), mrp: num(d?.price?.mrp),
      });
    }
  }
  return out;
}
