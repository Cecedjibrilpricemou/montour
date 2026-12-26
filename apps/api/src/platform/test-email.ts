import type { MailMessage } from '../mail/mailer.js';

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** E-mail de test demandé par l'éditeur depuis les paramètres : l'envoi fonctionne. */
export function testEmail(input: { to: { email: string; name: string }; sender: string; publicUrl: string | null }): MailMessage {
  const { to, sender, publicUrl } = input;
  const lines = [
    `Bonjour ${to.name},`,
    '',
    'Cet e-mail de test confirme que la plateforme envoie bien ses messages :',
    'les accès des nouveaux comptes et les codes de connexion arriveront de la même façon.',
    ...(publicUrl ? ['', `Adresse de la plateforme : ${publicUrl}`] : []),
    '',
    'Aucune action n’est nécessaire.',
    '',
    sender,
  ];
  const html = `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>E-mail de test</title></head>
<body style="margin:0;padding:0;background:#eef1f4;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef1f4;padding:32px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:12px;font-family:Segoe UI,Arial,sans-serif;color:#13233f;">
<tr><td style="padding:28px 28px 8px;font-size:20px;font-weight:700;">E-mail de test reçu</td></tr>
<tr><td style="padding:8px 28px 24px;font-size:15px;line-height:1.55;">
<p style="margin:0 0 12px;">Bonjour ${esc(to.name)},</p>
<p style="margin:0 0 12px;">Cet e-mail de test confirme que la plateforme envoie bien ses messages : les accès des nouveaux comptes et les codes de connexion arriveront de la même façon.</p>
${publicUrl ? `<p style="margin:0 0 12px;">Adresse de la plateforme : <a href="${esc(publicUrl)}" style="color:#1f5fbf;">${esc(publicUrl)}</a></p>` : ''}
<p style="margin:0;color:#5a6b85;">Aucune action n’est nécessaire.</p>
</td></tr>
<tr><td style="padding:16px 28px;border-top:1px solid #dde2e9;font-size:13px;color:#5a6b85;">${esc(sender)}</td></tr>
</table>
</td></tr></table>
</body></html>`;
  return { to, subject: `${sender} : e-mail de test`, text: lines.join('\n'), html };
}
