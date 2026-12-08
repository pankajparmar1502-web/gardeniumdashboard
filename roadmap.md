# Roadmap — Order Risk Detection Dashboard

## Bubble rolls and multiple printing materials (8 Dec)
- [x] Editable bubble variants, roll-only rate form, editable defaults 100 cm × 100 m; legacy per-unit cut rates remain editable without conversion.
- [x] SKU cut width × cut length × cuts/layers uses correct 1,000,000 cm² default roll area; ₹450 roll and 30×40 cm ×2 = ₹1.08 verified in popup, no real recipe overwritten.
- [x] Multiple printing materials allowed; REVIEW CARD ₹0.30 saved and read back beside Printing Label ₹0.33; per-order total ₹0.63.
- [x] 340 tests pass; signed-in bubble save/edit/readback, variant rename, default size and roll-only option checked; temporary test roll removed. Desktop and 816×674 dialog checked. Not published.

## Finance cards and Packaging options (7 Dec)
- [x] Top Plus / Top Minus: existing filtered merged-SKU/platform price gaps ranked by total rupees; card click applies the existing Plus / Minus filter.
- [x] Printing Label: Material heading and input label/placeholder instead of Size.
- [x] Tape material type, editable named rates and normal recipe selection; no invented prices, Review Card or SKU deletion changes.
- [x] 337 tests passed; signed-in desktop/mobile cards and filters checked, card totals match expanded rows (LEKA +₹45,032.54; 6 inch 10 −₹63,556.50), empty search checked. Printing Label table/dialog and Tape rate/recipe options checked without saving invented rates. Not published.

## Category wise margin table in SKU Pricing Breakdown (6 Dec)
- [x] Table on top: per category business margin % and Flipkart mapping margin %, each with minus / plus, and Apply; Apply puts the margin on every priced SKU of the category (also the ones set separately, user's choice).
- [x] Mapping price and the SKU Wise Settlement plus / minus use the category's mapping margin; new SKUs start with their category's margin.
- [x] Signed-in check: six categories show 30 / 10; Chemicals mapping margin 10 → 12 → 10 moved the first SKU's mapping price ₹50.22 → ₹51.51 → ₹50.22.
- [ ] Changing a business margin for a whole category was not tried on the real data (it would change the user's prices).

## Pending Listing Kit data shown outside, on the SKU's list (5 Dec, night)
- [x] SKU's → Master SKUs: highlighted "Listing data baki" column naming what is pending per SKU, filter All / Data baki / Data complete, and the column in Excel/PDF.
- [x] Signed-in check: (I) BTRFLY SPRNK 10 shows the same 8 items outside and inside the Listing Kit; (S) TRBCH shows complete; 244 of 267 SKUs have something pending.
- [ ] The list shows in about 3 s, text and photo items soon after, but price, size and tax items took 54 s on the first open in the preview (they need the same full read Finance pricing uses).

## Reports speed-up: Order Details reads only the chosen dates (5 Dec, approved task 1 only)
- [x] Reports reads only the orders of the chosen dates (both date modes); Till date and ranges over 62 days still read the complete history, four pages at a time.
- [x] Before/after on the preview, one run each: Today 38.4 s → 6.0 s, Yesterday 39.9 → 6.5, Last 7 days 59.8 → 8.5, This month 39.9 → 8.2, Till date 40.5 → 20.6 (same 28.5 MB).
- [x] Totals, folder counts per firm, Returns / Exceptions / Date-wise / Master SKU tabs and CSV, Excel, PDF files identical before and after for all five filters (0 differences).
- [ ] Not published. Other audit items (Orders, SKU's, Inventory, Listing Kit, parcel labels) not started: each needs its own approval.

## Flipkart Mapping per merged SKU, 10% margin price, plus/minus per merged SKU (5 Dec)
- [x] Mapping is marked on each merged SKU (SKU's → Merged SKUs: switch, filter All / Own Listings / Flipkart Mapping, column in Excel/PDF); the Master-SKU-level switch added first was removed on the user's correction.
- [x] SKU Pricing Breakdown: Flipkart Mapping Price (same costs and advertisement, 10% margin) in the table, the Flipkart breakdown and the export.
- [x] SKU Wise Settlement: each Master SKU opens to its merged SKUs, each with its own green plus / red minus per unit and in total against the SKU Pricing price (mapping price for Mapping merged SKUs on Flipkart); filters Listing (All / Own / Mapping) and Price se (Plus / Minus).
- [x] Signed-in check on (I) LATERAL 50 with "BB_LINE Pipe 50 Meter" switched to Mapping, then back off: BB_LINE +₹38.29/unit, total +₹2,833.30 vs ₹429.31 mapping (off: −₹104.81 vs ₹572.41); own (I) LATERAL 50 −₹295.53/unit on Flipkart.
- [ ] No merged SKU is marked as Mapping yet: the user has to switch them on in SKU's → Merged SKUs.
- [ ] Master SKUs without saved pricing (e.g. (T) 8"-6 QT, (M) VRMI 4.5) show "Price set nahi" until pricing is saved.

## Photo sync for every SKU: "Sync all" and per-SKU sync (4 Dec, late night)
- [x] SKU's page: "Sync all photos from Drive" reads every firm folder and COMMON, registers every SKU folder's photos, lists folders whose name is not a Master SKU; cancel, one run at a time, nothing deleted.
- [x] Listing Kit photos and "Sync from Google Drive" now work for every Master SKU; a SKU with only common photos shows them.
- [x] Real signed-in run: all-SKU sync read 9 SKU folders, 12 new + 6 already registered (17 Drive requests, 23.7 s); repeat 0 new / 18 skipped (16.2 s); (S) TRBCH gallery, own sync (0 new / 6 skipped) and ZIP unchanged; (S) DDHI shows its 3 common photos.
- [ ] Not tried on real Drive files: renamed, moved or deleted photo, a removed SKU folder, cancel half way, and more than 100 SKU folders in one firm (automated tests only).
- [ ] VANYORA "2 ND CATELOG" and BAGHBAN/VANYORA loose photos sit directly in the firm folder: the user has to move them into a folder named after the SKU.

## Seed 1 kg rates and Listing Kit "Sync from Google Drive" trial (4 Dec, night)
- [x] 1 kg purchase rate saved for 32 seed SKUs from the user's sheet ((S) SRGVO had no pricing entry, added with the usual seed starting values); (S) GLK left out by the user's choice (no Master SKU).
- [x] "Sync from Google Drive" in the Listing Kit for (S) TRBCH only: photo register + sync history, new/updated/skipped/missing/failed summary, last successful sync time, cancel, one sync at a time, nothing is ever deleted.
- [x] Real signed-in run: 1st sync 6 new (7 Drive requests, 6.0 s); repeat 0 new, 6 skipped (7 requests, 11.5 s); gallery and catalog ZIP (own 1st photo + 3 common) unchanged.
- [x] Listing Kit finds firms from Drive by itself (any firm folder with a "(S) TRBCH" folder) and names the firms without one; signed-in check: KRISHIVANTA + VRIKSHAA shown, BAGHBAN and VANYORA named as missing the folder, sync 0 new / 6 skipped (9 Drive requests, 5.7 s), ZIP unchanged.
- [ ] Not tried on real Drive files: newly uploaded, renamed, moved or deleted photo and an interrupted sync (covered by automated tests only) — needs the user to change a photo in Drive and press Sync.

## Listing Kit images: second firm + catalog sets trial (4 Dec)
- [x] KRISHIVANTA / (S) TRBCH added beside VRIKSHAA with a firm switch.
- [x] Subfolders of a SKU folder (VRIKSHAA "2 ND CATELOG") show as separate photo sets with their own ZIP.
- [x] Each catalog shows only its own 1st photo; COMMON / SKU photos show once below and are added after the 1st photo in each catalog ZIP.

## Listing Kit Drive image trial (4 Dec)
- [x] Find VRIKSHAA / (S) TRBCH: 5 PNG product images verified.
- [x] Add on-demand staff-only thumbnail gallery, Drive view links and individual/all-image ZIP download; no order-sync or database changes.
- [x] Real signed-in desktop/mobile: 5 thumbnails loaded, single original 2,176,739 bytes, ZIP has 5 originals with valid CRC; no page errors or mobile dialog overflow.

## Pricing fill, Plants transport, Shop/B2B Only and Excel/PDF everywhere (4 Dec)
- [x] Pricing saved for the 25 confirmed (M) SKUs (24 added, (M) VRMI+COCO 0.9 EACH was already saved with the same values); 4 sheet SKUs have no Master SKU: (M) COCHP-400, (M) COCHP-900, (M) Blok 1, (M) Blok 5.
- [x] Plants transport starts at ₹2 (editable).
- [x] Shop/B2B Only switch + filter in SKU's; such SKUs leave Meesho Pending, packaging "Not set", pricing pending and "Add listing".
- [x] Excel + PDF of the filtered view on SKU's (4 tabs), Meesho Catalog (Pending, SKU Mismatch with reason), Flipkart Catalog, Inventory (3 tabs), Packaging (2 tabs), Pricing and Orders.

## Phase 1 performance (approved; Phase 2 requires separate approval)
- [x] Export 16 core tables as JSONL with matching counts; retain rollback commit d121ee8 unchanged.
- [x] Measure pre-change dashboard filters (Today 104.66s, 55 API calls, 4004.6 KiB).
- [x] Apply only dashboard date-scoping, caching/freshness safety, sidebar read-scoping and redundant auth-call reduction.
- [x] Preserve the first-1000 exclusions behaviour explicitly requested by the user; do not correct counts in Phase 1.
- [x] Verify 141 historical date/account calculations on the exported snapshot (131 days, six months); December 3 baseline 263/5/0/258, 2 duplicate groups matches the browser.
- [x] Actual after-change Today: 8.29s / 27 calls / 483.6 KiB; all presets match totals, 246 tests pass, Reports/Finance/Inventory load, no page errors.
- [ ] Live Add/Edit/Save/Update and all staff-account permission flows: require an isolated test destination or permission to write test records; not performed under the no-record-changes constraint.
- [ ] Phase 2: awaits user review/approval; no indexes, business-rule corrections or targeted invalidation implemented.

## Seven-change batch (3 Dec, evening)
- [x] Green Hub Garden Store: its 8 orders and 8 parcel labels deleted for good; its label pages are skipped on any later Drive sync.
- [x] Finance: "Paid By · Firm-wise Split" card removed (only Evergreen Agro pays).
- [x] Amazon: Drive "AMAZON" folders, tickets, SKU settlement and return counts already carry Amazon; added it to the Marketplace Settlements filter and to AI-read labels (Amazon order-number pattern). Amazon selling price, packaging cost, payment-file reading and monthly order-file import are not built — need a sample label / file.
- [x] Duplicate orders show as HIGH RISK - MANUAL REVIEW on the dashboard with a "Duplicate" tag and a Raise ticket button; a raised ticket ("Duplicate Order" issue) moves them to Normal. Verified signed-in on 11-11-2026 (2 duplicate orders).
- [x] Listing Kit: a SKU without a listing opens straight on the form; "Add / Edit title, description, keywords" button at the top. Signed-in add verified, test text removed.
- [x] Returns tab: Edit button (type, received date, reason, condition, remark; "date pending" can stay pending). Signed-in edit and restore verified on a real return.
- [x] Seeds: "1 kg purchase rate" in the pricing breakdown gives grams per packet (packet cost ÷ rate × 1000); shown in the pricing list, Listing Kit and Inventory → Link Master SKUs ("Use X gm"). Verified 700/kg → 10 gm; test rate removed.
- [ ] Seeds: the user still has to enter each seed's real 1 kg rate; inventory links change only when staff press "Use X gm" and Save.

## Settlement amount sorting (3 Dec)
- [x] Add independent Total Settlement High/Low sorting alongside Orders/Avg in SKU Wise Settlement; signed-in real data and combined Seeds filter verified.
- [x] Add amount sorting to marketplace payout/order/detail tables; 10 tests pass and signed-in payout/order High/Low sorting verified.

## Listing Kit, printing label roll and monthly order CSV (3 Dec)
- [x] Printing Label costs roll price ÷ 500 labels, added once per order; roll price ₹165, editable in Packaging → Material Rates.
- [x] Listing Kit popup in SKU's → Master SKUs with copy buttons; dk.csv imported for 150 matching Master SKUs (63 sheet SKUs have no exact Master SKU and were skipped). Signed-in import, popup and copy verified.
- [x] Monthly Meesho order CSV import per firm in Order Details & Reporting; September Baghban Mart loaded: 1,511 dispatched orders, 209 cancelled skipped. Other firms' files still to be uploaded by the user.
- [x] Bag-only parcels use a 5 cm default height (user: 5–8 cm), editable per SKU in the Listing Kit.

## Pricing saved filter and automatic saving
- [x] Make Pricing saved clickable to filter saved SKUs; highlight all incomplete pricing rows.
- [x] Automatically save valid completed marketplace pricing in the editor; 27 tests pass and signed-in save/reload, saved filter toggle and pending highlights verified. Original purchase cost restored; no page errors.

## Pricing margin and dispatch-based returns
- [x] Set margin to 45%, retain advertisement at 15%; below 5 platform dispatches use 0% returns, from 5 use actual customer return percentage.
- [x] 24 pricing tests pass; signed-in BHAJI G shows 0% return burden, 45% margin, Meesho ₹47.33 and Flipkart ₹47.20, with no page errors; build OK.

## SKU pricing defaults and combo editing (30 Nov)
- [x] Seeds transport cost is always ₹0.10; Plants and seeds start at 0% GST; Plants HSN 0602 and seeds HSN 1209 stay the defaults.
- [x] Combo seed packs (12 IN 1 WNTR, CCBRT 7 IN 1, LEAF 7 IN 1, VEG6CMB-TBCSLB) can have their purchase cost edited; ₹7 remains only the starting value.
- [x] 23 pricing tests pass; signed-in preview verified editable purchase cost, 0% GST and locked ₹0.10 transport for a seeds combo, editable transport and blank GST for a Tools SKU, and saved-value reload; temporary test row removed.

## Finance pricing and packaging bag details
- [x] Add persistent Master-SKU pricing inputs, separate Meesho/Flipkart breakdowns and automatic packaging/return cost sources; preserve pricing on Master SKU rename.
- [x] Calculate selling price with 15% advertising and 55% margin included; 40 focused tests pass, including SKU/platform and parcel attribution.
- [x] Relabel marketplace bag identifiers as Bag Number and add editable Bag Size without changing rates/recipes.
- [x] Signed-in real RED D 50 saved/reloaded; Meesho ₹470.60 and Flipkart ₹439.73 with temporary purchase inputs; M1 bag size saved/reloaded with rate unchanged; mobile has no horizontal overflow or console errors. Temporary inputs removed and original M1 dimensions restored; build OK.

## Global SKU case and spacing rule
- [x] Ignore capital/small-letter and cosmetic-spacing differences in catalog mismatch/Pending, auto-category, SKU's, packing, returns, inventory and settlements; preserve spelling, suffix and size rules.
- [x] Real `(P) Zade` verified as Plants with no mismatch and Pending count zero; all 171 tests passed and browser console stayed clean.
- [x] Repeated, leading/trailing and pre-suffix spaces now resolve everywhere; real `(C) PRO RIDE  20` verified as Chemicals with zero mismatch/Pending, and all 171 tests passed.

## Date-wise dispatch presentation
- [x] Replace default wide daily summary with firm comparison graph, date/Orders/Units selectors and readable totals; optional daily table retained, 13 focused tests pass and signed-in desktop/mobile date selection and totals verified.
- [x] Add stacked daily graph, one-row-per-date platform/firm matrix and expandable daily breakdown without changing dispatch rules.
- [x] Preserve detailed view and export current summary; 17 focused tests pass, signed-in real seven-day/Today reports, Orders/Units toggle, daily expansion, CSV download and desktop/mobile layouts verified.

## Flipkart quantity-prefixed SKUs
- [x] Strip `N QTY - ` from parsed Flipkart SKUs and use it as a quantity fallback.
- [x] Clean the 29 affected historical orders and 27 matching parcel labels without changing quantities; zero affected values remain.
- [x] 33 focused tests pass; signed-in Order Details shows real order OD339261758016932100 as `6INCH10*`, quantity 10, with no browser errors.

## Meesho catalog category management
- [x] Add category column and quick category editing, plus filtered multi-selection and bulk category shifts.
- [x] Add reviewed auto-categorization from Master SKUs/staff mappings for uncategorized rows, preserving manual categories and listing/Pending rules.
- [x] 41 focused tests passed; signed-in quick edit, filtered two-row bulk shift and reviewed auto-category save/reload verified. Original categories restored; admin security and publishing unchanged.

## SKU's filters and editing
- [x] Add category-style firm/platform filters to Master SKUs; signed-in combined filter verified 7528 → 320 orders.
- [x] Add atomic staff-only Master SKU name/category editing; signed-in rename/reload preserved mapping, inventory link and old-code alias; duplicate rejected; recipe rename included in transaction.
- [x] 44 focused tests pass; desktop/mobile filters and edit dialog verified, temporary rows removed; admin security and publishing unchanged.

## Approved dashboard batch
- [x] Remove the ten named Master SKUs, preserving historical orders; zero named masters remain.
- [x] Packaging: safe material deletion and multiple loose-bag recipe entries; signed-in save/reload, referenced delete denial and unused delete verified; original recipe restored.
- [x] Rename SKU Mapping to SKU's; add listing rules in Settings.
- [x] Meesho: hide internal prices/return %, derive Pending and highlight invalid listing SKUs; existing seller data preserved.
- [x] Return receipt dates across SKU's/Reports; receipt-date stock credits; confirmed separate counts without percentage. Real old-dispatch receipt visible today; stock 5365 → 5415 → 5365 after undo.
- [x] Dashboard: Pending Orders and searchable Suspicious Order Tickets only; retain historical decisions/general tickets. Signed-in ticket add/reload/reference search/delete verified.
- [x] 81 focused tests pass; desktop/mobile and signed-in flows verified. Test tickets/materials removed and test returns undone; no admin security changes, draft acceptance or publishing.

- [ ] Final administrator security plan only: isolated auth-deletion/login/staff tests and external role-writer inventory remain blocked pending isolated destination/access, inventory confirmation and explicit approval.
- [x] Investigate managed migration atomicity: official docs/tool contract support transactional SQL and Drizzle source includes history rows; documented isolated rehearsal/recovery, not empirically tested.
- [ ] Empirically rehearse complete admin security migration in a disposable isolated draft only: injected rollback/history, corrected retry, concurrency and owner protection; never accept or deploy draft changes.

- [x] Fix settlement SKU matching for cosmetic whitespace differences; 4 tests pass and signed-in Evergreen PROGAN shows Chemicals, 67 units and ₹147.47 average.

- [x] Add supplied loose bag KG rates and manual bubble roll variants with cut-size costing; signed-in KG rate/roll recipe save and reload verified, 12 tests pass, temporary sample removed.

- [x] Add Packaging with 34 supplied editable material rates, manual SKU recipes and separate Meesho/Flipkart totals; verified signed-in save/reload, rate recalculation and mobile layout; temporary recipe removed and rate restored.

- [x] Add date-filtered Dashboard Duplicate card, retain distinct PDF parcel labels, and verify real grouped tracking IDs in the signed-in dashboard.

- [x] Extend Meesho catalog fields, stock-based status, import preservation, staff edits and filters; verified 113 unchanged original rows, staff edit/reload/reimport and anonymous denial.
- [x] Remove only Orders sidebar link; preserve its routes and functionality.

- [x] Flipkart Catalog: secure per-firm credentials, manual Sync Now, searchable table (no schedules, no price writes, settlement N/A).
- [ ] Verify Flipkart sync live with one authorized seller account (blocked: needs real App ID/Secret).

- [x] Add persistent staff Finance expenses with paid-by firm and date filters.
- [x] Add expense edit/delete, summaries and Excel/CSV/PDF reports; verified saved entry after reload, edit, Yesterday filtering, export downloads and delete confirmation; temporary entry removed; 9 tests pass.

- [x] Add Seller Account as second dashboard review column.
- [x] Add staff RTO/customer return entry, restore, separate reports and exports; remove active returns from dispatch/packing/risk/Orders.
- [x] Verify real RTO/customer return, duplicate/unmatched reference, active report removal, restore and Excel/CSV/PDF flows; 16 automated checks pass; all temporary returns restored.

- [x] Correct Flipkart firm detection and GSTIN fallback; backfill Green Hub orders.
- [x] Refresh existing-order provenance from latest Drive dispatch folders, including already-processed PDFs.
- [x] Re-sync 20/10/2026 Flipkart and verify five firm totals and SKU reports: 53/26/13/12/2 = 106; CSV verified.
- [x] Fix remaining daily mismatch: undated historical orders excluded from selected dispatch totals and folder counts; recover wrapped PDF SKU codes.

- [x] Add consolidated Master SKU packing totals and Excel/CSV/PDF exports.
- [x] Simplify SKU/order tables and daily sidebar navigation; change dashboard to Drive sync.
- [x] Replace legacy automation with managed 11:30 AM and 2:00 PM IST Drive schedules; legacy job paused.
- [x] Verify reports and dashboard Drive sync with real data; Excel/CSV/PDF checked, sync returned 0 new files/orders.

- [x] Remove Gmail ingestion and controls; retain Drive daily/manual syncing and report emails.

- [x] Add Drive-folder dispatch date totals and company/platform-wise SKU reports with downloads.

- [x] Receive sample label PDFs (Flipkart and Meesho received)
- [x] Enable Cloud, login, roles (admin/reviewer)
- [x] Database: orders, source files (dedupe by gmail msg id + attachment id + hash), clusters, analysis runs, risk rules, audit logs, settings
- [x] Manual PDF upload + Flipkart label parser
- [x] Normalization, duplicate/address/name/PO matching, clustering, risk scoring (GREEN/YELLOW/RED)
- [x] Dashboard, High Risk, Review, All Orders, Cluster details, Analysis history, Rules settings, Users, Audit logs
- [x] Gmail module: search only inside configurable label (default ECOMMERCE_ORDER_DATA), PDF only, statuses NEW/PROCESSING/PROCESSED/FAILED/DUPLICATE/IGNORED, store msg id/attachment id/hash/sender/subject/filename
- [x] Dashboard Gmail stats: last check, last PDF found, last success, processed/failed/duplicate counts; clear auth error + admin alert email
- [x] Daily run at 11:15 AM IST + daily email report
- [x] Meesho parser verified against Drive samples.
- [x] Gmail label setup no longer needed — Drive-only syncing requested.
- [x] Published app available for the existing scheduled callback.
- [x] Extraction engine: extra fields, raw text, page no, confidence, scanned-PDF AI fallback, Extraction Review page

- [x] Dashboard redesign: top date/sync strip, 5 number cards, risk % strip, firm/platform bars, 7-day trend; grouped sidebar with Review count; phone-friendly cards.
- [x] SKU Mapping tab (manual merge only, user merges)
- [x] Shop sales manual entry (category-wise, Porter SKU) in reports; Dashboard Quick Return tab; None reason/condition; Missing product issue

## Date-wise dispatch cleanup (28 Nov)
- [x] Remove "Detailed Breakdown" toggle and its table view
- [x] Restore "Daily table" matrix toggle, bar-click date opening and the selected-date breakdown table (user asked for them back)
- [x] Keep Daily dispatch trend + firm-wise summary graphs
- [x] Remove "Daily table" toggle, matrix table and firm list below the firm graph (user changed mind, screenshot)
- [x] Add Amount (₹) everywhere date-wise dispatch shows Orders/Units: trend tooltip, firm graph tooltip/totals, selected-date breakdown, exports
- [x] Move Top SKU and Top state out of the Report tab into Date-wise dispatch as unique visual rankings (bar graph + ranked list, Orders/Units/Amount toggle)
- [x] Seeds pricing auto-saves from the pricing list once packaging is set (35 existing Seeds saved)

## Approved December pricing/dashboard/catalog batch
- [ ] Editable SKU advertisement 10% and margin 30%.
- [ ] Exclude Shop B2C from order counts, retain revenue/units.
- [ ] Universal Printing Label material and cost (rate awaiting user).
- [ ] Activation Pending label and combined catalog/SKU card; remove Mixed card.
- [ ] Ticketed suspicious orders become dashboard Normal without erasing risk history.
- Unmatched pricing SKUs excluded by request.

## Finance settlement move, order sorting, Listing Kit tax, CSV returns and Flipkart file (3 Dec)
- [x] Marketplace Settlement moved from SKU's to Finance as "SKU Wise Settlement" (uses Finance's date range).
- [x] Orders High/Low sorting on SKU Wise Settlement, Customer Returns, Master SKUs and Master SKU Packing List; signed-in sorting verified.
- [x] Listing Kit shows HSN code and GST % with copy buttons from Finance SKU pricing; verified on (C) PROGAN (38089390, 18%).
- [x] Meesho CSV RTO orders become RTO returns marked "RTO date pending"; September Baghban Mart backfilled (125).
- [x] Flipkart monthly order file import; September Krishivanta loaded: 162 orders, 14 customer returns, 26 RTO. Amounts empty (file has no prices).
- [ ] Recording a real receipt date over a "date pending" return is built but not exercised on live data.

## Monthly cancelled order import
- [x] Import Meesho and Flipkart cancelled rows into orders with active exclusions and no dispatch provenance; preserve existing returns/exclusions on replay.
- [x] 32 focused tests pass; signed-in real cancelled rows from September Baghban and Krishivanta imported/re-imported without duplicates and read back in Exceptions / Cancelled; preview build OK. Previously skipped cancellations in other files require re-import.

## Listing Kit pending highlights and AI chatbox (5 Dec)
- [x] Listing Kit shows what is pending at the top and highlights each incomplete card; cards return to normal when filled (checked on (S) TRBCH = all filled, (I) BTRFLY SPRNK 10 = 8 pending).
- [x] "Ask AI" chatbox on every signed-in screen: dispatch totals, risk, COD/prepaid, value, firm/platform, top SKUs, returns, cancellations (up to 62 days per question) and pending listing/pricing/packaging. 3 Dec answer matched the Dashboard (263 orders, 8 high risk).
- [ ] Chat history is kept only while the page is open; saving it was not asked.

## Product variants auto pricing (6 Dec)
- [x] Pricing popup shows the other packs of the same product; editing rate, HSN, GST, advertisement or margin saves all packs by piece / weight formula (checked on (I) RED D: 65 → 66 → 65 moved all five packs and back).
- [x] Packs with no pricing fill from the product's rate when its saved packs share one rate; products saved with different rates per pack keep auto-apply off until switched on.
