import type { INestApplication } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { createTestApp, getDb, resetDb } from './helpers.js';
import { createUser, provisionAgency, service, type Agency } from './fixtures.js';
import { QueueService } from '../src/queue/queue.service.js';
import { CounterService } from '../src/queue/counter.service.js';
import { services, ticketEvents, tickets } from '../src/db/schema.js';
import type { Db } from '../src/db/db.module.js';

describe("File d'attente (slide 3)", () => {
  let app: INestApplication;
  let db: Db;
  let queue: QueueService;
  let countersSvc: CounterService;
  let bank: Agency;
  let a1: string;
  let a2: string;

  beforeAll(async () => {
    app = await createTestApp();
    db = getDb(app);
    queue = app.get(QueueService);
    countersSvc = app.get(CounterService);
  });
  afterAll(() => app.close());

  beforeEach(async () => {
    await resetDb(db);
    bank = await provisionAgency(app, 'BANK', 3);
    a1 = await createUser(app, bank, ['AGENT'], 'Agent 1');
    a2 = await createUser(app, bank, ['AGENT'], 'Agent 2');
  });

  const take = (prefix = 'C', extra: Partial<Parameters<QueueService['takeTicket']>[0]> = {}) =>
    queue.takeTicket({ agencyId: bank.agency.id, serviceId: service(bank, prefix).id, ...extra });

  const ticket = async (id: string) => (await db.select().from(tickets).where(eq(tickets.id, id)))[0];

  describe('Prise de ticket et numérotation', () => {
    it('numéros séquentiels par service : C-001, C-002 puis K-001', async () => {
      const t1 = await take('C');
      const t2 = await take('C');
      const t3 = await take('K');
      expect([t1.ticket.number, t2.ticket.number, t3.ticket.number]).toEqual(['C-001', 'C-002', 'K-001']);
      expect(t1.ticket.status).toBe('WAITING');
    });

    it('500 tickets pris en même temps : ni perte ni doublon (recette, slide 16)', async () => {
      const results = await Promise.all(Array.from({ length: 500 }, () => take('C')));
      const seqs = results.map((r) => r.ticket.seq).sort((a, b) => a - b);
      expect(seqs).toEqual(Array.from({ length: 500 }, (_, i) => i + 1));
      expect(new Set(results.map((r) => r.ticket.number)).size).toBe(500);
      const rows = await db.select().from(tickets);
      expect(rows).toHaveLength(500);
    });

    it('annonce les personnes devant et l\'attente estimée (slide 1)', async () => {
      await take('C');
      await take('C');
      await take('C');
      const r = await take('C');
      expect(r.peopleAhead).toBe(3);
      // 3 personnes × 4 min (caisse) ÷ 1 (aucun guichet ouvert compte pour un)
      expect(r.estimatedWaitMinutes).toBe(12);
    });

    it('respecte le quota quotidien du service (administration)', async () => {
      await db.update(services).set({ dailyQuota: 2 }).where(eq(services.id, service(bank, 'R').id));
      await take('R');
      await take('R');
      await expect(take('R')).rejects.toThrow(/quota/i);
    });

    it('refuse un service d\'une autre agence', async () => {
      const other = await provisionAgency(app, 'CLINIC', 1);
      await expect(
        queue.takeTicket({ agencyId: bank.agency.id, serviceId: other.services[0].id }),
      ).rejects.toThrow(/service/i);
    });
  });

  describe('Proposition à un agent', () => {
    it('sans guichet ouvert, le ticket attend', async () => {
      const { ticket: t } = await take();
      expect((await ticket(t.id)).status).toBe('WAITING');
    });

    it("« Une personne vous attend » : proposé à l'agent d'un guichet ouvert, délai de 30 s", async () => {
      await countersSvc.open(bank.counters[0].id, a1);
      const before = Date.now();
      const { ticket: t } = await take();
      const row = await ticket(t.id);
      expect(row.status).toBe('OFFERED');
      expect(row.offeredToUserId).toBe(a1);
      const delay = row.offerExpiresAt!.getTime() - before;
      expect(delay).toBeGreaterThanOrEqual(29_000);
      expect(delay).toBeLessThanOrEqual(32_000);
    });

    it('un agent occupé ne reçoit pas un second ticket', async () => {
      await countersSvc.open(bank.counters[0].id, a1);
      await take();
      const { ticket: t2 } = await take();
      expect((await ticket(t2.id)).status).toBe('WAITING');
    });

    it('un agent ne peut ouvrir qu\'un guichet à la fois', async () => {
      await countersSvc.open(bank.counters[0].id, a1);
      await expect(countersSvc.open(bank.counters[1].id, a1)).rejects.toThrow(/guichet/i);
    });

    it("l'urgence passe devant à l'hôpital", async () => {
      const hosp = await provisionAgency(app, 'HOSPITAL', 1);
      const doc = await createUser(app, hosp, ['AGENT'], 'Médecin');
      const consult = service(hosp, 'M').id;
      await queue.takeTicket({ agencyId: hosp.agency.id, serviceId: consult });
      const urg = await queue.takeTicket({ agencyId: hosp.agency.id, serviceId: consult, priority: 'EMERGENCY' });
      await countersSvc.open(hosp.counters[0].id, doc);
      expect((await ticket(urg.ticket.id)).status).toBe('OFFERED');
    });

    it('affluence : les demandes de répartition simultanées sont regroupées, sans en oublier', async () => {
      await countersSvc.open(bank.counters[0].id, a1);
      await countersSvc.open(bank.counters[1].id, a2);
      // 20 tickets pris en même temps : chacun demande une répartition.
      const taken = await Promise.all(Array.from({ length: 20 }, () => take('C')));
      // 20 demandes dans le même instant : une répartition en cours, une seule en attente.
      // (Les prises de ticket ci-dessus ne se chevauchent pas forcément : ça dépend de la machine.)
      const runs = vi.spyOn(queue as unknown as { runDispatch: (id: string) => Promise<unknown> }, 'runDispatch');
      await Promise.all(Array.from({ length: 20 }, () => queue.dispatch(bank.agency.id)));
      expect(runs.mock.calls.length).toBeLessThanOrEqual(2);
      runs.mockRestore();
      const rows = await Promise.all(taken.map((r) => ticket(r.ticket.id)));
      const offered = rows.filter((r) => r.status === 'OFFERED');
      expect(offered.map((r) => r.offeredToUserId).sort()).toEqual([a1, a2].sort());
      // Chaque demandeur voit une répartition postérieure à sa demande : rien ne reste en suspens.
      expect(await queue.dispatch(bank.agency.id)).toEqual([]);
    });

    it('sans réponse en 30 s, le ticket est proposé à un autre agent', async () => {
      await countersSvc.open(bank.counters[0].id, a1);
      const { ticket: t } = await take();
      await countersSvc.open(bank.counters[1].id, a2);
      const expired = await queue.expireOffers(new Date(Date.now() + 31_000));
      expect(expired).toBe(1);
      const row = await ticket(t.id);
      expect(row.status).toBe('OFFERED');
      expect(row.offeredToUserId).toBe(a2);
    });

    it('agent seul : le ticket laissé sans réponse lui est reproposé (sinon il attendrait sans fin)', async () => {
      await countersSvc.open(bank.counters[0].id, a1);
      const { ticket: t } = await take();
      expect(await queue.expireOffers(new Date(Date.now() + 31_000))).toBe(1);
      const row = await ticket(t.id);
      expect(row.status).toBe('OFFERED');
      expect(row.offeredToUserId).toBe(a1);
    });

    it('un collègue libre passe avant l’agent qui a laissé passer le ticket', async () => {
      await countersSvc.open(bank.counters[0].id, a1);
      const { ticket: first } = await take();
      const { ticket: second } = await take();
      await countersSvc.open(bank.counters[1].id, a2);
      // a1 a « first » en proposition, a2 a « second »
      expect((await ticket(second.id)).offeredToUserId).toBe(a2);
      await queue.expireOffers(new Date(Date.now() + 31_000));
      // Les deux propositions expirent : chacun reçoit le ticket qu'il n'a pas laissé passer
      expect((await ticket(first.id)).offeredToUserId).toBe(a2);
      expect((await ticket(second.id)).offeredToUserId).toBe(a1);
    });

    it('agent seul qui a rejeté le ticket (retour en file) : il ne lui est pas reproposé', async () => {
      await countersSvc.open(bank.counters[0].id, a1);
      const { ticket: t } = await take();
      await queue.reject(t.id, a1, { comment: 'Dossier incomplet' });
      expect((await ticket(t.id)).status).toBe('WAITING');
      expect(await queue.dispatch(bank.agency.id)).toEqual([]);
    });
  });

  describe("Décision de l'agent", () => {
    beforeEach(() => countersSvc.open(bank.counters[0].id, a1));

    it('accepter : le numéro est appelé au guichet de l\'agent', async () => {
      const { ticket: t } = await take();
      const called = await queue.accept(t.id, a1);
      expect(called.status).toBe('CALLED');
      expect(called.callCount).toBe(1);
      expect(called.counterId).toBe(bank.counters[0].id);
      expect(called.agentId).toBe(a1);
    });

    it("un autre agent ne peut pas accepter le ticket proposé à l'agent 1", async () => {
      const { ticket: t } = await take();
      await expect(queue.accept(t.id, a2)).rejects.toThrow(/proposé/i);
    });

    it('rejeter exige un commentaire (slide 6)', async () => {
      const { ticket: t } = await take();
      await expect(queue.reject(t.id, a1, { comment: '  ' })).rejects.toThrow(/commentaire/i);
    });

    it("rejet : retour en file, proposé à un autre agent et jamais à celui qui l'a refusé", async () => {
      const { ticket: t } = await take();
      await queue.reject(t.id, a1, { comment: 'Dossier incomplet', reasonId: bank.rejectReasons[1].id });
      let row = await ticket(t.id);
      expect(row.status).toBe('WAITING');
      expect(row.declinedBy).toContain(a1);

      await countersSvc.open(bank.counters[1].id, a2);
      row = await ticket(t.id);
      expect(row.status).toBe('OFFERED');
      expect(row.offeredToUserId).toBe(a2);

      const [ev] = await db.select().from(ticketEvents).where(eq(ticketEvents.type, 'REJECT'));
      expect(ev.comment).toBe('Dossier incomplet');
      expect(ev.reasonId).toBe(bank.rejectReasons[1].id);
    });

    it('rejet avec transfert : même numéro, orienté vers un autre service', async () => {
      const { ticket: t } = await take('C');
      await queue.reject(t.id, a1, { comment: 'Voir le crédit', outcome: 'TRANSFER', targetServiceId: service(bank, 'K').id });
      const row = await ticket(t.id);
      expect(row.number).toBe('C-001');
      expect(row.serviceId).toBe(service(bank, 'K').id);
    });

    it('rejet avec annulation', async () => {
      const { ticket: t } = await take();
      await queue.reject(t.id, a1, { comment: 'Doublon', outcome: 'CANCEL' });
      expect((await ticket(t.id)).status).toBe('CANCELLED');
    });
  });

  describe('Appel, service et clôture', () => {
    beforeEach(() => countersSvc.open(bank.counters[0].id, a1));

    it('absent après 3 appels : un 4e appel est refusé, le ticket peut être déclaré absent', async () => {
      const { ticket: t } = await take();
      await queue.accept(t.id, a1);
      await queue.recall(t.id, a1);
      const third = await queue.recall(t.id, a1);
      expect(third.callCount).toBe(3);
      await expect(queue.recall(t.id, a1)).rejects.toThrow(/3 appels/);
      const ns = await queue.noShow(t.id, a1);
      expect(ns.status).toBe('NO_SHOW');
    });

    it('clôture : durée enregistrée, agent libéré et ticket suivant proposé', async () => {
      const { ticket: t1 } = await take();
      const { ticket: t2 } = await take();
      await queue.accept(t1.id, a1);
      await queue.start(t1.id, a1);
      const done = await queue.close(t1.id, a1);
      expect(done.status).toBe('DONE');
      expect(done.closedAt).toBeInstanceOf(Date);
      expect(done.servingAt).toBeInstanceOf(Date);
      const next = await ticket(t2.id);
      expect(next.status).toBe('OFFERED');
      expect(next.offeredToUserId).toBe(a1);
    });

    it('transfert : même ticket, nouvelle étape dans le service cible (parcours hôpital)', async () => {
      const { ticket: t } = await take('C');
      await queue.accept(t.id, a1);
      await queue.start(t.id, a1);
      const moved = await queue.transfer(t.id, a1, service(bank, 'K').id);
      expect(moved.status).toBe('WAITING');
      expect(moved.number).toBe('C-001');
      const steps = await queue.listSteps(t.id);
      expect(steps.map((s) => s.outcome)).toEqual(['TRANSFERRED', null]);
      expect(steps[1].serviceId).toBe(service(bank, 'K').id);
    });

    it('100 % des passages tracés : chaque transition est journalisée', async () => {
      const { ticket: t } = await take();
      await queue.accept(t.id, a1);
      await queue.start(t.id, a1);
      await queue.close(t.id, a1);
      const events = await queue.listEvents(t.id);
      expect(events.map((e) => e.type)).toEqual(['CREATE', 'OFFER', 'ACCEPT', 'START', 'CLOSE']);
      expect(events.at(-1)!.toStatus).toBe('DONE');
    });

    it('une transition interdite est refusée (clôturer un ticket non commencé)', async () => {
      const { ticket: t } = await take();
      await queue.accept(t.id, a1);
      await expect(queue.close(t.id, a1)).rejects.toThrow(/interdite/i);
    });

    it("fermer le guichet remet en file le ticket proposé à l'agent", async () => {
      const { ticket: t } = await take();
      await countersSvc.close(bank.counters[0].id, a1);
      expect((await ticket(t.id)).status).toBe('WAITING');
    });
  });
});
