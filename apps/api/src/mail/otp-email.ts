import type { MailMessage } from './mailer.js';

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/**
 * E-mail du code de connexion. Le code n'est pas dans l'objet : il n'apparaît pas sur un écran
 * verrouillé. Mise en page en tableaux et styles en ligne (lus par tous les logiciels de messagerie).
 */
export function otpEmail(input: { to: { email: string; name: string }; code: string; minutes: number; sender: string }): MailMessage {
  const { code, minutes, sender } = input;
  const name = input.to.name;
  const text = [
    `Bonjour ${name},`,
    '',
    `Votre code de connexion : ${code}`,
    '',
    `Il est valable ${minutes} minutes et ne sert qu'une fois.`,
    'Ne le communiquez à personne : aucun collègue ni administrateur ne vous le demandera.',
    '',
    "Vous n'avez pas essayé de vous connecter ? Prévenez votre administrateur : votre mot de passe est peut-être connu de quelqu'un d'autre.",
    '',
    sender,
  ].join('\n');

  const html = `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Code de connexion</title></head>
<body style="margin:0;padding:0;background:#eef1f4;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef1f4;padding:32px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:12px;overflow:hidden;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1b2430;">
<tr><td style="background:#123b3a;padding:20px 28px;color:#ffffff;font-size:15px;font-weight:600;letter-spacing:.2px;">${esc(sender)}</td></tr>
<tr><td style="padding:28px 28px 8px;font-size:16px;line-height:1.5;">Bonjour ${esc(name)},<br>voici votre code de connexion :</td></tr>
<tr><td align="center" style="padding:16px 28px;">
<div style="display:inline-block;padding:14px 26px;border:2px solid #123b3a;border-radius:10px;font-size:34px;font-weight:700;letter-spacing:6px;font-family:Consolas,'Courier New',monospace;color:#123b3a;">${esc(code)}</div>
</td></tr>
<tr><td style="padding:8px 28px 4px;font-size:14px;line-height:1.55;color:#3d4a5a;">Valable <strong>${minutes} minutes</strong>, une seule fois. Ne le communiquez à personne&nbsp;: aucun collègue ni administrateur ne vous le demandera.</td></tr>
<tr><td style="padding:16px 28px 28px;font-size:13px;line-height:1.55;color:#5b6878;border-top:1px solid #e3e8ee;">Vous n'avez pas essayé de vous connecter&nbsp;? Prévenez votre administrateur&nbsp;: votre mot de passe est peut-être connu de quelqu'un d'autre.</td></tr>
</table>
</td></tr></table>
</body></html>`;

  return { to: { email: input.to.email, name }, subject: 'Votre code de connexion', text, html };
}
