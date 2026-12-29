import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

/** Configuration commune à l'application réelle et aux tests (préfixe, validation, Swagger). */
export function configureApp(app: INestApplication): INestApplication {
  app.setGlobalPrefix('api');
  app.enableCors();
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
