import { ValidationPipe, type INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { existsSync, readFileSync } from 'node:fs';
import type { Env } from './config/env.js';
import { join } from 'node:path';

/** Configuration commune à l'application réelle et aux tests (préfixe, validation, Swagger). */
export function configureApp(app: INestApplication): INestApplication {
  app.setGlobalPrefix('api');
  app.enableCors();
  // Les lots de synchronisation agence → cloud dépassent la limite par défaut (100 ko).
  (app as NestExpressApplication).useBodyParser('json', { limit: '2mb' });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );
  app.enableShutdownHooks();

  const config = new DocumentBuilder()
    .setTitle("QMS — API de gestion de file d'attente")
    .setDescription(
      [
        'API du serveur local (agence) et du cloud : borne, poste agent, affichages, administration.',
        '',
        '**Authentification** : `POST /api/auth/login` renvoie un jeton à passer dans `Authorization: Bearer …`.',
        '',
        '**Temps réel** : Socket.IO sur le même port. Événements : `ticket.offered`, `ticket.called`, ' +
          '`ticket.updated`, `queue.changed`.',
      ].join('\n'),
    )
    .setVersion('0.1.0')
    .addBearerAuth()
    .build();
  SwaggerModule.setup(
    'api/docs',
    app,
    SwaggerModule.createDocument(app, config),
    {
      jsonDocumentUrl: 'api/docs-json',
      customSiteTitle: 'QMS — Documentation API',
    },
  );
  return app;
}

/** Adresses réservées au serveur : jamais renvoyées vers l'application web. */
const SERVER_PATHS = /^\/(api|socket\.io)(\/|$)/;

/**
 * Sert l'application web (build Angular) depuis le serveur local : la borne, les écrans et les
 * postes fonctionnent sans Internet. Les fichiers à empreinte sont mis en cache un an ; toute
 * autre adresse de l'application renvoie `index.html`, jamais mis en cache.
 * Renvoie false si le dossier n'existe pas (API seule).
 */
export function serveWebApp(app: NestExpressApplication, dir: string): boolean {
  const index = join(dir, 'index.html');
  if (!existsSync(index)) return false;
  app.useStaticAssets(dir, {
    index: false,
    maxAge: '365d',
    immutable: true,
  });
  app.use((req: { method: string; path: string }, res: { setHeader(k: string, v: string): void; sendFile(p: string): void }, next: () => void) => {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || SERVER_PATHS.test(req.path)) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(index);
  });
  return true;
}

/**
 * Certificat et clé du serveur pour HTTPS, lus au démarrage ; undefined sans configuration TLS.
 * Un fichier illisible arrête le démarrage avec un message qui le nomme.
 */
export function httpsOptions(
  env: Pick<Env, 'TLS_CERT_FILE' | 'TLS_KEY_FILE'>,
): { cert: Buffer; key: Buffer } | undefined {
  if (!env.TLS_CERT_FILE || !env.TLS_KEY_FILE) return undefined;
  const read = (path: string, what: string) => {
    try {
      return readFileSync(path);
    } catch (e) {
      throw new Error(`${what} HTTPS illisible : ${path} (${(e as NodeJS.ErrnoException).code ?? e})`);
    }
  };
  return {
    cert: read(env.TLS_CERT_FILE, 'Certificat'),
    key: read(env.TLS_KEY_FILE, 'Clé'),
  };
}
