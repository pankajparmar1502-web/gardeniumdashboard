# src/lib rules
- Listing content lives in public.sku_listings (staff RLS, browser writes), shown only in the per-SKU Listing Kit; size, weight and price derive from packaging/pricing via pure src/lib/listing-kit.ts — keeps main tables short and one source per value.
- Monthly marketplace order files (Meesho CSV, Flipkart Orders sheet read as CSV text) are parsed by pure src/lib/order-csv.ts and imported by one staff server function through pipeline.server.ts, writing the dispatch date as a dated Drive-style drive_path — reports keep one dispatch-date rule; existing order numbers are never overwritten.
- Returned rows in those files insert order_returns only when the order has no active return or exclusion; a row without a return date carries the RETURN_DATE_PENDING remark, which recordReturns replaces with the real receipt date — re-imports stay idempotent and no schema flag is needed.
- SKU tables order rows through pure src/lib/sku-sort.ts with the shared SkuSortButtons — one orders/value sort behaviour everywhere.
- Printing label reuses the 'kg' pricing mode (pack price ÷ pieces) and is added once per order by packagingCost, never from recipes.

- Monthly cancelled file rows retain order details with no dated dispatch provenance and insert active order_exclusions only if no active return/exclusion exists — preserves cancellation history without dispatch/stock consumption or duplicate replay.
