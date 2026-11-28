// Browser-only export helpers for the Order Details & Reporting page.
export type ExportRow = Record<string, string | number | null>;

export const COLUMNS: { key: string; label: string }[] = [
  { key: "dispatch_date", label: "Dispatch Date (Drive)" },
  { key: "drive_year", label: "Year" }, { key: "drive_month", label: "Month" }, { key: "marketplace", label: "Platform" },
  { key: "firm", label: "Firm" }, { key: "order_number", label: "Order No." }, { key: "purchase_order_number", label: "PO No." },
  { key: "order_date", label: "Order Date" }, { key: "invoice_date", label: "Invoice Date" },
  { key: "customer_name", label: "Customer" }, { key: "address_raw", label: "Address" }, { key: "city", label: "City" },
  { key: "state", label: "State" }, { key: "pincode", label: "Pincode" },
  { key: "sku", label: "SKU" }, { key: "size", label: "Size" }, { key: "color", label: "Colour" }, { key: "hsn", label: "HSN" },
  { key: "quantity", label: "Qty" }, { key: "gross_amount", label: "Gross" }, { key: "discount", label: "Discount" },
  { key: "taxable_value", label: "Taxable" }, { key: "tax_amount", label: "Tax" }, { key: "amount", label: "Total" },
  { key: "payment", label: "Payment" }, { key: "courier", label: "Courier" }, { key: "awb", label: "AWB" },
  { key: "seller_gstin", label: "Seller GSTIN" }, { key: "drive_path", label: "Source file" }, { key: "page_number", label: "Page" },
];

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

const cell = (v: unknown) => (v == null ? "" : String(v));

/** Prefix text cells starting with formula characters so spreadsheets show them as text. */
export function safeCell(s: string): string {
  return /^[=+\-@\t\r]/.test(s) && !/^[+-]?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
}

export function exportCsv(rows: ExportRow[], name: string) {
  const esc = (raw: string) => { const s = safeCell(raw); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const lines = [COLUMNS.map((c) => c.label).join(","), ...rows.map((r) => COLUMNS.map((c) => esc(cell(r[c.key]))).join(","))];
  download(new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8" }), `${name}.csv`);
}

export async function exportXlsx(rows: ExportRow[], summary: (string | number)[][], name: string) {
  const XLSX = await import("xlsx");
  const wb = XLSX.utils.book_new();
  const data = [COLUMNS.map((c) => c.label), ...rows.map((r) => COLUMNS.map((c) => r[c.key] ?? ""))];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(data), "Orders");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summary), "Report");
  const out = XLSX.write(wb, { type: "array", bookType: "xlsx" });
  download(new Blob([out], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `${name}.xlsx`);
}

export async function exportPdf(rows: ExportRow[], summary: (string | number)[][], title: string, name: string) {
  const { jsPDF } = await import("jspdf");
  const { default: autoTable } = await import("jspdf-autotable");
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  doc.setFontSize(14); doc.text(title, 40, 40);
  autoTable(doc, { startY: 55, head: [["Report", "Value"]], body: summary.slice(1).map((r) => r.map(String)), styles: { fontSize: 8 }, theme: "grid", tableWidth: 320 });
  const cols = ["dispatch_date", "order_date", "marketplace", "firm", "order_number", "customer_name", "city", "state", "pincode", "sku", "quantity", "amount", "payment", "awb"];
  autoTable(doc, {
    head: [cols.map((k) => COLUMNS.find((c) => c.key === k)?.label ?? k)],
    body: rows.map((r) => cols.map((k) => cell(r[k]).slice(0, 60))),
    styles: { fontSize: 6.5, cellPadding: 2 }, headStyles: { fillColor: [40, 60, 50] },
  });
  doc.save(`${name}.pdf`);
}

export async function exportSummaryTable(format: "csv" | "xlsx" | "pdf", columns: string[], rows: (string | number)[][], summary: (string | number)[][], title: string, name: string) {
  const data = [columns, ...rows];
  if (format === "csv") {
    const esc = (v: string | number) => `"${(typeof v === "number" ? String(v) : safeCell(v)).replace(/"/g, '""')}"`;
    download(new Blob(["\uFEFF" + [...summary, [], ...data].map((r) => r.map(esc).join(",")).join("\n")], { type: "text/csv;charset=utf-8" }), `${name}.csv`);
  } else if (format === "xlsx") {
    const XLSX = await import("xlsx");
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(data), "Dispatch report");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summary), "Filters");
    download(new Blob([XLSX.write(wb, { type: "array", bookType: "xlsx" })], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `${name}.xlsx`);
  } else {
    const { jsPDF } = await import("jspdf");
    const { default: autoTable } = await import("jspdf-autotable");
    const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
    doc.setFontSize(14); doc.text(title, 40, 35);
    autoTable(doc, { startY: 48, body: summary, styles: { fontSize: 8 } });
    autoTable(doc, { head: [columns], body: rows, styles: { fontSize: 8 }, theme: "grid" });
    doc.save(`${name}.pdf`);
  }
}
