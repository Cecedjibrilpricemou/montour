/**
 * Événements temps réel (Socket.IO) échangés entre le serveur local et les équipements.
 * Salles : `agency:<id>`, `counter:<id>`, `agent:<userId>`, `display:<agencyId>`.
 */
export const RealtimeEvent = {
  /** Serveur → agent : « Une personne vous attend » (slide 3). */
  TICKET_OFFERED: 'ticket.offered',
  /** Serveur → affichages : un numéro est appelé (grand écran + annonce sonore). */
  TICKET_CALLED: 'ticket.called',
  /** Serveur → tous : un ticket a changé d'état. */
  TICKET_UPDATED: 'ticket.updated',
  /** Serveur → agence : file ou guichets modifiés (tableau de bord). */
  QUEUE_CHANGED: 'queue.changed',
  COUNTER_UPDATED: 'counter.updated',
  /** Équipement → serveur : signe de vie et état (papier, bourrage…). */
  DEVICE_HEARTBEAT: 'device.heartbeat',
  DEVICE_ALERT: 'device.alert',
  /** Serveur → hôte : votre visiteur est à l'accueil (ou relance). */
  VISIT_ALERT: 'visit.alert',
  /** Serveur → agence : une visite a changé (écran de l'accueil). */
  VISIT_UPDATED: 'visit.updated',
} as const;
export type RealtimeEvent = (typeof RealtimeEvent)[keyof typeof RealtimeEvent];

/** Contenu de l'appel affiché au grand écran : jamais de nom, seulement le numéro (slide 14). */
export interface TicketCalledPayload {
  ticketId: string;
  number: string;
  counterLabel: string;
  /** Dans la langue du ticket (français si le service n'est pas traduit). */
  serviceName: string;
  /** Couleur du service (lettre sur l'écran d'appel). */
  serviceColor: string;
  /** Langue choisie à la borne : celle de l'annonce. */
  language: string;
  callCount: number;
  calledAt: string;
}
