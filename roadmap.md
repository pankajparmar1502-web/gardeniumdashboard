# Roadmap — Order Risk Detection Dashboard

- [x] Receive sample label PDFs (Flipkart received; Meesho still needed)
- [ ] Enable Cloud, login, roles (admin/reviewer)
- [ ] Database: orders, source files (dedupe by gmail msg id + attachment id + hash), clusters, analysis runs, risk rules, audit logs, settings
- [ ] Manual PDF upload + Flipkart label parser
- [ ] Normalization, duplicate/address/name/PO matching, clustering, risk scoring (GREEN/YELLOW/RED)
- [ ] Dashboard, High Risk, Review, All Orders, Cluster details, Analysis history, Rules settings, Users, Audit logs
- [ ] Gmail module: search only inside configurable label (default ECOMMERCE_ORDER_DATA), PDF only, statuses NEW/PROCESSING/PROCESSED/FAILED/DUPLICATE/IGNORED, store msg id/attachment id/hash/sender/subject/filename
- [ ] Dashboard Gmail stats: last check, last PDF found, last success, processed/failed/duplicate counts; clear auth error + admin alert email
- [ ] Daily run at 11:15 AM IST + daily email report
- [ ] Meesho parser (waiting on Meesho sample PDF)
