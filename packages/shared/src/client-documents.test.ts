import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CLIENT_DOCUMENTS,
  DOCUMENT_TYPES,
  MAX_DOCUMENT_BYTES,
  clientDocuments,
  documentType,
  formatSize,
  missingDocuments,
  unknownDocuments,
} from './client-documents.ts';
import { SECTOR_TEMPLATES } from './templates/index.ts';

test('chaque secteur proposé à la création a sa liste de pièces', () => {
  for (const sector of Object.keys(SECTOR_TEMPLATES)) {
    assert.ok(clientDocuments(sector).length > 0, sector);
  }
});

test('codes uniques dans chaque liste, libellé et précision renseignés', () => {
  for (const [sector, docs] of Object.entries(CLIENT_DOCUMENTS)) {
    const codes = docs!.map((d) => d.code);
    assert.equal(new Set(codes).size, codes.length, sector);
    for (const d of docs!) assert.ok(d.label.length > 3 && d.hint.length > 3, `${sector} ${d.code}`);
  }
});

test('partout : représentant légal, désignation de l’administrateur, contrat', () => {
  for (const docs of Object.values(CLIENT_DOCUMENTS)) {
    const required = docs!.filter((d) => d.required).map((d) => d.code);
    for (const code of ['ID_REPRESENTANT', 'DESIGNATION_ADMIN', 'CONTRAT']) assert.ok(required.includes(code), code);
  }
});

test('pièces propres au secteur : agrément BCRG (banque), autorisation de la Santé (clinique)', () => {
  assert.ok(clientDocuments('BANK').some((d) => d.code === 'AGREMENT_BCRG' && d.required));
  assert.ok(clientDocuments('CLINIC').some((d) => d.code === 'AUTORISATION_SANTE' && d.required));
  assert.ok(clientDocuments('HOSPITAL').some((d) => d.code === 'ACTE_CREATION' && d.required));
  // Un hôpital public n'a pas de RCCM : demandé seulement au privé.
  assert.equal(clientDocuments('HOSPITAL').find((d) => d.code === 'RCCM')?.required, false);
});

test('pièces obligatoires manquantes, codes inconnus', () => {
  const all = clientDocuments('BANK').filter((d) => d.required).map((d) => d.code);
  assert.deepEqual(missingDocuments('BANK', all), []);
  assert.deepEqual(missingDocuments('BANK', all.filter((c) => c !== 'CONTRAT')).map((d) => d.code), ['CONTRAT']);
  assert.deepEqual(unknownDocuments('BANK', ['RCCM', 'AUTORISATION_SANTE', 'X']), ['AUTORISATION_SANTE', 'X']);
  assert.deepEqual(clientDocuments('RESTAURANT'), []);
});

test('fichier d’une pièce : 5 Mo au plus', () => {
  assert.equal(MAX_DOCUMENT_BYTES, 5 * 1024 * 1024);
});

test('type reconnu au contenu du fichier : PDF, JPEG, PNG ; tout le reste est refusé', () => {
  const bytes = (...b: number[]) => new Uint8Array([...b, 0, 0, 0, 0]);
  assert.equal(documentType(new TextEncoder().encode('%PDF-1.7\n')), 'application/pdf');
  assert.equal(documentType(bytes(0xff, 0xd8, 0xff, 0xe0)), 'image/jpeg');
  assert.equal(documentType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)), 'image/png');
  assert.equal(documentType(new TextEncoder().encode('MZ exécutable')), null);
  assert.equal(documentType(bytes(0x50, 0x4b, 0x03, 0x04)), null); // .docx (zip)
  assert.equal(documentType(new Uint8Array()), null);
  assert.deepEqual([...DOCUMENT_TYPES], ['application/pdf', 'image/jpeg', 'image/png']);
});

test('taille lisible, en français', () => {
  assert.equal(formatSize(512), '512 octets');
  assert.equal(formatSize(2048), '2 Ko');
  assert.equal(formatSize(5 * 1024 * 1024), '5 Mo');
  assert.equal(formatSize(Math.round(4.25 * 1024 * 1024)), '4,3 Mo');
});
