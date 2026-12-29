import { documentType, MAX_DOCUMENT_BYTES, type UiLanguage } from '@qms/shared';
import { fileSize } from './file-size';
import type { Translate } from './i18n';

/** Premiers octets d'un fichier, pour reconnaître son format à son contenu. */
async function head(file: Blob, n = 8): Promise<Uint8Array> {
  const part = file.slice(0, n);
  if (typeof part.arrayBuffer === 'function') return new Uint8Array(await part.arrayBuffer());
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(part);
  });
}

/**
 * Vérifie le fichier d'une pièce avant de l'envoyer, avec les mêmes règles que le serveur :
 * non vide, 5 Mo au plus, PDF, JPEG ou PNG d'après son contenu. Renvoie la raison du refus, ou null.
 */
export async function documentFileProblem(file: File, t: Translate, lang: UiLanguage): Promise<string | null> {
  if (!file.size) return t('docfile.empty');
  if (file.size > MAX_DOCUMENT_BYTES) {
    const size = fileSize(lang, file.size);
    const max = fileSize(lang, MAX_DOCUMENT_BYTES);
    return t('docfile.tooBig', { size: size === max ? t('docfile.over', { max }) : size, max });
  }
  try {
    if (!documentType(await head(file))) return t('docfile.type');
  } catch {
    return t('docfile.unreadable');
  }
  return null;
}
