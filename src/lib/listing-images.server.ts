import { MAIN_SET, PRODUCT_IMAGES, skuKey, type ImageFirm, type ImageFolder, type ImageFolderIndex, type ImageGallery, type ImageSet, type ProductImage } from './listing-images';

const BASE = 'https://connector-gateway.lovable.dev/google_drive/drive/v3';
const FOLDER = 'application/vnd.google-apps.folder';
// Drive rejects very long queries, so folders are asked for in groups.
export const PARENT_GROUP = 25;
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
export const parentsQuery = (ids: string[]) => `(${ids.map(id => `'${id}' in parents`).join(' or ')})`;
/** Folders directly inside any of the given folders. */
async function foldersIn(parentIds: string[], fetcher: Fetcher) {
  const found: Folder[] = [];
  for (let start = 0; start < parentIds.length; start += PARENT_GROUP) {
    let token: string | undefined;
    do {
      const query = new URLSearchParams({ q: `${parentsQuery(parentIds.slice(start, start + PARENT_GROUP))} and mimeType='${FOLDER}' and trashed=false`, fields: 'nextPageToken,files(id,name,parents)', pageSize: '1000', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true' });
      if (token) query.set('pageToken', token);
      const result = await (await fetcher(`/files?${query}`)).json() as { files?: Folder[]; nextPageToken?: string };
      found.push(...(result.files ?? []));
      token = result.nextPageToken;
    } while (token);
  }
  return found;
}
/** Firm folders under PRODUCT IMAGE and every SKU folder inside them and inside COMMON. Folder names only, no photos. */
export async function imageFolderIndex(fetcher: Fetcher = request): Promise<ImageFolderIndex> {
  const top = await foldersIn([PRODUCT_IMAGES.rootFolderId], fetcher);
  const firms = top.filter(item => item.id !== PRODUCT_IMAGES.commonFolderId).map(item => ({ firm: item.name.trim(), folderId: item.id })).sort((a, b) => a.firm.localeCompare(b.firm));
  const parents = [...firms.map(item => item.folderId), ...(top.some(item => item.id === PRODUCT_IMAGES.commonFolderId) ? [PRODUCT_IMAGES.commonFolderId as string] : [])];
  const folders: ImageFolder[] = [];
  for (const folder of parents.length ? await foldersIn(parents, fetcher) : []) {
    const parentId = folder.parents?.find(id => parents.includes(id));
    if (parentId) folders.push({ id: folder.id, name: folder.name, parentId });
  }
  return { firms, folders };
}
const read = async (id: string) => await (await request(`/files/${encodeURIComponent(id)}?fields=id,name,parents,trashed&supportsAllDrives=true`)).json() as Folder;
// The browser only names folders; Drive decides whether they really are this SKU's folder of a firm under PRODUCT IMAGE.
async function verifyFirm(sku: string, firm: ImageFirm) {
  const [skuFolder, firmFolder] = await Promise.all([read(firm.skuFolderId), read(firm.firmFolderId)]);
  if (firmFolder.trashed || firmFolder.id === PRODUCT_IMAGES.commonFolderId || !firmFolder.parents?.includes(PRODUCT_IMAGES.rootFolderId)) throw new Error('Product images are not set up for this firm');
  if (skuFolder.trashed || skuKey(skuFolder.name) !== skuKey(sku) || !skuFolder.parents?.includes(firm.firmFolderId)) throw new Error(`${firm.firm} / ${sku} folder was moved or removed`);
}
// A moved, renamed or removed COMMON SKU folder only drops the shared photos.
async function commonInPlace(sku: string, folderId: string) {
  const folder = await read(folderId);
  return !folder.trashed && skuKey(folder.name) === skuKey(sku) && Boolean(folder.parents?.includes(PRODUCT_IMAGES.commonFolderId));
}
/** `firm` is null for a SKU that only has common photos so far. */
export async function imageSets(sku: string, firm: ImageFirm | null, commonSkuFolderId: string | null): Promise<ImageGallery> {
  const sets: ImageSet[] = [];
  if (firm) {
    // Recheck on every read: a moved folder must not expose unrelated Drive data.
    await verifyFirm(sku, firm);
    const top = await children(firm.skuFolderId, true);
    sets.push({ name: MAIN_SET, folderId: firm.skuFolderId, images: top.filter(file => file.mimeType !== FOLDER).map(toImage(false)) });
    // One level only: a subfolder is a separate catalog's own photos.
    for (const sub of top.filter(file => file.mimeType === FOLDER)) sets.push({ name: sub.name.trim() || 'Catalog', folderId: sub.id, images: (await children(sub.id, false)).map(toImage(false)) });
  }
  const common = commonSkuFolderId && await commonInPlace(sku, commonSkuFolderId) ? (await children(commonSkuFolderId, false)).map(toImage(true)) : [];
  return { sets: sets.filter(set => set.images.length > 0), common };
}
export async function imageDownload(sku: string, firm: ImageFirm | null, commonSkuFolderId: string | null, id: string) {
  const gallery = await imageSets(sku, firm, commonSkuFolderId);
  const image = [...gallery.sets.flatMap(set => set.images), ...gallery.common].find(file => file.id === id);
  if (!image) throw new Error('Image is not in this SKU folder');
  const response = await request(`/files/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`);
  return { name: image.name, mimeType: image.mimeType, base64: Buffer.from(await response.arrayBuffer()).toString('base64') };
}
