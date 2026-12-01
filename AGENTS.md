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
- SKU case and cosmetic spacing are ignored everywhere; catalog exact/suffix matching derives Pending, separate from dispatch/settlement resolution.
- Return counts filter receipt dates independently of dispatch cohorts; inventory records dispatch debits and receipt credits separately to avoid date shifts.
- Suspicious tickets use a scoped kind on existing staff-RLS tickets; preserve general history. Referenced packaging materials cannot be deleted; loose recipes allow multiple sizes.
- Settlement grouping uses the pure resolver for cosmetic whitespace/case and staff mappings; suffixes/sizes never auto-merge, categories come from masters.
- Packaging keeps rates separate from manual Master-SKU recipes with staff-RLS browser writes; loose bags derive unit cost from KG price/pieces and bubble rolls derive cut-area cost from roll price/width/length, retaining legacy unit rates; costs never enter sales/finance totals.
- Duplicate orders (same order number, distinct AWBs on parcel labels) count one dispatched order per AWB via pure src/lib/parcels.ts; returns are unique per order+AWB and remove only their parcel (user rule).
- Meesho imports full-sync: error-free import + confirm removes account SKUs absent from file (staleCatalogIds) so renamed SKUs don't linger.
- Meesho catalog uses pure stock/mapping validation and browser writes governed by existing staff RLS; imports omit absent fields and group matching column sets to preserve internal manual values and statuses.
- Finance expenses use authenticated staff server functions with RLS; date/firm/category-scoped paginated reads feed one shared filtered dataset for entries, summaries and exports, with pure validation and integer-paise aggregation to keep reports consistent.
- Dispatch dates come only from Drive provenance; company reports preserve firm/GSTIN/platform, master packing uses canonical normalized SKUs after staff mappings, and account-aware order identities prevent undercounting.
- Dispatch date filters require a valid folder date; undated historical orders are preserved but excluded from dated summaries, SKU exports and folder counts, which all use the same filtered rows — prevents daily totals from including unassigned dispatches.
- PDF reading and risk scoring are pure modules (src/lib/parser.ts, src/lib/risk.ts); all DB writes happen in src/lib/pipeline.server.ts — keeps engines testable.
- Order ingestion runs only from Drive (or explicit manual uploads); Gmail connector is retained solely for report email delivery, never inbox reads — prevents accidental reintroduction of Gmail syncing.
- Drive sync is manual-only (user request); /api/public/hooks/drive-sync stays cron-authenticated with a job_locks lease.
- Risk output is advisory (GREEN/YELLOW/RED); humans decide — never auto-declare fraud.
- Google Drive is read only under the configured root folder via the builder connector; shared pure firm recognition uses seller GSTIN before PDF/file text, and provenance revision/path changes re-read processed PDFs; existing orders refresh only from same/newer folder dates without duplicating rows or increasing repeat counts on replay — keeps dispatch provenance current without regressing historical imports.
- Order exclusions (cancellations/non-serviceable/out-of-stock) live in public.order_exclusions with restored_at for undo; reporting filters out active exclusions before all summaries so packing numbers stay accurate — never delete the order row.
- Parcel returns live separately in public.order_returns with one active return per order and restored_at undo; database triggers serialize return/exclusion transitions, and shared active-state filtering removes both from reporting, dashboard and Orders without deleting original orders.
- Return actions use authenticated staff server functions and a shared paginated return query; recorded staff email is a server-authenticated snapshot so reviewer lists do not depend on profile visibility.
- Unknown text-PDF layouts fall back to AI; Meesho/Flipkart parse deterministically — saves credits.
- Flipkart catalog sync uses official Seller API (client-credentials token, listings search + details) only from authenticated server functions; app credentials are service-role-only columns and catalog rows upsert on account+listing ID only after a fully successful fetch — prevents secret leaks and partial overwrites.
- Dashboard and sidebar counts use the pure IST-day helpers in src/lib/dashboard-stats.ts and the same active cancel/return filtering as reports — keeps dashboard numbers consistent with reports.
- Marketplace settlements: payment Excel files under Drive "PAYMENTS DATA" are parsed by the pure src/lib/settlements.ts into per-line signed amounts (an "other" remainder keeps components equal to net settlement); staff server functions replace a file's lines on re-sync by drive_file_id + modifiedTime — keeps totals reconcilable and re-syncs idempotent.
- Support tickets are standalone manual rows in public.support_tickets (staff RLS, browser writes), not columns on orders — tickets can be logged for any order ID, even ones not in label PDFs or outside the dashboard date filter.
- Inventory stock is computed, not stored: manual stock-in/damage/adjust entries minus dispatched Master-SKU usage (via sku_mappings + per-pack links) from each item's tracking date (a Master SKU may link several items); cancelled/resellable-return orders don't consume, damaged returns do, and a resellable return recorded on/after tracking start restocks even when the original order predates tracking — keeps stock consistent with dispatch/return records without double bookkeeping.
- Shop sales belong to Evergreen Agro And Gardening Mall (platform "Shop") and merge into its report totals and inventory usage; Porter trips add amount but no units/stock (user rule).
- Rule-defined SKU pricing (defaultPricingInput) auto-inserts, ignore-duplicates — keeps staff pricing.
