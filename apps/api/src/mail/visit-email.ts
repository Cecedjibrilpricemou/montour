import type { MailMessage } from './mailer.js';

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** « samedi 27 décembre 2026 à 15:00 » dans le fuseau de l'agence. */
export function visitDateLabel(date: Date, timeZone: string): string {
  const day = new Intl.DateTimeFormat('fr-FR', { timeZone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(date);
  const time = new Intl.DateTimeFormat('fr-FR', { timeZone, hour: '2-digit', minute: '2-digit' }).format(date);
  return `${day} à ${time}`;
}

/** « 1 h 05 min », « 25 min ». */
function duration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h} h ${String(m).padStart(2, '0')} min` : `${m} min`;
}

/**
 * Arrivée par rapport à l'heure prévue, pour que l'hôte décide :
 * « Prévu à 12:00, arrivé(e) à 10:02 : en avance de 1 h 58 min ». À 10 minutes près : à l'heure.
 */
export function arrivalTiming(scheduledAt: Date, arrivedAt: Date, timeZone: string): string {
  const hm = (d: Date) => new Intl.DateTimeFormat('fr-FR', { timeZone, hour: '2-digit', minute: '2-digit' }).format(d);
  const diff = Math.round((arrivedAt.getTime() - scheduledAt.getTime()) / 60_000);
  const gap = Math.abs(diff) <= 10 ? 'à l’heure' : diff < 0 ? `en avance de ${duration(-diff)}` : `en retard de ${duration(diff)}`;
  return `Prévu à ${hm(scheduledAt)}, arrivé(e) à ${hm(arrivedAt)} : ${gap}`;
}

interface Button {
  label: string;
  url: string;
  tone?: 'primary' | 'plain' | 'danger';
}

/** Mise en page commune : bandeau de la plateforme, texte, lignes clé/valeur, boutons. */
function layout(opts: { sender: string; title: string; greeting: string; intro: string; rows: [string, string][]; buttons?: Button[]; footer: string }): string {
  const row = ([label, value]: [string, string]) =>
    `<tr><td style="padding:6px 0;color:#5b6878;font-size:14px;width:130px;vertical-align:top;">${esc(label)}</td>` +
    `<td style="padding:6px 0;font-size:15px;color:#13233f;font-weight:600;">${esc(value)}</td></tr>`;
  const color = { primary: ['#13233f', '#ffffff'], plain: ['#eef1f4', '#13233f'], danger: ['#ffffff', '#b42318'] } as const;
  const button = (b: Button) => {
    const [bg, fg] = color[b.tone ?? 'plain'];
    const border = b.tone === 'danger' ? 'border:2px solid #b42318;' : '';
    return `<a href="${esc(b.url)}" style="display:inline-block;margin:4px;background:${bg};color:${fg};${border}text-decoration:none;font-weight:700;font-size:15px;padding:12px 20px;border-radius:8px;">${esc(b.label)}</a>`;
  };
  return `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(opts.title)}</title></head>
<body style="margin:0;padding:0;background:#eef1f4;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef1f4;padding:32px 12px;"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:12px;overflow:hidden;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1b2430;">
<tr><td style="background:#13233f;padding:20px 28px;color:#ffffff;font-size:15px;font-weight:600;"><span style="display:inline-block;background:#ffc72c;color:#3a2c00;border-radius:6px;padding:2px 8px;margin-right:8px;font-weight:800;">Q</span>${esc(opts.sender)}</td></tr>
<tr><td style="padding:28px 28px 8px;font-size:16px;line-height:1.5;">${esc(opts.greeting)}<br>${esc(opts.intro)}</td></tr>
<tr><td style="padding:12px 28px;"><table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border:1px solid #e3e8ee;border-radius:10px;padding:10px 16px;">${opts.rows.map(row).join('')}</table></td></tr>
${opts.buttons?.length ? `<tr><td align="center" style="padding:14px 24px 6px;">${opts.buttons.map(button).join('')}</td></tr>` : ''}
<tr><td style="padding:16px 28px 28px;font-size:13px;line-height:1.55;color:#3d4a5a;border-top:1px solid #e3e8ee;">${esc(opts.footer)}</td></tr>
</table></td></tr></table></body></html>`;
}

export interface InvitationInput {
  to: { email: string; name: string };
  hostName: string;
  organizationName: string;
  agencyName: string;
  when: string;
  purpose: string;
  /** Code affiché (« K7MP-2QXA ») : le QR code joint contient le même. */
  code: string;
  qrPng: Buffer;
  sender: string;
}

/** Carte du visiteur : rendez-vous, code et QR code à présenter à l'accueil (slide 8). */
export function visitInvitationEmail(i: InvitationInput): MailMessage {
  const subject = `Votre rendez-vous avec ${i.hostName} — ${i.organizationName}`;
  const intro =
    `${i.hostName} vous attend. En arrivant, à la borne, touchez « J’ai un rendez-vous » puis présentez le QR code joint ` +
    `ou tapez le code ci-dessous. Vous pouvez aussi le montrer à l’accueil.`;
  const rows: [string, string][] = [
    ['Personne visitée', i.hostName],
    ['Lieu', `${i.organizationName}, ${i.agencyName}`],
    ['Date', i.when],
    ['Motif', i.purpose],
    ['Code', i.code],
  ];
  const footer =
    'Ce code ne sert qu’une fois, le jour prévu. Gardez cet e-mail : il n’y a pas de seconde carte. ' +
    'Carte perdue ou jour manqué : demandez un nouveau rendez-vous à la personne visitée.';
  const text = [`Bonjour ${i.to.name},`, '', intro, '', ...rows.map(([k, v]) => `${k} : ${v}`), '', footer, '', i.sender].join('\n');
  return {
    to: i.to,
    subject,
    text,
    html: layout({ sender: i.sender, title: subject, greeting: `Bonjour ${i.to.name},`, intro, rows, footer }),
    attachments: [{ name: `rendez-vous-${i.code}.png`, contentBase64: i.qrPng.toString('base64') }],
  };
}

/** Rendez-vous annulé par l'hôte. */
export function visitCancelledEmail(i: { to: { email: string; name: string }; hostName: string; organizationName: string; when: string; sender: string }): MailMessage {
  const subject = `Rendez-vous annulé — ${i.organizationName}`;
  const intro = `${i.hostName} a annulé votre rendez-vous du ${i.when}. Votre code ne fonctionne plus.`;
  const footer = 'Pour convenir d’une autre date, contactez directement la personne visitée.';
  return {
    to: i.to,
    subject,
    text: [`Bonjour ${i.to.name},`, '', intro, '', footer, '', i.sender].join('\n'),
    html: layout({ sender: i.sender, title: subject, greeting: `Bonjour ${i.to.name},`, intro, rows: [], footer }),
  };
}

export interface ArrivalInput {
  to: { email: string; name: string };
  visitorName: string;
  visitorPhone: string;
  purpose: string;
  agencyName: string;
  /** Rendez-vous annoncé, ou visiteur arrivé sans rendez-vous. */
  invited: boolean;
  /** Écart avec l'heure prévue (rendez-vous seulement), voir `arrivalTiming`. */
  timing?: string;
  /** Page de réponse (lien personnel) : `…/visite/<jeton>`. */
  answerUrl: string;
  reminder: boolean;
  sender: string;
}

/**
 * Alerte à l'hôte : son visiteur est à l'accueil (slide 7). Chaque bouton ouvre la page de réponse
 * avec le choix déjà sélectionné ; un clic sur cette page confirme. Un lien ne change jamais rien
 * à lui seul : les logiciels de messagerie ouvrent parfois les liens pour les vérifier.
 */
export function visitArrivalEmail(i: ArrivalInput): MailMessage {
  const subject = `${i.reminder ? 'Rappel : ' : ''}${i.visitorName} est à l’accueil`;
  const intro = i.invited
    ? `${i.visitorName} est arrivé(e) pour son rendez-vous avec vous (${i.agencyName}). Dites à l’accueil si vous le recevez.`
    : `${i.visitorName} est à l’accueil (${i.agencyName}) et demande à vous voir, sans rendez-vous. Acceptez-vous de le recevoir ?`;
  const rows: [string, string][] = [
    ['Visiteur', i.visitorName],
    ['Téléphone', i.visitorPhone],
    ['Motif', i.purpose],
    ['Rendez-vous', i.invited ? 'Oui, annoncé' : 'Non, demande sur place'],
    ...(i.timing ? ([['Heure', i.timing]] as [string, string][]) : []),
  ];
  const buttons: Button[] = [
    { label: 'Recevoir', url: `${i.answerUrl}?choix=recevoir`, tone: 'primary' },
    { label: 'Patienter 10 min', url: `${i.answerUrl}?choix=patienter-10` },
    { label: 'Patienter 30 min', url: `${i.answerUrl}?choix=patienter-30` },
    { label: 'Refuser', url: `${i.answerUrl}?choix=refuser`, tone: 'danger' },
  ];
  const footer = 'Vous pouvez aussi répondre depuis « Mes visiteurs » sur la plateforme. Ce lien est personnel : ne le transférez pas.';
  const text = [
    `Bonjour ${i.to.name},`,
    '',
    intro,
    '',
    ...rows.map(([k, v]) => `${k} : ${v}`),
    '',
    `Répondre (recevoir, patienter ou refuser) : ${i.answerUrl}`,
    '',
    footer,
    '',
    i.sender,
  ].join('\n');
  return { to: i.to, subject, text, html: layout({ sender: i.sender, title: subject, greeting: `Bonjour ${i.to.name},`, intro, rows, buttons, footer }) };
}
