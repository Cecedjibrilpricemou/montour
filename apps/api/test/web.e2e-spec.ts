import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppModule } from '../src/app.module.js';
import { configureApp, serveWebApp } from '../src/bootstrap.js';

/**
 * Le serveur local sert aussi l'application web : borne, écrans et postes chargent leurs pages
 * depuis l'agence, sans Internet (slide 13).
 */
describe("Application web servie par le serveur local", () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;

  beforeAll(async () => {
    const dir = mkdtempSync(join(tmpdir(), 'qms-web-'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>QMS</title><app-root></app-root>');
    writeFileSync(join(dir, 'main-ABC123.js'), 'console.log("qms")');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
    configureApp(app);
    serveWebApp(app as NestExpressApplication, dir);
    await app.init();
    http = request(app.getHttpServer());
  });
  afterAll(() => app.close());

  it('fichiers de l’application, mis en cache longtemps (noms avec empreinte)', async () => {
    const res = await http.get('/main-ABC123.js').expect(200);
    expect(res.text).toContain('qms');
    expect(res.headers['cache-control']).toContain('max-age=31536000');
  });

  it('adresses de l’application (borne, écran, poste) : la page d’accueil, jamais mise en cache', async () => {
    for (const path of ['/', '/borne/01a2b1aa-6cfd-753c-8d04-982dfeee7ddd', '/ecran/x/guichet/y', '/agent', '/visite/jeton-0123456789abcdefghij?choix=recevoir']) {
      const res = await http.get(path).set('Accept', 'text/html').expect(200);
      expect(res.text).toContain('<app-root>');
      expect(res.headers['cache-control']).toBe('no-cache');
    }
  });

  it("l'API reste l'API : route inconnue en JSON 404, santé intacte", async () => {
    const res = await http.get('/api/inexistant').set('Accept', 'text/html').expect(404);
    expect(res.headers['content-type']).toContain('application/json');
    await http.get('/api/health').expect(200);
  });
});
