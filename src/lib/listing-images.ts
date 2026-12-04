// Trial is deliberately confined to the user's verified firm/SKU folders under Drive "PRODUCT IMAGE".
export const IMAGE_TRIAL = {
  sku: '(S) TRBCH',
  firms: [
    { firm: 'VRIKSHAA', firmFolderId: '1mKEnWnTAM8HOgY-sQRIRQE_RZItbdex6', skuFolderId: '1cwoC1PODDKEVwTnU2XKFwG7nAct93aQY' },
    { firm: 'KRISHIVANTA', firmFolderId: '1nDCnK9psGMiwCkbRzoCwT8wVOTfjBuo7', skuFolderId: '1VnrdcDKyDF8quqAhBFw627vgqaPzncdR' },
  ],
} as const;
export const MAIN_SET = 'Main catalog';
export const trialFirm = (firm: string) => IMAGE_TRIAL.firms.find(item => item.firm === firm);
export const isImageTrialSku = (sku: string) => sku.replace(/\s/g, '').toUpperCase() === IMAGE_TRIAL.sku.replace(/\s/g, '');
export type ProductImage = { id: string; name: string; mimeType: string; thumbnail: string | null; viewUrl: string };
// Photos directly in the SKU folder are the main set; each subfolder (e.g. a second catalog) is its own set.
export type ImageSet = { name: string; folderId: string; images: ProductImage[] };
export const imageCount = (sets: ImageSet[] | undefined) => sets?.reduce((total, set) => total + set.images.length, 0);
export function safeImageName(name: string) {
  return name.replace(/[\\/\u0000-\u001f]/g, '_').replace(/^\.+/, '_') || 'product-image';
}
