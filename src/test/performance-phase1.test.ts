import { describe, expect, it } from "vitest";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { dispatchDate } from "@/lib/dispatch-report";
import { dispatchScope, orderScopeFilter } from "@/lib/dispatch-scope";
import { readAllPages } from "@/lib/paged-read";
import { installSaveFreshness, performanceQueryDefaults } from "@/lib/query-freshness";

const js = (p: string, flags = "") => new RegExp(p.replaceAll("[[:space:]]", "\\s"), flags);
const row = (drive_path: string | null, drive_month = "December", drive_year = "2026") => ({ id: "a", order_number: "A", drive_path, drive_year, drive_month });
function included(r: ReturnType<typeof row>, from: string, to: string) {
  const scope = dispatchScope(from, to);
  if (!scope) return true;
  return js(scope.datedFolder).test(r.drive_path ?? "") || scope.months.some(m => r.drive_year === String(m.year) && js(m.month, "i").test(r.drive_month) && js(m.dayFolder).test(r.drive_path ?? ""));
}

describe("date-scoped reads preserve dispatch rules", () => {
  it("includes every supported date layout, cross-month dates and bare day folders", () => {
    const rows = [row("2026 / DECEMBER / 3-12-2026 / MEESHO / a.pdf"), row("2026 / DECEMBER / 03/12/2026 / a.pdf"), row("2026 / DECEMBER / 2026.12.03 / a.pdf"), row("2026 / DECEMBER / FLIPKART / 3 / a.pdf"), row("2026 / 12 / AMAZON / 03 / a.pdf", "12"), row("3-12-2026 / a.pdf", "", ""), row("2026 / NOVEMBER / 30-11-2026 / a.pdf", "November")];
    for (const r of rows) {
      const d = dispatchDate(r);
      expect(d).not.toBeNull();
      expect(included(r, "2026-11-27", "2026-12-03")).toBe(true);
    }
  });
  it("does not confuse day 3 with day 13 or another month", () => {
    expect(included(row("2026 / DECEMBER / 13-12-2026 / a.pdf"), "2026-12-03", "2026-12-03")).toBe(false);
    expect(included(row("2026 / NOVEMBER / 3-11-2026 / a.pdf", "November"), "2026-12-03", "2026-12-03")).toBe(false);
    expect(included(row("2026 / DECEMBER / 3-12-2026 / a.pdf"), "2026-12-03", "2026-12-03")).toBe(true);
  });
  it("does not invent dispatch dates for undated files", () => {
    const r = row("2026 / DECEMBER / MEESHO / a.pdf");
    expect(dispatchDate(r)).toBeNull();
    expect(included(r, "2026-12-03", "2026-12-03")).toBe(false);
  });
  it("falls back to full history for Till Date and invalid ranges", () => {
    expect(dispatchScope("2020-01-01", "2026-12-03")).toBeNull();
    expect(dispatchScope("bad", "2026-12-03")).toBeNull();
    expect(dispatchScope("2026-12-03", "2026-12-01")).toBeNull();
    const scope = dispatchScope("2026-12-03", "2026-12-03");
    if (!scope) throw new Error("Missing scope");
    expect(orderScopeFilter(scope)).toContain('drive_month.imatch."^(december|12)$"');
  });
});

describe("complete paginated reads", () => {
  const rows = Array.from({ length: 2500 }, (_, i) => i);
  it("returns every row once, in order, counted or uncounted", async () => {
    for (const count of [2500, null]) expect(await readAllPages(async (from, to) => ({ data: rows.slice(from, to + 1), error: null, count }))).toEqual(rows);
  });
  it("handles exact page multiples and propagates errors", async () => {
    expect(await readAllPages(async (from, to) => ({ data: rows.slice(0, 2000).slice(from, to + 1), error: null, count: 2000 }))).toEqual(rows.slice(0, 2000));
    await expect(readAllPages(async () => ({ data: null, error: new Error("failed") }))).rejects.toThrow("failed");
  });
});

describe("one-minute caching and save freshness", () => {
  it("keeps passive reads for exactly one minute", () => {
    expect(performanceQueryDefaults.staleTime).toBe(60_000);
    expect(performanceQueryDefaults.refetchOnWindowFocus).toBe(false);
  });
  it("refreshes active data and expires inactive orders/payments/returns/inventory after a save", async () => {
    const client = new QueryClient({ defaultOptions: { queries: performanceQueryDefaults } });
    const stop = installSaveFreshness(client);
    for (const key of ["orders", "settlements", "order-returns", "inventory"]) client.setQueryData([key], 1);
    let reads = 0;
    const opts = { queryKey: ["dashboard"], queryFn: async () => ++reads };
    await client.fetchQuery(opts);
    const observer = new QueryObserver(client, opts);
    const unsub = observer.subscribe(() => {});
    await client.invalidateQueries({ queryKey: ["shop-sales"] });
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(client.getQueryData(["dashboard"])).toBe(2);
    for (const key of ["orders", "settlements", "order-returns", "inventory"]) expect(client.getQueryState([key])?.isInvalidated).toBe(true);
    expect(await client.fetchQuery({ queryKey: ["inventory"], queryFn: async () => 42 })).toBe(42);
    unsub(); stop(); client.clear();
  });
});