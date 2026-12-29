import {
  BadRequestException,
  Injectable,
  PayloadTooLargeException,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { formatSize, MAX_DOCUMENT_BYTES } from '@qms/shared';
import type { Request, Response } from 'express';
import multer from 'multer';
import { SectorsService } from '../sectors/sectors.service.js';

/** Fichier reçu d'un formulaire multipart (en mémoire : 5 Mo au plus). */
export type UploadedDocument = Express.Multer.File;

/** Nombre de pièces au plus dans une demande (un dossier compte 20 pièces au plus). */
const MAX_FILES = 22;

/** Erreur de multer → message clair pour l'éditeur. */
function translate(err: unknown, label: (code: string) => string): Error {
  if (!(err instanceof multer.MulterError)) return err as Error;
  switch (err.code) {
    case 'LIMIT_FILE_SIZE': {
      const piece = err.field && err.field !== 'file' ? `« ${label(err.field)} » : le fichier` : 'Le fichier';
      return new PayloadTooLargeException(
        `${piece} dépasse la taille maximale de ${formatSize(MAX_DOCUMENT_BYTES)}. ` +
          'Réduisez sa taille (numérisez en qualité standard ou compressez le PDF) puis déposez-le à nouveau.',
      );
    }
    case 'LIMIT_FILE_COUNT':
      return new BadRequestException(`Trop de fichiers : ${MAX_FILES} au plus, un par pièce.`);
    case 'LIMIT_FIELD_VALUE':
    case 'LIMIT_FIELD_COUNT':
    case 'LIMIT_FIELD_KEY':
    case 'LIMIT_PART_COUNT':
      return new BadRequestException('Formulaire trop volumineux.');
    default:
      return new BadRequestException('Le fichier n’a pas pu être reçu. Choisissez-le à nouveau puis réessayez.');
  }
}

/**
 * Lit les fichiers d'un formulaire multipart (`req.files`) et ses champs (`req.body`, avec la
 * notation `admin[email]`). Refuse tout fichier de plus de 5 Mo avant qu'il ne soit entièrement reçu.
 * Une demande qui n'est pas multipart passe telle quelle (sans fichier).
 */
@Injectable()
export class DocumentUploadInterceptor implements NestInterceptor {
  private readonly upload = multer({
    storage: multer.memoryStorage(),
    // Noms de fichiers accentués (navigateurs) : UTF-8.
    defParamCharset: 'utf8',
    limits: { fileSize: MAX_DOCUMENT_BYTES, files: MAX_FILES, fields: 20, fieldSize: 4 * 1024, parts: 50 },
  }).any();

  constructor(private readonly sectors: SectorsService) {}

  async intercept(context: ExecutionContext, next: CallHandler) {
    const http = context.switchToHttp();
    const failure = await new Promise<unknown>((resolve) =>
      this.upload(http.getRequest<Request>(), http.getResponse<Response>(), (err?: unknown) => resolve(err)),
    );
    if (failure) {
      const field = failure instanceof multer.MulterError ? failure.field : undefined;
      const name = field ? await this.sectors.documentLabel(field) : '';
      throw translate(failure, () => name);
    }
    return next.handle();
  }
}

/** Nom de fichier gardé pour le téléchargement : sans chemin ni caractère de contrôle, 200 caractères au plus. */
export function cleanFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? '';
  // eslint-disable-next-line no-control-regex
  const clean = base.replace(/[\u0000-\u001f\u007f"]/g, '').trim().slice(0, 200);
  return clean || 'piece';
}
