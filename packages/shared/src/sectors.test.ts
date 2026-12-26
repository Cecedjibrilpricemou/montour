import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SECTORS,
  SECTOR_ICONS,
  SERVICE_ICONS,
  defaultRules,
  documentCode,
  sectorCode,
  CLIENT_DOCUMENTS,
  SECTOR_TEMPLATES,
} from './index.ts';

test('une seule liste : banque, hôpital, clinique, dans l’ordre des menus', () => {
  assert.deepEqual(DEFAULT_SECTORS.map((s) => s.code), ['BANK', 'HOSPITAL', 'CLINIC']);
  assert.deepEqual(DEFAULT_SECTORS.map((s) => s.plural), ['Banques', 'Hôpitaux', 'Cliniques']);
});

test('chaque secteur fourni reprend son modèle (services, règles) et ses pièces', () => {
  for (const s of DEFAULT_SECTORS) {
    const t = SECTOR_TEMPLATES[s.code as keyof typeof SECTOR_TEMPLATES]!;
    assert.equal(s.label, t.label);
    assert.deepEqual(s.services, t.services);
    assert.deepEqual(s.rules, t.rules);
    assert.deepEqual(s.documents, CLIENT_DOCUMENTS[s.code as keyof typeof CLIENT_DOCUMENTS]);
    assert.ok(SECTOR_ICONS.includes(s.icon as never), s.icon);
    assert.match(s.color, /^#[0-9a-f]{6}$/i);
    for (const svc of s.services) assert.ok(SERVICE_ICONS.includes(svc.icon as never), svc.icon);
  }
});

test('code d’un secteur tiré de son nom : majuscules sans accents, mots reliés par _', () => {
  assert.equal(sectorCode('École'), 'ECOLE');
  assert.equal(sectorCode('  Mairie / état civil '), 'MAIRIE_ETAT_CIVIL');
  assert.equal(sectorCode('Télécom’s'), 'TELECOM_S');
  assert.equal(sectorCode('!!!'), '');
});

test('code d’une pièce tiré de son libellé, même règle, 40 caractères au plus', () => {
  assert.equal(documentCode('Autorisation d’ouverture'), 'AUTORISATION_D_OUVERTURE');
  assert.ok(documentCode('x'.repeat(80)).length <= 40);
});

test('règles par défaut d’un nouveau secteur : numéro seul, 30 s, 3 appels, priorités choisies', () => {
  const r = defaultRules({ multiStepJourney: true, priorities: ['ELDERLY', 'EMERGENCY'] });
  assert.equal(r.displayNumberOnly, true);
  assert.equal(r.offerTimeoutSeconds, 30);
  assert.equal(r.maxCalls, 3);
  assert.equal(r.multiStepJourney, true);
  assert.deepEqual(r.priorities, ['NORMAL', 'ELDERLY', 'EMERGENCY']);
  assert.deepEqual(defaultRules().priorities, ['NORMAL', 'ELDERLY', 'DISABLED', 'PREGNANT']);
});
