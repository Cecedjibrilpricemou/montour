import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrivalGap, formatVisitCode, normalizeVisitCode, VISIT_ANSWERS, visitWaitAllowed } from './index.ts';

test('code de visite : saisi avec ou sans tiret, en minuscules ou avec des espaces', () => {
  assert.equal(normalizeVisitCode(' k7mp-2qxa '), 'K7MP2QXA');
  assert.equal(normalizeVisitCode('K7MP 2QXA'), 'K7MP2QXA');
  assert.equal(formatVisitCode('K7MP2QXA'), 'K7MP-2QXA');
});

test('code de visite : les caractères qui se confondent sont lus comme ceux du code (O→0, I/L→1)', () => {
  assert.equal(normalizeVisitCode('OIL0'), '0110');
});

test('réponses de l’hôte et délais d’attente proposés (slide 7)', () => {
  assert.deepEqual([...VISIT_ANSWERS], ['ACCEPT', 'WAIT', 'REFUSE']);
  assert.ok(visitWaitAllowed(10) && visitWaitAllowed(20) && visitWaitAllowed(30));
  assert.ok(!visitWaitAllowed(15));
});

test('arrivée par rapport à l’heure prévue : à 10 min près « à l’heure », sinon l’avance ou le retard', () => {
  const at = (hhmm: string) => new Date(`2026-12-28T${hhmm}:00Z`);
  assert.equal(arrivalGap(at('12:00'), at('12:08')), 'à l’heure');
  assert.equal(arrivalGap(at('12:00'), at('11:51')), 'à l’heure');
  assert.equal(arrivalGap(at('12:00'), at('10:02')), 'en avance de 1 h 58 min');
  assert.equal(arrivalGap(at('12:00'), at('12:25')), 'en retard de 25 min');
  assert.equal(arrivalGap(at('09:00'), at('11:05')), 'en retard de 2 h 05 min');
});
