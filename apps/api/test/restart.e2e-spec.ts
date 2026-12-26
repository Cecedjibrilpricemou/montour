import { createTestApp, getDb, resetDb } from './helpers.js';
import { createUser, provisionAgency, service } from './fixtures.js';
import { QueueService } from '../src/queue/queue.service.js';
import { CounterService } from '../src/queue/counter.service.js';

/** Recette (slides 14 et 16) : redémarrage du serveur sans ticket perdu ni doublon. */
describe('Redémarrage du serveur local', () => {
  it('après un arrêt brutal, la file est intacte et la numérotation continue', async () => {
    // Avant la coupure
    const app1 = await createTestApp();
    await resetDb(getDb(app1));
    const bank = await provisionAgency(app1, 'BANK', 1);
    const agent = await createUser(app1, bank);
    const q1 = app1.get(QueueService);
    await app1.get(CounterService).open(bank.counters[0].id, agent);
    const offered = await q1.takeTicket({ agencyId: bank.agency.id, serviceId: service(bank, 'C').id });
    const waiting = await q1.takeTicket({ agencyId: bank.agency.id, serviceId: service(bank, 'C').id });
    expect(offered.ticket.number).toBe('C-001');
    await app1.close();

    // Après le redémarrage
    const app2 = await createTestApp();
    const q2 = app2.get(QueueService);
    const queue = await q2.getQueue(bank.agency.id);
    expect(queue.map((t) => [t.number, t.status])).toEqual([
      ['C-001', 'OFFERED'],
      ['C-002', 'WAITING'],
    ]);
    expect(queue[1].id).toBe(waiting.ticket.id);

    const next = await q2.takeTicket({ agencyId: bank.agency.id, serviceId: service(bank, 'C').id });
    expect(next.ticket.number).toBe('C-003');

    // L'agent reprend là où il en était
    const called = await q2.accept(offered.ticket.id, agent);
    expect(called.status).toBe('CALLED');
    await app2.close();
  });
});
