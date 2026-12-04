// Product photos live in Drive "PRODUCT IMAGE": one folder per firm plus COMMON, each holding one folder per SKU.
export const PRODUCT_IMAGES = {
  rootFolderId: '1SXhpU_kBRVrxdE3KCZz5ia46YW2_VEl2',
  // Photos every firm and catalog shares; uploaded once per SKU.
  commonFolderId: '1PMl750L9erdVkmauQVaSjwOcVP0Lng7l',
} as const;
export const MAIN_SET = 'Main catalog';
/** A Drive folder belongs to a SKU when the names match with case and spacing ignored. */
export const skuKey = (sku: string) => sku.replace(/\s/g, '').toUpperCase();
export type ImageFirm = { firm: string; firmFolderId: string; skuFolderId: string };
export type ImageFolder = { id: string; name: string; parentId: string };
// Every firm folder and every SKU folder inside the firm folders and COMMON; read once and shared by all Listing Kits.
export type ImageFolderIndex = { firms: { firm: string; folderId: string }[]; folders: ImageFolder[] };
// Firm folders that exist but hold no folder named after the SKU are listed so staff can see why nothing shows.
export type ImageFirms = { firms: ImageFirm[]; withoutFolder: string[]; commonSkuFolderId: string | null };
export function skuSources(index: ImageFolderIndex, sku: string): ImageFirms {
  const key = skuKey(sku);
  const own = index.folders.filter(folder => skuKey(folder.name) === key);
  const firms: ImageFirm[] = [], withoutFolder: string[] = [];
  for (const firm of index.firms) {
    const folder = own.find(item => item.parentId === firm.folderId);
    if (folder) firms.push({ firm: firm.firm, firmFolderId: firm.folderId, skuFolderId: folder.id }); else withoutFolder.push(firm.firm);
  }
  return { firms, withoutFolder, commonSkuFolderId: own.find(item => item.parentId === PRODUCT_IMAGES.commonFolderId)?.id ?? null };
}
export type ProductImage = { id: string; name: string; mimeType: string; thumbnail: string | null; viewUrl: string; common: boolean };
// A firm's own photos: directly in its SKU folder = main set, each subfolder = another catalog.
export type ImageSet = { name: string; folderId: string; images: ProductImage[] };
// Screen shows each catalog's own photos and the common photos once; a catalog's ZIP is its own photos then the common ones.
export type ImageGallery = { sets: ImageSet[]; common: ProductImage[] };
export const imageCount = (gallery: ImageGallery | undefined) => gallery?.sets.reduce((total, set) => total + set.images.length, 0);
export const catalogPhotos = (set: ImageSet, common: ProductImage[]) => [...set.images, ...common];
export function safeImageName(name: string) {
  return name.replace(/[\\/\u0000-\u001f]/g, '_').replace(/^\.+/, '_') || 'product-image';
}
