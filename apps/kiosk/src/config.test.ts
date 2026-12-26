import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kioskUrl, parseConfig } from './config.ts';

const base = {
  serverUrl: 'http://192.168.1.10:3004/',
  agencyId: '01a2b1aa-6cfd-753c-8d04-982dfeee7ddd',
  deviceToken: 'jeton-borne',
};

test('configuration minimale : imprimante absente, mode kiosque par défaut', () => {
  const c = parseConfig(base);
  assert.equal(c.serverUrl, 'http://192.168.1.10:3004');
  assert.deepEqual(c.printer, { type: 'none' });
  assert.equal(c.kiosk, true);
});

test('imprimante réseau (port 9100 par défaut) ou partagée sous Windows', () => {
  assert.deepEqual(parseConfig({ ...base, printer: { type: 'tcp', host: '192.168.1.50' } }).printer, {
    type: 'tcp',
    host: '192.168.1.50',
    port: 9100,
  });
  assert.deepEqual(parseConfig({ ...base, printer: { type: 'file', path: '\\\\localhost\\TM-T20' } }).printer, {
    type: 'file',
    path: '\\\\localhost\\TM-T20',
  });
});

test('configuration invalide : message clair', () => {
  assert.throws(() => parseConfig({ ...base, serverUrl: 'pas une adresse' }), /serverUrl/);
  assert.throws(() => parseConfig({ ...base, deviceToken: '' }), /deviceToken/);
  assert.throws(() => parseConfig({ ...base, agencyId: 'x' }), /agencyId/);
  assert.throws(() => parseConfig({ ...base, printer: { type: 'tcp' } }), /printer.host/);
  assert.throws(() => parseConfig(null), /objet/);
});

test("adresse de la borne : jeton transmis une fois dans l'adresse, puis retiré par la page", () => {
  const url = new URL(kioskUrl(parseConfig(base)));
  assert.equal(url.origin + url.pathname, 'http://192.168.1.10:3004/borne/01a2b1aa-6cfd-753c-8d04-982dfeee7ddd');
  assert.equal(url.searchParams.get('jeton'), 'jeton-borne');
});

test('HTTPS : autorité de l’agence (caFile) seulement avec une adresse https', () => {
  const c = parseConfig({ ...base, serverUrl: 'https://192.168.1.10:3004', caFile: 'C:\\qms\\ca.crt' });
  assert.equal(c.caFile, 'C:\\qms\\ca.crt');
  assert.equal(parseConfig(base).caFile, undefined);
  assert.throws(() => parseConfig({ ...base, caFile: 'ca.crt' }), /caFile.*https/);
});
