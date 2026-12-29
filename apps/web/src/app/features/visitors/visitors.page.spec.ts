import { I18n } from '../../core/i18n';
import { TestBed } from '@angular/core/testing';
import { renderPage } from '../../../testing/render-page';
import type { Visit, VisitNotification } from '../../core/models';
import { VisitorsPage } from './visitors.page';

/** Jour local AAAA-MM-JJ, décalé de `days`. */
const day = (days = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
/** Date et heure locales, en ISO. */
const at = (hhmm: string, days = 0) => new Date(`${day(days)}T${hhmm}:00`).toISOString();

const visit = (over: Partial<Visit> = {}): Visit => ({
  id: 'v1',
  kind: 'INVITED',
  status: 'EXPECTED',
  visitorName: 'Alpha Bah',
  visitorPhone: '+224 620-00-00-01',
  visitorEmail: 'alpha@visiteur.test',
  purpose: 'Signature du contrat',
  scheduledAt: at('15:00'),
  visitDay: day(),
  agencyId: 'a1',
  agencyName: 'Agence de Kaloum',
  hostUserId: 'u-admin',
  hostName: 'Kadiatou Barry',
  arrivedAt: null,
  waitUntil: null,
  answeredAt: null,
  answerComment: null,
  escalatedAt: null,
  leftAt: null,
  ...over,
});
const note = (over: Partial<VisitNotification> = {}): VisitNotification => ({
  id: 'n1',
  kind: 'VISIT_ARRIVED',
  title: 'Alpha Bah est à l’accueil',
  body: 'Rendez-vous : Signature du contrat. Prévu à 12:00, arrivé(e) à 10:02 : en avance de 1 h 58 min. Répondez : recevoir, patienter ou refuser.',
  visitId: 'v1',
  createdAt: at('10:02'),
  readAt: null,
  ...over,
});

/**
 * « Mes visiteurs » (slides 7 et 8) : tout membre du personnel annonce ses visiteurs (la carte à
 * QR code leur part par e-mail), voit qui est à l'accueil et répond : recevoir, patienter ou
 * refuser ; ses messages reprennent les e-mails reçus.
 */
describe('Mes visiteurs', () => {
  async function setup(visits: Visit[] = [], notes: VisitNotification[] = [], opts: { agencyId?: string | null } = { agencyId: 'a1' }) {
    const p = await renderPage(VisitorsPage, { roles: ['AGENT'], agencyId: opts.agencyId });
    if (opts.agencyId === null) p.http.expectOne('/api/agencies').flush([
      { id: 'a1', name: 'Agence de Kaloum' },
      { id: 'a2', name: 'Agence de Ratoma' },
    ]);
    p.http.expectOne('/api/visits/mine').flush(visits);
    p.http.expectOne('/api/me/notifications').flush(notes);
    await p.flush();
    return p;
  }
  const reload = (p: Awaited<ReturnType<typeof setup>>, visits: Visit[], notes: VisitNotification[] = []) => {
    p.http.expectOne('/api/visits/mine').flush(visits);
    p.http.expectOne('/api/me/notifications').flush(notes);
    return p.flush();
  };

  afterEach(() => vi.useRealTimers());

  it('rien de prévu : une invitation à annoncer son premier visiteur', async () => {
    const p = await setup();
    expect(p.el.querySelector('h1')?.textContent).toContain('Mes visiteurs');
    expect(p.el.textContent).toContain('Aucun rendez-vous prévu');
    expect(p.button('Nouveau rendez-vous')).toBeTruthy();
    expect(p.el.textContent).not.toContain('À l’accueil maintenant');
  });

  it('nouveau rendez-vous : e-mail du visiteur obligatoire ; la carte lui est envoyée', async () => {
    const p = await setup();
    await p.click('Nouveau rendez-vous');
    const send = () => p.button('Envoyer le rendez-vous')!;
    expect(send().disabled).toBe(true);
    await p.type('#v-name', 'Alpha Bah');
    await p.type('#v-phone', '+224 620 00 00 01');
    // Le numéro collé avec +224 est remis au format local, tirets compris.
    expect((p.el.querySelector('#v-phone') as HTMLInputElement).value).toBe('620-00-00-01');
    await p.type('#v-purpose', 'Signature du contrat');
    await p.type('#v-date', day(1));
    await p.type('#v-time', '10:30');
    // Sans e-mail, pas de carte : le bouton reste grisé et la raison est dite.
    expect(send().disabled).toBe(true);
    expect(p.el.textContent).toContain('La carte de rendez-vous (code et QR code) est envoyée à cette adresse');
    await p.type('#v-email', 'alpha@visiteur.test');
    expect(send().disabled).toBe(false);
    await p.click('Envoyer le rendez-vous');
    const req = p.http.expectOne('/api/visits');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      agencyId: 'a1',
      visitorName: 'Alpha Bah',
      visitorPhone: '+224 620-00-00-01',
      visitorEmail: 'alpha@visiteur.test',
      purpose: 'Signature du contrat',
      scheduledAt: at('10:30', 1),
    });
    req.flush({ ...visit({ visitDay: day(1), scheduledAt: at('10:30', 1) }), cardSentTo: 'alpha@visiteur.test' });
    await p.flush();
    expect(p.toasts('success')).toEqual(['Rendez-vous envoyé — La carte (code et QR code) a été envoyée à alpha@visiteur.test.']);
    await reload(p, [visit({ visitDay: day(1), scheduledAt: at('10:30', 1) })]);
    expect(p.el.querySelector('#v-name')).toBeNull();
    expect(p.el.textContent).toContain('Demain');
    expect(p.el.textContent).toContain('10:30');
  });

  it('règles de saisie : prénom et nom, téléphone guinéen, e-mail valide — message sous le champ quitté', async () => {
    const p = await setup();
    await p.click('Nouveau rendez-vous');
    const blur = async (sel: string) => {
      p.el.querySelector(sel)!.dispatchEvent(new Event('blur'));
      await p.flush();
    };
    const err = (id: string) => p.el.querySelector(`#${id}`)?.textContent?.trim() ?? null;
    // +224 est affiché devant le champ ; les tirets se placent pendant la saisie.
    expect(p.el.querySelector('.prefix')?.textContent).toBe('+224');
    await p.type('#v-phone', '62545');
    expect((p.el.querySelector('#v-phone') as HTMLInputElement).value).toBe('625-45');
    // Pas de message tant que le champ n'a pas été quitté.
    expect(err('v-phone-error')).toBeNull();
    await blur('#v-phone');
    expect(err('v-phone-error')).toBe('Indiquez un numéro guinéen à 9 chiffres, par exemple 625-45-33-44 (+224 est ajouté automatiquement).');
    expect(p.el.querySelector('#v-phone')!.getAttribute('aria-describedby')).toBe('v-phone-error');
    await p.type('#v-phone', '625453344');
    expect((p.el.querySelector('#v-phone') as HTMLInputElement).value).toBe('625-45-33-44');
    expect(err('v-phone-error')).toBeNull();

    await p.type('#v-name', 'Alpha');
    await blur('#v-name');
    expect(err('v-name-error')).toBe('Indiquez le prénom et le nom, de 2 lettres au moins chacun (par exemple : Mariama Diallo).');
    expect(p.el.querySelector('#v-name')!.getAttribute('aria-invalid')).toBe('true');
    await p.type('#v-name', 'Alpha B4h');
    expect(err('v-name-error')).toBe('Le nom ne peut contenir que des lettres, des espaces, des traits d’union et des apostrophes.');
    await p.type('#v-name', 'Alpha  Bah');
    expect(err('v-name-error')).toBeNull();

    await p.type('#v-email', 'alpha@visiteur');
    await blur('#v-email');
    expect(err('v-email-error')).toBe('Indiquez une adresse e-mail valide (par exemple : prenom.nom@banque.gn).');
    await p.type('#v-purpose', 'Contrat');
    await p.type('#v-date', day());
    await p.type('#v-time', '16:00');
    expect(p.button('Envoyer le rendez-vous')!.disabled).toBe(true);
    await p.type('#v-email', 'Alpha@Visiteur.TEST');
    expect(p.button('Envoyer le rendez-vous')!.disabled).toBe(false);
    await p.click('Envoyer le rendez-vous');
    const body = p.http.expectOne('/api/visits').request.body;
    expect(body.visitorName).toBe('Alpha Bah');
    expect(body.visitorPhone).toBe('+224 625-45-33-44');
    expect(body.visitorEmail).toBe('alpha@visiteur.test');
  });

  it('e-mail impossible à envoyer : message clair, la saisie est gardée', async () => {
    const p = await setup();
    await p.click('Nouveau rendez-vous');
    for (const [sel, v] of [['#v-name', 'Alpha Bah'], ['#v-phone', '620000001'], ['#v-email', 'alpha@visiteur.test'], ['#v-purpose', 'Contrat'], ['#v-date', day()], ['#v-time', '16:00']])
      await p.type(sel, v);
    await p.click('Envoyer le rendez-vous');
    p.http.expectOne('/api/visits').flush(
      { message: 'L’e-mail du visiteur n’a pas pu être envoyé : vérifiez son adresse, puis réessayez. Le rendez-vous n’a pas été créé.' },
      { status: 502, statusText: 'Bad Gateway' },
    );
    await p.flush();
    expect(p.toasts('error')[0]).toContain('vérifiez son adresse');
    expect((p.el.querySelector('#v-email') as HTMLInputElement).value).toBe('alpha@visiteur.test');
  });

  it('administrateur du client (toutes les agences) : il choisit l’agence du rendez-vous', async () => {
    const p = await setup([], [], { agencyId: null });
    await p.click('Nouveau rendez-vous');
    const select = p.el.querySelector<HTMLSelectElement>('#v-agency')!;
    expect([...select.options].map((o) => o.textContent?.trim())).toEqual(['Choisissez l’agence', 'Agence de Kaloum', 'Agence de Ratoma']);
  });

  it('visiteur à l’accueil : en tête de page, avec l’écart à l’heure prévue', async () => {
    const p = await setup([
      visit({ status: 'ARRIVED', scheduledAt: at('12:00'), arrivedAt: at('10:02') }),
      visit({ id: 'v2', visitorName: 'Mamadou Sow', scheduledAt: at('16:00') }),
    ]);
    const now = p.el.querySelector('[data-testid=at-reception]')!;
    expect(now.textContent).toContain('À l’accueil maintenant');
    expect(now.textContent).toContain('Alpha Bah');
    expect(now.textContent).toContain('en avance de 1 h 58 min');
    expect(now.textContent).toContain('Signature du contrat');
    expect(now.textContent).not.toContain('Mamadou Sow');
  });

  it('recevoir, ou faire patienter 10, 20 ou 30 minutes : l’accueil est prévenu', async () => {
    const p = await setup([visit({ status: 'ARRIVED', arrivedAt: at('14:58') })]);
    const now = p.el.querySelector('[data-testid=at-reception]')!;
    expect(['Recevoir', 'Patienter 10 min', 'Patienter 20 min', 'Patienter 30 min', 'Refuser'].every((l) => p.button(l, now))).toBe(true);
    await p.click('Patienter 20 min', now);
    const wait = p.http.expectOne('/api/visits/v1/answer');
    expect(wait.request.body).toEqual({ answer: 'WAIT', waitMinutes: 20 });
    wait.flush(visit({ status: 'WAITING', arrivedAt: at('14:58'), waitUntil: at('15:20') }));
    await p.flush();
    expect(p.toasts('success')).toEqual(['Réponse envoyée — L’accueil fait patienter Alpha Bah 20 min.']);
    await reload(p, [visit({ status: 'WAITING', arrivedAt: at('14:58'), waitUntil: at('15:20') })]);
    expect(p.el.querySelector('[data-testid=at-reception]')!.textContent).toContain('Patiente jusqu’à 15:20');
    await p.click('Recevoir', p.el.querySelector('[data-testid=at-reception]'));
    const ok = p.http.expectOne('/api/visits/v1/answer');
    expect(ok.request.body).toEqual({ answer: 'ACCEPT' });
    ok.flush(visit({ status: 'ACCEPTED' }));
    await p.flush();
    expect(p.toasts('success')).toContain('Réponse envoyée — L’accueil sait que vous recevez Alpha Bah.');
    await reload(p, [visit({ status: 'ACCEPTED' })]);
    expect(p.el.querySelector('[data-testid=at-reception]')).toBeNull();
    expect(p.row('Alpha Bah')!.textContent).toContain('Reçu');
  });

  it('refuser : un motif est demandé, transmis par l’accueil', async () => {
    const p = await setup([visit({ status: 'ARRIVED', arrivedAt: at('14:58') })]);
    await p.click('Refuser', p.el.querySelector('[data-testid=at-reception]'));
    const confirm = () => p.button('Confirmer le refus')!;
    expect(confirm().disabled).toBe(true);
    await p.type('#refus-v1', 'En réunion, revenez jeudi.');
    await p.click('Confirmer le refus');
    const req = p.http.expectOne('/api/visits/v1/answer');
    expect(req.request.body).toEqual({ answer: 'REFUSE', comment: 'En réunion, revenez jeudi.' });
    req.flush(visit({ status: 'REFUSED', answerComment: 'En réunion, revenez jeudi.' }));
    await p.flush();
    expect(p.toasts('success')).toEqual(['Réponse envoyée — L’accueil explique à Alpha Bah que vous ne pouvez pas le recevoir.']);
    await reload(p, []);
  });

  it('réponse déjà donnée ailleurs (depuis l’e-mail) : message du serveur, la liste est rechargée', async () => {
    const p = await setup([visit({ status: 'ARRIVED', arrivedAt: at('14:58') })]);
    await p.click('Recevoir', p.el.querySelector('[data-testid=at-reception]'));
    p.http.expectOne('/api/visits/v1/answer').flush({ message: 'Vous avez déjà répondu : visiteur reçu.' }, { status: 409, statusText: 'Conflict' });
    await p.flush();
    expect(p.toasts('error')).toEqual(['Réponse non envoyée — Vous avez déjà répondu : visiteur reçu.']);
    await reload(p, [visit({ status: 'ACCEPTED' })]);
  });

  it('rendez-vous à venir, groupés par jour ; annulation confirmée, le visiteur est prévenu', async () => {
    const p = await setup([
      visit({ id: 'v1', scheduledAt: at('15:00') }),
      visit({ id: 'v2', visitorName: 'Mamadou Sow', visitDay: day(1), scheduledAt: at('09:00', 1) }),
    ]);
    const days = [...p.el.querySelectorAll('[data-testid=day] h3')].map((h) => h.textContent?.trim());
    expect(days).toEqual(['Aujourd’hui', 'Demain']);
    const row = p.row('Mamadou Sow')!;
    expect(row.textContent).toContain('09:00');
    expect(row.textContent).toContain('Attendu');
    await p.click('Annuler', row);
    // Une confirmation avant d'annuler : le visiteur reçoit un e-mail.
    expect(p.http.match('/api/visits/v2/cancel')).toHaveLength(0);
    expect(p.row('Mamadou Sow')!.textContent).toContain('Mamadou Sow sera prévenu par e-mail');
    await p.click('Annuler le rendez-vous', p.row('Mamadou Sow'));
    p.http.expectOne('/api/visits/v2/cancel').flush(visit({ id: 'v2', status: 'CANCELLED' }));
    await p.flush();
    expect(p.toasts('success')).toEqual(['Rendez-vous annulé — Mamadou Sow est prévenu par e-mail.']);
    await reload(p, [visit({ id: 'v1' }), visit({ id: 'v2', visitorName: 'Mamadou Sow', status: 'CANCELLED', visitDay: day(1) })]);
    expect(p.row('Mamadou Sow')!.textContent).toContain('Annulé');
    expect(p.button('Annuler', p.row('Mamadou Sow'))).toBeUndefined();
  });

  it('messages : copie des e-mails reçus, non lus en évidence ; « Marquer comme lu »', async () => {
    const p = await setup([], [note(), note({ id: 'n2', title: 'Fanta Camara est à l’accueil', readAt: at('09:00') })]);
    const box = p.el.querySelector('[data-testid=messages]')!;
    expect(box.textContent).toContain('1 non lu');
    expect(box.textContent).toContain('Alpha Bah est à l’accueil');
    expect(box.textContent).toContain('en avance de 1 h 58 min');
    expect(box.querySelectorAll('.unread')).toHaveLength(1);
    await p.click('Marquer comme lu', box);
    p.http.expectOne('/api/me/notifications/n1/read').flush(null);
    await p.flush();
    expect(p.el.querySelector('[data-testid=messages]')!.querySelectorAll('.unread')).toHaveLength(0);
    expect(p.el.querySelector('[data-testid=messages]')!.textContent).not.toContain('non lu');
  });

  it('temps réel : un visiteur arrive, la page se met à jour et une notification le dit', async () => {
    const p = await setup([visit()]);
    const socket = p.sockets.find((s) => s.auth && 'staff' in s.auth)!;
    expect(socket).toBeTruthy();
    socket.serverEmit('visit.alert', { visitId: 'v1', title: 'Alpha Bah est à l’accueil' });
    await p.flush();
    expect(p.toasts('info')).toEqual(['Alpha Bah est à l’accueil — Répondez depuis « Mes visiteurs » : recevoir, patienter ou refuser.']);
    await reload(p, [visit({ status: 'ARRIVED', arrivedAt: at('14:58') })], [note()]);
    expect(p.el.querySelector('[data-testid=at-reception]')!.textContent).toContain('Alpha Bah');
  });

  it('chargement impossible : message dans la page et « Réessayer »', async () => {
    const p = await renderPage(VisitorsPage, { roles: ['AGENT'], agencyId: 'a1' });
    p.http.expectOne('/api/visits/mine').error(new ProgressEvent('error'));
    p.http.expectOne('/api/me/notifications').flush([]);
    await p.flush();
    expect(p.el.querySelector('[role=alert]')?.textContent).toContain('Le serveur ne répond pas');
    await p.click('Réessayer');
    p.http.expectOne('/api/visits/mine').flush([]);
    p.http.expectOne('/api/me/notifications').flush([]);
    await p.flush();
    expect(p.el.textContent).toContain('Aucun rendez-vous prévu');
  });

  it('interface en anglais : visiteur à l’accueil, écart, réponses, rendez-vous et règles de saisie', async () => {
    const p = await setup([
      visit({ status: 'ARRIVED', scheduledAt: at('12:00'), arrivedAt: at('10:02') }),
      visit({ id: 'v2', visitorName: 'Mamadou Sow', scheduledAt: at('16:00') }),
    ]);
    TestBed.inject(I18n).use('en');
    await p.flush();
    expect(p.el.querySelector('h1')?.textContent).toContain('My visitors');
    const now = p.el.querySelector('[data-testid=at-reception]')!.textContent!;
    expect(now).toContain('At reception now');
    expect(now).toContain('1 h 58 min early');
    expect(now).toContain('Arrived at 10:02, expected at 12:00');
    expect(p.button('Receive')).toBeTruthy();
    expect(p.button('Wait 10 min')).toBeTruthy();
    expect(p.el.querySelector('[data-testid=day]')!.textContent).toContain('Today');
    expect(p.el.textContent).toContain('Expected');
    await p.click('New appointment');
    await p.type('#v-name', 'Alpha');
    p.el.querySelector<HTMLInputElement>('#v-name')!.dispatchEvent(new Event('blur'));
    await p.flush();
    expect(p.el.querySelector('#v-name-error')!.textContent).toContain('Enter the first and last name, at least 2 letters each');
  });
});

describe('Alertes de visite : déconnexion', () => {
  it('à la déconnexion, la connexion temps réel est fermée et les messages oubliés', async () => {
    const { TestBed } = await import('@angular/core/testing');
    const { AuthStore } = await import('../../core/auth.store');
    const { VisitAlerts } = await import('../../core/visit-alerts');
    const p = await renderPage(VisitorsPage, { roles: ['AGENT'], agencyId: 'a1' });
    p.http.expectOne('/api/visits/mine').flush([]);
    p.http.expectOne('/api/me/notifications').flush([note()]);
    await p.flush();
    const alerts = TestBed.inject(VisitAlerts);
    expect(alerts.unread()).toBe(1);
    const socket = p.sockets.find((s) => s.auth && 'staff' in s.auth)!;
    const closed = vi.spyOn(socket, 'disconnect');
    TestBed.inject(AuthStore).setUser(null);
    await p.flush();
    expect(alerts.messages()).toEqual([]);
    expect(closed).toHaveBeenCalled();
  });
});

describe('Mes visiteurs : ouverture du formulaire', () => {
  it('« Nouveau rendez-vous » place le curseur dans le premier champ', async () => {
    const p = await renderPage(VisitorsPage, { roles: ['AGENT'], agencyId: 'a1' });
    p.http.expectOne('/api/visits/mine').flush([]);
    p.http.expectOne('/api/me/notifications').flush([]);
    await p.flush();
    await p.click('Nouveau rendez-vous');
    await p.flush();
    expect(document.activeElement?.id).toBe('v-name');
  });
});
