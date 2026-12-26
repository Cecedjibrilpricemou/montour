import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TicketAction, nextStatus, allowedActions, isFinal } from './ticket-state.ts';
import { TicketStatus } from './domain.ts';

test('parcours nominal : borne → proposé → appelé → au guichet → terminé (slide 3)', () => {
  let s: TicketStatus = TicketStatus.WAITING;
  s = nextStatus(s, TicketAction.OFFER);
  assert.equal(s, TicketStatus.OFFERED);
  s = nextStatus(s, TicketAction.ACCEPT);
  assert.equal(s, TicketStatus.CALLED);
  s = nextStatus(s, TicketAction.START);
  assert.equal(s, TicketStatus.SERVING);
  s = nextStatus(s, TicketAction.CLOSE);
  assert.equal(s, TicketStatus.DONE);
  assert.ok(isFinal(s));
});

test("rejet par l'agent : le ticket retourne en file", () => {
  assert.equal(nextStatus(TicketStatus.OFFERED, TicketAction.REJECT), TicketStatus.WAITING);
});

test('pas de réponse de l\'agent en 30 s : le ticket redevient disponible', () => {
  assert.equal(nextStatus(TicketStatus.OFFERED, TicketAction.EXPIRE_OFFER), TicketStatus.WAITING);
});

test('rappel : le ticket reste appelé', () => {
  assert.equal(nextStatus(TicketStatus.CALLED, TicketAction.RECALL), TicketStatus.CALLED);
});

test('absent après 3 appels : mise en attente ou non présenté', () => {
  assert.equal(nextStatus(TicketStatus.CALLED, TicketAction.HOLD), TicketStatus.ON_HOLD);
  assert.equal(nextStatus(TicketStatus.CALLED, TicketAction.NO_SHOW), TicketStatus.NO_SHOW);
  assert.equal(nextStatus(TicketStatus.ON_HOLD, TicketAction.REQUEUE), TicketStatus.WAITING);
});

test('transfert vers un autre service : le même ticket repart en file', () => {
  assert.equal(nextStatus(TicketStatus.SERVING, TicketAction.TRANSFER), TicketStatus.WAITING);
  assert.equal(nextStatus(TicketStatus.CALLED, TicketAction.TRANSFER), TicketStatus.WAITING);
  // accueil, ou agent qui rejette en orientant vers un autre service
  assert.equal(nextStatus(TicketStatus.WAITING, TicketAction.TRANSFER), TicketStatus.WAITING);
});

test('annulation possible depuis tout état non final', () => {
  for (const s of [TicketStatus.WAITING, TicketStatus.OFFERED, TicketStatus.CALLED, TicketStatus.SERVING, TicketStatus.ON_HOLD]) {
    assert.equal(nextStatus(s, TicketAction.CANCEL), TicketStatus.CANCELLED);
  }
});

test('transitions interdites lèvent une erreur', () => {
  assert.throws(() => nextStatus(TicketStatus.WAITING, TicketAction.CLOSE), /interdite/);
  assert.throws(() => nextStatus(TicketStatus.DONE, TicketAction.CANCEL), /interdite/);
  assert.throws(() => nextStatus(TicketStatus.WAITING, TicketAction.ACCEPT), /interdite/);
});

test('un état final ne propose aucune action', () => {
  assert.deepEqual(allowedActions(TicketStatus.DONE), []);
  assert.deepEqual(allowedActions(TicketStatus.CANCELLED), []);
});

test('actions proposées à un agent pour un ticket qui lui est offert', () => {
  assert.deepEqual(
    [...allowedActions(TicketStatus.OFFERED)].sort(),
    [TicketAction.ACCEPT, TicketAction.CANCEL, TicketAction.EXPIRE_OFFER, TicketAction.REJECT].sort(),
  );
});
