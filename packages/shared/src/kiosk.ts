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
}

export interface KioskBridge {
  printTicket(ticket: PrintableTicket): Promise<void>;
}
