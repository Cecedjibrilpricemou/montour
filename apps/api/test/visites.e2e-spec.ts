import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp, getDb, mailbox, resetDb, sessionCookie } from './helpers.js';
import { provisionAgency, type Agency } from './fixtures.js';
import { UsersService } from '../src/auth/users.service.js';
import { VisitsService } from '../src/visits/visits.service.js';
import { QueueEvents, type QueueEvent } from '../src/queue/queue-events.js';
import { auditLogs, visits } from '../src/db/schema.js';
import { eq } from 'drizzle-orm';
import { VISIT_WAIT_MINUTES } from '@qms/shared';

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

  /** Rendez-vous créé ; son code n'est connu que par l'e-mail du visiteur. */
  const invited = async (over: Record<string, unknown> = {}, cookie = host) => {
    const res = await invite(over, cookie).expect(201);
    return { ...res.body, code: mailedCode(mailbox(app).sent.at(-1)!.text)! } as { id: string; code: string };
  };
  const checkInAt = (code: string) =>
    http.post(`/api/agencies/${bank.agency.id}/visits/check-in`).set('Cookie', reception).send({ code });

  describe('rendez-vous annoncé par l’hôte', () => {
    it('le visiteur reçoit sa carte par e-mail : hôte, date, heure, code et QR code joint', async () => {
      const res = await invite().expect(201);
      expect(res.body).toMatchObject({
        status: 'EXPECTED', kind: 'INVITED', visitorName: 'Alpha Bah', hostName: 'Mariama Diallo', cardSentTo: 'alpha@visiteur.test',
      });
      // La carte part par e-mail seulement : l'hôte ne voit ni le code ni le QR code.
      expect(res.body).not.toHaveProperty('code');
      expect(res.body).not.toHaveProperty('qrPng');
      const mail = mailbox(app).sent.at(-1)!;
      expect(mail.to.email).toBe('alpha@visiteur.test');
      expect(mail.subject).toMatch(/rendez-vous/i);
      expect(mail.text).toContain('Mariama Diallo');
      expect(mail.text).toMatch(/15:00/);
      const code = mailedCode(mail.text)!;
      expect(code).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}$/);
      expect(mail.attachments?.[0]).toMatchObject({ name: expect.stringMatching(/\.png$/) });
      // Le code n'est gardé qu'en empreinte.
      const [row] = await getDb(app).select().from(visits).where(eq(visits.id, res.body.id));
      expect(JSON.stringify(row)).not.toContain(code.replace('-', ''));
    });

    it('e-mail du visiteur obligatoire : sans lui, pas de rendez-vous', async () => {
      expect((await invite({ visitorEmail: undefined }).expect(400)).body.message).toMatch(/e-mail du visiteur/i);
      expect((await invite({ visitorEmail: 'pas-une-adresse' }).expect(400)).body.message).toMatch(/e-mail du visiteur/i);
      expect((await http.get('/api/visits/mine').set('Cookie', host).expect(200)).body).toEqual([]);
      expect(mailbox(app).sent).toHaveLength(0);
    });

    it('carte impossible à envoyer : 502 et le rendez-vous n’est pas créé', async () => {
      vi.spyOn(mailbox(app), 'send').mockRejectedValueOnce(new Error('Service d’envoi injoignable'));
      expect((await invite().expect(502)).body.message).toMatch(/e-mail.*visiteur/i);
      expect((await http.get('/api/visits/mine').set('Cookie', host).expect(200)).body).toEqual([]);
    });

    it('carte perdue : pas de nouvelle carte, il faut un nouveau rendez-vous', async () => {
      const v = await invited();
      await http.post(`/api/visits/${v.id}/card`).set('Cookie', host).expect(404);
    });

    it('données invalides ou date passée : refus avec un message clair', async () => {
      // Un seul message, en clair (convention de validationException).
      expect((await invite({ visitorName: 'A' }).expect(400)).body.message).toMatch(/nom du visiteur/i);
      expect((await invite({ visitorPhone: 'abc' }).expect(400)).body.message).toMatch(/téléphone/i);
      expect((await invite({ scheduledAt: at(-1) }).expect(400)).body.message).toMatch(/date.*passée/i);
    });

    it('mes visiteurs : l’hôte voit ses rendez-vous, pas ceux des autres', async () => {
      await invited();
      await invited({ visitorName: 'Autre Visiteur' }, colleague);
      const mine = await http.get('/api/visits/mine').set('Cookie', host).expect(200);
      expect(mine.body.map((v: { visitorName: string }) => v.visitorName)).toEqual(['Alpha Bah']);
    });

    it('annulation par l’hôte : le visiteur est prévenu, le code ne sert plus', async () => {
      const v = await invited();
      await http.post(`/api/visits/${v.id}/cancel`).set('Cookie', host).expect(201);
      expect(mailbox(app).sent.at(-1)!.subject).toMatch(/annulé/i);
      await checkInAt(v.code).expect(409);
    });
  });

  describe('arrivée à l’accueil', () => {
    it('code valable : visiteur arrivé, l’hôte prévenu par e-mail, sur la plateforme et en temps réel', async () => {
      const v = await invited();
      const res = await http
        .post(`/api/agencies/${bank.agency.id}/visits/check-in`)
        .set('Cookie', reception)
        .send({ code: v.code.toLowerCase().replace('-', ' ') })
        .expect(201);
      expect(res.body).toMatchObject({ id: v.id, status: 'ARRIVED', visitorName: 'Alpha Bah', hostName: 'Mariama Diallo' });

      const mail = mailbox(app).sent.at(-1)!;
      expect(mail.to.email).toBe('mariama@banque.test');
      expect(mail.subject).toMatch(/Alpha Bah.*accueil/i);
      expect(answerLink(mail.text)).toBeTruthy();
      // Un bouton « Patienter » par délai défini dans l'application (VISIT_WAIT_MINUTES), comme
      // sur la page de réponse et dans « Mes visiteurs ».
      for (const m of VISIT_WAIT_MINUTES) {
        expect(mail.html).toContain(`Patienter ${m} min`);
        expect(mail.html).toContain(`?choix=patienter-${m}`);
      }
      expect(mail.html.match(/\?choix=patienter-\d+/g)).toHaveLength(VISIT_WAIT_MINUTES.length);
      expect(mail.text).toContain(`patienter ${VISIT_WAIT_MINUTES.join(', ')} min`);

      const inbox = await http.get('/api/me/notifications').set('Cookie', host).expect(200);
      expect(inbox.body[0]).toMatchObject({ visitId: v.id, readAt: null });
      expect(inbox.body[0].title).toMatch(/Alpha Bah/);

      expect(events).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'visit.alert', userId: hostId, reminder: false })]));
      expect(events).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'visit.updated', agencyId: bank.agency.id })]));
    });

    it('code déjà utilisé (409) ou inconnu (404)', async () => {
      const v = await invited();
      await checkInAt(v.code).expect(201);
      expect((await checkInAt(v.code).expect(409)).body.message).toMatch(/déjà été utilisé/i);
      expect((await checkInAt('ZZZZ-ZZZZ').expect(404)).body.message).toMatch(/code inconnu/i);
    });

    it('la date, c’est la date : un jour à venir ou un jour passé est refusé', async () => {
      const tomorrow = await invited({ scheduledAt: at(1) });
      expect((await checkInAt(tomorrow.code).expect(400)).body.message).toMatch(/prévu le.*présentez-vous ce jour-là/i);
      // Rendez-vous d'hier, jamais honoré.
      const missed = await invited();
      const yesterday = new Date(at(-1));
      await getDb(app).update(visits).set({ scheduledAt: yesterday, visitDay: at(-1).slice(0, 10) }).where(eq(visits.id, missed.id));
      expect((await checkInAt(missed.code).expect(400)).body.message).toMatch(/n’est plus valable.*nouveau rendez-vous/i);
    });

    it('en avance ou en retard le bon jour : accepté, l’hôte voit l’écart et décide', async () => {
      // Créneaux du jour (Africa/Conakry = UTC) : 23:59 est encore à venir, 00:00 est passé.
      const early = await invited({ scheduledAt: at(0, '23:59') });
      await checkInAt(early.code).expect(201);
      const earlyMail = mailbox(app).sent.at(-1)!;
      expect(earlyMail.text).toMatch(/Prévu à 23:59/);
      expect(earlyMail.text).toMatch(/en avance de/i);
      const late = await invited({ scheduledAt: at(0, '00:00') });
      await checkInAt(late.code).expect(201);
      expect(mailbox(app).sent.at(-1)!.text).toMatch(/en retard de/i);
      const inbox = (await http.get('/api/me/notifications').set('Cookie', host).expect(200)).body;
      expect(inbox[0].body).toMatch(/en retard de/i);
      expect(inbox[1].body).toMatch(/en avance de/i);
    });

    it('accueil : la liste du jour montre les attendus et les arrivés', async () => {
      const v = await invited();
      await invited({ visitorName: 'Demain Visiteur', scheduledAt: at(1) });
      const list = await http.get(`/api/agencies/${bank.agency.id}/visits`).set('Cookie', reception).expect(200);
      expect(list.body.map((x: { visitorName: string }) => x.visitorName)).toEqual(['Alpha Bah']);
      expect(list.body[0]).toMatchObject({ id: v.id, status: 'EXPECTED', hostName: 'Mariama Diallo' });
      // Un agent de guichet n'y a pas accès.
      await http.get(`/api/agencies/${bank.agency.id}/visits`).set('Cookie', colleague).expect(403);
    });

    it('à la borne : le visiteur scanne son QR code ; elle ne montre que le nom de l’hôte', async () => {
      const v = await invited();
      const res = await http.post(`/api/agencies/${bank.agency.id}/kiosk/visits/check-in`).send({ code: v.code }).expect(201);
      expect(res.body).toEqual({ visitorName: 'Alpha Bah', hostName: 'Mariama Diallo', status: 'ARRIVED' });
    });

    it('visiteur reparti : l’accueil le note', async () => {
      const v = await invited();
      await checkInAt(v.code).expect(201);
      const res = await http.post(`/api/visits/${v.id}/leave`).set('Cookie', reception).expect(201);
      expect(res.body.status).toBe('LEFT');
    });

    it('journal d’audit : création, arrivée (accueil ou borne) et départ tracés, sans le code', async () => {
      const v = await invited();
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
      const v = await invited();
      await checkInAt(v.code).expect(201);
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
      // Heure prévue et heure d'arrivée : l'hôte voit l'avance ou le retard avant de décider.
      expect(page.body.scheduledAt).toBeTruthy();
      expect(page.body.arrivedAt).toBeTruthy();
      expect(page.body.kind).toBe('INVITED');
      // L'agence, pour habiller la page aux couleurs du client.
      expect(page.body.agencyId).toBe(bank.agency.id);
      // La langue de l'interface choisie par l'hôte : la page s'affiche dans cette langue.
      expect(page.body.language).toBe('fr');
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

  describe('relance de l’hôte sans réponse', () => {
    const MIN = 60_000;
    const later = (minutes: number) => new Date(Date.now() + minutes * MIN + 1_000);
    const followUp = (minutes: number) => app.get(VisitsService).followUp(later(minutes));
    const arrived = async () => {
      const v = await invited();
      await checkInAt(v.code).expect(201);
      return v.id as string;
    };
    const sentCount = () => mailbox(app).sent.length;

    it('5 min sans réponse : rappel à l’hôte (e-mail avec un lien qui marche, messagerie, temps réel), une seule fois', async () => {
      const id = await arrived();
      const first = answerLink(mailbox(app).sent.at(-1)!.text)!;
      const before = sentCount();
      expect(await followUp(4)).toEqual({ reminded: 0, escalated: 0 });
      expect(sentCount()).toBe(before);

      events.length = 0;
      expect(await followUp(5)).toEqual({ reminded: 1, escalated: 0 });
      const mail = mailbox(app).sent.at(-1)!;
      expect(mail.to.email).toBe('mariama@banque.test');
      expect(mail.subject).toBe('Rappel : Alpha Bah est à l’accueil');
      expect(mail.text).toContain('attend à l’accueil depuis 5 min');
      // Le lien du rappel répond, celui du premier e-mail aussi.
      const second = answerLink(mail.text)!;
      expect(second).not.toBe(first);
      await http.get(`/api/visits/by-token/${second}`).expect(200);
      await http.get(`/api/visits/by-token/${first}`).expect(200);

      const inbox = (await http.get('/api/me/notifications').set('Cookie', host).expect(200)).body;
      expect(inbox[0]).toMatchObject({ kind: 'VISIT_REMINDER', visitId: id, title: 'Rappel : Alpha Bah est à l’accueil' });
      expect(events).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'visit.alert', userId: hostId, visitId: id, reminder: true })]));

      // Pas de second rappel.
      expect(await followUp(7)).toEqual({ reminded: 0, escalated: 0 });
      expect(sentCount()).toBe(before + 1);
    });

    it('10 min sans réponse : l’accueil est prévenu en direct ; l’hôte peut toujours répondre', async () => {
      const id = await arrived();
      await followUp(5);
      events.length = 0;
      expect(await followUp(10)).toEqual({ reminded: 0, escalated: 1 });
      expect(events).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'visit.updated', agencyId: bank.agency.id, visitId: id })]));
      const desk = (await http.get(`/api/agencies/${bank.agency.id}/visits`).set('Cookie', reception).expect(200)).body;
      expect(desk.find((v: { id: string }) => v.id === id).escalatedAt).toBeTruthy();
      const logs = await getDb(app).select().from(auditLogs).where(eq(auditLogs.entityId, id));
      expect(logs.map((l) => l.action)).toEqual(expect.arrayContaining(['visit.remind', 'visit.escalate']));
      expect(await followUp(12)).toEqual({ reminded: 0, escalated: 0 });
      await http.post(`/api/visits/${id}/answer`).set('Cookie', host).send({ answer: 'ACCEPT' }).expect(201);
    });

    it('réponse donnée, visiteur reparti : plus aucune relance', async () => {
      const accepted = await arrived();
      await http.post(`/api/visits/${accepted}/answer`).set('Cookie', host).send({ answer: 'ACCEPT' }).expect(201);
      const before = sentCount();
      expect(await followUp(30)).toEqual({ reminded: 0, escalated: 0 });
      expect(sentCount()).toBe(before);
    });

    it('« patienter » : le délai repart ; à sa fin sans réponse, rappel ; 5 min après, l’accueil', async () => {
      const id = await arrived();
      await followUp(5);
      await http.post(`/api/visits/${id}/answer`).set('Cookie', host).send({ answer: 'WAIT', waitMinutes: 10 }).expect(201);
      // Pendant le délai demandé : rien.
      expect(await followUp(9)).toEqual({ reminded: 0, escalated: 0 });
      expect(await followUp(10)).toEqual({ reminded: 1, escalated: 0 });
      const mail = mailbox(app).sent.at(-1)!;
      expect(mail.subject).toBe('Rappel : Alpha Bah est à l’accueil');
      expect(mail.text).toContain('Le délai de patience que vous avez demandé est écoulé');
      expect(await followUp(15)).toEqual({ reminded: 0, escalated: 1 });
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

    it('accueil : liste des personnes qu’on peut demander (noms seulement) ; réservée à l’accueil et à l’encadrement', async () => {
      const hosts = await http.get(`/api/agencies/${bank.agency.id}/visits/hosts`).set('Cookie', reception).expect(200);
      expect(hosts.body.map((h: { fullName: string }) => h.fullName)).toEqual(['Fanta Accueil', 'Ibrahima Sow', 'Mariama Diallo']);
      expect(Object.keys(hosts.body[0]).sort()).toEqual(['fullName', 'id']);
      await http.get(`/api/agencies/${bank.agency.id}/visits/hosts`).set('Cookie', colleague).expect(403);
      const other = await provisionAgency(app, 'CLINIC', 1);
      await http.get(`/api/agencies/${other.agency.id}/visits/hosts`).set('Cookie', reception).expect(403);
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
