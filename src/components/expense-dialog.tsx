import { useState, type FormEvent } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FinanceDatePicker } from "./finance-date-picker";
import { EXPENSE_FIRMS, EXPENSE_CATEGORIES, PAYMENT_MODES, STAFF_NAMES, VEHICLES, expenseInput, todayIST, type Expense, type ExpenseInput } from "@/lib/finance";
import { saveExpense } from "@/lib/finance.functions";

export function ExpenseSelect({ label, value, values, onChange }: { label: string; value: string; values: readonly string[]; onChange: (v: string) => void }) {
  return <div className="min-w-0 space-y-1.5"><div className="text-sm">{label}</div><Select value={value} onValueChange={onChange}><SelectTrigger aria-label={label} className="w-full [&>span]:truncate"><SelectValue /></SelectTrigger><SelectContent>{values.map((v) => <SelectItem key={v} value={v}>{v}</SelectItem>)}</SelectContent></Select></div>;
}
export function ExpenseDialog({ expense, onClose, onSaved }: { expense: Expense | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const [form, setForm] = useState<ExpenseInput>(() => expense ?? { expense_date: todayIST(), firm: "Evergreen Agro And Gardening Mall", category: "Packaging Material", amount: 0, payment_mode: "GPay", paid_to: "", bill_number: "", remark: "" });
  const [amount, setAmount] = useState(expense ? String(expense.amount) : "");
  const [busy, setBusy] = useState(false);
  const save = useServerFn(saveExpense);
  const field = <K extends keyof ExpenseInput>(key: K, value: ExpenseInput[K]) => setForm((f) => ({ ...f, [key]: value }));
  async function submit(e: FormEvent) {
    e.preventDefault(); const result = expenseInput.safeParse({ ...form, amount: Number(amount) });
    if (!result.success) { toast.error(result.error.issues[0]?.message ?? "Check expense details"); return; }
    setBusy(true);
    try { await save({ data: { id: expense?.id, expense: result.data } }); toast.success(expense ? "Expense updated" : "Expense saved"); await onSaved(); onClose(); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Unable to save expense"); } finally { setBusy(false); }
  }
  return <Dialog open onOpenChange={(v) => !v && !busy && onClose()}><DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl"><DialogHeader><DialogTitle>{expense ? "Edit Expense" : "Add Expense"}</DialogTitle></DialogHeader><form onSubmit={submit} className="space-y-4">
    <div className="grid gap-4 sm:grid-cols-2"><div className="space-y-1.5"><div className="text-sm">Expense Date</div><FinanceDatePicker label="Expense Date" value={form.expense_date} onChange={(v) => field("expense_date", v)} /></div><label className="space-y-1.5 text-sm">Amount (₹)<Input aria-label="Amount" type="number" min="0.01" step="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} /></label></div>
    <ExpenseSelect label="Paid By (Firm)" value={form.firm} values={EXPENSE_FIRMS} onChange={(v) => field("firm", v as ExpenseInput["firm"])} />
    <ExpenseSelect label="Expense Category" value={form.category} values={EXPENSE_CATEGORIES} onChange={(v) => field("category", v as ExpenseInput["category"])} />
    <ExpenseSelect label="Payment Mode" value={form.payment_mode} values={(PAYMENT_MODES as readonly string[]).includes(form.payment_mode) ? PAYMENT_MODES : [...PAYMENT_MODES, form.payment_mode]} onChange={(v) => field("payment_mode", v as ExpenseInput["payment_mode"])} />
    {(form.category === "Staff Salary & Expenses" || form.category === "Fuel") && (() => { const list: readonly string[] = form.category === "Fuel" ? VEHICLES : STAFF_NAMES; return <div className="min-w-0 space-y-1.5"><div className="text-sm">{form.category === "Fuel" ? "Vehicle" : "Staff Name"}</div><Select value={list.includes(form.paid_to) ? form.paid_to : ""} onValueChange={(v) => field("paid_to", v)}><SelectTrigger aria-label={form.category === "Fuel" ? "Vehicle" : "Staff Name"} className="w-full"><SelectValue placeholder="Choose" /></SelectTrigger><SelectContent>{list.map((v) => <SelectItem key={v} value={v}>{v}</SelectItem>)}</SelectContent></Select></div>; })()}
    <label className="block space-y-1.5 text-sm">Paid To (Vendor / Person)<Input aria-label="Paid To" value={form.paid_to} maxLength={200} onChange={(e) => field("paid_to", e.target.value)} /></label>
    <label className="block space-y-1.5 text-sm">Bill / Invoice / Reference No (optional)<Input aria-label="Bill / Reference No" value={form.bill_number} maxLength={200} onChange={(e) => field("bill_number", e.target.value)} /></label>
    <label className="block space-y-1.5 text-sm">Remarks / Description<Textarea aria-label="Remarks / Description" value={form.remark} maxLength={1000} onChange={(e) => field("remark", e.target.value)} /></label>
    <DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}><Save className="size-4" />{busy ? "Saving…" : "Save Expense"}</Button></DialogFooter>
  </form></DialogContent></Dialog>;
}