// Trial is deliberately confined to the user's verified firm/SKU folders under Drive "PRODUCT IMAGE".
export const IMAGE_TRIAL = {
  sku: '(S) TRBCH',
  // Photos every firm and catalog shares; uploaded once.
  common: { folderId: '1PMl750L9erdVkmauQVaSjwOcVP0Lng7l', skuFolderId: '1w3LRL4pwfgxBXR-YBZf6YDOfct1Rst2I' },
  firms: [
    { firm: 'VRIKSHAA', firmFolderId: '1mKEnWnTAM8HOgY-sQRIRQE_RZItbdex6', skuFolderId: '1cwoC1PODDKEVwTnU2XKFwG7nAct93aQY' },
    { firm: 'KRISHIVANTA', firmFolderId: '1nDCnK9psGMiwCkbRzoCwT8wVOTfjBuo7', skuFolderId: '1VnrdcDKyDF8quqAhBFw627vgqaPzncdR' },
  ],
} as const;
export const MAIN_SET = 'Main catalog';
export const trialFirm = (firm: string) => IMAGE_TRIAL.firms.find(item => item.firm === firm);
export const isImageTrialSku = (sku: string) => sku.replace(/\s/g, '').toUpperCase() === IMAGE_TRIAL.sku.replace(/\s/g, '');
export type ProductImage = { id: string; name: string; mimeType: string; thumbnail: string | null; viewUrl: string; common: boolean };
// A firm's own photos (directly in its SKU folder = main set, each subfolder = another catalog) come first, then the common photos.
export type ImageSet = { name: string; folderId: string; images: ProductImage[] };
export const imageCount = (sets: ImageSet[] | undefined) => sets?.reduce((total, set) => total + set.images.length, 0);
export function withCommon(own: ImageSet[], common: ProductImage[]): ImageSet[] {
  const sets = own.filter(set => set.images.length > 0);
  // No firm photo yet: still show the common photos once.
  const base = sets.length || !common.length ? sets : own.slice(0, 1);
  return base.map(set => ({ ...set, images: [...set.images, ...common] }));
}
export function safeImageName(name: string) {
  return name.replace(/[\\/\u0000-\u001f]/g, '_').replace(/^\.+/, '_') || 'product-image';
}
