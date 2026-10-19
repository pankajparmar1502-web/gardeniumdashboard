# Roadmap — Order Risk Detection Dashboard

- [x] Add consolidated Master SKU packing totals and Excel/CSV/PDF exports.
- [x] Simplify SKU/order tables and daily sidebar navigation; change dashboard to Drive sync.
- [ ] Move daily Drive automation to 11:30 AM IST — blocked: legacy unmanaged HTTP job cannot be updated using supported schedule tools; current 11:15 preserved.
- [ ] Verify reports and dashboard Drive sync with real data.

- [x] Remove Gmail ingestion and controls; retain Drive daily/manual syncing and report emails.

- [x] Add Drive-folder dispatch date totals and company/platform-wise SKU reports with downloads.

- [x] Receive sample label PDFs (Flipkart received; Meesho still needed)
- [x] Enable Cloud, login, roles (admin/reviewer)
- [x] Database: orders, source files (dedupe by gmail msg id + attachment id + hash), clusters, analysis runs, risk rules, audit logs, settings
- [x] Manual PDF upload + Flipkart label parser
- [x] Normalization, duplicate/address/name/PO matching, clustering, risk scoring (GREEN/YELLOW/RED)
- [x] Dashboard, High Risk, Review, All Orders, Cluster details, Analysis history, Rules settings, Users, Audit logs
- [x] Gmail module: search only inside configurable label (default ECOMMERCE_ORDER_DATA), PDF only, statuses NEW/PROCESSING/PROCESSED/FAILED/DUPLICATE/IGNORED, store msg id/attachment id/hash/sender/subject/filename
- [x] Dashboard Gmail stats: last check, last PDF found, last success, processed/failed/duplicate counts; clear auth error + admin alert email
- [x] Daily run at 11:15 AM IST + daily email report
- [ ] Meesho parser (waiting on Meesho sample PDF)
- [x] Gmail label setup no longer needed — Drive-only syncing requested.
- [ ] Publish app so the 11:15 AM run can reach it (waiting on user)
- [x] Extraction engine: extra fields, raw text, page no, confidence, scanned-PDF AI fallback, Extraction Review page
