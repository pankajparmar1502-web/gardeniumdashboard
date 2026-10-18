import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ drive: vi.fn(async () => []), inbox: vi.fn(), send: vi.fn(), from: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: mocks.from } }));
vi.mock("@/lib/drive.server", () => ({ listDrivePdfs: mocks.drive, downloadDriveFile: vi.fn(), firmOf: vi.fn(), platformOf: vi.fn(), yearMonthOf: vi.fn() }));
vi.mock("@/lib/gmail.server", () => ({ sendEmail: mocks.send, findLabelId: mocks.inbox, listLabelMessageIds: mocks.inbox, getMessagePdfs: mocks.inbox, downloadAttachment: mocks.inbox }));
vi.mock("@/lib/ocr.server", () => ({ ocrPdf: vi.fn(), OcrError: Error }));
vi.mock("unpdf", () => ({ extractText: vi.fn(), getDocumentProxy: vi.fn() }));
import { runAnalysis } from "@/lib/pipeline.server";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.from.mockImplementation((table: string) => {
    const data = table === "app_settings" ? { drive_root_folder: "ORDER DATA", risk_rules: {}, report_recipients: "" } : table === "analysis_runs" ? { id: "run-1" } : null;
    const q: Record<string, unknown> = {};
    for (const method of ["select", "insert", "update", "upsert", "delete", "eq", "gte", "order", "range", "in", "not", "neq"]) q[method] = vi.fn(() => q);
    q["single"] = vi.fn(async () => ({ data, error: null }));
    q["maybeSingle"] = vi.fn(async () => ({ data, error: null }));
    q["then"] = (resolve: (value: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(resolve);
    return q;
  });
});
describe("Drive-only order ingestion", () => {
  it.each(["scheduled", "manual"] as const)("%s analysis reads Drive, never Gmail inbox", async (trigger) => {
    const result = await runAnalysis(trigger);
    expect(result.ok).toBe(true);
    expect(mocks.drive).toHaveBeenCalledWith("ORDER DATA");
    expect(mocks.inbox).not.toHaveBeenCalled();
  });
  it("manual uploads do not sync either external source", async () => {
    const result = await runAnalysis("upload", { uploads: [] });
    expect(result.ok).toBe(true);
    expect(mocks.drive).not.toHaveBeenCalled();
    expect(mocks.inbox).not.toHaveBeenCalled();
  });
});