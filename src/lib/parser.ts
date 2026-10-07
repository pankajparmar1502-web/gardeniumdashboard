// Pure label/invoice text parser. Works only with data present in the PDF.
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
};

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

export function parseFlipkartPage(text: string): ParsedOrder | null {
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
  const skuM = text.match(/SKU ID \| Description\s*QTY\s*\n\s*\d+\s+(.+?)\s*\|\s*(.+?)\s+(\d+)\s*$/im);
  const awbM = text.match(/AWB No\.\s*([A-Z0-9]+)/i);
  const courierM = text.match(/^([A-Za-z][A-Za-z .&-]*(?:Logistics|Express|Courier|Delhivery|Shadowfax|Xpressbees|Ecom)[A-Za-z .]*)$/im);
  const routeM = text.match(/^\(([A-Z])\)\s*([A-Z]{2,4}\/[A-Z]{2,4})/m);
  const invM = text.match(/Invoice No:\s*\n?\s*([A-Z0-9]+)/i);
  const odM = text.match(/Order Date:\s*([0-9-]+,\s*[0-9:]+\s*(?:AM|PM)?)/i);
  const idM = text.match(/Invoice Date:\s*([0-9-]+,\s*[0-9:]+)\s*\n?\s*(AM|PM)?/i);
  const totalM = text.match(/TOTAL PRICE:\s*([0-9.,]+)/i);
  const qtyTotal = text.match(/TOTAL QTY:\s*(\d+)/i);
  // full product name from invoice if present
  let product = skuM?.[2]?.trim() ?? null;
  const invProd = text.match(/Value IGST CESS Total\s*\n([\s\S]+?)\n\s*(?:HSN:|\|)/i);
  if (invProd) {
    const p = invProd[1]!.split("\n").join(" ").split("|")[0]!.trim();
    if (p.length > (product?.length ?? 0)) product = p;
  }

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
    sku: skuM?.[1]?.trim() ?? null,
    product,
    quantity: parseInt(qtyTotal?.[1] ?? skuM?.[3] ?? "1", 10) || 1,
    amount: totalM ? parseFloat(totalM[1]!.replace(/,/g, "")) : null,
  };
}

export function parsePages(pages: string[]): ParsedOrder[] {
  const out: ParsedOrder[] = [];
  for (const p of pages) {
    const o = parseFlipkartPage(p);
    if (o) out.push(o);
  }
  return out;
}
