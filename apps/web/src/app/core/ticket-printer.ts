import { Injectable } from '@angular/core';
import type { TicketReceipt } from './models';

/** Contenu imprimé sur le ticket de 80 mm. */
export interface PrintableTicket {
  agencyName: string;
  number: string;
  serviceName: string;
  peopleAhead: number;
  estimatedWaitMinutes: number;
  createdAt: string;
}

declare global {
  interface Window {
    /** Pont exposé par l'application Electron de la borne (lot 2.7) : impression ESC/POS directe. */
    qmsKiosk?: { printTicket(ticket: PrintableTicket): Promise<void> };
  }
}

/**
 * Impression du ticket. Sur la borne Electron : imprimante thermique en direct (avec coupe).
 * Dans un navigateur ordinaire : impression du navigateur au format 80 mm.
 */
@Injectable({ providedIn: 'root' })
export class TicketPrinter {
  async print(r: TicketReceipt, agencyName: string): Promise<void> {
    const t: PrintableTicket = {
      agencyName,
      number: r.number,
      serviceName: r.serviceName,
      peopleAhead: r.peopleAhead,
      estimatedWaitMinutes: r.estimatedWaitMinutes,
      createdAt: r.createdAt,
    };
    if (window.qmsKiosk) return window.qmsKiosk.printTicket(t);
    this.browserPrint(t);
  }

  private browserPrint(t: PrintableTicket) {
    const el = document.createElement('div');
    el.className = 'print-ticket';
    el.style.cssText = 'font-family:sans-serif;text-align:center;width:72mm';
    const time = new Date(t.createdAt).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
    el.innerHTML = `
      <div style="font-size:12pt">${escape(t.agencyName)}</div>
      <div style="font-size:40pt;font-weight:800;margin:4mm 0">${escape(t.number)}</div>
      <div style="font-size:14pt">${escape(t.serviceName)}</div>
      <div style="font-size:11pt;margin-top:3mm">${t.peopleAhead} personne(s) devant vous · attente ${t.estimatedWaitMinutes} min</div>
      <div style="font-size:9pt;margin-top:3mm">${time}</div>`;
    document.body.appendChild(el);
    window.print();
    el.remove();
  }
}

function escape(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
