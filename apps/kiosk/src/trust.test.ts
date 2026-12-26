import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServerTrust } from './trust.ts';

// Certificats factices des tests de l'API (scripts/tls/creer-certificats.sh).
const TLS = join(import.meta.dirname, '../../api/test/tls');
const read = (f: string) => readFileSync(join(TLS, f), 'utf8');
const ca = read('ca.crt');
const server = read('server.crt');

test('accepte le certificat du serveur de l’agence, signé par son autorité', () => {
  const trust = createServerTrust(ca, 'https://127.0.0.1:3004');
  assert.equal(trust('127.0.0.1', server), 'accept');
});

test('autre autorité, autre adresse, certificat d’autorité : vérification normale du système', () => {
  const trust = createServerTrust(ca, 'https://127.0.0.1:3004');
  assert.equal(trust('127.0.0.1', read('autre/server.crt')), 'default');
  assert.equal(trust('192.168.1.99', server), 'default');
  assert.equal(trust('127.0.0.1', ca), 'default');
});

test('certificat expiré ou pas encore valable : vérification normale', () => {
  const trust = createServerTrust(ca, 'https://127.0.0.1:3004');
  assert.equal(trust('127.0.0.1', server, new Date('2100-01-01')), 'default');
  assert.equal(trust('127.0.0.1', server, new Date('2000-01-01')), 'default');
});

test('nom d’hôte : le certificat doit le couvrir', () => {
  const trust = createServerTrust(ca, 'https://localhost:3004');
  assert.equal(trust('localhost', server), 'accept');
});

test('autorité illisible : message clair', () => {
  assert.throws(() => createServerTrust('pas un certificat', 'https://127.0.0.1:3004'), /autorité/i);
});
