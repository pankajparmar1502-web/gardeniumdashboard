import { cn } from "@/lib/utils";

export const RISK_TEXT: Record<string, string> = {
  RED: "HIGH RISK - MANUAL REVIEW",
  YELLOW: "REVIEW",
  GREEN: "NORMAL",
};

const STYLES: Record<string, string> = {
  RED: "bg-risk-red-soft text-risk-red border-risk-red/30",
  YELLOW: "bg-risk-yellow-soft text-risk-yellow border-risk-yellow/30",
  GREEN: "bg-risk-green-soft text-risk-green border-risk-green/30",
};

export function RiskBadge({ level, short = false }: { level: string; short?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded border px-2 py-0.5 text-[11px] font-semibold tracking-wide", STYLES[level] ?? STYLES["GREEN"])}>
      <span className={cn("h-1.5 w-1.5 rounded-full", level === "RED" ? "bg-risk-red" : level === "YELLOW" ? "bg-risk-yellow" : "bg-risk-green")} />
      {short ? (level === "RED" ? "HIGH RISK" : RISK_TEXT[level]) : RISK_TEXT[level]}
    </span>
  );
}

export const REVIEW_TEXT: Record<string, string> = {
  PENDING: "Pending",
  APPROVED: "Approved to ship",
  ON_HOLD: "On hold",
  CANCEL_RECOMMENDED: "Cancel recommended",
};

export const STATUS_STYLE: Record<string, string> = {
  PROCESSED: "text-risk-green", FAILED: "text-risk-red", DUPLICATE: "text-muted-foreground", IGNORED: "text-risk-yellow",
  PROCESSING: "text-primary", NEW: "text-primary", SUCCESS: "text-risk-green", PARTIAL: "text-risk-yellow", running: "text-primary",
};

export function fmtIST(d: string | null | undefined, withTime = true) {
  if (!d) return "—";
  return new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}) });
}
