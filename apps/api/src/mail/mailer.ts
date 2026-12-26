/** Un e-mail transactionnel (texte brut et HTML). */
export interface MailMessage {
  to: { email: string; name?: string };
  subject: string;
  text: string;
  html: string;
}

/** Envoi d'e-mails ; l'implémentation dépend de `MAIL_TRANSPORT` (voir MailModule). */
export abstract class Mailer {
  /** Rejette si le message n'a pas pu être remis au service d'envoi. */
  abstract send(message: MailMessage): Promise<void>;
}
