import { IMAGE_TRIAL, MAIN_SET, trialFirm, type ImageSet, type ProductImage } from './listing-images';

const BASE = 'https://connector-gateway.lovable.dev/google_drive/drive/v3';
const FOLDER = 'application/vnd.google-apps.folder';
type DriveFile = { id: string; name: string; mimeType: string; thumbnailLink?: string };
async function request(path: string) {
  const key = process.env['LOVABLE_API_KEY'], connection = process.env['GOOGLE_DRIVE_API_KEY'];
  if (!key || !connection) throw new Error('Google Drive is not connected');
  const response = await fetch(`${BASE}${path}`, { headers: { Authorization: `Bearer ${key}`, 'X-Connection-Api-Key': connection } });
  if (!response.ok) {
    const body = await response.text();
    console.error(`Drive images failed [${response.status}]: ${body}`);
    throw new Error(`Google Drive request failed [${response.status}]: ${body}`);
  }
  return response;
}
async function children(folderId: string, withFolders: boolean) {
  const files: DriveFile[] = [];
  const kinds = withFolders ? `(mimeType contains 'image/' or mimeType='${FOLDER}')` : `mimeType contains 'image/'`;
  let token: string | undefined;
  do {
    const query = new URLSearchParams({ q: `'${folderId}' in parents and trashed=false and ${kinds}`, fields: 'nextPageToken,files(id,name,mimeType,thumbnailLink)', pageSize: '1000', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true' });
    if (token) query.set('pageToken', token);
    const result = await (await request(`/files?${query}`)).json() as { files?: DriveFile[]; nextPageToken?: string };
    files.push(...(result.files ?? []));
    token = result.nextPageToken;
  } while (token);
  return files.sort((a, b) => a.name.localeCompare(b.name));
}
const toImage = (file: DriveFile): ProductImage => ({ id: file.id, name: file.name, mimeType: file.mimeType, thumbnail: file.thumbnailLink ?? null, viewUrl: `https://drive.google.com/file/d/${file.id}/view` });
export async function trialImageSets(firmName: string): Promise<ImageSet[]> {
  const firm = trialFirm(firmName);
  if (!firm) throw new Error('Images trial is not set up for this firm');
  // Recheck the folder parent: a moved folder must not expose unrelated Drive data.
  const folder = await (await request(`/files/${firm.skuFolderId}?fields=id,parents,trashed&supportsAllDrives=true`)).json() as { parents?: string[]; trashed?: boolean };
  if (folder.trashed || !folder.parents?.includes(firm.firmFolderId)) throw new Error(`${firm.firm} / ${IMAGE_TRIAL.sku} folder was moved or removed`);
  const top = await children(firm.skuFolderId, true);
  const sets: ImageSet[] = [{ name: MAIN_SET, folderId: firm.skuFolderId, images: top.filter(file => file.mimeType !== FOLDER).map(toImage) }];
  // One level only: a subfolder is a separate catalog's photo set.
  for (const sub of top.filter(file => file.mimeType === FOLDER)) sets.push({ name: sub.name.trim() || 'Catalog', folderId: sub.id, images: (await children(sub.id, false)).map(toImage) });
  return sets.filter(set => set.images.length > 0);
}
export async function trialImageDownload(firmName: string, id: string) {
  const image = (await trialImageSets(firmName)).flatMap(set => set.images).find(file => file.id === id);
  if (!image) throw new Error('Image is not in the trial SKU folder');
  const response = await request(`/files/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`);
  return { name: image.name, mimeType: image.mimeType, base64: Buffer.from(await response.arrayBuffer()).toString('base64') };
}
