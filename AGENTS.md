<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

## Architecture rules
- Ticket merges group references, not orders, preserving order attribution.
- Master edits use staff-RLS edit_master_sku RPC: atomic link/recipe rename plus old-code alias preserves historical attribution.
- Catalog naming resolution is separate from dispatch/settlement resolution: exact master first, then listing suffixes only; pending is derived, never stored.
- Return counts filter receipt dates independently of dispatch cohorts; inventory records dispatch debits and receipt credits separately to avoid date shifts.
- Suspicious tickets use a scoped kind on existing staff-RLS tickets; preserve general history. Referenced packaging materials cannot be deleted; loose recipes allow multiple sizes.
- Settlement SKU grouping resolves cosmetic whitespace/case differences against existing masters and staff mappings via the pure SKU resolver; suffixes/sizes are never auto-merged, and categories come from the resolved master.
- Packaging keeps rates separate from manual Master-SKU recipes with staff-RLS browser writes; loose bags derive unit cost from KG price/pieces and bubble rolls derive cut-area cost from roll price/width/length, retaining legacy unit rates; costs never enter sales/finance totals.
- Store distinct PDF tracking labels separately before order-number deduplication; Dashboard duplicate groups use platform, dispatch date and order number with distinct AWBs, without altering existing dispatch counts or staff decisions.
- Meesho catalog uses pure stock/mapping validation and browser writes governed by existing staff RLS; imports omit absent fields and group matching column sets to preserve internal manual values and statuses.
- Finance expenses use authenticated staff server functions with RLS; date/firm/category-scoped paginated reads feed one shared filtered dataset for entries, summaries and exports, with pure validation and integer-paise aggregation to keep reports consistent.
- Dispatch reports derive dates solely from Drive folder provenance in the pure dispatch-report module; company reports preserve firm/GSTIN/platform boundaries, while master packing groups by exact SKU after applying staff-made sku_mappings (raw → Master SKU, category from master_skus) and retains account-aware distinct order identities to avoid cross-account undercounting.
- Dispatch date filters require a valid folder date; undated historical orders are preserved but excluded from dated summaries, SKU exports and folder counts, which all use the same filtered rows — prevents daily totals from including unassigned dispatches.
- PDF reading and risk scoring are pure modules (src/lib/parser.ts, src/lib/risk.ts); all DB writes happen in src/lib/pipeline.server.ts — keeps engines testable.
- Order ingestion runs only from Drive (or explicit manual uploads); Gmail connector is retained solely for report email delivery, never inbox reads — prevents accidental reintroduction of Gmail syncing.
- Drive sync is manual only (buttons); scheduled syncs were removed by user request, the /api/public/hooks/drive-sync route stays cron-authenticated and guarded by a job_locks lease.
- Risk output is advisory only (GREEN/YELLOW/RED); humans record decisions on orders — never auto-declare fraud.
- Google Drive is read only under the configured root folder via the builder connector; shared pure firm recognition uses seller GSTIN before PDF/file text, and provenance revision/path changes re-read processed PDFs; existing orders refresh only from same/newer folder dates without duplicating rows or increasing repeat counts on replay — keeps dispatch provenance current without regressing historical imports.
- Order exclusions (cancellations/non-serviceable/out-of-stock) live in public.order_exclusions with restored_at for undo; reporting filters out active exclusions before all summaries so packing numbers stay accurate — never delete the order row.
- Parcel returns live separately in public.order_returns with one active return per order and restored_at undo; database triggers serialize return/exclusion transitions, and shared active-state filtering removes both from reporting, dashboard and Orders without deleting original orders.
- Return actions use authenticated staff server functions and a shared paginated return query; recorded staff email is a server-authenticated snapshot so reviewer lists do not depend on profile visibility.
- Text PDFs with no recognised layout (e.g. Amazon) fall back to AI reading; Meesho and Flipkart use deterministic parsers — avoids credit use on known layouts.
- Flipkart catalog sync uses official Seller API (client-credentials token, listings search + details) only from authenticated server functions; app credentials are service-role-only columns and catalog rows upsert on account+listing ID only after a fully successful fetch — prevents secret leaks and partial overwrites.
- Dashboard and sidebar counts use the pure IST-day helpers in src/lib/dashboard-stats.ts and the same active cancel/return filtering as reports — keeps dashboard numbers consistent with reports.
- Marketplace settlements: payment Excel files under Drive "PAYMENTS DATA" are parsed by the pure src/lib/settlements.ts into per-line signed amounts (an "other" remainder keeps components equal to net settlement); staff server functions replace a file's lines on re-sync by drive_file_id + modifiedTime — keeps totals reconcilable and re-syncs idempotent.
- Support tickets are standalone manual rows in public.support_tickets (staff RLS, browser writes), not columns on orders — tickets can be logged for any order ID, even ones not in label PDFs or outside the dashboard date filter.
- Inventory links allow several stock items per Master SKU (PK sku+item_id); each linked item debits/credits independently.
- Inventory stock is computed, not stored: manual stock-in/damage/adjust entries minus dispatched Master-SKU usage (via sku_mappings + per-pack links) from each item's tracking date; cancelled/resellable-return orders don't consume, damaged returns do, and a resellable return recorded on/after tracking start restocks even when the original order predates tracking — keeps stock consistent with dispatch/return records without double bookkeeping.
