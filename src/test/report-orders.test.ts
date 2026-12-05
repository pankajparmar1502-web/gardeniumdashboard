import { describe, expect, it, vi } from "vitest";

// Minimal stand-in for the orders table: a date-scoped read can be made to fail.
const db = vi.hoisted(() => ({ rows: [] as { id: string }[], failScoped: false, scopedReads: 0, fullReads: 0 }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => {
      let scoped = false, ids: string[] | null = null;
      const q = {
        select: () => q,
        or: () => { scoped = true; return q; },
        order: () => q,
        in: (_: string, list: string[]) => { ids = list; return Promise.resolve({ data: db.rows.filter((r) => list.includes(r.id)), error: null }); },
        range: (a: number, b: number) => {
          if (scoped) { db.scopedReads++; if (db.failScoped) return Promise.resolve({ data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } }); }
          else db.fullReads++;
          const rows = scoped ? db.rows.filter((r) => r.id.startsWith("in")) : db.rows;
          return Promise.resolve({ data: rows.slice(a, b + 1), error: null, count: rows.length });
        },
      };
      void ids;
      return q;
    },
  },
}));

import { dispatchDate } from "@/lib/dispatch-report";
import { dispatchScope } from "@/lib/dispatch-scope";
import { inDispatchRange } from "@/lib/report-date-filter";
import { linkedOrderIds, mergeOrders, readComplete, readReportOrders, reportOrderFilter } from "@/lib/report-orders";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const js = (p: string, flags = "") => new RegExp(p.replaceAll("[[:space:]]", "\\s"), flags);
type Order = { id: string; order_number: string; drive_path: string | null; drive_year: string; drive_month: string };
/** What the database prefilter keeps in dispatch mode (same expression, JavaScript regex). */
function kept(o: Order, from: string, to: string) {
  const scope = dispatchScope(from, to);
  if (!scope) return true;
  return js(scope.datedFolder).test(o.drive_path ?? "") || scope.months.some((m) => o.drive_year === String(m.year) && js(m.month, "i").test(o.drive_month) && js(m.dayFolder).test(o.drive_path ?? ""));
}
const day = (t: number) => new Date(t).toISOString().slice(0, 10);
/** Every folder layout the app reads a dispatch date from. */
function layouts(date: string): Order[] {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const name = MONTHS[m - 1]!, pad = (n: number) => String(n).padStart(2, "0");
  const o = (drive_path: string, drive_month = name, drive_year = String(y)): Order => ({ id: drive_path, order_number: "A", drive_path, drive_year, drive_month });
  return [
    o(`${y} / ${name.toUpperCase()} / ${d}-${m}-${y} / MEESHO / a.pdf`), o(`${y} / ${name.toUpperCase()} / ${pad(d)}/${pad(m)}/${y} / a.pdf`),
    o(`${y} / ${name.toUpperCase()} / ${pad(d)}.${pad(m)}.${y} / FLIPKART / a.pdf`), o(`${y} / ${name.toUpperCase()} / ${y}-${pad(m)}-${pad(d)} / a.pdf`),
    o(`${y} / ${name.toUpperCase()} / ${y}.${m}.${d} / AMAZON / a.pdf`), o(`${d}-${m}-${y} / a.pdf`, "", ""),
    o(`${y} / ${name.toUpperCase()} / FLIPKART / ${d} / a.pdf`), o(`${y} / ${name.toUpperCase()} / MEESHO / ${pad(d)} / a.pdf`, name.toLowerCase()),
    o(`${y} / ${pad(m)} / AMAZON / ${pad(d)} / a.pdf`, pad(m)), o(`${y} / ${m} / Meesho / ${d} / a.pdf`, String(m)),
  ];
}

describe("Reports date-scoped read never drops an order the report needs", () => {
  it("keeps every dated order of every layout, on both range edges, across month, year and leap-day boundaries", () => {
    const start = Date.parse("2026-01-01T00:00:00Z"), end = Date.parse("2028-03-05T00:00:00Z");
    let checked = 0;
    for (let t = start; t <= end; t += 864e5) {
      const date = day(t);
      for (const o of layouts(date)) {
        expect(dispatchDate(o)).toBe(date);
        for (const span of [1, 7, 31, 62]) for (const [from, to] of [[date, day(t + (span - 1) * 864e5)], [day(t - (span - 1) * 864e5), date]] as const) {
          expect(inDispatchRange(o, from, to)).toBe(true);
          if (!kept(o, from, to)) throw new Error(`dropped ${o.drive_path} for ${from}..${to}`);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(60000);
  });
  it("covers 31 Dec to 1 Jan and 28 Feb to 1 Mar in one range", () => {
    for (const [from, to, dates] of [["2026-12-31", "2027-01-01", ["2026-12-31", "2027-01-01"]], ["2028-02-28", "2028-03-01", ["2028-02-28", "2028-02-29", "2028-03-01"]]] as const)
      for (const date of dates) for (const o of layouts(date)) expect(kept(o, from, to)).toBe(true);
  });
  it("reads complete history for Till date, ranges over 62 days and empty or reversed dates, in both date modes", () => {
    for (const mode of ["dispatch", "order"] as const) {
      expect(reportOrderFilter(mode, "2020-01-01", "2026-12-05")).toBeNull();
      expect(reportOrderFilter(mode, "2026-10-01", "2026-12-05")).toBeNull();
      expect(reportOrderFilter(mode, "", "2026-12-05")).toBeNull();
      expect(reportOrderFilter(mode, "2026-12-05", "2026-12-01")).toBeNull();
    }
  });
});

describe("Dispatch date and Order date stay separate", () => {
  it("Dispatch date mode filters on Drive folders only", () => {
    const f = reportOrderFilter("dispatch", "2026-12-03", "2026-12-03")!;
    expect(f).toContain("drive_path.match");
    expect(f).not.toContain("order_date");
    expect(f).not.toContain("created_at");
  });
  it("Order date mode adds a PDF-date window that contains the whole Asia/Kolkata day", () => {
    const f = reportOrderFilter("order", "2026-12-03", "2026-12-04")!;
    expect(f).toContain("drive_path.match");
    const [a, b] = [...f.matchAll(/order_date\.(?:gte|lte)\."([^"]+)"/g)].map((m) => Date.parse(m[1]!)) as [number, number];
    // The page's exact rule: 3 Dec 00:00:00 IST up to 4 Dec 23:59:59 IST.
    expect(a).toBeLessThanOrEqual(Date.parse("2026-12-02T18:30:00Z"));
    expect(b).toBeGreaterThanOrEqual(Date.parse("2026-12-04T18:29:59Z"));
    expect(f).toContain("and(order_date.is.null,created_at.gte.");
  });
});

describe("Orders needed by the Returns and Exceptions tabs", () => {
  it("picks returns and cancellations by their Asia/Kolkata day", () => {
    const returns = [{ order_id: "r1", returned_at: "2026-12-02T18:30:00Z" }, { order_id: "r2", returned_at: "2026-12-02T18:29:59Z" }, { order_id: "r3", returned_at: "2026-12-03T18:30:00Z" }, { order_id: null, returned_at: "2026-12-03T06:00:00Z" }];
    const exclusions = [{ order_id: "e1", created_at: "2026-12-03T18:29:59Z" }, { order_id: "r1", created_at: "2026-12-03T05:00:00Z" }, { order_id: "e2", created_at: "2026-11-30T05:00:00Z" }];
    expect(linkedOrderIds(returns, exclusions, "2026-12-03", "2026-12-03").sort()).toEqual(["e1", "r1"]);
  });
});

describe("Pagination neither skips nor repeats an order", () => {
  const all = Array.from({ length: 2500 }, (_, i) => ({ id: String(i).padStart(5, "0") }));
  it("merges to one row per order in id order", () => {
    expect(mergeOrders([{ id: "b" }, { id: "a" }], [{ id: "a" }, { id: "c" }]).map((r) => r.id)).toEqual(["a", "b", "c"]);
  });
  it("returns all 2,500 orders once from concurrent pages", async () => {
    const rows = await readComplete(async (a, b) => ({ data: all.slice(a, b + 1), error: null, count: all.length }));
    expect(rows).toEqual(all);
  });
  it("drops an order that shifted onto two pages", async () => {
    const shifted = [...all.slice(0, 1000), all[999]!, ...all.slice(1000)];
    const rows = await readComplete(async (a, b) => ({ data: shifted.slice(a, b + 1), error: null, count: all.length }));
    expect(rows).toEqual(all);
  });
  it("reads again when a page came back short, and fails rather than show a partial report", async () => {
    let calls = 0;
    const flaky = await readComplete(async (a, b) => ({ data: (calls++ < 3 ? all.slice(0, 2400) : all).slice(a, b + 1), error: null, count: all.length }));
    expect(flaky).toEqual(all);
    await expect(readComplete(async (a, b) => ({ data: all.slice(0, 2400).slice(a, b + 1), error: null, count: all.length }))).rejects.toThrow("Orders changed while loading");
  });
});

describe("Reports order read", () => {
  const rows = [{ id: "in-1" }, { id: "in-2" }, { id: "old-1" }, { id: "old-2" }];
  it("reads the orders of the chosen dates plus the older orders a return or cancellation points to", async () => {
    Object.assign(db, { rows, failScoped: false, scopedReads: 0, fullReads: 0 });
    const got = await readReportOrders("dispatch", "2026-12-03", "2026-12-03", async () => ["old-2", "in-1"]);
    expect(got.map((r) => r.id)).toEqual(["in-1", "in-2", "old-2"]);
    expect(db.fullReads).toBe(0);
  });
  it("reads the complete history for Till date", async () => {
    Object.assign(db, { rows, failScoped: false, scopedReads: 0, fullReads: 0 });
    const got = await readReportOrders("dispatch", "2020-01-01", "2026-12-05", async () => []);
    expect(got.map((r) => r.id)).toEqual(["in-1", "in-2", "old-1", "old-2"]);
    expect(db.scopedReads).toBe(0);
  });
  it("falls back to the complete read when the date-scoped read fails", async () => {
    Object.assign(db, { rows, failScoped: true, scopedReads: 0, fullReads: 0 });
    const got = await readReportOrders("order", "2026-12-03", "2026-12-03", async () => []);
    expect(got.map((r) => r.id)).toEqual(["in-1", "in-2", "old-1", "old-2"]);
    expect(db.scopedReads).toBeGreaterThan(0);
  });
});
