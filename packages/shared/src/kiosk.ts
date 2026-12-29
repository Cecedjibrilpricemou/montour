/**
 * Contrat entre la page de la borne (Angular) et l'application Electron qui l'héberge :
 * la page appelle `window.qmsKiosk.printTicket(ticket)` ; Electron imprime en ESC/POS.
 */
export interface PrintableTicket {
  agencyName: string;
  number: string;
  serviceName: string;
  peopleAhead: number;
  estimatedWaitMinutes: number;
  /** Date ISO de prise du ticket. */
  createdAt: string;
  /** Langue choisie à la borne : celle de la date imprimée (français par défaut). */
  language?: 'fr' | 'en';
}

export interface KioskBridge {
  printTicket(ticket: PrintableTicket): Promise<void>;
}
