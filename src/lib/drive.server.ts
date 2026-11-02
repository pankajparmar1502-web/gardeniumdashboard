// Google Drive (builder connector) — reads only inside the configured root folder (default "ORDER DATA").
const GW = "https://connector-gateway.lovable.dev/google_drive/drive/v3";
const FOLDER = "application/vnd.google-apps.folder";
export { firmOf } from "./firms";

function headers() {
  const a = process.env["LOVABLE_API_KEY"], b = process.env["GOOGLE_DRIVE_API_KEY"];
  if (!a || !b) throw new Error("Google Drive is not connected");
  return { Authorization: `Bearer ${a}`, "X-Connection-Api-Key": b };
}

async function list(q: string) {
  const out: { id: string; name: string; mimeType: string; modifiedTime?: string }[] = [];
  let pageToken: string | undefined;
  do {
    const u = new URL(`${GW}/files`);
    u.searchParams.set("q", q);
    u.searchParams.set("fields", "nextPageToken,files(id,name,mimeType,modifiedTime)");
    u.searchParams.set("pageSize", "1000");
    u.searchParams.set("supportsAllDrives", "true");
    u.searchParams.set("includeItemsFromAllDrives", "true");
    if (pageToken) u.searchParams.set("pageToken", pageToken);
    const r = await fetch(u, { headers: headers() });
    if (!r.ok) throw new Error(`Google Drive request failed [${r.status}]: ${(await r.text()).slice(0, 300)}`);
    const j = await r.json();
    out.push(...j.files);
    pageToken = j.nextPageToken;
  } while (pageToken);
  return out;
}

export type DrivePdf = { id: string; name: string; path: string[] };

/** All PDFs under the root folder, with folder path below the root (e.g. ["2026","OCTOBER","MEESHO","18/10/2026"]). */
export async function listDrivePdfs(rootName: string): Promise<DrivePdf[]> {
  const esc = rootName.trim().replace(/'/g, "\\'");
  const roots = await list(`mimeType='${FOLDER}' and trashed=false and name contains '${esc}'`);
  const root = roots.filter((r) => r.name.trim().toLowerCase() === rootName.trim().toLowerCase());
  if (!root.length) throw new Error(`Drive folder "${rootName}" was not found`);
  const out: DrivePdf[] = [];
  const queue: { id: string; path: string[] }[] = root.map((r) => ({ id: r.id, path: [] }));
  while (queue.length) {
    const cur = queue.shift();
    if (!cur) break;
    for (const f of await list(`'${cur.id}' in parents and trashed=false`)) {
      if (f.mimeType === FOLDER) queue.push({ id: f.id, path: [...cur.path, f.name.trim()] });
      else if (f.mimeType === "application/pdf" || /\.pdf$/i.test(f.name)) out.push({ id: f.id, name: f.name.trim(), path: cur.path });
    }
  }
  return out;
}

export type DriveSheet = { id: string; name: string; path: string[]; modifiedTime: string | null };
/** Folder-name match ignoring case, extra spaces and a plural S ("PAYMENT DATA" = "PAYMENTS DATA  "). */
export const sameFolderName = (a: string, b: string) => { const n = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim().replace(/^payments\b/, "payment"); return n(a) === n(b); };
/** All .xlsx / .zip files under a root folder (payment settlement reports). */
export async function listDriveSheets(rootName: string): Promise<DriveSheet[]> {
  const word = (rootName.trim().split(/\s+/)[0] ?? rootName).replace(/s$/i, "").replace(/'/g, "\\'");
  const roots = (await list(`mimeType='${FOLDER}' and trashed=false and name contains '${word}'`)).filter((r) => sameFolderName(r.name, rootName));
  if (!roots.length) throw new Error(`Drive folder "${rootName}" was not found`);
  const out: DriveSheet[] = []; const queue = roots.map((r) => ({ id: r.id, path: [] as string[] }));
  while (queue.length) {
    const cur = queue.shift(); if (!cur) break;
    for (const f of await list(`'${cur.id}' in parents and trashed=false`)) {
      if (f.mimeType === FOLDER) queue.push({ id: f.id, path: [...cur.path, f.name.trim()] });
      else if (/\.(xlsx?|zip)$/i.test(f.name.trim()) || f.mimeType === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") out.push({ id: f.id, name: f.name.trim(), path: cur.path, modifiedTime: f.modifiedTime ?? null });
    }
  }
  return out;
}

export async function downloadDriveFile(id: string): Promise<Uint8Array> {
  const r = await fetch(`${GW}/files/${id}?alt=media&supportsAllDrives=true`, { headers: headers() });
  if (!r.ok) throw new Error(`Drive download failed [${r.status}]: ${(await r.text()).slice(0, 200)}`);
  return new Uint8Array(await r.arrayBuffer());
}

const title = (s: string) => s.trim().toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
const PLATFORMS: [RegExp, string][] = [[/meesho/i, "Meesho"], [/flipkart/i, "Flipkart"], [/amazon/i, "Amazon"]];

export function platformOf(path: string[], fallback: string): string {
  for (const seg of path) for (const [re, p] of PLATFORMS) if (re.test(seg)) return p;
  return fallback;
}
/** Year = first 4-digit segment; month = segment after it. */
export function yearMonthOf(path: string[]): { year: string | null; month: string | null } {
  const i = path.findIndex((s) => /^\d{4}(-\d{2,4})?$/.test(s.trim()));
  const year = i >= 0 ? path[i] : undefined, month = i >= 0 ? path[i + 1] : undefined;
  return { year: year?.trim() ?? null, month: month ? title(month) : null };
}
