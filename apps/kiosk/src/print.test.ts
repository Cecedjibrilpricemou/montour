import { test } from 'node:test';
import assert from 'node:assert/strict';
import { printTicket } from './print.ts';
import type { Printer } from './printer.ts';
import type { PrinterState } from './escpos.ts';

const TICKET = { agencyName: 'A', number: 'C-001', serviceName: 'Caisse', peopleAhead: 0, estimatedWaitMinutes: 0, createdAt: '2026-12-26T10:00:00Z' };
const fake = (state: PrinterState | null) => {
  const writes: Uint8Array[] = [];
  const p: Printer = { write: async (d) => void writes.push(d), status: async () => state };
  return { p, writes };
};

test("imprimante prête, ou papier bientôt épuisé : le ticket part", async () => {
  for (const s of [{ online: true, paper: 'OK' }, { online: true, paper: 'LOW' }] as PrinterState[]) {
    const { p, writes } = fake(s);
    await printTicket(p, TICKET);
    assert.equal(writes.length, 1);
  }
});

test("état illisible (imprimante partagée) : on imprime quand même", async () => {
  const { p, writes } = fake(null);
  await printTicket(p, TICKET);
  assert.equal(writes.length, 1);
});

test("papier épuisé, capot ouvert ou hors ligne : refus, rien n'est envoyé", async () => {
  const cases: [PrinterState, RegExp][] = [
    [{ online: false, paper: 'OUT' }, /papier/i],
    [{ online: false, coverOpen: true, paper: 'OK' }, /capot/i],
    [{ online: false }, /hors ligne/i],
    [{ online: true, paper: 'OK', jam: true }, /bourrage/i],
  ];
  for (const [s, msg] of cases) {
    const { p, writes } = fake(s);
    await assert.rejects(printTicket(p, TICKET), msg);
    assert.equal(writes.length, 0);
  }
});
