import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { eq } from 'drizzle-orm';
import { MAX_DOCUMENT_BYTES } from '@qms/shared';
import { createTestApp, getDb, mailbox, mailedPassword, PDF, postClient, resetDb, sessionCookie } from './helpers.js';
import { UsersService } from '../src/auth/users.service.js';
import { auditLogs, clientDocuments as clientDocumentsTable, organizations } from '../src/db/schema.js';

const PWD = 'MotDePasse#2026';
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 1)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 2)]);
const DOCX = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(64, 3)]);

/** Pièces obligatoires d'une banque (packages/shared/src/client-documents.ts). */
const BANK_REQUIRED = ['RCCM', 'NIF', 'STATUTS', 'AGREMENT_BCRG', 'ID_REPRESENTANT', 'DESIGNATION_ADMIN', 'CONTRAT'];
const pdfs = (codes: string[]) => Object.fromEntries(codes.map((c) => [c, PDF]));

/**
 * Dossier du client : l'éditeur dépose le fichier de chaque pièce. Le client n'est créé que si
 * toutes les pièces obligatoires de son secteur sont jointes ; 5 Mo au plus par fichier, PDF, JPEG
 * ou PNG reconnus à leur contenu.
 */
describe('Dossier du client : pièces à fournir', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let superAdmin: string;

  const login = async (email: string, password = PWD) =>
    sessionCookie(await http.post('/api/auth/login').send({ email, password }).expect(201));
  const client = (over: Record<string, unknown> = {}) => ({
    organizationName: 'Banque du Fleuve',
    sector: 'BANK',
    admin: { email: 'admin@fleuve.gn', fullName: 'Mariama Diallo' },
    ...over,
  });
  const create = async (files?: Record<string, Buffer | { buffer: Buffer; filename: string }>) =>
    (await postClient(http, superAdmin, client(), files).expect(201)).body.organization as { id: string };
  const listed = async (id: string) =>
    (await http.get('/api/organizations').set('Cookie', superAdmin).expect(200)).body.find((c: { id: string }) => c.id === id);
  const nothingCreated = async () => {
    expect(await getDb(app).select().from(organizations)).toEqual([]);
    expect(await getDb(app).select().from(clientDocumentsTable)).toEqual([]);
    expect(mailbox(app).sent).toEqual([]);
  };

  beforeAll(async () => {
    app = await createTestApp();
    http = request(app.getHttpServer());
  });
  afterAll(() => app.close());
  beforeEach(async () => {
    await resetDb(getDb(app));
    mailbox(app).sent = [];
    await app.get(UsersService).create({
      email: 'super@qms.test', fullName: 'Super', password: PWD, roles: ['SUPER_ADMIN'], organizationId: null, agencyId: null,
    });
    superAdmin = await login('super@qms.test');
  });

  describe('création : bloquée tant que les pièces obligatoires ne sont pas jointes', () => {
    it('toutes les pièces obligatoires jointes : client créé, fichiers listés (nom, taille, format, date)', async () => {
      const { id } = await create({
        ...pdfs(BANK_REQUIRED.filter((c) => c !== 'ID_REPRESENTANT')),
        ID_REPRESENTANT: { buffer: JPEG, filename: 'passeport-représentant.jpg' },
        LISTE_SITES: { buffer: PNG, filename: 'sites.png' },
      });
      const c = await listed(id);
      expect(c.documents.map((d: { code: string }) => d.code)).toEqual([...BANK_REQUIRED, 'LISTE_SITES']);
      const idDoc = c.documents.find((d: { code: string }) => d.code === 'ID_REPRESENTANT');
      expect(idDoc).toMatchObject({ filename: 'passeport-représentant.jpg', mime: 'image/jpeg', size: JPEG.length });
      expect(Date.parse(idDoc.uploadedAt)).not.toBeNaN();
      expect(idDoc).not.toHaveProperty('data');
      expect(mailbox(app).sent).toHaveLength(1);
    });

    it('aucune pièce : 400 qui nomme toutes les pièces obligatoires, rien n’est créé, aucun e-mail', async () => {
      const res = await postClient(http, superAdmin, client(), {}).expect(400);
      expect(res.body.message).toMatch(/dossier incomplet/i);
      expect(res.body.message).toMatch(/7 pièces obligatoires/);
      expect(res.body.message).toContain('Extrait du RCCM');
      expect(res.body.message).toContain('Contrat de service signé');
      expect(res.body.message).toMatch(/n’est pas créé/);
      await nothingCreated();
    });

    it('une seule pièce manquante : le message la nomme', async () => {
      const res = await postClient(http, superAdmin, client(), pdfs(BANK_REQUIRED.filter((c) => c !== 'AGREMENT_BCRG'))).expect(400);
      expect(res.body.message).toMatch(/1 pièce obligatoire/);
      expect(res.body.message).toContain('Agrément de la Banque centrale (BCRG)');
      expect(res.body.message).not.toContain('Extrait du RCCM');
      await nothingCreated();
    });

    it('les pièces dépendent du secteur : un hôpital n’a pas à fournir d’agrément BCRG', async () => {
      const res = await postClient(
        http,
        superAdmin,
        client({ sector: 'HOSPITAL' }),
        pdfs(['ACTE_CREATION', 'ID_REPRESENTANT', 'DESIGNATION_ADMIN', 'CONTRAT']),
      ).expect(201);
      expect((await listed(res.body.organization.id)).documents).toHaveLength(4);
    });

    it('fichier de plus de 5 Mo : 413 qui nomme la pièce et la limite, rien n’est créé', async () => {
      const res = await postClient(http, superAdmin, client(), {
        ...pdfs(BANK_REQUIRED),
        STATUTS: { buffer: Buffer.concat([PDF, Buffer.alloc(MAX_DOCUMENT_BYTES)]), filename: 'statuts-scan.pdf' },
      }).expect(413);
      expect(res.body.message).toContain('Statuts de la société');
      expect(res.body.message).toMatch(/5 Mo/);
      await nothingCreated();
    });

    it('fichier qui n’est ni un PDF ni une image JPEG ou PNG (reconnu au contenu, pas au nom) : 400', async () => {
      const res = await postClient(http, superAdmin, client(), {
        ...pdfs(BANK_REQUIRED),
        CONTRAT: { buffer: DOCX, filename: 'contrat.pdf' },
      }).expect(400);
      expect(res.body.message).toContain('Contrat de service signé');
      expect(res.body.message).toContain('contrat.pdf');
      expect(res.body.message).toMatch(/ni un PDF ni une image JPEG ou PNG/);
      await nothingCreated();
    });

    it('fichier vide, pièce inconnue pour le secteur, pièce jointe deux fois : 400', async () => {
      const empty = await postClient(http, superAdmin, client(), { ...pdfs(BANK_REQUIRED), NIF: { buffer: Buffer.alloc(0), filename: 'nif.pdf' } });
      expect(empty.status).toBe(400);
      expect(empty.body.message).toMatch(/vide/);
      const unknown = await postClient(http, superAdmin, client(), { ...pdfs(BANK_REQUIRED), AUTORISATION_SANTE: PDF }).expect(400);
      expect(unknown.body.message).toContain('« Autorisation d’ouverture et d’exploitation » ne fait pas partie du dossier');
      expect(unknown.body.message).not.toContain('AUTORISATION_SANTE');
      const twice = await postClient(http, superAdmin, client(), pdfs(BANK_REQUIRED)).attach('RCCM', PDF, 'rccm-2.pdf').expect(400);
      expect(twice.body.message).toMatch(/Extrait du RCCM.*deux fois/);
      await nothingCreated();
    });

    it('envoi en JSON, sans fichier : 400, dossier incomplet', async () => {
      const res = await http.post('/api/organizations').set('Cookie', superAdmin).send(client()).expect(400);
      expect(res.body.message).toMatch(/dossier incomplet/i);
      await nothingCreated();
    });
  });

  describe('pièces d’un client existant', () => {
    it('télécharger une pièce : le fichier déposé, avec son format et son nom, sans exécution possible', async () => {
      const { id } = await create();
      const res = await http
        .get(`/api/organizations/${id}/documents/RCCM`)
        .set('Cookie', superAdmin)
        .buffer(true)
        .parse((r, cb) => {
          const chunks: Buffer[] = [];
          r.on('data', (c: Buffer) => chunks.push(c));
          r.on('end', () => cb(null, Buffer.concat(chunks)));
        })
        .expect(200);
      expect(Buffer.compare(res.body as Buffer, PDF)).toBe(0);
      expect(res.headers['content-type']).toMatch(/^application\/pdf/);
      expect(res.headers['content-disposition']).toContain('rccm.pdf');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['content-security-policy']).toContain('sandbox');
    });

    it('ajouter une pièce conseillée puis remplacer une pièce : nouveau fichier, journal d’audit', async () => {
      const { id } = await create();
      const added = await http
        .put(`/api/organizations/${id}/documents/LISTE_SITES`)
        .set('Cookie', superAdmin)
        .attach('file', PNG, 'sites.png')
        .expect(200);
      expect(added.body).toMatchObject({ code: 'LISTE_SITES', filename: 'sites.png', mime: 'image/png', size: PNG.length });

      await http.put(`/api/organizations/${id}/documents/RCCM`).set('Cookie', superAdmin).attach('file', JPEG, 'rccm-2026.jpg').expect(200);
      const rccm = (await listed(id)).documents.find((d: { code: string }) => d.code === 'RCCM');
      expect(rccm).toMatchObject({ filename: 'rccm-2026.jpg', mime: 'image/jpeg' });

      const audit = await getDb(app).select().from(auditLogs).where(eq(auditLogs.action, 'organization.document'));
      expect(audit.map((a) => a.data)).toEqual([
        expect.objectContaining({ code: 'LISTE_SITES', filename: 'sites.png', replaced: false }),
        expect.objectContaining({ code: 'RCCM', filename: 'rccm-2026.jpg', replaced: true }),
      ]);
    });

    it('dépôt refusé : sans fichier, trop lourd, mauvais format, pièce inconnue (400/413) ; client introuvable (404)', async () => {
      const { id } = await create();
      const put = (code: string) => http.put(`/api/organizations/${id}/documents/${code}`).set('Cookie', superAdmin);
      expect((await put('RCCM').expect(400)).body.message).toMatch(/aucun fichier/i);
      const big = await put('RCCM').attach('file', Buffer.concat([PDF, Buffer.alloc(MAX_DOCUMENT_BYTES)]), 'gros.pdf').expect(413);
      expect(big.body.message).toMatch(/5 Mo/);
      await put('RCCM').attach('file', DOCX, 'rccm.docx').expect(400);
      await put('AUTORISATION_SANTE').attach('file', PDF, 'a.pdf').expect(400);
      await http
        .put('/api/organizations/01a2b1aa-6cf7-7572-a879-f01a6b85e13d/documents/RCCM')
        .set('Cookie', superAdmin)
        .attach('file', PDF, 'a.pdf')
        .expect(404);
      await http.get(`/api/organizations/${id}/documents/LISTE_SITES`).set('Cookie', superAdmin).expect(404);
      // Le fichier d'origine est intact.
      expect((await listed(id)).documents.find((d: { code: string }) => d.code === 'RCCM').filename).toBe('rccm.pdf');
    });

    it('retirer : une pièce conseillée oui, une pièce obligatoire non (on la remplace)', async () => {
      const { id } = await create({ ...pdfs(BANK_REQUIRED), LISTE_SITES: PDF });
      await http.delete(`/api/organizations/${id}/documents/LISTE_SITES`).set('Cookie', superAdmin).expect(204);
      expect((await listed(id)).documents.map((d: { code: string }) => d.code)).toEqual(BANK_REQUIRED);
      const res = await http.delete(`/api/organizations/${id}/documents/CONTRAT`).set('Cookie', superAdmin).expect(400);
      expect(res.body.message).toMatch(/obligatoire/);
      const audit = await getDb(app).select().from(auditLogs).where(eq(auditLogs.action, 'organization.document.remove'));
      expect(audit).toHaveLength(1);
    });

    it('réservé à l’éditeur : l’administrateur du client ne lit ni ne dépose les pièces (403)', async () => {
      const { id } = await create();
      const clientAdmin = await login('admin@fleuve.gn', mailedPassword(mailbox(app).sent.at(-1)!));
      await http.get(`/api/organizations/${id}/documents/RCCM`).set('Cookie', clientAdmin).expect(403);
      await http.put(`/api/organizations/${id}/documents/RCCM`).set('Cookie', clientAdmin).attach('file', PDF, 'x.pdf').expect(403);
      await http.delete(`/api/organizations/${id}/documents/LISTE_SITES`).set('Cookie', clientAdmin).expect(403);
    });
  });
});
