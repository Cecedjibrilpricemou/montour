import { HttpErrorResponse } from '@angular/common/http';

export const OFFLINE = 'Le serveur ne répond pas. Vérifiez la connexion puis réessayez.';
export const UNEXPECTED = 'Une erreur inattendue est survenue. Rechargez la page puis réessayez.';

/** Ce que l'utilisateur lit quand le serveur n'a pas donné de raison écrite pour lui. */
const BY_STATUS: Record<number, string> = {
  400: 'Certaines informations ne sont pas valides. Vérifiez la saisie puis réessayez.',
  401: 'Votre session a pris fin. Reconnectez-vous.',
  403: 'Vous n’avez pas l’autorisation de faire cette action.',
  404: 'Élément introuvable : il a peut-être été supprimé entre-temps. Rechargez la page.',
  409: 'Cette action n’est plus possible : la situation a changé entre-temps. Rechargez la page.',
  413: 'Fichier trop volumineux.',
  422: 'Certaines informations ne sont pas valides. Vérifiez la saisie puis réessayez.',
  429: 'Trop de tentatives rapprochées. Patientez un instant puis réessayez.',
};
const SERVER_DOWN = 'Le service est momentanément indisponible. Réessayez dans quelques minutes.';

/** Messages par défaut du serveur ou du navigateur, en anglais. */
const ENGLISH_DEFAULT =
  /^(forbidden resource|forbidden|unauthorized|not found|bad request|too many requests|conflict|payload too large|internal server error|bad gateway|service unavailable|gateway timeout)\.?$/i;

/**
 * Message technique, à ne jamais montrer tel quel : anglais du serveur ou du navigateur, nom de
 * variable de configuration, code d'erreur système, trace, données brutes.
 */
export function isTechnical(message: string): boolean {
  const m = message.trim();
  return (
    !m ||
    m.length > 400 ||
    ENGLISH_DEFAULT.test(m) ||
    /\b(must|should|property|failed|failure|error|\w*exception|cannot|undefined|null|NaN|unexpected|is not|expected|fetch|timeout|ECONN\w*|ETIMEDOUT|ENOTFOUND)\b/i.test(m) ||
    /\b[A-Z][A-Z0-9]+_[A-Z0-9_]+\b(?!\.\w)/.test(m) ||
    /https?:\/\//.test(m) ||
    /[{}<>]|=>|\bat \S+ \(/.test(m)
  );
}

/**
 * Raison d'un échec, à afficher à l'utilisateur : le message du serveur quand il a été écrit pour
 * lui, sinon une phrase claire selon la situation. Jamais de jargon technique.
 */
export function apiMessage(e: unknown, fallback = OFFLINE): string {
  if (e instanceof HttpErrorResponse) {
    if (e.status === 0) return fallback;
    const raw = e.error?.message;
    const m = Array.isArray(raw) ? raw.join(' ') : typeof raw === 'string' ? raw : '';
    if (m && !isTechnical(m)) return m;
    return BY_STATUS[e.status] ?? (e.status >= 500 ? SERVER_DOWN : UNEXPECTED);
  }
  if (e instanceof Error && !isTechnical(e.message)) return e.message;
  return UNEXPECTED;
}
