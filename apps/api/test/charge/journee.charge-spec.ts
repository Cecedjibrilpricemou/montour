import type { INestApplication } from '@nestjs/common';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { io, type Socket } from 'socket.io-client';
import { RealtimeEvent } from '@qms/shared';
import { eq } from 'drizzle-orm';
import { createTestApp, getDb, resetDb } from '../helpers.js';
import { provisionAgency, type Agency } from '../fixtures.js';
import { UsersService } from '../../src/auth/users.service.js';
import { tickets } from '../../src/db/schema.js';

/**
 * Une journée d'agence compressée (cahier des charges : 3000 tickets par jour, 50 guichets).
 * Le serveur tourne dans son propre processus (dist/main.js, comme en production) ; 50 agents connectés en temps réel (cookie de session), tickets pris en
 * rafales par la borne. Mesure : temps de prise de ticket, délai d'alerte de l'agent (< 2 s
 * exigé), temps de réponse du tableau de bord sous charge. Vérifie : aucun ticket perdu,
 * aucun doublon, aucun ticket servi deux fois.
 *
 * Deux scénarios, sur les mêmes 50 agents :
 * - rafale : les 3000 tickets de la journée pris d'affilée par 12 bornes sans pause (saturation
 *   volontaire) → justesse (ni perte, ni doublon, ni double service), débit, alerte < 2 s ;
 * - heure de pointe : arrivées à rythme fixe (CHARGE_PEAK_PER_MIN, 120/min, soit 24 fois la
 *   moyenne d'une journée de 3000 tickets sur 10 h) → prise de ticket < 300 ms (p95).
 *
 * Réglages : CHARGE_TICKETS (3000), CHARGE_AGENTS (50), CHARGE_KIOSKS (12),
 * CHARGE_PEAK_PER_MIN (120), CHARGE_PEAK_SECONDS (90).
 */
const TICKETS = Number(process.env.CHARGE_TICKETS ?? 3000);
const AGENTS = Number(process.env.CHARGE_AGENTS ?? 50);
const KIOSKS = Number(process.env.CHARGE_KIOSKS ?? 12);
const PEAK_PER_MIN = Number(process.env.CHARGE_PEAK_PER_MIN ?? 120);
const PEAK_SECONDS = Number(process.env.CHARGE_PEAK_SECONDS ?? 90);
const PWD = 'MotDePasse#2026';

const pct = (xs: number[], p: number) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]);
};
const stats = (xs: number[]) => ({ n: xs.length, p50: pct(xs, 50), p95: pct(xs, 95), p99: pct(xs, 99), max: Math.round(Math.max(0, ...xs)) });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('Charge : une journée d’agence (3000 tickets, 50 guichets)', () => {
  let app: INestApplication;
  let base: string;
  let bank: Agency;
  let server: ChildProcess;
  const sockets: Socket[] = [];
  const report: Record<string, unknown> = { date: new Date().toISOString() };

  // État partagé par les deux scénarios
  const created = new Map<string, number>(); // ticketId → instant de la demande de ticket
  let offerLatency: number[] = [];
  let cycle: number[] = [];
  const served = new Map<string, string>(); // ticketId → agent
  const errors: string[] = [];
  let closed = 0;
  let bankId = '';

  const call = async (method: string, path: string, cookie?: string, body?: unknown) => {
    const t0 = performance.now();
    const res = await fetch(base + path, {
      method,
      headers: { ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const ms = performance.now() - t0;
    const text = await res.text();
    return { status: res.status, ms, body: text ? JSON.parse(text) : null, headers: res.headers };
  };

  /** Prend un ticket à la borne ; renvoie le temps de réponse, ou null en cas d'échec. */
  const takeOne = async (): Promise<number | null> => {
    const serviceId = bank.services[Math.floor(Math.random() * bank.services.length)].id;
    const sentAt = performance.now();
    const r = await call('POST', `/api/agencies/${bankId}/tickets`, undefined, { serviceId });
    if (r.status !== 201) {
      errors.push(`ticket → ${r.status} ${r.body?.message ?? ''}`);
      return null;
    }
    created.set(r.body.id, sentAt);
    return r.ms;
  };

  /** Attend que tous les tickets pris soient servis (filet : les agents libres interrogent le serveur). */
  const drain = async () => {
    const deadline = performance.now() + 10 * 60_000;
    while (closed < created.size && performance.now() < deadline) {
      await sleep(500);
      await Promise.all(sockets.map((s) => (s as Socket & { poll?: () => Promise<void> }).poll?.()));
    }
  };

  /** Le chef d'agence regarde son tableau de bord toutes les 500 ms pendant `work`. */
  const watchDashboard = async <T>(chef: string, work: () => Promise<T>) => {
    const samples: number[] = [];
    let running = true;
    const loop = (async () => {
      while (running) {
        const d = await call('GET', `/api/agencies/${bankId}/dashboard`, chef);
        if (d.status === 200) samples.push(d.ms);
        await sleep(500);
      }
    })();
    try {
      await work();
    } finally {
      running = false;
      await loop;
    }
    return samples;
  };
  let chef = '';

  beforeAll(async () => {
    // Préparation des données par les services (application de test, sans écoute réseau)…
    app = await createTestApp();
    await resetDb(getDb(app));
    bank = await provisionAgency(app, 'BANK', AGENTS);
    bankId = bank.agency.id;
    // …puis le vrai serveur, seul dans son processus.
    const port = 3900 + Math.floor(Math.random() * 90);
    base = `http://127.0.0.1:${port}`;
    server = spawn(process.execPath, [join(import.meta.dirname, '../../dist/main.js')], {
      env: { ...process.env, PORT: String(port), NODE_ENV: 'production', AUTH_RATE_LIMIT: '100000', TICKET_RATE_LIMIT: '100000', WEB_DIST: 'aucun' },
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    for (let i = 0; ; i++) {
      try {
        if ((await fetch(`${base}/api/health`)).ok) break;
      } catch {
        /* pas encore prêt */
      }
      if (i > 120) throw new Error('Le serveur ne démarre pas (npm run build ?)');
      await sleep(250);
    }
  });

  afterAll(async () => {
    for (const s of sockets) s.disconnect();
    server?.kill();
    await app.close();
  });

  /** 50 agents : compte, connexion, guichet ouvert, temps réel ; et le chef d'agence. */
  beforeAll(async () => {
    const users = app.get(UsersService);
    await Promise.all(
      Array.from({ length: AGENTS }, async (_, i) => {
        const email = `agent${i + 1}@charge.test`;
        await users.create({ email, fullName: `Agent ${i + 1}`, password: PWD, roles: ['AGENT'], organizationId: bank.organization.id, agencyId: bank.agency.id });
        const login = await call('POST', '/api/auth/login', undefined, { email, password: PWD });
        const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];
        await call('POST', `/api/counters/${bank.counters[i].id}/open`, cookie);
        const socket = io(base, { extraHeaders: { cookie }, transports: ['websocket'], forceNew: true });
        sockets.push(socket);
        await new Promise<void>((ok, ko) => {
          socket.once('connect', () => ok());
          socket.once('connect_error', ko);
        });

        // Un agent traite un ticket à la fois ; s'il rate un événement, il interroge le serveur.
        let busy = false;
        const work = async (ticketId: string) => {
          if (busy) return;
          busy = true;
          try {
            const t0 = performance.now();
            for (const step of ['accept', 'start', 'close']) {
              const r = await call('POST', `/api/tickets/${ticketId}/${step}`, cookie);
              if (r.status >= 300) {
                errors.push(`${step} ${ticketId} → ${r.status} ${r.body?.message ?? ''}`);
                return;
              }
            }
            if (served.has(ticketId)) errors.push(`servi deux fois : ${ticketId}`);
            served.set(ticketId, email);
            closed++;
            cycle.push(performance.now() - t0);
          } finally {
            busy = false;
          }
          const next = await call('GET', '/api/agent/current', cookie);
          if (next.body?.status === 'OFFERED') void work(next.body.id);
        };
        socket.on(RealtimeEvent.TICKET_OFFERED, (t: { id: string; offerExpiresAt: string }) => {
          // Délai d'alerte : de la décision du serveur (échéance − 30 s) à la réception par l'agent.
          offerLatency.push(Math.max(0, Date.now() - (Date.parse(t.offerExpiresAt) - 30_000)));
          void work(t.id);
        });
        (socket as Socket & { poll?: () => Promise<void> }).poll = async () => {
          if (busy) return;
          const cur = await call('GET', '/api/agent/current', cookie);
          if (cur.body?.status === 'OFFERED') void work(cur.body.id);
        };
      }),
    );

    await users.create({ email: 'chef@charge.test', fullName: 'Chef', password: PWD, roles: ['SUPERVISOR'], organizationId: bank.organization.id, agencyId: bankId });
    chef = ((await call('POST', '/api/auth/login', undefined, { email: 'chef@charge.test', password: PWD })).headers.get('set-cookie') ?? '').split(';')[0];
  });

  afterAll(() => {
    mkdirSync(join(import.meta.dirname, 'resultats'), { recursive: true });
    writeFileSync(join(import.meta.dirname, 'resultats', 'journee.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
  });

  it('rafale : la journée entière d’affilée, sans perte, doublon ni double service ; alerte agent < 2 s', async () => {
    const take: number[] = [];
    let issued = 0;
    const started = performance.now();
    let issuedMs = 0;
    const dashboard = await watchDashboard(chef, async () => {
      await Promise.all(
        Array.from({ length: KIOSKS }, async () => {
          while (issued < TICKETS) {
            issued++;
            const ms = await takeOne();
            if (ms != null) take.push(ms);
          }
        }),
      );
      issuedMs = performance.now() - started;
      await drain();
    });
    const totalMs = performance.now() - started;

    const rows = await getDb(app).select({ id: tickets.id, number: tickets.number, status: tickets.status }).from(tickets).where(eq(tickets.agencyId, bankId));
    const numbers = new Set(rows.map((r) => r.number));
    const notClosed = rows.filter((r) => r.status !== 'DONE');
    const burst = {
      scenario: { tickets: TICKETS, agents: AGENTS, kiosks: KIOSKS },
      durationSeconds: { issuing: +(issuedMs / 1000).toFixed(1), total: +(totalMs / 1000).toFixed(1) },
      throughputTicketsPerMinute: Math.round((TICKETS / totalMs) * 60_000),
      takeTicketMs: stats(take),
      agentAlertMs: stats(offerLatency),
      agentCycleMs: stats(cycle),
      dashboardMs: stats(dashboard),
      ticketsInDb: rows.length,
      uniqueNumbers: numbers.size,
      closed: rows.length - notClosed.length,
      errors: errors.slice(0, 20),
      errorCount: errors.length,
    };
    report.rafale = burst;

    expect(errors).toEqual([]);
    expect(rows).toHaveLength(TICKETS);
    expect(numbers.size).toBe(TICKETS);
    expect(notClosed).toEqual([]);
    expect(served.size).toBe(TICKETS);
    expect(burst.agentAlertMs.p95).toBeLessThan(2000);
    expect(burst.dashboardMs.p95).toBeLessThan(1000);
    // Une journée de 3000 tickets absorbée en moins de 10 minutes.
    expect(burst.throughputTicketsPerMinute).toBeGreaterThan(300);
  });

  it('heure de pointe : arrivées régulières, ticket < 300 ms (p95), alerte agent < 2 s', async () => {
    offerLatency = [];
    cycle = [];
    const before = created.size;
    const take: number[] = [];
    const total = Math.round((PEAK_PER_MIN * PEAK_SECONDS) / 60);
    const gap = 60_000 / PEAK_PER_MIN;
    const started = performance.now();
    const dashboard = await watchDashboard(chef, async () => {
      const pending: Promise<void>[] = [];
      for (let i = 0; i < total; i++) {
        // Arrivées à rythme fixe (boucle ouverte) : la borne n'attend pas la réponse précédente.
        await sleep(Math.max(0, started + i * gap - performance.now()));
        pending.push(takeOne().then((ms) => void (ms != null && take.push(ms))));
      }
      await Promise.all(pending);
      await drain();
    });
    const peak = {
      scenario: { perMinute: PEAK_PER_MIN, seconds: PEAK_SECONDS, tickets: total, agents: AGENTS },
      takeTicketMs: stats(take),
      agentAlertMs: stats(offerLatency),
      agentCycleMs: stats(cycle),
      dashboardMs: stats(dashboard),
      served: created.size - before,
      errorCount: errors.length,
    };
    report.pointe = peak;

    expect(errors).toEqual([]);
    expect(closed).toBe(created.size);
    expect(peak.takeTicketMs.p95).toBeLessThan(300);
    expect(peak.agentAlertMs.p95).toBeLessThan(2000);
    expect(peak.dashboardMs.p95).toBeLessThan(1000);
  });
});
