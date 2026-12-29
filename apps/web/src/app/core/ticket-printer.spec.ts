import { TestBed } from '@angular/core/testing';
import { TicketPrinter } from './ticket-printer';
import type { TicketReceipt } from './models';

const RECEIPT = {
  id: 't1',
  number: 'C-001',
  serviceName: 'Caisse',
  priority: 'NORMAL',
  peopleAhead: 0,
  estimatedWaitMinutes: 0,
  createdAt: '2026-12-26T23:21:00Z',
} as unknown as TicketReceipt;

describe('Ticket imprimé depuis un navigateur', () => {
  afterEach(() => vi.restoreAllMocks());

  it('petite feuille de 80 mm : le numéro en très grand, l’agence, le service et l’heure, rien d’autre', async () => {
    let printed: HTMLElement | null = null;
    let page = '';
    vi.spyOn(window, 'print').mockImplementation(() => {
      printed = document.querySelector<HTMLElement>('.print-ticket');
      page = [...document.querySelectorAll('style')].map((s) => s.textContent).join('\n');
    });
    await TestBed.inject(TicketPrinter).print(RECEIPT, 'Agence de Kaloum');

    expect(printed).not.toBeNull();
    const ticket = printed! as HTMLElement;
    expect(ticket.querySelector('.number')!.textContent).toBe('C-001');
    expect(ticket.textContent).toContain('Agence de Kaloum');
    expect(ticket.textContent).toContain('Caisse');
    expect(ticket.textContent).not.toContain('devant vous');
    expect(ticket.textContent).not.toContain('attente');
    // Format de page explicite (Chrome ignore « auto » et imprimerait sur A4)
    expect(page).toMatch(/@page\s*\{[^}]*size:\s*80mm\s+\d+mm/);
    // Rien ne reste dans la page après l'impression
    expect(document.querySelector('.print-ticket')).toBeNull();
  });

  it('ticket en anglais : date au format anglais', async () => {
    let text = '';
    vi.spyOn(window, 'print').mockImplementation(() => (text = document.querySelector('.print-ticket')!.textContent!));
    await TestBed.inject(TicketPrinter).print({ ...RECEIPT, serviceName: 'Cash desk' }, 'Agence de Kaloum', 'en');
    const at = new Date(RECEIPT.createdAt);
    expect(text).toContain(at.toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' }));
    expect(text).toContain('Cash desk');
  });

  it('borne Electron : la langue est transmise à l’imprimante thermique', async () => {
    const printTicket = vi.fn().mockResolvedValue(undefined);
    window.qmsKiosk = { printTicket };
    try {
      await TestBed.inject(TicketPrinter).print(RECEIPT, 'Agence de Kaloum', 'en');
      expect(printTicket).toHaveBeenCalledWith(expect.objectContaining({ number: 'C-001', language: 'en' }));
    } finally {
      delete window.qmsKiosk;
    }
  });
});
