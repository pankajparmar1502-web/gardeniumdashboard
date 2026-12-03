import { describe, expect, it, vi, beforeEach } from "vitest";
import { firmOf, firmForGstin, sellerGstin } from "@/lib/parser";
import { shouldRefreshProvenance } from "@/lib/drive-provenance";
import { dispatchDate, groupDispatch, orderCount } from "@/lib/dispatch-report";

const expected = [
  ["24DHKPP2245A1ZO", "Baghban Mart", 53],
  ["24HJEPP1441Q2ZR", "Vrikshaaa", 26],
  ["24QKNPS8026R1ZS", "Krishivanta", 13],
  ["24EVXPP8276F1ZO", "Evergreen Agro And Gardening Mall", 12],
] as const;
const base = { id: "o1", order_number: "OD338849039869964100", drive_year: "2026", drive_month: "October", drive_platform: "Flipkart", drive_path: "2026 / OCTOBER / FLIPKART / 19/10/2026 / old.pdf" };
const incoming = { ...base, drive_path: "2026 / OCTOBER / 20/10/2026 / FLIPKART / current.pdf" };

describe("Flipkart seller and dispatch rules", () => {
  it.each(expected)("maps GSTIN %s to %s", (gstin, firm) => {
    expect(firmForGstin(sellerGstin(`GSTIN: ${gstin}`))).toBe(firm);
  });
  it("recognizes Vanyora and no longer Green Hub", () => {
    expect(firmOf("Sold By: VANMORA")).toBe("Vanyora");
    expect(firmOf("Van Mora invoice.pdf")).toBe("Vanyora");
    expect(firmOf("VANYORA HUB")).toBe("Vanyora");
    expect(firmForGstin("24HGUPS5972J1ZA")).toBe("Vanyora");
    expect(firmOf("Sold By: Green Hub Garden Store")).toBeNull();
    expect(firmForGstin("UNKNOWN")).toBeNull();
  });
  it("refreshes the previous order to the 20 October dispatch folder", () => {
    expect(shouldRefreshProvenance(base, incoming)).toBe(true);
    expect(dispatchDate(incoming)).toBe("2026-10-20");
  });
  it("never moves a current dispatch back to 19 October or an undated folder", () => {
    expect(shouldRefreshProvenance(incoming, base)).toBe(false);
    expect(shouldRefreshProvenance(incoming, { ...base, drive_path: "2026 / OCTOBER / FLIPKART / old.pdf" })).toBe(false);
  });
  it("allows same-day provenance correction and fills previously missing provenance", () => {
    expect(shouldRefreshProvenance(incoming, { ...incoming, drive_path: incoming.drive_path.replace("current", "corrected") })).toBe(true);
    expect(shouldRefreshProvenance({ ...base, drive_path: null }, incoming)).toBe(true);
  });
  it("keeps all four firm totals and consolidates exactly 104 master orders", () => {
    const rows = expected.flatMap(([seller_gstin, firm, count]) => Array.from({ length: count }, (_, i) => ({
      ...incoming, id: `${firm}${i}`, order_number: `${firm}${i}`, firm, seller_gstin, sku: "SHARED-SKU", quantity: 1,
    })));
    const company = groupDispatch(rows, "sku");
    for (const [, firm, orders] of expected) expect(company.find((g) => g.firm === firm)?.orders).toBe(orders);
    expect(orderCount(rows)).toBe(104);
    expect(groupDispatch(rows, "master")[0]).toMatchObject({ orders: 104, units: 104 });
  });
});

const mocks = vi.hoisted(() => ({ from: vi.fn(), writes: [] as { table: string; value: any }[] }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: mocks.from } }));
vi.mock("unpdf", () => ({ getDocumentProxy: vi.fn(async () => ({})), extractText: vi.fn(async () => ({ text: [
  "OD338849039869964100 COD\nGSTIN: 24QKNPS8026R1ZS\nSKU ID | Description QTY\n1 TEST | Plant 1\nTOTAL QTY: 1",
] })) }));
import { processPdf } from "@/lib/pipeline.server";

beforeEach(() => {
  mocks.writes.length = 0;
  mocks.from.mockImplementation((table: string) => {
    const q: Record<string, any> = {};
    for (const method of ["select", "eq", "in", "limit", "delete", "not"]) q[method] = vi.fn(() => q);
    for (const method of ["update", "insert"]) q[method] = vi.fn((value) => { mocks.writes.push({ table, value }); return q; });
    q["single"] = vi.fn(async () => ({ data: { id: "source1" }, error: null }));
    q["maybeSingle"] = vi.fn(async () => ({ data: { id: "source1" }, error: null }));
    q["then"] = (resolve: (value: unknown) => unknown) => Promise.resolve({ data: table === "orders" ? [{ ...base, seen_count: 2, firm: "Krishivanta", seller_gstin: "24QKNPS8026R1ZS" }] : [{ id: "source1" }], error: null }).then(resolve);
    return q;
  });
});
it("reconciles an already-processed Drive PDF rather than skipping its hash or duplicating the order", async () => {
  const result = await processPdf(new Uint8Array([1]), { source: "drive", filename: "current.pdf", drive_file_id: "drive1", drive_path: ["2026", "OCTOBER", "20/10/2026", "FLIPKART"] }, "run1");
  expect(result).toMatchObject({ status: "PROCESSED", orders: 0 });
  expect(mocks.writes.find((w) => w.table === "orders")?.value).toMatchObject({
    drive_path: incoming.drive_path, drive_year: "2026", drive_month: "October", drive_platform: "Flipkart",
    firm: "Krishivanta", seller_gstin: "24QKNPS8026R1ZS", drive_file_id: "drive1", seen_count: 2,
  });
  expect(mocks.writes.some((w) => w.table === "orders" && Array.isArray(w.value))).toBe(false);
});
import { isRetiredSeller } from "@/lib/firms";
describe("closed seller accounts", () => {
  it("never imports Green Hub Garden Store labels again", () => {
    expect(isRetiredSeller("Sold By: Green Hub Garden Store, Surat")).toBe(true);
    expect(isRetiredSeller("Sold By: Evergreen Agro And Gardening Mall")).toBe(false);
  });
});
