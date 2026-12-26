import { BadRequestException, type ValidationError } from '@nestjs/common';

/** Message affiché quand la saisie est refusée pour une raison qui n'a pas été écrite pour l'utilisateur. */
export const INVALID_INPUT = 'Certaines informations ne sont pas valides. Vérifiez la saisie puis réessayez.';

/** Messages par défaut de class-validator (anglais, noms de propriétés) : à ne pas montrer tels quels. */
const TECHNICAL = /\b(must|should|property|each value|nested|undefined|null)\b/i;

function flatten(errors: ValidationError[], parent = ''): string[] {
  return errors.flatMap((e) => {
    const path = parent ? `${parent}.${e.property}` : e.property;
    return [
      ...Object.values(e.constraints ?? {}).map((m) => (TECHNICAL.test(m) && !m.startsWith(path) ? `${path}: ${m}` : m)),
      ...flatten(e.children ?? [], path),
    ];
  });
}

/**
 * Refus de saisie (400) lisible par l'utilisateur : les messages écrits en français dans les DTO
 * sont gardés ; les messages techniques sont remplacés par une phrase générale. Le détail technique
 * reste dans `details`, pour les intégrateurs et Swagger.
 */
export function validationException(errors: ValidationError[]): BadRequestException {
  const details = flatten(errors);
  const written = [...new Set(details.filter((m) => !TECHNICAL.test(m)))];
  const message = written.length
    ? written.map((m) => (/[.!?]$/.test(m) ? m : `${m}.`)).join(' ')
    : INVALID_INPUT;
  return new BadRequestException({ statusCode: 400, error: 'Bad Request', message, details });
}
