/**
 * Règles de saisie communes à toute l'application (API et écrans) : nom d'une personne,
 * adresse e-mail, numéro de téléphone guinéen.
 */

export const PERSON_NAME_MAX = 80;

/** Espaces en trop retirés, apostrophe typographique (’) remplacée par l'apostrophe simple. */
export function normalizePersonName(raw: string): string {
  return raw.replace(/[’ʼ`]/g, "'").replace(/\s+/g, ' ').trim();
}

/** Lettres (accents compris), espaces, traits d'union, apostrophes et points (initiale). */
const NAME_CHARS = /^[\p{L}][\p{L}\p{M}' .-]*$/u;

/**
 * Nom d'une personne : prénom et nom, de 2 lettres au moins chacun (« Mariama Diallo »).
 * Renvoie le message à afficher, ou null si le nom convient.
 */
export function personNameError(raw: string): string | null {
  const name = normalizePersonName(raw);
  if (!name) return 'Indiquez le prénom et le nom.';
  if (!NAME_CHARS.test(name)) return 'Le nom ne peut contenir que des lettres, des espaces, des traits d’union et des apostrophes.';
  if (name.length > PERSON_NAME_MAX) return `Le nom est trop long (${PERSON_NAME_MAX} caractères au plus).`;
  const words = name.split(' ').filter((w) => w.replace(/[^\p{L}]/gu, '').length >= 2);
  if (words.length < 2) return 'Indiquez le prénom et le nom, de 2 lettres au moins chacun (par exemple : Mariama Diallo).';
  return null;
}

/** Adresse en minuscules, sans espaces autour. */
export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

const EMAIL = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)*\.[a-z]{2,}$/i;

/** Renvoie le message à afficher si l'adresse n'est pas une adresse e-mail, sinon null. */
export function emailError(raw: string): string | null {
  const email = normalizeEmail(raw);
  if (!email) return 'Indiquez l’adresse e-mail.';
  if (email.length > 254 || !EMAIL.test(email)) return 'Indiquez une adresse e-mail valide (par exemple : prenom.nom@banque.gn).';
  return null;
}

export const GUINEA_PHONE_ERROR = 'Indiquez un numéro guinéen à 9 chiffres, par exemple 625-45-33-44 (+224 est ajouté automatiquement).';

/** Chiffres du numéro local : sans +224, 00224 ou 224 placés devant un numéro complet. */
function localDigits(raw: string): string {
  let d = raw.replace(/\D/g, '');
  if (d.startsWith('00224')) d = d.slice(5);
  else if (d.startsWith('224') && d.length > 9) d = d.slice(3);
  return d;
}

/**
 * Numéro guinéen enregistré toujours de la même façon : « +224 625-45-33-44 ». Accepté avec ou
 * sans +224 (ou 00224), avec espaces, points ou tirets. 9 chiffres : 6… (mobile) ou 3… (fixe).
 * Renvoie null si ce n'est pas un numéro guinéen.
 */
export function normalizeGuineaPhone(raw: string): string | null {
  const d = localDigits(raw);
  if (!/^[36]\d{8}$/.test(d)) return null;
  return `+224 ${d.slice(0, 3)}-${d.slice(3, 5)}-${d.slice(5, 7)}-${d.slice(7)}`;
}

/** Pendant la saisie : « 625-45-33-44 », tirets placés seuls, 9 chiffres au plus (+224 est affiché à côté). */
export function formatGuineaPhoneInput(raw: string): string {
  const d = localDigits(raw).slice(0, 9);
  return [d.slice(0, 3), d.slice(3, 5), d.slice(5, 7), d.slice(7, 9)].filter(Boolean).join('-');
}
