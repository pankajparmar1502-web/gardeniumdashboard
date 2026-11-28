// Pure label/invoice text parser. Works only with data present in the PDF.
export { firmOf, firmForGstin } from "./firms";
export type ParsedOrder = {
  order_number: string;
  marketplace: string;
  invoice_number: string | null;
  order_date: string | null;
  invoice_date: string | null;
  awb: string | null;
  courier: string | null;
  route_code: string | null;
  payment: "PREPAID" | "COD" | "UNKNOWN";
  customer_name: string | null;
  address_raw: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  sku: string | null;
  product: string | null;
  quantity: number;
  amount: number | null;
  purchase_order_number: string | null;
  size: string | null;
  color: string | null;
  hsn: string | null;
  gross_amount: number | null;
  discount: number | null;
  taxable_value: number | null;
  tax_amount: number | null;
  pickup_info: string | null;
  shipping_codes: string | null;
  // audit / quality
  raw_pdf_text: string;
  page_number: number;
  extraction_method: "TEXT" | "OCR";
  extraction_confidence: number;
  extraction_status: "OK" | "EXTRACTION_REVIEW_REQUIRED";
  missing_fields: string[];
};

export type PageIssue = { page_number: number; reason: string; raw_pdf_text: string };

// Weighted importance of each field for the confidence score.
const WEIGHTS: [keyof ParsedOrder, number][] = [
  ["customer_name", 2], ["address_raw", 2], ["pincode", 2], ["city", 1], ["state", 1],
  ["awb", 1.5], ["sku", 1], ["product", 1], ["courier", 0.5], ["payment", 1],
];
export const REVIEW_THRESHOLD = 0.75;

export function scoreExtraction(o: ParsedOrder): ParsedOrder {
  let have = 0, total = 0;
  const missing: string[] = [];
  for (const [k, w] of WEIGHTS) {
    total += w;
    const v = o[k];
    const ok = v !== null && v !== undefined && v !== "" && v !== "UNKNOWN";
    if (ok) have += w; else missing.push(k);
  }
  let conf = have / total;
  if (o.extraction_method === "OCR") conf = Math.min(conf, 0.85);
  conf = Math.round(conf * 100) / 100;
  return { ...o, missing_fields: missing, extraction_confidence: conf, extraction_status: conf < REVIEW_THRESHOLD ? "EXTRACTION_REVIEW_REQUIRED" : "OK" };
}

const num = (s: string | undefined) => (s == null ? null : (Number.isFinite(parseFloat(s.replace(/,/g, ""))) ? parseFloat(s.replace(/,/g, "")) : null));

function parseIndianDate(s: string | undefined): string | null {
  if (!s) return null;
  const m = s.match(/(\d{2})-(\d{2})-(\d{4}),?\s*(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
  if (!m) return null;
  let h = parseInt(m[4]!, 10);
  const ap = m[6]!?.toUpperCase();
  if (ap === "PM" && h < 12) h += 12;
  if (ap === "AM" && h === 12) h = 0;
  const iso = `${m[3]!}-${m[2]!}-${m[1]!}T${String(h).padStart(2, "0")}:${m[5]!}:00+05:30`;
  const d = new Date(iso);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

const STATE_CODES: Record<string, string> = {
  AP: "Andhra Pradesh", AR: "Arunachal Pradesh", AS: "Assam", BR: "Bihar", CT: "Chhattisgarh", CG: "Chhattisgarh",
  GA: "Goa", GJ: "Gujarat", HR: "Haryana", HP: "Himachal Pradesh", JH: "Jharkhand", KA: "Karnataka", KL: "Kerala",
  MP: "Madhya Pradesh", MH: "Maharashtra", MN: "Manipur", ML: "Meghalaya", MZ: "Mizoram", NL: "Nagaland",
  OR: "Odisha", OD: "Odisha", PB: "Punjab", RJ: "Rajasthan", SK: "Sikkim", TN: "Tamil Nadu", TS: "Telangana", TG: "Telangana",
  TR: "Tripura", UP: "Uttar Pradesh", UK: "Uttarakhand", UT: "Uttarakhand", WB: "West Bengal", DL: "Delhi",
  JK: "Jammu and Kashmir", LA: "Ladakh", CH: "Chandigarh", PY: "Puducherry", AN: "Andaman and Nicobar", DN: "Dadra and Nagar Haveli", DD: "Daman and Diu", LD: "Lakshadweep",
};

export function parseFlipkartSection(text: string, pageNumber: number): ParsedOrder | null {
  const orderM = text.match(/\b(OD\d{15,22})\b\s*(PREPAID|COD)?/i);
  if (!orderM) return null;
  const lines = text.split("\n").map((l) => l.trim());

  // Address block: after "Shipping/Customer address:" until "Not for resale" / "Sold By" / "Tax Invoice"
  const start = lines.findIndex((l) => /^Shipping\/Customer address:/i.test(l));
  let name: string | null = null;
  const addrLines: string[] = [];
  let city: string | null = null, pincode: string | null = null, state: string | null = null;
  if (start >= 0) {
    for (let i = start + 1; i < lines.length; i++) {
      const l = lines[i]!;
      if (!l) continue;
      if (/^(Not for resale|Sold By|Tax Invoice|Printed at)/i.test(l)) break;
      const nm = l.match(/^Name:\s*(.+)$/i);
      if (nm) { name = nm[1]!.replace(/[,\s]+$/, "").trim(); continue; }
      const pin = l.match(/^(.*?)\s*-\s*(\d{6}),?\s*IN-([A-Z]{2})/i);
      if (pin) {
        city = pin[1]!.replace(/,$/, "").trim() || null;
        pincode = pin[2]!;
        state = STATE_CODES[pin[3]!.toUpperCase()] ?? pin[3]!.toUpperCase();
        break;
      }
      addrLines.push(l);
    }
  }
  const skuM = text.match(/SKU ID \| Description\s*QTY\s*\n\s*\d+\s+([^\n|]+?)\s*\|\s*([\s\S]+?)\s+(\d+)[ \t]*(?:\n|$)/i);
  const awbM = text.match(/AWB No\.\s*([A-Z0-9]+)/i);
  const courierM = text.match(/^([A-Za-z][A-Za-z .&-]*(?:Logistics|Express|Courier|Delhivery|Shadowfax|Xpressbees|Ecom)[A-Za-z .]*)$/im);
  const routeM = text.match(/^\(([A-Z])\)\s*([A-Z]{2,4}\/[A-Z]{2,4})/m);
  const invM = text.match(/Invoice No:\s*\n?\s*([A-Z0-9]+)/i);
  const odM = text.match(/Order Date:\s*([0-9-]+,\s*[0-9:]+\s*(?:AM|PM)?)/i);
  const idM = text.match(/Invoice Date:\s*([0-9-]+,\s*[0-9:]+)\s*\n?\s*(AM|PM)?/i);
  const totalM = text.match(/TOTAL PRICE:\s*([0-9.,]+)/i);
  const qtyTotal = text.match(/TOTAL QTY:\s*(\d+)/i);
  const rawSku = skuM?.[1]?.trim() ?? null;
  const skuQuantity = rawSku?.match(/^(\d+)\s*QTY\s*-\s*/i)?.[1];
  const sku = rawSku?.replace(/^\d+\s*QTY\s*-\s*/i, "").trim() || null;
  const totalQuantity = parseInt(qtyTotal?.[1] ?? "", 10);
  const columnQuantity = parseInt(skuM?.[3] ?? "", 10);
  const prefixQuantity = skuQuantity ? parseInt(skuQuantity, 10) : null;
  const quantity = Number.isFinite(totalQuantity) && totalQuantity > 0
    ? totalQuantity
    : Number.isFinite(columnQuantity) && columnQuantity > 1
      ? columnQuantity
      : prefixQuantity && prefixQuantity > 0
        ? prefixQuantity
        : Number.isFinite(columnQuantity) && columnQuantity > 0 ? columnQuantity : 1;
  // full product name from invoice if present
  let product = skuM?.[2]?.trim() ?? null;
  const invProd = text.match(/Value IGST CESS Total\s*\n([\s\S]+?)\n\s*(?:HSN:|\|)/i);
  if (invProd) {
    const p = invProd[1]!.split("\n").join(" ").split("|")[0]!.trim();
    if (p.length > (product?.length ?? 0)) product = p;
  }

  const lineM = text.match(/(?:^|\s)(\d+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s*$/m);
  const hsnM = text.match(/HSN(?:\/SAC)?:\s*(\d{4,8})/i);
  const poM = text.match(/\b(?:PO|Purchase Order)\s*(?:No\.?|Number|#)?\s*[:.]?\s*([A-Z0-9-]{5,})/i);
  const sizeM = text.match(/\bSize\s*[:\-]\s*([A-Za-z0-9./ ]{1,12}?)(?:\s{2,}|\||\n|,|$)/i);
  const colorM = text.match(/\bColou?r\s*[:\-]\s*([A-Za-z ]{2,20}?)(?:\s{2,}|\||\n|,|$)/i);
  const hbd = text.match(/HBD:\s*([0-9 -]+)/i)?.[1]?.trim();
  const cpd = text.match(/CPD:\s*([0-9 -]+)/i)?.[1]?.trim();
  const svc = text.match(/^(STD|EXP|EXPRESS|ECONOMY)\s+([A-Z])\s*$/m);
  const sortCode = text.match(/^(B\d+)\s*$/m)?.[1];
  const pickup = [hbd && `Handover by ${hbd}`, cpd && `Customer promise ${cpd}`].filter(Boolean).join(" · ") || null;
  const codes = [svc && `${svc[1]} ${svc[2]}`, sortCode && `Sort ${sortCode}`].filter(Boolean).join(" · ") || null;

  return {
    order_number: orderM[1]!.toUpperCase(),
    marketplace: "Flipkart",
    invoice_number: invM?.[1] ?? null,
    order_date: parseIndianDate(odM?.[1]),
    invoice_date: parseIndianDate(idM ? `${idM[1]!} ${idM[2]! ?? ""}` : undefined),
    awb: awbM?.[1] ?? null,
    courier: courierM?.[1]?.trim() ?? null,
    route_code: routeM ? `(${routeM[1]!}) ${routeM[2]!}` : null,
    payment: (orderM[2]!?.toUpperCase() as "PREPAID" | "COD") ?? "UNKNOWN",
    customer_name: name,
    address_raw: addrLines.join(" ").replace(/\s+/g, " ").replace(/,{2,}/g, ",").trim() || null,
    city, state, pincode,
    sku,
    product,
    quantity,
    amount: totalM ? parseFloat(totalM[1]!.replace(/,/g, "")) : null,
    purchase_order_number: poM?.[1] ?? null,
    size: sizeM?.[1]?.trim() || null,
    color: colorM?.[1]?.trim() || null,
    hsn: hsnM?.[1] ?? null,
    gross_amount: num(lineM?.[2]),
    discount: lineM ? Math.abs(num(lineM[3]) ?? 0) : null,
    taxable_value: num(lineM?.[4]),
    tax_amount: lineM ? (num(lineM[5]) ?? 0) + (num(lineM[6]) ?? 0) : null,
    pickup_info: pickup,
    shipping_codes: codes,
    raw_pdf_text: text,
    page_number: pageNumber,
    extraction_method: "TEXT",
    extraction_confidence: 1,
    extraction_status: "OK",
    missing_fields: [],
  };
}

// Split a page into order sections: one section per distinct label header (order id + payment).
export function splitSections(page: string): string[] {
  const re = /\bOD\d{15,22}\b\s*(?:PREPAID|COD)\b/gi;
  const idx: number[] = [];
  const seen = new Set<string>();
  for (const m of page.matchAll(re)) {
    const id = m[0].slice(0, m[0].search(/\s/) > 0 ? m[0].search(/\s/) : undefined);
    if (seen.has(id)) continue;
    seen.add(id);
    idx.push(m.index ?? 0);
  }
  if (idx.length <= 1) return [page];
  // start each section at the beginning of the line containing the header
  const starts = idx.map((i, k) => (k === 0 ? 0 : page.lastIndexOf("\n", i) + 1));
  return starts.map((st, k) => page.slice(st, starts[k + 1] ?? page.length));
}

const ORDERISH = /(order|invoice|awb|ship|customer address|tracking|sku)/i;

const rs = (s: string | undefined) => (s == null ? null : num(s.replace(/^Rs\.?/i, "")));
function dotDate(s: string | undefined): string | null {
  const m = s?.match(/(\d{2})\.(\d{2})\.(\d{4})/);
  if (!m) return null;
  const d = new Date(`${m[3]}-${m[2]}-${m[1]}T00:00:00+05:30`);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

// Meesho label + tax invoice page.
export function parseMeeshoPage(text: string, pageNumber: number): ParsedOrder | null {
  const lines = text.split("\n").map((l) => l.trim());
  const hdr = lines.findIndex((l) => /^SKU\s+Size\s+Qty\s+Color\s+Order No\.?/i.test(l));
  if (hdr < 0) return null;
  const row = lines[hdr + 1] ?? "";
  const rm = row.match(/^(.+?)\s+(Free Size|[A-Z0-9]{1,5}|\S+)\s+(\d+)\s+(\S+)\s+(\d{10,}_\d+)$/);
  if (!rm) return null;
  const ca = lines.findIndex((l) => /^Customer Address$/i.test(l));
  const ret = lines.findIndex((l) => /^If undelivered/i.test(l));
  let name: string | null = null, city: string | null = null, state: string | null = null, pincode: string | null = null;
  let addr: string[] = [];
  if (ca >= 0 && ret > ca) {
    const blk = lines.slice(ca + 1, ret).filter(Boolean);
    name = blk[0] ?? null;
    const last = blk[blk.length - 1] ?? "";
    const pm = last.match(/^(.*?),\s*([A-Za-z &]+),\s*(\d{6})$/);
    if (pm) { city = pm[1]!.trim(); state = pm[2]!.trim(); pincode = pm[3]!; }
    addr = blk.slice(1);
  }
  const after = (label: RegExp) => { const i = lines.findIndex((l) => label.test(l)); return i >= 0 ? lines[i + 1] : undefined; };
  const payLine = lines.find((l) => /^(COD|Prepaid)\b/i.test(l)) ?? "";
  const courier = lines.find((l) => /^(Shadowfax|Valmo|Delhivery|Xpressbees|Ecom Express|Ekart|DTDC|Blue ?Dart|India Post)/i.test(l))?.split(/\s/)[0] ?? null;
  const awb = text.match(/^([A-Z]{2}\d{8,}[A-Z]*|VL\d{10,}|\d{12,14})$/m)?.[1] ?? null;
  const desc = lines.findIndex((l) => /^Description\s+HSN/i.test(l));
  let product: string | null = null, hsn: string | null = null, gross = null, disc = null, taxable = null, tax = null, total = null;
  if (desc >= 0) {
    const pl: string[] = [];
    for (let i = desc + 1; i < lines.length; i++) {
      const l = lines[i]!;
      const m = l.match(/^(\d{4,8})\s+(\d+)\s+(Rs\.[\d.,]+)\s+(Rs\.[\d.,]+)\s+(Rs\.[\d.,]+)/);
      if (m) {
        hsn = m[1]!; gross = rs(m[3]); disc = rs(m[4]); taxable = rs(m[5]);
        const t = (lines[i + 1] ?? "").match(/(Rs\.[\d.,]+)\s+(Rs\.[\d.,]+)/);
        if (t) { tax = rs(t[1]); total = rs(t[2]); }
        break;
      }
      pl.push(l);
    }
    product = pl.join(" ").replace(/\*\*/g, "").replace(/\s+/g, " ").trim() || null;
  }
  const grand = text.match(/^Total\s+Rs\.[\d.,]+\s+(Rs\.[\d.,]+)/m)?.[1];
  const dest = after(/^Destination Code$/i);
  return {
    order_number: rm[5]!, marketplace: "Meesho",
    invoice_number: after(/^Invoice No\.?$/i) ?? null,
    order_date: dotDate(after(/^Order Date$/i)), invoice_date: dotDate(after(/^Invoice Date$/i)),
    awb, courier, route_code: dest ?? null,
    payment: /^COD/i.test(payLine) ? "COD" : /^Prepaid/i.test(payLine) ? "PREPAID" : "UNKNOWN",
    customer_name: name, address_raw: addr.join(" ").replace(/\s+/g, " ").trim() || null, city, state, pincode,
    sku: rm[1]!.trim(), product: product ?? rm[1]!.trim(), quantity: parseInt(rm[3]!, 10) || 1,
    amount: grand ? rs(grand) : total,
    purchase_order_number: after(/^Purchase Order No\.?$/i) ?? null,
    size: rm[2]!, color: rm[4]! === "NA" ? null : rm[4]!, hsn,
    gross_amount: gross, discount: disc, taxable_value: taxable, tax_amount: tax,
    pickup_info: lines.find((l) => /Pickup/i.test(l)) ?? null, shipping_codes: payLine === "Exchange" ? "Exchange" : null,
    raw_pdf_text: text, page_number: pageNumber, extraction_method: "TEXT", extraction_confidence: 1, extraction_status: "OK", missing_fields: [],
  };
}

export function sellerGstin(text: string): string | null {
  return text.match(/GSTIN\s*[-:]?\s*([0-9]{2}[A-Z0-9]{13})/i)?.[1] ?? null;
}

export function parsePages(pages: string[]): { orders: ParsedOrder[]; issues: PageIssue[] } {
  const orders: ParsedOrder[] = [];
  const issues: PageIssue[] = [];
  pages.forEach((p, i) => {
    const pageNo = i + 1;
    if (!p.trim()) { issues.push({ page_number: pageNo, reason: "NO_TEXT", raw_pdf_text: "" }); return; }
    let found = 0;
    const mee = parseMeeshoPage(p, pageNo);
    if (mee) { orders.push(scoreExtraction(mee)); found++; }
    else for (const sec of splitSections(p)) {
      const o = parseFlipkartSection(sec, pageNo);
      if (o) { orders.push(scoreExtraction(o)); found++; }
    }
    if (!found && ORDERISH.test(p)) issues.push({ page_number: pageNo, reason: "Order-like page but no order ID recognised", raw_pdf_text: p });
  });
  return { orders, issues };
}
