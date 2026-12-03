# src/lib rules
- Listing content lives in public.sku_listings (staff RLS, browser writes), shown only in the per-SKU Listing Kit; size, weight and price derive from packaging/pricing via pure src/lib/listing-kit.ts — keeps main tables short and one source per value.
- Monthly order CSVs import through a staff server function into orders via pipeline.server.ts, writing the order date as a dated Drive-style drive_path — reports keep one dispatch-date rule; existing order numbers are never overwritten.
- Printing label reuses the 'kg' pricing mode (pack price ÷ pieces) and is added once per order by packagingCost, never from recipes.
