import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { ValidateBy } from 'class-validator';
import { emailError, GUINEA_PHONE_ERROR, normalizeEmail, normalizeGuineaPhone, normalizePersonName, personNameError } from '@qms/shared';

/**
 * Règles de saisie des DTO, les mêmes que sur les écrans (paquet partagé) : nom d'une personne,
 * adresse e-mail, numéro guinéen. La valeur est d'abord remise en forme, puis vérifiée.
 */

const asString = (fn: (s: string) => string) => ({ value }: { value: unknown }) => (typeof value === 'string' ? fn(value) : value);

/** Prénom et nom, de 2 lettres au moins chacun ; `who` précise le message (« du visiteur »). */
export function PersonName(who?: string) {
  const say = (m: string) => (who ? m.replace('le prénom et le nom', `le prénom et le nom ${who}`).replace(/^Le nom /, `Le nom ${who} `) : m);
  return applyDecorators(
    Transform(asString(normalizePersonName)),
    ValidateBy({
      name: 'personName',
      validator: {
        validate: (v) => typeof v === 'string' && personNameError(v) === null,
        defaultMessage: (args) => say(personNameError(typeof args?.value === 'string' ? args.value : '') ?? 'Indiquez le prénom et le nom.'),
      },
    }),
  );
}

/** Adresse e-mail valide, enregistrée en minuscules. */
export function EmailAddress(message?: string) {
  return applyDecorators(
    Transform(asString(normalizeEmail)),
    ValidateBy({
      name: 'emailAddress',
      validator: {
        validate: (v) => typeof v === 'string' && emailError(v) === null,
        defaultMessage: (args) => message ?? emailError(typeof args?.value === 'string' ? args.value : '') ?? 'Indiquez une adresse e-mail valide.',
      },
    }),
  );
}

const STORED_PHONE = /^\+224 [36]\d{2}-\d{2}-\d{2}-\d{2}$/;

/** Numéro guinéen, avec ou sans +224 ; enregistré « +224 625-45-33-44 ». */
export function GuineaPhone(message = GUINEA_PHONE_ERROR) {
  return applyDecorators(
    Transform(asString((s) => normalizeGuineaPhone(s) ?? s)),
    ValidateBy({
      name: 'guineaPhone',
      validator: { validate: (v) => typeof v === 'string' && STORED_PHONE.test(v), defaultMessage: () => message },
    }),
  );
}
