const GATEWAY = "https://connector-gateway.lovable.dev/google_mail/gmail/v1";

export class GmailAuthError extends Error {}

function headers() {
  const lk = process.env["LOVABLE_API_KEY"];
  const gk = process.env["GOOGLE_MAIL_API_KEY"];
  if (!lk || !gk) throw new GmailAuthError("Gmail is not connected (missing connection credentials).");
  return { Authorization: `Bearer ${lk}`, "X-Connection-Api-Key": gk, "Content-Type": "application/json" };
}

async function gm<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${GATEWAY}${path}`, { ...init, headers: { ...headers(), ...(init?.headers ?? {}) } });
  if (!res.ok) {
    const body = await res.text();
    if (res.status === 401 || res.status === 403) throw new GmailAuthError(`Gmail access failed [${res.status}]: ${body.slice(0, 300)}`);
    throw new Error(`Gmail request failed [${res.status}]: ${body.slice(0, 300)}`);
  }
  return res.json() as Promise<T>;
}

type Part = { filename?: string; mimeType?: string; body?: { attachmentId?: string; size?: number }; parts?: Part[] };
type Msg = { id: string; internalDate?: string; payload?: Part & { headers?: { name: string; value: string }[] } };

export type GmailPdf = {
  messageId: string;
  attachmentId: string;
  filename: string;
  from: string | null;
  subject: string | null;
  date: string | null;
};

export async function findLabelId(name: string): Promise<string | null> {
  const r = await gm<{ labels?: { id: string; name: string }[] }>("/users/me/labels");
  const l = r.labels?.find((x) => x.name.toLowerCase() === name.toLowerCase());
  return l?.id ?? null;
}

export async function listLabelMessageIds(labelId: string, maxPages = 5): Promise<string[]> {
  const ids: string[] = [];
  let pageToken: string | undefined;
  for (let p = 0; p < maxPages; p++) {
    const q = new URLSearchParams({ labelIds: labelId, maxResults: "100", q: "has:attachment newer_than:7d" });
    if (pageToken) q.set("pageToken", pageToken);
    const r = await gm<{ messages?: { id: string }[]; nextPageToken?: string }>(`/users/me/messages?${q}`);
    ids.push(...(r.messages ?? []).map((m) => m.id));
    if (!r.nextPageToken) break;
    pageToken = r.nextPageToken;
  }
  return ids;
}

export async function getMessagePdfs(messageId: string): Promise<{ pdfs: GmailPdf[]; ignored: number }> {
  const m = await gm<Msg>(`/users/me/messages/${messageId}?format=full`);
  const h = (n: string) => m.payload?.headers?.find((x) => x.name.toLowerCase() === n)?.value ?? null;
  const pdfs: GmailPdf[] = [];
  let ignored = 0;
  const walk = (p?: Part) => {
    if (!p) return;
    if (p.filename && p.body?.attachmentId) {
      const isPdf = p.mimeType === "application/pdf" || p.filename.toLowerCase().endsWith(".pdf");
      if (isPdf) pdfs.push({ messageId, attachmentId: p.body.attachmentId, filename: p.filename, from: h("from"), subject: h("subject"), date: m.internalDate ? new Date(Number(m.internalDate)).toISOString() : null });
      else ignored++;
    }
    p.parts?.forEach(walk);
  };
  walk(m.payload);
  return { pdfs, ignored };
}

export async function downloadAttachment(messageId: string, attachmentId: string): Promise<Uint8Array> {
  const r = await gm<{ data: string }>(`/users/me/messages/${messageId}/attachments/${attachmentId}`);
  const b64 = r.data.replace(/-/g, "+").replace(/_/g, "/");
  return new Uint8Array(Buffer.from(b64, "base64"));
}

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");
const hdr = (v: string) => (/^[\x00-\x7F]*$/.test(v) ? v : `=?UTF-8?B?${b64(v)}?=`);

export async function sendEmail(to: string, subject: string, html: string): Promise<void> {
  const raw = [`To: ${to}`, `Subject: ${hdr(subject)}`, "MIME-Version: 1.0", 'Content-Type: text/html; charset="UTF-8"', "", html].join("\r\n");
  const enc = b64(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  await gm("/users/me/messages/send", { method: "POST", body: JSON.stringify({ raw: enc }) });
}
