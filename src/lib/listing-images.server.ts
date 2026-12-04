import { IMAGE_TRIAL, MAIN_SET, isImageTrialSku, type ImageFirm, type ImageFirms, type ImageGallery, type ImageSet, type ProductImage } from './listing-images';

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
const toImage = (common: boolean) => (file: DriveFile): ProductImage => ({ id: file.id, name: file.name, mimeType: file.mimeType, thumbnail: file.thumbnailLink ?? null, viewUrl: `https://drive.google.com/file/d/${file.id}/view`, common });
type Folder = { id: string; name: string; parents?: string[]; trashed?: boolean };
type Fetcher = (path: string) => Promise<Response>;
async function inPlace(folderId: string, parentId: string) {
  const folder = await (await request(`/files/${folderId}?fields=id,parents,trashed&supportsAllDrives=true`)).json() as { parents?: string[]; trashed?: boolean };
  return !folder.trashed && Boolean(folder.parents?.includes(parentId));
}
async function folders(q: string, fetcher: Fetcher) {
  const found: Folder[] = [];
  let token: string | undefined;
  do {
    const query = new URLSearchParams({ q: `${q} and mimeType='${FOLDER}' and trashed=false`, fields: 'nextPageToken,files(id,name,parents)', pageSize: '1000', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true' });
    if (token) query.set('pageToken', token);
    const result = await (await fetcher(`/files?${query}`)).json() as { files?: Folder[]; nextPageToken?: string };
    found.push(...(result.files ?? []));
    token = result.nextPageToken;
  } while (token);
  return found;
}
/** Firm folders under PRODUCT IMAGE that hold a folder named after the trial SKU (case and spacing ignored). */
export async function trialFirms(fetcher: Fetcher = request): Promise<ImageFirms> {
  const word = IMAGE_TRIAL.sku.split(/\s+/).pop() ?? IMAGE_TRIAL.sku;
  const [firmFolders, skuFolders] = await Promise.all([folders(`'${IMAGE_TRIAL.rootFolderId}' in parents`, fetcher), folders(`name contains '${word.replace(/['\\]/g, '')}'`, fetcher)]);
  const firms: ImageFirm[] = [], withoutFolder: string[] = [];
  for (const folder of firmFolders.filter(item => item.id !== IMAGE_TRIAL.common.folderId).sort((a, b) => a.name.localeCompare(b.name))) {
    const sku = skuFolders.find(item => isImageTrialSku(item.name) && item.parents?.includes(folder.id));
    if (sku) firms.push({ firm: folder.name.trim(), firmFolderId: folder.id, skuFolderId: sku.id }); else withoutFolder.push(folder.name.trim());
  }
  return { firms, withoutFolder };
}
// The browser only names folders; Drive decides whether they really are a firm's SKU folder under PRODUCT IMAGE.
async function verifyFirm(firm: ImageFirm) {
  const read = async (id: string) => await (await request(`/files/${encodeURIComponent(id)}?fields=id,name,parents,trashed&supportsAllDrives=true`)).json() as Folder;
  const [skuFolder, firmFolder] = await Promise.all([read(firm.skuFolderId), read(firm.firmFolderId)]);
  if (firmFolder.trashed || firmFolder.id === IMAGE_TRIAL.common.folderId || !firmFolder.parents?.includes(IMAGE_TRIAL.rootFolderId)) throw new Error('Images trial is not set up for this firm');
  if (skuFolder.trashed || !isImageTrialSku(skuFolder.name) || !skuFolder.parents?.includes(firm.firmFolderId)) throw new Error(`${firm.firm} / ${IMAGE_TRIAL.sku} folder was moved or removed`);
}
export async function trialImageSets(firm: ImageFirm): Promise<ImageGallery> {
  // Recheck on every read: a moved folder must not expose unrelated Drive data.
  await verifyFirm(firm);
  const top = await children(firm.skuFolderId, true);
  const sets: ImageSet[] = [{ name: MAIN_SET, folderId: firm.skuFolderId, images: top.filter(file => file.mimeType !== FOLDER).map(toImage(false)) }];
  // One level only: a subfolder is a separate catalog's own photos.
  for (const sub of top.filter(file => file.mimeType === FOLDER)) sets.push({ name: sub.name.trim() || 'Catalog', folderId: sub.id, images: (await children(sub.id, false)).map(toImage(false)) });
  // A moved or removed COMMON folder only drops the shared photos.
  const common = await inPlace(IMAGE_TRIAL.common.skuFolderId, IMAGE_TRIAL.common.folderId) ? (await children(IMAGE_TRIAL.common.skuFolderId, false)).map(toImage(true)) : [];
  return { sets: sets.filter(set => set.images.length > 0), common };
}
export async function trialImageDownload(firm: ImageFirm, id: string) {
  const gallery = await trialImageSets(firm);
  const image = [...gallery.sets.flatMap(set => set.images), ...gallery.common].find(file => file.id === id);
  if (!image) throw new Error('Image is not in the trial SKU folder');
  const response = await request(`/files/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`);
  return { name: image.name, mimeType: image.mimeType, base64: Buffer.from(await response.arrayBuffer()).toString('base64') };
}
