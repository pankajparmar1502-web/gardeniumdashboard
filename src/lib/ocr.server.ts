// AI reading fallback for scanned PDFs (no extractable text). Never invents values: schema asks for null when absent.
import type { ParsedOrder } from "./parser";

const FIELDS = [
  "order_number", "purchase_order_number", "invoice_number", "order_date", "invoice_date", "customer_name", "address_raw",
  "city", "state", "pincode", "sku", "product", "size", "color", "hsn", "payment", "courier", "awb", "pickup_info",
  "shipping_codes", "quantity", "gross_amount", "discount", "taxable_value", "tax_amount", "amount", "page_number", "raw_text",
] as const;
const NUMERIC = new Set(["quantity", "gross_amount", "discount", "taxable_value", "tax_amount", "amount", "page_number"]);

const schema = {
  type: "object",
  additionalProperties: false,
  required: ["orders"],
  properties: {
    orders: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: [...FIELDS],
        properties: Object.fromEntries(FIELDS.map((f) => [f, { type: [NUMERIC.has(f) ? "number" : "string", "null"] }])),
      },
    },
  },
};

const PROMPT = `You read Indian ecommerce shipping labels / tax invoices (Flipkart, Meesho, Amazon). Each page may contain one or more orders.
Return one entry per distinct order. Copy values exactly as printed. If a value is not printed, return null — never guess.
payment must be "PREPAID", "COD" or null. Dates as printed (DD-MM-YYYY, HH:MM AM/PM). page_number is the 1-based PDF page.
raw_text: the visible text of that order's section, transcribed verbatim.`;

export class OcrError extends Error {
  constructor(message: string, public status?: number) { super(message); }
}

export async function ocrPdf(bytes: Uint8Array, filename: string): Promise<ParsedOrder[]> {
  const key = process.env["LOVABLE_API_KEY"];
  if (!key) throw new OcrError("AI reading is not configured");
  const res = await fetch("https://ai.gateway.lovable.dev/v1/responses", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Lovable-API-Key": key, Authorization: `Bearer ${key}`, "X-Lovable-AIG-SDK": "fetch" },
    body: JSON.stringify({
      model: "openai/gpt-6-astra",
      stream: true,
      store: false,
      reasoning: { effort: "low" },
      text: { format: { type: "json_schema", name: "orders", strict: true, schema } },
      input: [{
        role: "user",
        content: [
          { type: "input_file", filename, file_data: `data:application/pdf;base64,${Buffer.from(bytes).toString("base64")}` },
          { type: "input_text", text: PROMPT },
        ],
      }],
    }),
  });
  if (!res.ok || !res.body) {
    const body = await res.text().catch(() => "");
    const why = res.status === 402 ? "AI credits exhausted" : res.status === 429 ? "AI rate limited, try later" : `AI reading failed [${res.status}]`;
    throw new OcrError(`${why}: ${body.slice(0, 200)}`, res.status);
  }
  // Consume SSE stream
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "", out = "", refused = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line.startsWith("data:")) continue;
      const d = line.slice(5).trim();
      if (!d || d === "[DONE]") continue;
      try {
        const ev = JSON.parse(d);
        if (ev.type === "response.output_text.delta") out += ev.delta;
        else if (ev.type === "response.refusal.delta") refused += ev.delta;
        else if (ev.type === "error" || ev.type === "response.failed") throw new OcrError(`AI reading failed: ${JSON.stringify(ev.error ?? ev.response?.error ?? ev).slice(0, 200)}`);
      } catch (e) { if (e instanceof OcrError) throw e; }
    }
  }
  if (refused || !out) throw new OcrError(refused ? "AI declined to read this file" : "AI returned no result");
  const parsed = JSON.parse(out) as { orders: Record<string, any>[] };
  return parsed.orders
    .filter((o) => o["order_number"])
    .map((o) => {
      const pay = String(o["payment"] ?? "").toUpperCase();
      return {
        order_number: String(o["order_number"]).toUpperCase().replace(/\s/g, ""),
        marketplace: /^OD\d/.test(String(o["order_number"])) ? "Flipkart" : /^\d{3}-\d{7}-\d{7}$/.test(String(o["order_number"]).trim()) ? "Amazon" : "Unknown",
        invoice_number: o["invoice_number"], order_date: null, invoice_date: null,
        awb: o["awb"], courier: o["courier"], route_code: null,
        payment: pay === "COD" ? "COD" : pay === "PREPAID" ? "PREPAID" : "UNKNOWN",
        customer_name: o["customer_name"], address_raw: o["address_raw"], city: o["city"], state: o["state"], pincode: o["pincode"],
        sku: o["sku"], product: o["product"], quantity: o["quantity"] ?? 1, amount: o["amount"],
        purchase_order_number: o["purchase_order_number"], size: o["size"], color: o["color"], hsn: o["hsn"],
        gross_amount: o["gross_amount"], discount: o["discount"] == null ? null : Math.abs(o["discount"]), taxable_value: o["taxable_value"], tax_amount: o["tax_amount"],
        pickup_info: o["pickup_info"], shipping_codes: [o["shipping_codes"], o["order_date"] && `Order date ${o["order_date"]}`].filter(Boolean).join(" · ") || null,
        raw_pdf_text: o["raw_text"] ?? "", page_number: o["page_number"] ?? 1,
        extraction_method: "OCR", extraction_confidence: 1, extraction_status: "OK", missing_fields: [],
      } as ParsedOrder;
    });
}
