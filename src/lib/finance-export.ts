import { csvCell, expenseSummary, type Expense } from "./finance";
const columns = ["Date", "Paid By (Firm)", "Category", "Description", "Paid To", "Payment Mode", "Bill / Reference No", "Amount (INR)"];
function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export async function exportExpenses(format: "csv" | "xlsx" | "pdf", rows: Expense[], from: string, to: string, filters: string) {
  const summary = expenseSummary(rows, from, to);
  const data = rows.map((r) => [r.expense_date, r.firm, r.category, r.remark, r.paid_to, r.payment_mode, r.bill_number, Number(r.amount)]);
  const name = `expenses_${from}_${to}`;
  if (format === "csv") { download(new Blob(["\uFEFF" + [columns, ...data].map((r) => r.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }), `${name}.csv`); return; }
  if (format === "xlsx") {
    const XLSX = await import("xlsx"); const wb = XLSX.utils.book_new();
    const sheets: [string, (string | number)[][]][] = [["Expenses", [columns, ...data]], ["Report", [["Date range", `${from} to ${to}`], ["Filters", filters], ["Total INR", summary.total], ["Transactions", summary.count], ["Daily average INR", summary.dailyAverage]]]];
    for (const [name, groups] of [["By Date", summary.dates], ["By Firm", summary.firms], ["By Category", summary.categories]] as const) sheets.push([name, [[name, "Transactions", "Amount INR"], ...groups.map((g) => [g.label, g.count, g.amount])]]);
    for (const [name, data] of sheets) { const sheet = XLSX.utils.aoa_to_sheet(data); sheet["!cols"] = (data[0] ?? []).map(() => ({ wch: 24 })); XLSX.utils.book_append_sheet(wb, sheet, name); }
    download(new Blob([XLSX.write(wb, { type: "array", bookType: "xlsx" })], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `${name}.xlsx`); return;
  }
  const { jsPDF } = await import("jspdf"); const { default: autoTable } = await import("jspdf-autotable");
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  doc.setFontSize(16); doc.text("Finance & Expenses", 40, 35); doc.setFontSize(9); doc.text(`${from} to ${to} | ${filters}`, 40, 52, { maxWidth: 760 });
  autoTable(doc, { startY: 85, body: [["Net expenditure (INR)", summary.total.toFixed(2)], ["Transactions", summary.count], ["Daily average (INR)", summary.dailyAverage.toFixed(2)]], styles: { fontSize: 9 } });
  for (const [label, groups] of [["Firm", summary.firms], ["Category", summary.categories]] as const) autoTable(doc, { head: [[label, "Transactions", "Amount INR"]], body: groups.map((g) => [g.label, g.count, g.amount.toFixed(2)]), styles: { fontSize: 8 } });
  autoTable(doc, { head: [columns], body: data, styles: { fontSize: 7, overflow: "linebreak" } }); doc.save(`${name}.pdf`);
}