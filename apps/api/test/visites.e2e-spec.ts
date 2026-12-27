import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp, getDb, mailbox, resetDb, sessionCookie } from './helpers.js';
import { provisionAgency, type Agency } from './fixtures.js';
import { UsersService } from '../src/auth/users.service.js';
import { QueueEvents, type QueueEvent } from '../src/queue/queue-events.js';
import { auditLogs, visits } from '../src/db/schema.js';
import { eq } from 'drizzle-orm';

const PWD = 'MotDePasse#2026';

/** Date du jour (Africa/Conakry = UTC) décalée de `days`, à l'heure `hh:mm`. */
const at = (days: number, hhmm = '15:00') => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return `${d.toISOString().slice(0, 10)}T${hhmm}:00.000Z`;
};

/** Code de la carte : ligne « Code : XXXX-XXXX » de l'e-mail du visiteur. */
const mailedCode = (text: string) => /Code\s*:\s*([0-9A-Z]{4}-[0-9A-Z]{4})/.exec(text)?.[1];
/** Lien de réponse de l'e-mail de l'hôte. */
const answerLink = (text: string) => /https:\/\/qms\.test\/visite\/([A-Za-z0-9_-]{20,})/.exec(text)?.[1];

/**
 * Visites et rendez-vous (slides 7 et 8) : l'hôte annonce son visiteur, le visiteur présente son
 * QR code à l'accueil ou à la borne, l'hôte est prévenu (e-mail et plateforme) et répond.
 */
describe('Visites et rendez-vous (slides 7 et 8)', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let bank: Agency;
  let host: string;
  let hostId: string;
  let reception: string;
  let colleague: string;
  let events: QueueEvent[];

  const login = async (email: string) =>
    sessionCookie(await http.post('/api/auth/login').send({ email, password: PWD }).expect(201));

  beforeEach(async () => {
    app = await createTestApp({ PUBLIC_URL: 'https://qms.test' });
    http = request(app.getHttpServer());
    await resetDb(getDb(app));
    bank = await provisionAgency(app, 'BANK', 2);
    const users = app.get(UsersService);
    const mk = (email: string, fullName: string, roles: ('AGENT' | 'RECEPTION' | 'SUPERVISOR')[]) =>
      users.create({ email, fullName, password: PWD, roles, organizationId: bank.organization.id, agencyId: bank.agency.id });
    hostId = (await mk('mariama@banque.test', 'Mariama Diallo', ['SUPERVISOR'])).id;
    await mk('accueil@banque.test', 'Fanta Accueil', ['RECEPTION']);
    await mk('collegue@banque.test', 'Ibrahima Sow', ['AGENT']);
    host = await login('mariama@banque.test');
    reception = await login('accueil@banque.test');
    colleague = await login('collegue@banque.test');
    events = [];
    app.get(QueueEvents).events$.subscribe((e) => events.push(e));
  });
  afterEach(() => app?.close());

  const invite = (over: Record<string, unknown> = {}, cookie = host) =>
    http
      .post('/api/visits')
      .set('Cookie', cookie)
      .send({
        agencyId: bank.agency.id,
        visitorName: 'Alpha Bah',
        visitorPhone: '+224 620 00 00 01',
        visitorEmail: 'alpha@visiteur.test',
        purpose: 'Signature du contrat',
        scheduledAt: at(0),
        ...over,
      });

  describe('rendez-vous annoncé par l’hôte', () => {
    it('le visiteur reçoit sa carte par e-mail : hôte, date, code et QR code joint', async () => {
      const res = await invite().expect(201);
      expect(res.body).toMatchObject({ status: 'EXPECTED', kind: 'INVITED', visitorName: 'Alpha Bah', hostName: 'Mariama Diallo' });
      expect(res.body.code).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}$/);
      const mail = mailbox(app).sent.at(-1)!;
      expect(mail.to.email).toBe('alpha@visiteur.test');
      expect(mail.subject).toMatch(/rendez-vous/i);
      expect(mail.text).toContain('Mariama Diallo');
      expect(mailedCode(mail.text)).toBe(res.body.code);
      expect(mail.attachments?.[0]).toMatchObject({ name: expect.stringMatching(/\.png$/) });
      // Le code n'est gardé qu'en empreinte.
      const [row] = await getDb(app).select().from(visits).where(eq(visits.id, res.body.id));
      expect(JSON.stringify(row)).not.toContain(res.body.code.replace('-', ''));
    });

    it('sans e-mail du visiteur : rendez-vous créé, l’hôte reçoit la carte (code et QR) pour la lui transmettre', async () => {
      const before = mailbox(app).sent.length;
      const res = await invite({ visitorEmail: undefined }).expect(201);
      expect(res.body.code).toBeTruthy();
      expect(res.body.qrPng).toMatch(/^data:image\/png;base64,/);
      expect(mailbox(app).sent.length).toBe(before);
    });

    it('carte renvoyée : nouveau code, l’ancien ne sert plus ; un collègue ne peut pas la renvoyer', async () => {
      const { body: v } = await invite().expect(201);
      await http.post(`/api/visits/${v.id}/card`).set('Cookie', colleague).expect(403);
      const again = await http.post(`/api/visits/${v.id}/card`).set('Cookie', host).expect(201);
      expect(again.body.code).not.toBe(v.code);
      expect(mailedCode(mailbox(app).sent.at(-1)!.text)).toBe(again.body.code);
      const checkIn = (code: string) =>
        http.post(`/api/agencies/${bank.agency.id}/visits/check-in`).set('Cookie', reception).send({ code });
      await checkIn(v.code).expect(404);
      await checkIn(again.body.code).expect(201);
    });

    it('données invalides ou date passée : refus avec un message clair', async () => {
      // Un seul message, en clair (convention de validationException).
      expect((await invite({ visitorName: 'A' }).expect(400)).body.message).toMatch(/nom du visiteur/i);
      expect((await invite({ visitorPhone: 'abc' }).expect(400)).body.message).toMatch(/téléphone/i);
      expect((await invite({ scheduledAt: at(-1) }).expect(400)).body.message).toMatch(/date.*passée/i);
    });

    it('mes visiteurs : l’hôte voit ses rendez-vous, pas ceux des autres', async () => {
      await invite().expect(201);
      await invite({ visitorName: 'Autre Visiteur' }, colleague).expect(201);
      const mine = await http.get('/api/visits/mine').set('Cookie', host).expect(200);
      expect(mine.body.map((v: { visitorName: string }) => v.visitorName)).toEqual(['Alpha Bah']);
    });

    it('annulation par l’hôte : le visiteur est prévenu, le code ne sert plus', async () => {
      const res = await invite().expect(201);
      await http.post(`/api/visits/${res.body.id}/cancel`).set('Cookie', host).expect(201);
      expect(mailbox(app).sent.at(-1)!.subject).toMatch(/annulé/i);
      await http.post(`/api/agencies/${bank.agency.id}/visits/check-in`).set('Cookie', reception).send({ code: res.body.code }).expect(409);
    });
  });

  describe('arrivée à l’accueil', () => {
    it('code valable : visiteur arrivé, l’hôte prévenu par e-mail, sur la plateforme et en temps réel', async () => {
      const { body: v } = await invite().expect(201);
      const res = await http
        .post(`/api/agencies/${bank.agency.id}/visits/check-in`)
        .set('Cookie', reception)
        .send({ code: v.code.toLowerCase() })
        .expect(201);
      expect(res.body).toMatchObject({ id: v.id, status: 'ARRIVED', visitorName: 'Alpha Bah', hostName: 'Mariama Diallo' });

      const mail = mailbox(app).sent.at(-1)!;
      expect(mail.to.email).toBe('mariama@banque.test');
      expect(mail.subject).toMatch(/Alpha Bah.*accueil/i);
      expect(answerLink(mail.text)).toBeTruthy();

      const inbox = await http.get('/api/me/notifications').set('Cookie', host).expect(200);
      expect(inbox.body[0]).toMatchObject({ visitId: v.id, readAt: null });
      expect(inbox.body[0].title).toMatch(/Alpha Bah/);

      expect(events).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'visit.alert', userId: hostId })]));
      expect(events).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'visit.updated', agencyId: bank.agency.id })]));
    });

    it('code déjà utilisé (409), inconnu (404), ou rendez-vous d’un autre jour (400)', async () => {
      const { body: v } = await invite().expect(201);
      const checkIn = (code: string) =>
        http.post(`/api/agencies/${bank.agency.id}/visits/check-in`).set('Cookie', reception).send({ code });
      await checkIn(v.code).expect(201);
      expect((await checkIn(v.code).expect(409)).body.message).toMatch(/déjà été utilisé/i);
      expect((await checkIn('ZZZZ-ZZZZ').expect(404)).body.message).toMatch(/code inconnu/i);
      const { body: tomorrow } = await invite({ scheduledAt: at(1) }).expect(201);
      expect((await checkIn(tomorrow.code).expect(400)).body.message).toMatch(/prévu le/i);
    });

    it('accueil : la liste du jour montre les attendus et les arrivés', async () => {
      const { body: v } = await invite().expect(201);
      await invite({ visitorName: 'Demain Visiteur', scheduledAt: at(1) }).expect(201);
      const list = await http.get(`/api/agencies/${bank.agency.id}/visits`).set('Cookie', reception).expect(200);
      expect(list.body.map((x: { visitorName: string }) => x.visitorName)).toEqual(['Alpha Bah']);
      expect(list.body[0]).toMatchObject({ id: v.id, status: 'EXPECTED', hostName: 'Mariama Diallo' });
      // Un agent de guichet n'y a pas accès.
      await http.get(`/api/agencies/${bank.agency.id}/visits`).set('Cookie', colleague).expect(403);
    });

    it('à la borne : le visiteur scanne son QR code ; elle ne montre que le nom de l’hôte', async () => {
      const { body: v } = await invite().expect(201);
      const res = await http.post(`/api/agencies/${bank.agency.id}/kiosk/visits/check-in`).send({ code: v.code }).expect(201);
      expect(res.body).toEqual({ visitorName: 'Alpha Bah', hostName: 'Mariama Diallo', status: 'ARRIVED' });
    });

    it('visiteur reparti : l’accueil le note', async () => {
      const { body: v } = await invite().expect(201);
      await http.post(`/api/agencies/${bank.agency.id}/visits/check-in`).set('Cookie', reception).send({ code: v.code }).expect(201);
      const res = await http.post(`/api/visits/${v.id}/leave`).set('Cookie', reception).expect(201);
      expect(res.body.status).toBe('LEFT');
    });

    it('journal d’audit : création, arrivée (accueil ou borne) et départ tracés, sans le code', async () => {
      const { body: v } = await invite().expect(201);
      await http.post(`/api/agencies/${bank.agency.id}/kiosk/visits/check-in`).send({ code: v.code }).expect(201);
      await http.post(`/api/visits/${v.id}/leave`).set('Cookie', reception).expect(201);
      const logs = await getDb(app).select().from(auditLogs).where(eq(auditLogs.entityId, v.id));
      expect(logs.map((l) => l.action)).toEqual(expect.arrayContaining(['visit.create', 'visit.checkin', 'visit.leave']));
      expect(logs.find((l) => l.action === 'visit.checkin')?.data).toEqual({ via: 'borne' });
      expect(JSON.stringify(logs)).not.toContain(v.code.replace('-', ''));
    });
  });

  describe('réponse de l’hôte', () => {
    const arrived = async () => {
      const { body: v } = await invite().expect(201);
      await http.post(`/api/agencies/${bank.agency.id}/visits/check-in`).set('Cookie', reception).send({ code: v.code }).expect(201);
      return v.id as string;
    };

    it('sur la plateforme : patienter 10 min, puis recevoir', async () => {
      const id = await arrived();
      const wait = await http.post(`/api/visits/${id}/answer`).set('Cookie', host).send({ answer: 'WAIT', waitMinutes: 10 }).expect(201);
      expect(wait.body.status).toBe('WAITING');
      expect(new Date(wait.body.waitUntil).getTime() - Date.now()).toBeGreaterThan(9 * 60_000);
      const ok = await http.post(`/api/visits/${id}/answer`).set('Cookie', host).send({ answer: 'ACCEPT' }).expect(201);
      expect(ok.body.status).toBe('ACCEPTED');
      expect(events.filter((e) => e.type === 'visit.updated').length).toBeGreaterThanOrEqual(3);
    });

    it('refus : motif obligatoire ; délai non proposé refusé ; un collègue ne répond pas à sa place', async () => {
      const id = await arrived();
      await http.post(`/api/visits/${id}/answer`).set('Cookie', host).send({ answer: 'WAIT', waitMinutes: 15 }).expect(400);
      expect((await http.post(`/api/visits/${id}/answer`).set('Cookie', host).send({ answer: 'REFUSE' }).expect(400)).body.message).toMatch(/motif/i);
      await http.post(`/api/visits/${id}/answer`).set('Cookie', colleague).send({ answer: 'ACCEPT' }).expect(403);
      const res = await http
        .post(`/api/visits/${id}/answer`)
        .set('Cookie', host)
        .send({ answer: 'REFUSE', comment: 'En réunion toute la journée, revenez jeudi.' })
        .expect(201);
      expect(res.body).toMatchObject({ status: 'REFUSED', answerComment: 'En réunion toute la journée, revenez jeudi.' });
    });

    it('depuis la boîte mail : le lien ouvre la visite, un clic confirme ; le lien ne sert plus après la réponse finale', async () => {
      await arrived();
      const token = answerLink(mailbox(app).sent.at(-1)!.text)!;
      const page = await http.get(`/api/visits/by-token/${token}`).expect(200);
      expect(page.body).toMatchObject({ visitorName: 'Alpha Bah', purpose: 'Signature du contrat', status: 'ARRIVED' });
      expect(page.body).not.toHaveProperty('visitorPhone');
      await http.post(`/api/visits/by-token/${token}/answer`).send({ answer: 'WAIT', waitMinutes: 20 }).expect(201);
      await http.post(`/api/visits/by-token/${token}/answer`).send({ answer: 'ACCEPT' }).expect(201);
      expect((await http.post(`/api/visits/by-token/${token}/answer`).send({ answer: 'REFUSE', comment: 'x' }).expect(409)).body.message).toMatch(/déjà répondu/i);
      await http.get('/api/visits/by-token/jeton-inconnu-xxxxxxxxxxxxxxxx').expect(404);
    });

    it('notification lue : marquée sur la plateforme', async () => {
      await arrived();
      const [n] = (await http.get('/api/me/notifications').set('Cookie', host).expect(200)).body;
      await http.post(`/api/me/notifications/${n.id}/read`).set('Cookie', host).expect(201);
      const [after] = (await http.get('/api/me/notifications').set('Cookie', host).expect(200)).body;
      expect(after.readAt).not.toBeNull();
      await http.post(`/api/me/notifications/${n.id}/read`).set('Cookie', colleague).expect(404);
    });
  });

  describe('visiteur sans rendez-vous (sur demande)', () => {
    it('à l’accueil : la personne demandée est prévenue et répond de la même façon', async () => {
      const res = await http
        .post(`/api/agencies/${bank.agency.id}/visits/walk-in`)
        .set('Cookie', reception)
        .send({ hostUserId: hostId, visitorName: 'Kadiatou Camara', visitorPhone: '622000002', purpose: 'Dépôt de dossier' })
        .expect(201);
      expect(res.body).toMatchObject({ kind: 'WALK_IN', status: 'ARRIVED', hostName: 'Mariama Diallo' });
      expect(mailbox(app).sent.at(-1)!.to.email).toBe('mariama@banque.test');
      await http.post(`/api/visits/${res.body.id}/answer`).set('Cookie', host).send({ answer: 'ACCEPT' }).expect(201);
    });

    it('à la borne : liste des personnes de l’agence (noms seulement), puis demande', async () => {
      const hosts = await http.get(`/api/agencies/${bank.agency.id}/kiosk/hosts`).expect(200);
      expect(hosts.body.map((h: { fullName: string }) => h.fullName)).toEqual(['Fanta Accueil', 'Ibrahima Sow', 'Mariama Diallo']);
      expect(Object.keys(hosts.body[0]).sort()).toEqual(['fullName', 'id']);
      const res = await http
        .post(`/api/agencies/${bank.agency.id}/kiosk/visits/walk-in`)
        .send({ hostUserId: hostId, visitorName: 'Kadiatou Camara', visitorPhone: '622000002', purpose: 'Dépôt de dossier' })
        .expect(201);
      expect(res.body).toEqual({ visitorName: 'Kadiatou Camara', hostName: 'Mariama Diallo', status: 'ARRIVED' });
    });

    it('personne d’une autre organisation : refusée', async () => {
      const other = await provisionAgency(app, 'CLINIC', 1);
      const stranger = (
        await app.get(UsersService).create({
          email: 'x@clinique.test', fullName: 'Autre', password: PWD, roles: ['AGENT'],
          organizationId: other.organization.id, agencyId: other.agency.id,
        })
      ).id;
      await http
        .post(`/api/agencies/${bank.agency.id}/kiosk/visits/walk-in`)
        .send({ hostUserId: stranger, visitorName: 'Kadiatou Camara', visitorPhone: '622000002', purpose: 'Visite' })
        .expect(404);
    });
  });
});
