import { Logger, type INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp, getDb, resetDb } from './helpers.js';
import { validateEnv } from '../src/config/env.js';

const EMAIL = 'editeur@deploiement.test';
const PWD = 'Choisi-dans-Dokploy-2026';
const ENV = { SUPER_ADMIN_EMAIL: EMAIL, SUPER_ADMIN_NAME: 'Éditeur QMS', SUPER_ADMIN_PASSWORD: PWD };

/**
 * Premier compte d'un serveur neuf : le super-administrateur est défini au déploiement
 * (variables d'environnement de Dokploy), créé au démarrage de l'API s'il n'existe pas.
 * Rien n'est affiché : ni dans la console, ni dans le journal.
 */
describe('Super-administrateur défini au déploiement', () => {
  let app: INestApplication | undefined;
  afterEach(async () => {
    vi.restoreAllMocks();
    await app?.close();
    app = undefined;
  });

  /** Base vide, puis démarrage de l'API avec `env` (la création a lieu au démarrage). */
  async function bootOnEmptyDb(env: Record<string, string>) {
    const cleaner = await createTestApp();
    await resetDb(getDb(cleaner));
    await cleaner.close();
    app = await createTestApp(env);
    return request(app.getHttpServer());
  }
  async function reboot(env: Record<string, string>) {
    await app!.close();
    app = await createTestApp(env);
    return request(app.getHttpServer());
  }
  const login = (http: ReturnType<typeof request>, password: string) =>
    http.post('/api/auth/login').send({ email: EMAIL, password });

  it('crée le compte au démarrage avec le mot de passe choisi au déploiement', async () => {
    const http = await bootOnEmptyDb(ENV);
    const res = await login(http, PWD).expect(201);
    expect(res.body.user).toMatchObject({ email: EMAIL, fullName: 'Éditeur QMS', roles: ['SUPER_ADMIN'], organizationId: null, agencyId: null });
  });

  it('n’affiche jamais le mot de passe (console et journal)', async () => {
    const written: string[] = [];
    const keep = (...args: unknown[]) => { written.push(args.map(String).join(' ')); };
    for (const level of ['log', 'warn', 'error', 'debug', 'verbose'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation(keep as never);
      vi.spyOn(console, level === 'verbose' ? 'info' : level).mockImplementation(keep);
    }
    vi.spyOn(process.stdout, 'write').mockImplementation(((chunk: unknown) => { keep(chunk); return true; }) as never);
    await bootOnEmptyDb(ENV);
    vi.restoreAllMocks();
    expect(written.join('\n')).not.toContain(PWD);
    expect(written.join('\n')).toContain(EMAIL); // seule l'adresse est signalée
  });

  it('ne touche pas au compte existant : le mot de passe changé dans « Mon profil » reste le bon', async () => {
    let http = await bootOnEmptyDb(ENV);
    http = await reboot({ ...ENV, SUPER_ADMIN_PASSWORD: 'Autre-mot-de-passe-2027', SUPER_ADMIN_NAME: 'Autre nom' });
    const res = await login(http, PWD).expect(201);
    expect(res.body.user.fullName).toBe('Éditeur QMS');
    await login(http, 'Autre-mot-de-passe-2027').expect(401);
  });

  it('sans les variables, aucun compte n’est créé', async () => {
    const http = await bootOnEmptyDb({});
    await login(http, PWD).expect(401);
  });

  it('refuse de démarrer avec une configuration incomplète ou un mot de passe trop court', () => {
    const base = { DATABASE_URL: 'postgres://u:p@localhost:1/db' };
    expect(() => validateEnv({ ...base, SUPER_ADMIN_EMAIL: EMAIL })).toThrow(/SUPER_ADMIN_PASSWORD/);
    expect(() => validateEnv({ ...base, SUPER_ADMIN_PASSWORD: PWD })).toThrow(/SUPER_ADMIN_EMAIL/);
    expect(() => validateEnv({ ...base, ...ENV, SUPER_ADMIN_PASSWORD: 'court' })).toThrow(/SUPER_ADMIN_PASSWORD/);
    expect(() => validateEnv({ ...base, ...ENV, SUPER_ADMIN_EMAIL: 'pas-une-adresse' })).toThrow(/SUPER_ADMIN_EMAIL/);
    // Le message d'erreur ne recopie pas le mot de passe.
    try { validateEnv({ ...base, ...ENV, SUPER_ADMIN_PASSWORD: 'court-123' }); } catch (e) {
      expect(String(e)).not.toContain('court-123');
    }
    expect(validateEnv({ ...base, ...ENV, SUPER_ADMIN_NAME: '' })).toMatchObject({ SUPER_ADMIN_EMAIL: EMAIL });
  });
});
