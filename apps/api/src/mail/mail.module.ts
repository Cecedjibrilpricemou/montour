import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Mailer } from './mailer.js';
import { BrevoMailer, DisabledMailer, LogMailer } from './transports.js';

@Global()
@Module({
  providers: [
    {
      provide: Mailer,
      inject: [ConfigService],
      useFactory: (config: ConfigService): Mailer => {
        switch (config.get<string>('MAIL_TRANSPORT')) {
          case 'brevo':
            return new BrevoMailer({
              apiKey: config.getOrThrow<string>('BREVO_API_KEY'),
              apiUrl: config.get<string>('BREVO_API_URL', 'https://api.brevo.com/v3'),
              from: config.getOrThrow<string>('MAIL_FROM'),
              fromName: config.get<string>('MAIL_FROM_NAME', "MonTour — File d'attente"),
            });
          case 'log':
            return new LogMailer();
          default:
            return new DisabledMailer();
        }
      },
    },
  ],
  exports: [Mailer],
})
export class MailModule {}
