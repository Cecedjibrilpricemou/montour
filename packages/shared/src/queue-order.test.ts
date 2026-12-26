import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sortQueue, estimateWaitMinutes, type QueueEntry, DEFAULT_PRIORITY_BONUS } from './queue-order.ts';
import { TicketPriority } from './domain.ts';

const NOW = new Date('2026-12-26T10:00:00Z');
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000);
const entry = (id: string, priority: TicketPriority, waited: number): QueueEntry => ({
  id,
  priority,
  createdAt: minutesAgo(waited),
});

test('sans priorité : premier arrivé, premier servi', () => {
  const q = [entry('b', 'NORMAL', 5), entry('a', 'NORMAL', 10), entry('c', 'NORMAL', 1)];
  assert.deepEqual(sortQueue(q, NOW).map((e) => e.id), ['a', 'b', 'c']);
});

test("l'urgence passe toujours devant, même arrivée la dernière", () => {
  const q = [entry('n', 'NORMAL', 120), entry('vip', 'VIP', 60), entry('urg', 'EMERGENCY', 0)];
  assert.equal(sortQueue(q, NOW)[0].id, 'urg');
});

test('plusieurs urgences : entre elles, ordre d\'arrivée', () => {
  const q = [entry('u2', 'EMERGENCY', 1), entry('u1', 'EMERGENCY', 3)];
  assert.deepEqual(sortQueue(q, NOW).map((e) => e.id), ['u1', 'u2']);
});

test('une personne âgée gagne son bonus de minutes', () => {
  const bonus = DEFAULT_PRIORITY_BONUS.ELDERLY;
  // arrivée (bonus - 1) minutes après un client normal : elle passe devant
  const q = [entry('n', 'NORMAL', bonus), entry('old', 'ELDERLY', 1)];
  assert.equal(sortQueue(q, NOW)[0].id, 'old');
});

test('le bonus est borné : un client normal qui attend très longtemps n\'est pas oublié', () => {
  const q = [entry('n', 'NORMAL', 90), entry('vip', 'VIP', 0)];
  assert.equal(sortQueue(q, NOW)[0].id, 'n');
});

test('les bonus peuvent être paramétrés par client', () => {
  const q = [entry('n', 'NORMAL', 10), entry('vip', 'VIP', 0)];
  assert.equal(sortQueue(q, NOW, { ...DEFAULT_PRIORITY_BONUS, VIP: 5 })[0].id, 'n');
  assert.equal(sortQueue(q, NOW, { ...DEFAULT_PRIORITY_BONUS, VIP: 30 })[0].id, 'vip');
});

test('sortQueue ne modifie pas le tableau reçu', () => {
  const q = [entry('b', 'NORMAL', 1), entry('a', 'NORMAL', 2)];
  sortQueue(q, NOW);
  assert.deepEqual(q.map((e) => e.id), ['b', 'a']);
});

test('estimation : 3 personnes devant, 4 min chacune, 1 guichet = 12 min (slide 1)', () => {
  assert.equal(estimateWaitMinutes(3, 4, 1), 12);
});

test('estimation : la charge est répartie entre les guichets ouverts, arrondie au-dessus', () => {
  assert.equal(estimateWaitMinutes(5, 4, 2), 10);
  assert.equal(estimateWaitMinutes(3, 5, 2), 8);
});

test('estimation : aucun guichet ouvert compte comme un seul, personne devant = 0', () => {
  assert.equal(estimateWaitMinutes(2, 5, 0), 10);
  assert.equal(estimateWaitMinutes(0, 5, 3), 0);
});
