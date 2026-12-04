# src/lib rules
- Phase 1 dispatch scope is a broad read prefilter only; dispatchDate and existing parcel/risk/receipt reducers remain authoritative — preserves historical counts and cross-date AWBs.
- Phase 1 one-minute caching retains broad post-save invalidation and active refetch; narrow dependencies require separate Phase 2 approval — prevents saved changes leaving other screens stale.
- Listing content lives in public.sku_listings (staff RLS, browser writes), shown only in the per-SKU Listing Kit; size, weight and price derive from packaging/pricing via pure src/lib/listing-kit.ts — keeps main tables short and one source per value.
- Monthly marketplace order files (Meesho CSV, Flipkart Orders sheet read as CSV text) are parsed by pure src/lib/order-csv.ts and imported by one staff server function through pipeline.server.ts, writing the dispatch date as a dated Drive-style drive_path — reports keep one dispatch-date rule; existing order numbers are never overwritten.
- Returned rows in those files insert order_returns only when the order has no active return or exclusion; a row without a return date carries the RETURN_DATE_PENDING remark, which recordReturns replaces with the real receipt date — re-imports stay idempotent and no schema flag is needed.
- SKU tables order rows through pure src/lib/sku-sort.ts with the shared SkuSortButtons — one orders/value sort behaviour everywhere.
- Printing label reuses the 'kg' pricing mode (pack price ÷ pieces) and is added once per order by packagingCost, never from recipes.

- Monthly cancelled file rows retain order details with no dated dispatch provenance and insert active order_exclusions only if no active return/exclusion exists — preserves cancellation history without dispatch/stock consumption or duplicate replay.
- Duplicate orders (several AWBs) become RED through pure duplicateRiskResolver, applied before ticketRiskResolver on the dashboard — a raised ticket returns them to Normal like any other flagged order; stored risk is never rewritten.
- Seeds packet grams derive from sku_pricing.purchase_rate_per_kg via pure seedPacketGrams (packet cost ÷ rate × 1000); Listing Kit and Inventory only read it — one source for the weight.
- Return edits go through the staff updateReturn server function and pure returnEditFields; the receipt time changes only when a new date is chosen — receipt-date reports stay stable.
- Closed seller accounts are filtered by isRetiredSeller before any order or parcel label is written — deleted data cannot return on a re-sync.
- Shop/B2B Only is master_skus.shop_only (staff RLS browser write); pure ecomMasters / pricingPending(shopOnly) only hide pending work — SKU resolution, Shop Sales, Inventory and reports still read every Master SKU, and every ["master_skus"] query selects shop_only so the shared cache stays consistent.
- Screen exports go through the shared ExportButtons (src/components/export-buttons.tsx) with a builder returning the currently filtered rows — one Excel/PDF behaviour everywhere.
- Plants transport is only a starting value (defaultTransportCost), unlike the fixed Seeds transport in effectiveInput — saved plant pricing stays editable.
- Product-image trials use explicit firm/SKU folder IDs, staff-authenticated server functions and rechecked folder/file membership; thumbnails load only inside Listing Kit, originals only on download — isolates Drive image access from order syncing and dashboard reads.
