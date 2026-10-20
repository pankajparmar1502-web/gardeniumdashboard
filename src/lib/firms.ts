// Shared deterministic seller recognition for PDF parsing and Drive ingestion.
const FIRMS: [RegExp, string][] = [
  [/krishi\s*vanta/i, "Krishivanta"], [/vriksh/i, "Vrikshaaa"],
  [/baghban/i, "Baghban Mart"], [/evergreen/i, "Evergreen Agro And Gardening Mall"],
  [/green\s*hub/i, "Green Hub Garden Store"],
];
const GSTIN_FIRMS: Record<string, string> = {
  "24DHKPP2245A1ZO": "Baghban Mart",
  "24HJEPP1441Q2ZR": "Vrikshaaa",
  "24QKNPS8026R1ZS": "Krishivanta",
  "24EVXPP8276F1ZO": "Evergreen Agro And Gardening Mall",
  "24JSVPK0312R1Z2": "Green Hub Garden Store",
};
export function firmForGstin(gstin: string | null | undefined): string | null {
  return GSTIN_FIRMS[gstin?.trim().toUpperCase() ?? ""] ?? null;
}
export function firmOf(...texts: (string | null | undefined)[]): string | null {
  for (const text of texts) if (text) for (const [re, firm] of FIRMS) if (re.test(text)) return firm;
  return null;
}