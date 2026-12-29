import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  emailError,
  formatGuineaPhoneInput,
  GUINEA_PHONE_ERROR,
  normalizeEmail,
  normalizeGuineaPhone,
  normalizePersonName,
  personNameError,
} from './index.ts';

test('nom : prénom et nom, 2 lettres au moins chacun ; accents, traits d’union et apostrophes acceptés', () => {
  for (const ok of ['Mariama Diallo', 'Alpha Bah', "N'Faly Kouyaté", 'Aïssatou Hinata Seck', 'Jean-Pierre Camara', 'Mamadou A. Diallo', 'Fatoumata Binta Sy'])
    assert.equal(personNameError(ok), null, ok);
  assert.match(personNameError('')!, /Indiquez le prénom et le nom/);
  assert.match(personNameError('Mariama')!, /prénom et le nom.*2 lettres/);
  assert.match(personNameError('M Diallo')!, /prénom et le nom.*2 lettres/);
  assert.match(personNameError('Agent 1')!, /lettres/);
  assert.match(personNameError('Mariama <script>')!, /lettres/);
  assert.match(personNameError('A'.repeat(41) + ' ' + 'B'.repeat(40))!, /80 caractères/);
});

test('nom : espaces en trop retirés, apostrophe typographique unifiée', () => {
  assert.equal(normalizePersonName('  Mariama   Diallo '), 'Mariama Diallo');
  assert.equal(normalizePersonName('N’Faly  Kouyaté'), "N'Faly Kouyaté");
});

test('e-mail : une vraie adresse, en minuscules', () => {
  assert.equal(normalizeEmail('  Alpha.Bah@Banque.GN '), 'alpha.bah@banque.gn');
  assert.equal(emailError('alpha.bah@banque.gn'), null);
  for (const bad of ['', 'alpha', 'alpha@', 'alpha@banque', '@banque.gn', 'alpha bah@banque.gn', 'alpha@banque.g'])
    assert.ok(emailError(bad), bad);
});

test('téléphone guinéen : 9 chiffres (6… mobile, 3… fixe), +224 ajouté, tirets entre les groupes', () => {
  const want = '+224 625-45-33-44';
  for (const raw of ['625453344', '625-45-33-44', '625 45 33 44', '+224 625 45 33 44', '+224625453344', '00224 625 45 33 44', '224625453344', '(+224) 625.45.33.44'])
    assert.equal(normalizeGuineaPhone(raw), want, raw);
  assert.equal(normalizeGuineaPhone('302 12 34 56'), '+224 302-12-34-56');
  for (const bad of ['', '62545334', '6254533441', '525453344', '+33 6 12 34 56 78', 'abc'])
    assert.equal(normalizeGuineaPhone(bad), null, bad);
  assert.match(GUINEA_PHONE_ERROR, /625-45-33-44/);
});

test('téléphone, pendant la saisie : les tirets se placent seuls ; +224 collé est retiré du champ', () => {
  assert.equal(formatGuineaPhoneInput('6'), '6');
  assert.equal(formatGuineaPhoneInput('6254'), '625-4');
  assert.equal(formatGuineaPhoneInput('62545'), '625-45');
  assert.equal(formatGuineaPhoneInput('625453344'), '625-45-33-44');
  assert.equal(formatGuineaPhoneInput('6254533449999'), '625-45-33-44');
  assert.equal(formatGuineaPhoneInput('+224 625 45 33 44'), '625-45-33-44');
  assert.equal(formatGuineaPhoneInput('00224625453344'), '625-45-33-44');
  assert.equal(formatGuineaPhoneInput('625-45-'), '625-45');
});
