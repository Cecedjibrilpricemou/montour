import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { configFromSetup, parsePairingLink, resolveConfigPath } from './setup.ts';

const AGENCY = '0193f1a2-7c4d-7b8e-9f00-123456789abc';

test('lien d’appairage de la borne : adresse du serveur, agence et jeton', () => {
  assert.deepEqual(parsePairingLink(`https://192.168.1.10/borne/${AGENCY}?jeton=abc%2Fdef`), {
    serverUrl: 'https://192.168.1.10',
    agencyId: AGENCY,
    deviceToken: 'abc/def',
  });
  assert.deepEqual(parsePairingLink(`  http://qms.local:3004/borne/${AGENCY}?jeton=tok  `), {
    serverUrl: 'http://qms.local:3004',
    agencyId: AGENCY,
    deviceToken: 'tok',
  });
});

test('lien d’un écran ou lien incomplet : message clair', () => {
  assert.throws(() => parsePairingLink(`http://qms.local/ecran/${AGENCY}?jeton=tok`), /lien de la borne/);
  assert.throws(() => parsePairingLink(`http://qms.local/borne/${AGENCY}`), /jeton/);
  assert.throws(() => parsePairingLink('pas un lien'), /Administration/);
});

test('fichier de configuration : variable, puis dossier commun de la machine, puis dossier de l’utilisateur', () => {
  const dirs = { programData: 'C:\\ProgramData', userData: 'C:\\Users\\borne\\AppData\\Roaming\\QMS Borne' };
  const exists = (set: string[]) => (p: string) => set.includes(p);
  const machine = join(dirs.programData, 'QMS', 'borne', 'config.json');
  const user = join(dirs.userData, 'config.json');
  assert.deepEqual(resolveConfigPath({ ...dirs, env: 'D:\\borne.json', exists: exists([]) }), { read: 'D:\\borne.json', write: 'D:\\borne.json' });
  assert.deepEqual(resolveConfigPath({ ...dirs, exists: exists([machine, user]) }), { read: machine, write: machine });
  assert.deepEqual(resolveConfigPath({ ...dirs, exists: exists([user]) }), { read: user, write: machine });
  assert.deepEqual(resolveConfigPath({ ...dirs, exists: exists([]) }), { read: null, write: machine });
});

test('formulaire de premier démarrage → configuration validée', () => {
  const link = `https://192.168.1.10/borne/${AGENCY}?jeton=tok`;
  assert.deepEqual(configFromSetup({ link, printer: 'tcp', printerHost: '192.168.1.50', printerPort: '9100', caFile: 'C:\\QMS\\ca.crt' }), {
    serverUrl: 'https://192.168.1.10',
    agencyId: AGENCY,
    deviceToken: 'tok',
    printer: { type: 'tcp', host: '192.168.1.50', port: 9100 },
    kiosk: true,
    caFile: 'C:\\QMS\\ca.crt',
  });
  assert.deepEqual(configFromSetup({ link, printer: 'file', printerPath: '\\\\localhost\\TM-T20' }).printer, { type: 'file', path: '\\\\localhost\\TM-T20' });
  assert.deepEqual(configFromSetup({ link, printer: 'none' }).printer, { type: 'none' });
  assert.throws(() => configFromSetup({ link, printer: 'tcp', printerHost: '' }), /imprimante/i);
});
