export const TEAM = ["Meghana", "Badal", "Naitry", "Komal", "Ganpat", "Shakil", "Pritesh", "Tisha"] as const;
export const PRIORITIES = ["Urgent", "Normal", "Low"] as const;
export const STATUSES = ["Pending", "In Progress", "Completed"] as const;

/** Normalise an Indian mobile number to WhatsApp's 91XXXXXXXXXX form, or null if invalid. */
export function waNumber(phone: string): string | null {
  const d = phone.replace(/\D/g, "");
  if (d.length === 10 && /^[6-9]/.test(d)) return "91" + d;
  if (d.length === 12 && d.startsWith("91") && /^[6-9]/.test(d.charAt(2))) return d;
  return null;
}

export function whatsappLink(phone: string, t: { assigned_to: string; title: string; priority: string; due_date: string | null; notes: string }): string | null {
  const n = waNumber(phone);
  if (!n) return null;
  const msg = [
    `Hi ${t.assigned_to}, aapko naya task diya gaya hai:`,
    `Task: ${t.title}`,
    `Priority: ${t.priority}`,
    t.due_date ? `Due: ${t.due_date}` : "",
    t.notes ? `Notes: ${t.notes}` : "",
    "- Gardenium",
  ].filter(Boolean).join("\n");
  return `https://wa.me/${n}?text=${encodeURIComponent(msg)}`;
}
