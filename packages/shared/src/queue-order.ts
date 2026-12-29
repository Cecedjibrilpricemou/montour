import { TicketPriority } from './domain.ts';

export interface QueueEntry {
  id: string;
  priority: TicketPriority;
  createdAt: Date;
}

/**
 * Minutes d'attente « offertes » à chaque priorité.
 * Un ticket ELDERLY arrivé maintenant est traité comme s'il attendait déjà 10 minutes.
 * Le bonus est borné : un client normal qui attend longtemps finit toujours par passer.
 * EMERGENCY ignore ce barème : toujours servie en premier.
 */
export type PriorityBonus = Record<Exclude<TicketPriority, 'EMERGENCY'>, number>;

export const DEFAULT_PRIORITY_BONUS: Readonly<PriorityBonus> = {
  NORMAL: 0,
  ELDERLY: 10,
  DISABLED: 10,
  PREGNANT: 10,
  VIP: 15,
  APPOINTMENT: 20,
};

function score(e: QueueEntry, now: Date, bonus: PriorityBonus): number {
  const waited = (now.getTime() - e.createdAt.getTime()) / 60_000;
  return waited + bonus[e.priority as keyof PriorityBonus];
}

/** Renvoie une copie de la file, triée dans l'ordre de passage. */
export function sortQueue<T extends QueueEntry>(
  entries: readonly T[],
  now: Date = new Date(),
  bonus: PriorityBonus = DEFAULT_PRIORITY_BONUS,
): T[] {
  return [...entries].sort((a, b) => {
    const aUrg = a.priority === 'EMERGENCY';
    const bUrg = b.priority === 'EMERGENCY';
    if (aUrg !== bUrg) return aUrg ? -1 : 1;
    if (!aUrg) {
      const diff = score(b, now, bonus) - score(a, now, bonus);
      if (diff !== 0) return diff;
    }
    return a.createdAt.getTime() - b.createdAt.getTime();
  });
}

/** Attente estimée affichée sur le ticket : personnes devant × durée moyenne ÷ guichets ouverts. */
export function estimateWaitMinutes(peopleAhead: number, avgServiceMinutes: number, openCounters: number): number {
  if (peopleAhead <= 0) return 0;
  return Math.ceil((peopleAhead * avgServiceMinutes) / Math.max(1, openCounters));
}
