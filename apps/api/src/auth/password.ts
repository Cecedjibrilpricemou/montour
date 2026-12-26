import { randomInt } from 'node:crypto';

/** Sans caractères ambigus (0/O, 1/l/I) : se recopie sans erreur depuis un e-mail. */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';

/** Mot de passe aléatoire (16 caractères, environ 92 bits), tiré par le générateur cryptographique. */
export function generatePassword(length = 16): string {
  return Array.from({ length }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
}
