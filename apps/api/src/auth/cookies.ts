import type { ConfigService } from '@nestjs/config';
import type { CookieOptions } from 'express';

/** Nom du cookie qui porte la session du personnel. */
export const SESSION_COOKIE = 'qms_session';

/** Postes de confiance (code par e-mail) : envoyé seulement aux routes `/api/auth`. */
export const TRUSTED_COOKIE = 'qms_trusted';

/** Lit un cookie dans l'en-tête `Cookie` (sans dépendance : un seul cookie nous intéresse). */
export function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0 || part.slice(0, i).trim() !== name) continue;
    const value = part.slice(i + 1).trim();
    try {
      return decodeURIComponent(value);
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/**
 * Une requête qui modifie quelque chose doit venir de la même origine que le serveur.
 * Le navigateur envoie toujours `Origin` sur un POST/PATCH/PUT/DELETE ; les clients hors
 * navigateur (borne, synchronisation, curl) n'en envoient pas et ne portent pas de cookie
 * de session. Complète SameSite=Strict contre les requêtes forgées (CSRF).
 */
export function sameOrigin(origin: string | undefined, host: string | undefined): boolean {
  if (!origin) return true;
  if (!host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/**
 * Options des cookies du personnel : HttpOnly, SameSite=Strict ; Secure forcé par COOKIE_SECURE,
 * sinon dès que l'API sert elle-même en HTTPS.
 */
export function staffCookie(config: ConfigService, path = '/'): CookieOptions {
  const flag = config.get<string>('COOKIE_SECURE');
  const secure = flag ? flag === 'true' : Boolean(config.get<string>('TLS_CERT_FILE'));
  return { httpOnly: true, sameSite: 'strict', path, secure };
}
