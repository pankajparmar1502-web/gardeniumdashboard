# Meesho Catalog — Categories and Status Summary

## Conflict to confirm
The file asks for the old stock rules (31 = Out of Stock, 0 = Permanent Pause). You removed those in your last change. The plan keeps the current rules: 0 = Out of Stock, 51 = Blocked, other = Active, missing = Review Required. Permanent Pause stays removed, so it has no counter.

## What you will see
- Counters at the top: Total Catalogs, Active, Blocked, Out of Stock, Review Required, plus **Mixed**.
- Counting is by unique Catalog ID inside the selected seller account. If every SKU in a catalog has the same status, the catalog counts under that status. If the statuses differ, it counts as Mixed. SKUs with no Catalog ID are counted one by one.
- Category tabs: All, Seeds (S), Plants (P), Chemicals (C), Tools (T), Media (M), Uncategorized. These work together with the seller account dropdown and the counters follow both.
- The Edit dialog gets a Category choice. A category you pick there is saved and kept on future imports.
- The table columns stay as they are. Search, import, prices and stock rules don't change.

## Technical details
- Migration: add `category text null` and `is_manual_category boolean not null default false` to `meesho_catalog_items`. Nothing is deleted or rewritten.
- Category is worked out from the SKU prefix when the page shows it. It is saved only when changed by hand, so imports never touch it.
- `src/lib/meesho-import.ts`: add `detectCategory(sku)` and `catalogSummary(rows)`, and accept category in `validateManual`.
- `src/routes/_authenticated/meesho-catalog.tsx`: add the counters, category tabs and the category field in Edit.
- `src/test/meesho-import.test.ts`: tests for prefixes (case, leading spaces, unknown) and catalog counting (shared ID, mixed status, separate accounts).
