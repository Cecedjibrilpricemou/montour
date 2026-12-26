import { documentType, formatSize, MAX_DOCUMENT_BYTES } from '@qms/shared';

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
export async function documentFileProblem(file: File): Promise<string | null> {
  if (!file.size) return 'Ce fichier est vide.';
  if (file.size > MAX_DOCUMENT_BYTES) {
    const size = formatSize(file.size);
    const max = formatSize(MAX_DOCUMENT_BYTES);
    return `Fichier trop lourd : ${size === max ? `plus de ${max}` : size}, ${max} au plus. Réduisez sa taille (numérisez en qualité standard ou compressez le PDF).`;
  }
  try {
    if (!documentType(await head(file))) return 'Ce fichier n’est ni un PDF ni une image JPEG ou PNG.';
  } catch {
    return 'Fichier illisible : choisissez-le à nouveau.';
  }
  return null;
}
