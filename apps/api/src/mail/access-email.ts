import type { MailMessage } from './mailer.js';

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export type AccessEmailKind = 'welcome' | 'reset' | 'email';

export interface AccessEmailInput {
  to: { email: string; name: string };
  /**
   * `welcome` : nouveau compte. `reset` : nouveau mot de passe donné par l'administrateur.
   * `email` : adresse du compte corrigée par l'administrateur (accès envoyé à la nouvelle).
   */
  kind: AccessEmailKind;
  password: string;
  loginUrl: string;
  /** Client (banque, hôpital…) du compte, s'il y en a un. */
  organizationName?: string | null;
  sender: string;
}

/**
 * E-mail d'accès : lien de connexion, identifiant et mot de passe généré par le serveur.
 * Le mot de passe n'est jamais dans l'objet (il n'apparaît pas sur un écran verrouillé).
 */
export function accessEmail(input: AccessEmailInput): MailMessage {
  const { to, kind, password, loginUrl, organizationName, sender } = input;
  const org = organizationName ? ` (${organizationName})` : '';
  const subject = kind === 'reset' ? `Votre nouveau mot de passe ${sender}` : `Votre accès à ${sender}`;
  const intro = {
    welcome: `Un compte a été créé pour vous${org}.`,
    reset: 'Votre administrateur vous a attribué un nouveau mot de passe. L’ancien ne fonctionne plus.',
    email: `L’adresse de votre compte a été corrigée par votre administrateur${org} : c’est désormais celle-ci qui vous identifie.`,
  }[kind];
  const text = [
    `Bonjour ${to.name},`,
    '',
    intro,
    '',
    `Connexion : ${loginUrl}`,
    `Identifiant : ${to.email}`,
    `Mot de passe : ${password}`,
    '',
    'Après votre première connexion, changez ce mot de passe dans « Mon profil ».',
    'Ne le communiquez à personne : aucun collègue ni administrateur ne vous le demandera.',
    '',
    sender,
  ].join('\n');

  const row = (label: string, value: string, mono = false) =>
    `<tr><td style="padding:6px 0;color:#5b6878;font-size:14px;width:120px;vertical-align:top;">${label}</td>` +
    `<td style="padding:6px 0;font-size:15px;${mono ? "font-family:Consolas,'Courier New',monospace;font-weight:700;letter-spacing:1px;color:#13233f;" : ''}">${value}</td></tr>`;

  const html = `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#eef1f4;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef1f4;padding:32px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:12px;overflow:hidden;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1b2430;">
<tr><td style="background:#13233f;padding:20px 28px;color:#ffffff;font-size:15px;font-weight:600;"><span style="display:inline-block;background:#ffc72c;color:#3a2c00;border-radius:6px;padding:2px 8px;margin-right:8px;font-weight:800;">Q</span>${esc(sender)}</td></tr>
<tr><td style="padding:28px 28px 8px;font-size:16px;line-height:1.5;">Bonjour ${esc(to.name)},<br>${esc(intro)}</td></tr>
<tr><td style="padding:12px 28px;">
<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border:1px solid #e3e8ee;border-radius:10px;padding:10px 16px;">
${row('Identifiant', esc(to.email))}
${row('Mot de passe', esc(password), true)}
</table>
</td></tr>
<tr><td align="center" style="padding:14px 28px 6px;">
<a href="${esc(loginUrl)}" style="display:inline-block;background:#13233f;color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;padding:12px 26px;border-radius:8px;">Se connecter</a>
<div style="font-size:12px;color:#5b6878;margin-top:8px;word-break:break-all;">${esc(loginUrl)}</div>
</td></tr>
<tr><td style="padding:16px 28px 28px;font-size:13px;line-height:1.55;color:#3d4a5a;border-top:1px solid #e3e8ee;">Après votre première connexion, changez ce mot de passe dans <strong>Mon profil</strong>. Ne le communiquez à personne&nbsp;: aucun collègue ni administrateur ne vous le demandera.</td></tr>
</table>
</td></tr></table>
</body></html>`;

  return { to, subject, text, html };
}
