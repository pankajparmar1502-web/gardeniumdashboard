import { IMAGE_TRIAL, type ProductImage } from './listing-images';

const BASE = 'https://connector-gateway.lovable.dev/google_drive/drive/v3';
type DriveImage = { id: string; name: string; mimeType: string; thumbnailLink?: string; parents?: string[] };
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
export async function trialImages(): Promise<ProductImage[]> {
  // Recheck the folder parent: a moved folder must not expose unrelated Drive data.
  const folder = await (await request(`/files/${IMAGE_TRIAL.skuFolderId}?fields=id,parents,trashed&supportsAllDrives=true`)).json() as { parents?: string[]; trashed?: boolean };
  if (folder.trashed || !folder.parents?.includes(IMAGE_TRIAL.firmFolderId)) throw new Error('VRIKSHAA / (S) TRBCH folder was moved or removed');
  const images: ProductImage[] = [];
  let token: string | undefined;
  do {
    const query = new URLSearchParams({ q: `'${IMAGE_TRIAL.skuFolderId}' in parents and trashed=false and mimeType contains 'image/'`, fields: 'nextPageToken,files(id,name,mimeType,thumbnailLink)', pageSize: '1000', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true' });
    if (token) query.set('pageToken', token);
    const result = await (await request(`/files?${query}`)).json() as { files?: DriveImage[]; nextPageToken?: string };
    for (const file of result.files ?? []) images.push({ id: file.id, name: file.name, mimeType: file.mimeType, thumbnail: file.thumbnailLink ?? null, viewUrl: `https://drive.google.com/file/d/${file.id}/view` });
    token = result.nextPageToken;
  } while (token);
  return images.sort((a, b) => a.name.localeCompare(b.name));
}
export async function trialImageDownload(id: string) {
  const image = (await trialImages()).find(file => file.id === id);
  if (!image) throw new Error('Image is not in the trial SKU folder');
  const response = await request(`/files/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`);
  return { name: image.name, mimeType: image.mimeType, base64: Buffer.from(await response.arrayBuffer()).toString('base64') };
}