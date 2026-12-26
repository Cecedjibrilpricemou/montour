import { InjectionToken } from '@angular/core';

/** Réduit une photo choisie par l'utilisateur ; remplaçable dans les tests. */
export type PhotoResizer = (file: File) => Promise<string>;

/**
 * Recadre la photo au carré (centre) et la réduit à 320 px en JPEG : quelques dizaines de Ko,
 * bien sous la limite de 300 Ko du serveur, quelle que soit la taille de la photo du téléphone.
 */
export async function resizePhoto(file: File, size = 320): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Choisissez une photo (JPEG, PNG ou WebP).');
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Photo illisible sur ce navigateur.');
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.85);
}

export const PHOTO_RESIZER = new InjectionToken<PhotoResizer>('PHOTO_RESIZER', {
  providedIn: 'root',
  factory: () => (file) => resizePhoto(file),
});
