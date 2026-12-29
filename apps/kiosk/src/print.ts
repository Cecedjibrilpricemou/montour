import type { PrintableTicket } from '@qms/shared';
import { encodeTicket } from './escpos.ts';
import type { Printer } from './printer.ts';

/**
 * Imprime un ticket après avoir vérifié l'imprimante : une imprimante sans papier accepte
 * souvent les octets sans rien imprimer. En cas de refus, la page de la borne invite le
 * visiteur à noter son numéro (le ticket reste valable).
 */
export async function printTicket(printer: Printer, ticket: PrintableTicket): Promise<void> {
  const s = await printer.status();
  if (s) {
    if (s.paper === 'OUT') throw new Error('Plus de papier');
    if (s.coverOpen) throw new Error('Capot de l’imprimante ouvert');
    if (s.jam) throw new Error('Bourrage papier');
    if (!s.online) throw new Error('Imprimante hors ligne');
  }
  await printer.write(encodeTicket(ticket));
}
