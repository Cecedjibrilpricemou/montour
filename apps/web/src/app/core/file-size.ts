import { formatSize } from '@qms/shared';
import type { UiLanguage } from '@qms/shared';

/** Taille de fichier lisible dans la langue de l'interface : « 5 Mo » en français, « 5 MB » en anglais. */
export function fileSize(lang: UiLanguage, bytes: number): string {
  if (lang === 'fr') return formatSize(bytes);
  if (bytes < 1024) return `${bytes} bytes`;
  const [value, unit] = bytes < 1024 * 1024 ? [bytes / 1024, 'KB'] : [bytes / (1024 * 1024), 'MB'];
  return `${Math.round(value * 10) / 10} ${unit}`;
}
