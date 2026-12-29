import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allowPermission } from './permissions.ts';

const SERVER = 'http://192.168.1.10:3004';

test('caméra seule, pour la page du serveur de l’agence (QR code des rendez-vous)', () => {
  assert.equal(allowPermission('media', `${SERVER}/borne/a1`, SERVER, ['video']), true);
});

test('micro, ou caméra avec micro : refusés', () => {
  assert.equal(allowPermission('media', `${SERVER}/borne/a1`, SERVER, ['audio']), false);
  assert.equal(allowPermission('media', `${SERVER}/borne/a1`, SERVER, ['video', 'audio']), false);
  assert.equal(allowPermission('media', `${SERVER}/borne/a1`, SERVER, []), false);
});

test('autre adresse que le serveur configuré : refusé', () => {
  assert.equal(allowPermission('media', 'http://192.168.1.99:3004/borne/a1', SERVER, ['video']), false);
  assert.equal(allowPermission('media', 'not a url', SERVER, ['video']), false);
});

test('toute autre permission : refusée (géolocalisation, notifications, presse-papiers…)', () => {
  for (const p of ['geolocation', 'notifications', 'clipboard-read', 'midi', 'openExternal'])
    assert.equal(allowPermission(p, `${SERVER}/borne/a1`, SERVER, ['video']), false);
});
