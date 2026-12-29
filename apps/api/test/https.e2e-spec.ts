import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { get as httpGet } from 'node:http';
import { get as httpsGet } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { X509Certificate } from 'node:crypto';
import { AppModule } from '../src/app.module.js';
import { configureApp, httpsOptions } from '../src/bootstrap.js';
import { validateEnv } from '../src/config/env.js';

const TLS = join(import.meta.dirname, 'tls');
const SCRIPT = join(import.meta.dirname, '../../../scripts/tls/creer-certificats.sh');
const ca = readFileSync(join(TLS, 'ca.crt'));

const fetchHttps = (port: number, opts: { ca?: Buffer } = {}) =>
  new Promise<{ status: number; body: string }>((resolve, reject) => {
    httpsGet({ host: '127.0.0.1', port, path: '/api/health', ca: opts.ca }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
    }).on('error', reject);
  });

const hasOpenssl = (() => {
  try {
    execFileSync('openssl', ['version'], { stdio: 'ignore' });
    execFileSync('bash', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

describe('Connexions chiffrées sur le réseau de l’agence (HTTPS)', () => {
  describe('configuration', () => {
    const base = { DATABASE_URL: 'postgres://u:p@localhost:1/x' };

    it('sans certificat : HTTP simple', () => {
      expect(httpsOptions(validateEnv(base))).toBeUndefined();
    });

    it('certificat et clé lus depuis les fichiers indiqués', () => {
      const opts = httpsOptions(
        validateEnv({ ...base, TLS_CERT_FILE: join(TLS, 'server.crt'), TLS_KEY_FILE: join(TLS, 'server.key') }),
      );
      expect(opts?.cert.toString()).toContain('BEGIN CERTIFICATE');
      expect(opts?.key.toString()).toContain('PRIVATE KEY');
    });

    it('une ligne laissée vide dans .env (« TLS_CERT_FILE= ») vaut « non renseignée » : HTTP simple', () => {
      expect(httpsOptions(validateEnv({ ...base, TLS_CERT_FILE: '', TLS_KEY_FILE: '' }))).toBeUndefined();
    });

    it('refuse un certificat sans clé, ou l’inverse', () => {
      expect(() => validateEnv({ ...base, TLS_CERT_FILE: join(TLS, 'server.crt') })).toThrow(/TLS_KEY_FILE/);
      expect(() => validateEnv({ ...base, TLS_KEY_FILE: join(TLS, 'server.key') })).toThrow(/TLS_CERT_FILE/);
    });

    it('message clair si un fichier est introuvable', () => {
      const env = validateEnv({ ...base, TLS_CERT_FILE: join(TLS, 'absent.crt'), TLS_KEY_FILE: join(TLS, 'server.key') });
      expect(() => httpsOptions(env)).toThrow(/absent\.crt/);
    });
  });

  describe('serveur', () => {
    let app: INestApplication;
    let port: number;

    beforeAll(async () => {
      const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
      app = moduleRef.createNestApplication({
        logger: false,
        httpsOptions: {
          cert: readFileSync(join(TLS, 'server.crt')),
          key: readFileSync(join(TLS, 'server.key')),
        },
      });
      configureApp(app);
      await app.listen(0, '127.0.0.1');
      port = (app.getHttpServer().address() as AddressInfo).port;
    });
    afterAll(() => app.close());

    it('répond en HTTPS aux postes qui ont installé l’autorité de l’agence', async () => {
      const res = await fetchHttps(port, { ca });
      expect(res.status).toBe(200);
      expect(JSON.parse(res.body)).toMatchObject({ status: 'ok' });
    });

    it('un poste sans l’autorité de l’agence refuse la connexion', async () => {
      await expect(fetchHttps(port)).rejects.toThrow(/certificate|self.signed|issuer/i);
    });

    it('ne répond pas en clair', async () => {
      const outcome = await new Promise<string>((resolve) => {
        httpGet({ host: '127.0.0.1', port, path: '/api/health' }, (res) => resolve(`status ${res.statusCode}`)).on(
          'error',
          () => resolve('erreur'),
        );
      });
      expect(outcome).not.toBe('status 200');
    });
  });

  describe.skipIf(!hasOpenssl)('script de création des certificats', () => {
    let dir: string;
    beforeAll(() => {
      dir = mkdtempSync(join(tmpdir(), 'qms-tls-'));
    });
    afterAll(() => rmSync(dir, { recursive: true, force: true }));

    it('crée l’autorité et le certificat du serveur pour les adresses données', () => {
      execFileSync('bash', [SCRIPT, dir, '192.168.1.10', 'qms-kaloum.local'], { stdio: 'pipe' });
      const caCert = new X509Certificate(readFileSync(join(dir, 'ca.crt')));
      const server = new X509Certificate(readFileSync(join(dir, 'server.crt')));
      expect(caCert.ca).toBe(true);
      expect(server.verify(caCert.publicKey)).toBe(true);
      expect(server.checkIP('192.168.1.10')).toBe('192.168.1.10');
      expect(server.checkHost('qms-kaloum.local')).toBe('qms-kaloum.local');
    });

    it('relancé, renouvelle le certificat du serveur sans changer l’autorité', () => {
      const before = readFileSync(join(dir, 'ca.crt'), 'utf8');
      const oldServer = readFileSync(join(dir, 'server.crt'), 'utf8');
      execFileSync('bash', [SCRIPT, dir, '192.168.1.11'], { stdio: 'pipe' });
      expect(readFileSync(join(dir, 'ca.crt'), 'utf8')).toBe(before);
      const server = new X509Certificate(readFileSync(join(dir, 'server.crt')));
      expect(readFileSync(join(dir, 'server.crt'), 'utf8')).not.toBe(oldServer);
      expect(server.verify(new X509Certificate(before).publicKey)).toBe(true);
      expect(server.checkIP('192.168.1.11')).toBe('192.168.1.11');
    });
  });
});
