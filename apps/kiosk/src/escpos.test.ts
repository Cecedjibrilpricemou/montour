import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeText, encodeTicket, parseStatus, STATUS_QUERIES } from './escpos.ts';

const has = (buf: Uint8Array, seq: number[]) => {
  outer: for (let i = 0; i <= buf.length - seq.length; i++) {
    for (let j = 0; j < seq.length; j++) if (buf[i + j] !== seq[j]) continue outer;
    return true;
  }
  return false;
};
const TICKET = {
  agencyName: 'Agence de Kaloum',
  number: 'C-045',
  serviceName: 'Caisse',
  peopleAhead: 3,
  estimatedWaitMinutes: 12,
  createdAt: '2026-12-26T10:30:00Z',
};

test('accents français en page de code CP858 (imprimantes thermiques courantes)', () => {
  assert.deepEqual([...encodeText('éèàçù')], [0x82, 0x8a, 0x85, 0x87, 0x97]);
  assert.deepEqual([...encodeText('Prêt €')], [0x50, 0x72, 0x88, 0x74, 0x20, 0xd5]);
  // caractère inconnu : remplacé, jamais d'octet de commande parasite
  assert.deepEqual([...encodeText('→')], [0x3f]);
});

test('ticket : initialisation, page de code, numéro en très grand, coupe du papier', () => {
  const buf = encodeTicket(TICKET);
  assert.ok(has(buf, [0x1b, 0x40]), 'ESC @ (initialisation)');
  assert.ok(has(buf, [0x1b, 0x74, 19]), 'ESC t 19 (CP858)');
  assert.ok(has(buf, [0x1d, 0x21, 0x33]), 'GS ! : numéro en 4 × 4');
  assert.ok(has(buf, [...encodeText('C-045')]), 'numéro imprimé');
  assert.ok(has(buf, [...encodeText('Caisse')]), 'service imprimé');
  assert.ok(has(buf, [0x1d, 0x56, 0x42]), 'GS V : coupe partielle après avance');
});

test('ticket court : le numéro, l’agence, le service et l’heure, rien d’autre (papier économisé)', () => {
  const buf = encodeTicket(TICKET);
  assert.ok(has(buf, [...encodeText('Agence de Kaloum')]));
  assert.ok(!has(buf, [...encodeText('personnes devant vous')]), 'pas d’attente imprimée : elle change aussitôt');
  assert.ok(!has(buf, [...encodeText('Attente estimée')]));
  assert.ok(!has(buf, [...encodeText('Surveillez')]));
  assert.ok(has(buf, [0x1d, 0x56, 0x42, 1]), 'coupe juste après le texte (1 ligne d’avance)');
});

test('ticket en anglais : date au format anglais ; en français par défaut', () => {
  const at = new Date('2026-12-26T10:30:00Z');
  const fr = at.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
  const en = at.toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' });
  assert.notEqual(fr, en);
  assert.ok(has(encodeTicket(TICKET, at), [...encodeText(fr)]));
  const english = encodeTicket({ ...TICKET, serviceName: 'Cash desk', language: 'en' }, at);
  assert.ok(has(english, [...encodeText(en)]));
  assert.ok(has(english, [...encodeText('Cash desk')]));
});

test('requêtes d’état DLE EOT 1 à 4', () => {
  assert.deepEqual(STATUS_QUERIES.map((q) => [...q]), [
    [0x10, 0x04, 1],
    [0x10, 0x04, 2],
    [0x10, 0x04, 3],
    [0x10, 0x04, 4],
  ]);
});

test('état de l’imprimante : tout va bien', () => {
  assert.deepEqual(parseStatus([0x12, 0x12, 0x12, 0x12]), { online: true, paper: 'OK', coverOpen: false, jam: false });
});

test('papier bientôt épuisé, puis épuisé', () => {
  assert.equal(parseStatus([0x12, 0x12, 0x12, 0x12 | 0x0c]).paper, 'LOW');
  assert.equal(parseStatus([0x12 | 0x08, 0x12 | 0x20, 0x12, 0x12 | 0x60]).paper, 'OUT');
});

test('capot ouvert, bourrage (erreur de coupe)', () => {
  const s = parseStatus([0x12 | 0x08, 0x12 | 0x04, 0x12 | 0x08, 0x12]);
  assert.equal(s.coverOpen, true);
  assert.equal(s.jam, true);
  assert.equal(s.online, false);
});

test('réponse absente ou incomplète : imprimante hors ligne', () => {
  assert.deepEqual(parseStatus([]), { online: false });
  assert.deepEqual(parseStatus([0x12, 0x12]), { online: false });
});
