import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deviceProblems, isOnline, HEARTBEAT_INTERVAL_SECONDS, OFFLINE_AFTER_SECONDS } from './device.ts';

test('imprimante en ordre : aucun problème', () => {
  assert.deepEqual(deviceProblems({ printer: { paper: 'OK', jam: false, coverOpen: false, online: true } }), []);
});

test('fin de papier, bourrage, capot ouvert, imprimante hors ligne (slide 12)', () => {
  assert.deepEqual(
    deviceProblems({ printer: { paper: 'OUT', jam: true, coverOpen: true, online: false } }).sort(),
    ['COVER_OPEN', 'PAPER_JAM', 'PAPER_OUT', 'PRINTER_OFFLINE'].sort(),
  );
});

test('papier bientôt épuisé : alerte préventive', () => {
  assert.deepEqual(deviceProblems({ printer: { paper: 'LOW' } }), ['PAPER_LOW']);
});

test('équipement sans imprimante (écran) : rien à signaler', () => {
  assert.deepEqual(deviceProblems({}), []);
  assert.deepEqual(deviceProblems(null), []);
});

test('hors ligne après plusieurs signes de vie manqués', () => {
  const now = new Date('2026-12-26T10:00:00Z');
  assert.ok(OFFLINE_AFTER_SECONDS >= HEARTBEAT_INTERVAL_SECONDS * 3);
  assert.equal(isOnline(new Date(now.getTime() - 10_000), now), true);
  assert.equal(isOnline(new Date(now.getTime() - (OFFLINE_AFTER_SECONDS + 1) * 1000), now), false);
  assert.equal(isOnline(null, now), false);
});
