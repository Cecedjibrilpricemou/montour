/**
 * Visites et rendez-vous (slides 7 et 8) : l'hôte (tout membre du personnel) annonce son visiteur,
 * qui reçoit une carte avec un QR code ; à l'arrivée, l'hôte est prévenu et répond.
 */

/**
 * - `EXPECTED`  : rendez-vous enregistré, visiteur pas encore arrivé ;
 * - `ARRIVED`   : visiteur à l'accueil, l'hôte n'a pas encore répondu ;
 * - `WAITING`   : l'hôte demande de patienter (10, 20 ou 30 min) ;
 * - `ACCEPTED`  : l'hôte reçoit, l'accueil oriente le visiteur ;
 * - `REFUSED`   : l'hôte refuse ou reporte (motif obligatoire) ;
 * - `LEFT`      : visiteur reparti ; `CANCELLED` : rendez-vous annulé par l'hôte.
 */
export const VISIT_STATUSES = ['EXPECTED', 'ARRIVED', 'WAITING', 'ACCEPTED', 'REFUSED', 'LEFT', 'CANCELLED'] as const;
export type VisitStatus = (typeof VISIT_STATUSES)[number];

/** `INVITED` : annoncé à l'avance par l'hôte ; `WALK_IN` : arrivé sans rendez-vous, sur demande. */
export type VisitKind = 'INVITED' | 'WALK_IN';

export const VISIT_ANSWERS = ['ACCEPT', 'WAIT', 'REFUSE'] as const;
export type VisitAnswer = (typeof VISIT_ANSWERS)[number];

/** Délais « Patienter » proposés à l'hôte. */
export const VISIT_WAIT_MINUTES = [10, 20, 30] as const;
export const visitWaitAllowed = (n: number) => (VISIT_WAIT_MINUTES as readonly number[]).includes(n);

/**
 * Relance de l'hôte qui ne répond pas (minutes). Visiteur arrivé : rappel à l'hôte après 5 min,
 * accueil prévenu après 10 min. Visiteur qu'on fait patienter : rappel dès la fin du délai
 * demandé, accueil prévenu 5 min plus tard.
 */
export const VISIT_FOLLOW_UP = {
  ARRIVED: { remind: 5, escalate: 10 },
  WAITING: { remind: 0, escalate: 5 },
} as const;

/** États où l'hôte peut encore répondre. */
export const VISIT_OPEN_FOR_ANSWER: readonly VisitStatus[] = ['ARRIVED', 'WAITING'];

/** Alphabet du code : chiffres et majuscules, sans O, I ni L (confondus avec 0 et 1). */
export const VISIT_CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const VISIT_CODE_LENGTH = 8;

/** Code saisi ou lu par le lecteur QR : majuscules, sans séparateurs, O→0, I/L→1. */
export function normalizeVisitCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
}

/** « K7MP2QXA » s'affiche « K7MP-2QXA ». */
export function formatVisitCode(code: string): string {
  return code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}

/** « 1 h 05 min », « 25 min ». */
function duration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h} h ${String(m).padStart(2, '0')} min` : `${m} min`;
}

/**
 * Arrivée du visiteur par rapport à l'heure du rendez-vous, pour que l'hôte décide (l'heure ne
 * bloque jamais) : « à l'heure » à 10 minutes près, sinon « en avance de 1 h 58 min » ou
 * « en retard de 25 min ».
 */
export function arrivalGap(scheduledAt: Date, arrivedAt: Date): string {
  const diff = Math.round((arrivedAt.getTime() - scheduledAt.getTime()) / 60_000);
  if (Math.abs(diff) <= 10) return 'à l’heure';
  return diff < 0 ? `en avance de ${duration(-diff)}` : `en retard de ${duration(diff)}`;
}
