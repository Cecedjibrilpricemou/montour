import { test } from 'node:test';
import assert from 'node:assert/strict';
import { brandPalette, contrastRatio, isHexColor, DEFAULT_ACCENT } from './index.ts';

test('couleur valide : #rrggbb seulement', () => {
  assert.equal(isHexColor('#C8102E'), true);
  assert.equal(isHexColor('#c8102e'), true);
  assert.equal(isHexColor('c8102e'), false);
  assert.equal(isHexColor('#fff'), false);
  assert.equal(isHexColor('red'), false);
});

test('contraste WCAG : noir sur blanc 21, même couleur 1', () => {
  assert.equal(Math.round(contrastRatio('#000000', '#ffffff')), 21);
  assert.equal(contrastRatio('#123456', '#123456'), 1);
});

test('couleur foncée : texte blanc, la couleur secondaire sert d’accent si elle se lit dessus', () => {
  const p = brandPalette('#c8102e', '#ffffff');
  assert.equal(p.brand, '#c8102e');
  assert.equal(p.brandInk, '#ffffff');
  assert.equal(p.accent, '#ffffff');
  assert.ok(contrastRatio(p.accent, p.accentInk) >= 4.5);
});

test('couleur claire : texte foncé, jamais du blanc illisible', () => {
  const p = brandPalette('#ffd200');
  assert.notEqual(p.brandInk, '#ffffff');
  assert.ok(contrastRatio(p.brand, p.brandInk) >= 4.5);
});

test('accent illisible sur la couleur principale : remplacé par une teinte lisible', () => {
  const p = brandPalette('#0a2a66', '#0b2d6b');
  assert.ok(contrastRatio(p.accent, p.brand) >= 3);
});

test('sans couleur secondaire : jaune de signalisation si lisible, sinon le texte de la marque', () => {
  assert.equal(brandPalette('#13233f').accent, DEFAULT_ACCENT);
  const light = brandPalette('#ffe066');
  assert.ok(contrastRatio(light.accent, light.brand) >= 3);
});

test('survol : un peu plus foncé que la couleur principale', () => {
  const p = brandPalette('#2c55b8');
  assert.notEqual(p.brandHover, p.brand);
  assert.match(p.brandHover, /^#[0-9a-f]{6}$/);
});
