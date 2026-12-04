// Trial is deliberately confined to the user's verified firm/SKU folder.
export const IMAGE_TRIAL = {
  firm: 'VRIKSHAA',
  sku: '(S) TRBCH',
  firmFolderId: '1mKEnWnTAM8HOgY-sQRIRQE_RZItbdex6',
  skuFolderId: '1cwoC1PODDKEVwTnU2XKFwG7nAct93aQY',
} as const;
export const isImageTrialSku = (sku: string) => sku.replace(/\s/g, '').toUpperCase() === IMAGE_TRIAL.sku.replace(/\s/g, '');
export type ProductImage = { id: string; name: string; mimeType: string; thumbnail: string | null; viewUrl: string };
export function safeImageName(name: string) {
  return name.replace(/[\\/\u0000-\u001f]/g, '_').replace(/^\.+/, '_') || 'product-image';
}