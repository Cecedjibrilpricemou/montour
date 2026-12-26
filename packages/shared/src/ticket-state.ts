import { TicketStatus, FINAL_STATUSES } from './domain.ts';

/** Actions qui font évoluer un ticket (slide 3 du cahier des charges). */
export const TicketAction = {
  OFFER: 'OFFER', // le serveur propose le ticket à un agent disponible
  ACCEPT: 'ACCEPT', // l'agent accepte : appel à l'écran et au son
  REJECT: 'REJECT', // l'agent refuse, avec motif et commentaire
  EXPIRE_OFFER: 'EXPIRE_OFFER', // pas de réponse en 30 s : proposé à un autre agent
  RECALL: 'RECALL', // nouvel appel du même numéro
  START: 'START', // le client est au guichet
  CLOSE: 'CLOSE', // service terminé, durée enregistrée
  TRANSFER: 'TRANSFER', // vers un autre service (même ticket, nouvelle étape)
  HOLD: 'HOLD', // mis de côté
  REQUEUE: 'REQUEUE', // remis en file
  NO_SHOW: 'NO_SHOW', // absent
  CANCEL: 'CANCEL',
} as const;
export type TicketAction = (typeof TicketAction)[keyof typeof TicketAction];

const S = TicketStatus;
const A = TicketAction;

const TRANSITIONS: Readonly<Record<TicketStatus, Partial<Record<TicketAction, TicketStatus>>>> = {
  [S.WAITING]: {
    [A.OFFER]: S.OFFERED,
    [A.TRANSFER]: S.WAITING,
    [A.HOLD]: S.ON_HOLD,
    [A.CANCEL]: S.CANCELLED,
  },
  [S.OFFERED]: {
    [A.ACCEPT]: S.CALLED,
    [A.REJECT]: S.WAITING,
    [A.EXPIRE_OFFER]: S.WAITING,
    [A.CANCEL]: S.CANCELLED,
  },
  [S.CALLED]: {
    [A.RECALL]: S.CALLED,
    [A.START]: S.SERVING,
    [A.TRANSFER]: S.WAITING,
    [A.HOLD]: S.ON_HOLD,
    [A.NO_SHOW]: S.NO_SHOW,
    [A.CANCEL]: S.CANCELLED,
  },
  [S.SERVING]: {
    [A.CLOSE]: S.DONE,
    [A.TRANSFER]: S.WAITING,
    [A.HOLD]: S.ON_HOLD,
    [A.CANCEL]: S.CANCELLED,
  },
  [S.ON_HOLD]: { [A.REQUEUE]: S.WAITING, [A.CANCEL]: S.CANCELLED },
  [S.DONE]: {},
  [S.CANCELLED]: {},
  [S.NO_SHOW]: {},
};

export class InvalidTransitionError extends Error {
  readonly from: TicketStatus;
  readonly action: TicketAction;
  constructor(from: TicketStatus, action: TicketAction) {
    super(`Transition interdite : ${action} depuis ${from}`);
    this.from = from;
    this.action = action;
  }
}

/** Calcule le nouvel état, ou lève `InvalidTransitionError`. */
export function nextStatus(from: TicketStatus, action: TicketAction): TicketStatus {
  const to = TRANSITIONS[from][action];
  if (!to) throw new InvalidTransitionError(from, action);
  return to;
}

export function canApply(from: TicketStatus, action: TicketAction): boolean {
  return TRANSITIONS[from][action] !== undefined;
}

/** Actions possibles depuis un état (sert aussi à activer les boutons du poste agent). */
export function allowedActions(from: TicketStatus): TicketAction[] {
  return Object.keys(TRANSITIONS[from]) as TicketAction[];
}

export function isFinal(status: TicketStatus): boolean {
  return FINAL_STATUSES.includes(status);
}
