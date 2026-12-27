import { Logger } from '@nestjs/common';
import { Mailer, type MailMessage } from './mailer.js';

/**
 * API transactionnelle de Brevo : `POST {BREVO_API_URL}/smtp/email`, clé dans l'en-tête `api-key`.
 * L'adresse de l'expéditeur doit être vérifiée dans le compte Brevo (Expéditeurs et domaines).
 */
export class BrevoMailer extends Mailer {
  private readonly logger = new Logger('Brevo');

  constructor(
    private readonly opts: { apiKey: string; apiUrl: string; from: string; fromName: string; timeoutMs?: number },
  ) {
    super();
  }

  async send(m: MailMessage): Promise<void> {
    let res: Response;
    try {
      res = await fetch(`${this.opts.apiUrl.replace(/\/$/, '')}/smtp/email`, {
        method: 'POST',
        headers: { 'api-key': this.opts.apiKey, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          sender: { email: this.opts.from, name: this.opts.fromName },
          to: [m.to.name ? { email: m.to.email, name: m.to.name } : { email: m.to.email }],
          subject: m.subject,
          textContent: m.text,
          htmlContent: m.html,
          ...(m.attachments?.length
            ? { attachment: m.attachments.map((a) => ({ name: a.name, content: a.contentBase64 })) }
            : {}),
        }),
        signal: AbortSignal.timeout(this.opts.timeoutMs ?? 10_000),
      });
    } catch (e) {
      this.logger.warn(`Brevo injoignable : ${e instanceof Error ? e.message : e}`);
      throw new Error('Service d’envoi injoignable');
    }
    if (!res.ok) {
      // Le détail (clé invalide, expéditeur non vérifié…) va au journal, jamais à l'utilisateur.
      const detail = await res.text().catch(() => '');
      this.logger.error(`Brevo a refusé l'envoi (${res.status}) : ${detail.slice(0, 300)}`);
      throw new Error(`Envoi refusé (${res.status})`);
    }
  }
}

/** Développement : le message (code compris) est écrit dans le journal du serveur. */
export class LogMailer extends Mailer {
  private readonly logger = new Logger('E-mail (journal)');
  async send(m: MailMessage): Promise<void> {
    this.logger.log(`À ${m.to.email} — ${m.subject}\n${m.text}`);
  }
}

/** Aucun envoi configuré. */
export class DisabledMailer extends Mailer {
  async send(): Promise<void> {
    throw new Error('Aucun service d’envoi d’e-mails configuré (MAIL_TRANSPORT)');
  }
}
