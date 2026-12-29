import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SECTOR_TEMPLATES, BANK_TEMPLATE } from './index.ts';

const templates = Object.values(SECTOR_TEMPLATES);

test('les trois secteurs pilotes sont fournis : banque, hôpital, clinique', () => {
  assert.deepEqual(Object.keys(SECTOR_TEMPLATES).sort(), ['BANK', 'CLINIC', 'HOSPITAL']);
});

for (const t of templates) {
  test(`${t.label} : préfixes uniques d'une lettre majuscule`, () => {
    const prefixes = t.services.map((s) => s.prefix);
    assert.equal(new Set(prefixes).size, prefixes.length);
    for (const p of prefixes) assert.match(p, /^[A-Z]$/);
  });

  test(`${t.label} : chaque service a un libellé français et une durée positive`, () => {
    for (const s of t.services) {
      assert.ok(s.name.fr.length > 0);
      assert.ok(s.avgServiceMinutes > 0);
    }
  });

  test(`${t.label} : seul le numéro est affiché, relance à 30 s, 3 appels`, () => {
    assert.equal(t.rules.displayNumberOnly, true);
    assert.equal(t.rules.offerTimeoutSeconds, 30);
    assert.equal(t.rules.maxCalls, 3);
  });
}

test('hôpital et clinique : urgence prioritaire et ticket multi-services', () => {
  for (const t of [SECTOR_TEMPLATES.HOSPITAL!, SECTOR_TEMPLATES.CLINIC!]) {
    assert.ok(t.rules.priorities.includes('EMERGENCY'));
    assert.equal(t.rules.multiStepJourney, true);
  }
});

test('banque : VIP et personnes âgées prioritaires, seuil de 30 000 000 GNF', () => {
  assert.ok(BANK_TEMPLATE.rules.priorities.includes('VIP'));
  assert.ok(BANK_TEMPLATE.rules.priorities.includes('ELDERLY'));
  assert.ok(!BANK_TEMPLATE.rules.priorities.includes('EMERGENCY'));
  assert.equal(BANK_TEMPLATE.rules.highValueThresholdGnf, 30_000_000);
});

test('la borne est l’accueil : aucun modèle ne propose un service « Accueil » à toucher', () => {
  for (const t of Object.values(SECTOR_TEMPLATES)) {
    for (const s of t!.services) {
      assert.notEqual(s.name.fr, 'Accueil', `${t!.sector} propose « Accueil »`);
      assert.notEqual(s.icon, 'reception', `${t!.sector} : pictogramme d’accueil`);
    }
  }
});
