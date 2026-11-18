import { z } from "zod";

export const EXPENSE_FIRMS = ["Krishivanta", "Vrikshaa", "Evergreen Agro And Gardening Mall", "Baghban Mart", "Vanyora"] as const;
export const EXPENSE_CATEGORIES = ["One Time Capital Cost", "Fuel", "Packaging Material", "Staff Salary & Expenses", "Purchase", "Repayment", "Courier / Freight Charges", "Maintenance & Repairs", "Personal"] as const;
export const PAYMENT_MODES = ["NEFT", "Credit Card", "GPay", "Cash", "Other"] as const;
const ALL_PAYMENT_MODES = [...PAYMENT_MODES, "UPI / GPay / PhonePe", "Net Banking (NEFT/RTGS/IMPS)", "Cash", "Debit/Credit Card", "Cheque"] as const;
export const STAFF_NAMES = ["Shakil", "Ganpat", "Tisha", "Pritesh", "Komal"] as const;
export const VEHICLES = ["Splendor", "Kwid", "Tata Mega XL", "Rider"] as const;
export const expenseDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => { const d = new Date(`${s}T00:00:00Z`); return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s; }, "Choose a valid date");
export const expenseInput = z.object({
  expense_date: expenseDateSchema, firm: z.enum(EXPENSE_FIRMS), category: z.enum(EXPENSE_CATEGORIES),
  amount: z.number().finite().positive("Amount must be greater than zero").max(999999999999.99).refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 0.001, "Use at most two decimal places"),
  payment_mode: z.enum(ALL_PAYMENT_MODES), paid_to: z.string().trim().max(200), bill_number: z.string().trim().max(200), remark: z.string().trim().max(1000),
});
export type ExpenseInput = z.infer<typeof expenseInput>;
export type Expense = ExpenseInput & { id: string; created_at: string; created_by: string; updated_at: string };
export const todayIST = (now = new Date()) => new Date(now.getTime() + 19800000).toISOString().slice(0, 10);
export function financePresets(today: string) {
  const shift = (n: number) => new Date(Date.parse(today) + n * 86400000).toISOString().slice(0, 10);
  return [{ label: "Today", from: today, to: today }, { label: "Yesterday", from: shift(-1), to: shift(-1) }, { label: "Last 7 days", from: shift(-6), to: today }, { label: "This month", from: `${today.slice(0, 8)}01`, to: today }, { label: "Till date", from: "2020-01-01", to: today }];
}
export const inr = (n: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(n);
export function expenseSummary(rows: ExpenseInput[], from: string, to: string) {
  const cents = (r: ExpenseInput) => Math.round(Number(r.amount) * 100);
  const total = rows.reduce((s, r) => s + cents(r), 0) / 100;
  const group = (key: "firm" | "category" | "expense_date") => {
    const groups = new Map<string, { cents: number; count: number }>();
    for (const row of rows) { const old = groups.get(row[key]) ?? { cents: 0, count: 0 }; groups.set(row[key], { cents: old.cents + cents(row), count: old.count + 1 }); }
    return [...groups].map(([label, v]) => ({ label, amount: v.cents / 100, count: v.count })).sort((a, b) => key === "expense_date" ? a.label.localeCompare(b.label) : b.amount - a.amount);
  };
  const days = Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1);
  return { total, count: rows.length, days, dailyAverage: total / days, firms: group("firm"), categories: group("category"), dates: group("expense_date") };
}
export function csvCell(v: string | number) { const s = String(v); return `"${(/^[=+\-@\t\r]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`; }