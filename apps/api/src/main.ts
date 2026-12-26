import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { join } from 'node:path';
import { AppModule } from './app.module.js';
import { configureApp, httpsOptions, serveWebApp } from './bootstrap.js';
import { validateEnv } from './config/env.js';

/** Build de l'application web ; WEB_DIST permet de le placer ailleurs sur le serveur. */
const WEB_DIST =
  process.env.WEB_DIST ?? join(import.meta.dirname, '../../web/dist/web/browser');

async function bootstrap() {
  const tls = httpsOptions(validateEnv(process.env));
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    httpsOptions: tls,
  });
  configureApp(app);
  if (serveWebApp(app, WEB_DIST))
    Logger.log(`Application web servie depuis ${WEB_DIST}`, 'Bootstrap');
  else
    Logger.warn(
      `Application web absente (${WEB_DIST}) : API seule. Lancer « npm run build -w @qms/web ».`,
      'Bootstrap',
    );
  const port = process.env.PORT ?? 3004;
  await app.listen(port);
  Logger.log(
    tls
      ? `HTTPS activé : https://<adresse du serveur>:${port}`
      : `HTTP simple sur le port ${port} (sans TLS_CERT_FILE / TLS_KEY_FILE)`,
    'Bootstrap',
  );
}
await bootstrap();
