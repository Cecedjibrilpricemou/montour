import { Injectable } from '@angular/core';
import type { KioskBridge, PrintableTicket, UiLanguage } from '@qms/shared';
import type { TicketReceipt } from './models';

export type { PrintableTicket };

declare global {
  interface Window {
    /** Pont exposé par l'application Electron de la borne (lot 2.7) : impression ESC/POS directe. */
    qmsKiosk?: KioskBridge;
  }
}

/**
 * Impression du ticket. Sur la borne Electron : imprimante thermique en direct (avec coupe).
 * Dans un navigateur ordinaire : impression du navigateur sur une petite feuille de 80 × 45 mm.
 */
@Injectable({ providedIn: 'root' })
export class TicketPrinter {
  async print(r: TicketReceipt, agencyName: string, language: UiLanguage = 'fr'): Promise<void> {
    const t: PrintableTicket = {
      language,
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

  /** Petite feuille de 80 × 45 mm : le numéro domine ; l'attente n'est pas imprimée (elle change aussitôt). */
  private browserPrint(t: PrintableTicket) {
    const page = document.createElement('style');
    page.textContent = '@page { size: 80mm 45mm; margin: 0; }';
    const el = document.createElement('div');
    el.className = 'print-ticket';
    el.style.cssText = 'font-family:sans-serif;text-align:center;width:80mm;padding:3mm 2mm;box-sizing:border-box;line-height:1.15';
    const locale = t.language === 'en' ? 'en-GB' : 'fr-FR';
    const time = new Date(t.createdAt).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' });
    el.innerHTML = `
      <div style="font-size:10pt">${escape(t.agencyName)}</div>
      <div class="number" style="font-size:44pt;font-weight:800;margin:1mm 0">${escape(t.number)}</div>
      <div style="font-size:12pt">${escape(t.serviceName)}</div>
      <div style="font-size:8pt;margin-top:1mm">${time}</div>`;
    document.head.appendChild(page);
    document.body.appendChild(el);
    try {
      window.print();
    } finally {
      el.remove();
      page.remove();
    }
  }
}

function escape(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
