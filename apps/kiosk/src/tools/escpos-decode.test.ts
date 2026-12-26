import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeTicket } from '../escpos.ts';
import { decodeEscPos } from './escpos-decode.ts';

test('le ticket encodé se relit en texte, accents compris, avec la coupe', () => {
  const bytes = encodeTicket({
    agencyName: 'Agence de Kaloum',
    number: 'C-045',
    serviceName: 'Crédit',
    peopleAhead: 2,
    estimatedWaitMinutes: 8,
    createdAt: '2026-12-26T10:30:00Z',
  });
  const { text, cut } = decodeEscPos(bytes);
  assert.ok(text.includes('Agence de Kaloum'));
  assert.ok(text.includes('[4x] C-045'));
  assert.ok(text.includes('[2x] Crédit'));
  assert.ok(text.includes('2 personnes devant vous'));
  assert.ok(text.includes('Attente estimée : 8 min'));
  assert.equal(cut, true);
});
