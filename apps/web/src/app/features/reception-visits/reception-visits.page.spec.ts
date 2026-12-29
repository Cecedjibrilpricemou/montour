import { I18n } from '../../core/i18n';
import { TestBed } from '@angular/core/testing';
import { renderPage } from '../../../testing/render-page';
import type { Visit } from '../../core/models';
import { ReceptionVisitsPage } from './reception-visits.page';

/** Jour local AAAA-MM-JJ. */
const day = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
/** Heure locale du jour, en ISO. */
const at = (hhmm: string) => new Date(`${day()}T${hhmm}:00`).toISOString();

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
  hostUserId: 'u-host',
  hostName: 'Mariama Diallo',
  arrivedAt: null,
  waitUntil: null,
  answeredAt: null,
  answerComment: null,
  escalatedAt: null,
  leftAt: null,
  ...over,
});

const AGENCIES = [
  { id: 'a1', name: 'Agence de Kaloum' },
  { id: 'a2', name: 'Agence de Ratoma' },
];
const HOSTS = [
  { id: 'u-host', fullName: 'Mariama Diallo' },
  { id: 'u-2', fullName: 'Ibrahima Sow' },
];

/**
 * Accueil des visiteurs (slides 7 et 8) : l'accueil enregistre l'arrivée par le code de la carte
 * (lecteur QR USB ou saisie), annonce un visiteur sans rendez-vous à la personne demandée, suit
 * les réponses en direct et note le départ.
 */
describe('Accueil des visiteurs', () => {
  async function setup(visits: Visit[] = [], opts: { agencyId?: string | null } = { agencyId: 'a1' }) {
    const p = await renderPage(ReceptionVisitsPage, { roles: ['RECEPTION'], agencyId: opts.agencyId });
    p.http.expectOne('/api/agencies').flush(AGENCIES);
    await p.flush();
    p.http.expectOne(`/api/agencies/${opts.agencyId ?? 'a1'}/visits`).flush(visits);
    await p.flush();
    return p;
  }
  type Page = Awaited<ReturnType<typeof setup>>;
  const reload = async (p: Page, visits: Visit[], agencyId = 'a1') => {
    p.http.expectOne(`/api/agencies/${agencyId}/visits`).flush(visits);
    await p.flush();
  };
  const section = (p: Page, id: string) => p.el.querySelector(`[data-testid="${id}"]`);
  const enter = (el: Element) => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

  it('journée vide : le champ du code est prêt, une invitation à attendre les visiteurs', async () => {
    const p = await setup();
    expect(p.el.querySelector('h1')?.textContent).toContain('Accueil des visiteurs');
    expect(p.el.querySelector('#code')).toBeTruthy();
    expect(p.el.textContent).toContain('Passez le QR code de la carte au lecteur, ou tapez son code');
    expect(p.el.textContent).toContain('Aucun visiteur attendu aujourd’hui');
    expect(document.activeElement?.id).toBe('code');
  });

  it('liste du jour : présents (avec la réponse de l’hôte), attendus, terminés', async () => {
    const p = await setup([
      visit({ id: 'e1', visitorName: 'Awa Camara', scheduledAt: at('16:30') }),
      visit({ id: 'r1', status: 'ARRIVED', arrivedAt: at('14:40') }),
      visit({ id: 'w1', status: 'WAITING', visitorName: 'Moussa Keita', arrivedAt: at('13:00'), scheduledAt: at('13:00'), waitUntil: at('13:20') }),
      visit({ id: 'k1', status: 'ACCEPTED', visitorName: 'Fatou Sylla', arrivedAt: at('12:00'), scheduledAt: at('12:00') }),
      visit({ id: 'x1', status: 'REFUSED', visitorName: 'Sékou Touré', kind: 'WALK_IN', scheduledAt: null, arrivedAt: at('11:00'), answerComment: 'En réunion, revenez jeudi.' }),
      visit({ id: 'l1', status: 'LEFT', visitorName: 'Binta Barry', arrivedAt: at('09:00'), scheduledAt: at('09:00') }),
      visit({ id: 'c1', status: 'CANCELLED', visitorName: 'Oumar Diallo', scheduledAt: at('10:00') }),
    ]);
    // D'abord ce que l'accueil doit faire (refus à transmettre, visiteur reçu à accompagner).
    expect([...section(p, 'present')!.querySelectorAll('h3')].map((h) => h.textContent)).toEqual([
      'Sékou Touré',
      'Fatou Sylla',
      'Alpha Bah',
      'Moussa Keita',
    ]);
    const present = section(p, 'present')!.textContent!;
    expect(present).toContain('Alpha Bah');
    expect(present).toContain('En attente de la réponse de Mariama Diallo');
    expect(present).toContain('en avance de 20 min');
    expect(present).toContain('Mariama Diallo demande de patienter jusqu’à 13:20');
    expect(present).toContain('Mariama Diallo le reçoit : accompagnez Fatou Sylla');
    expect(present).toContain('Mariama Diallo ne peut pas recevoir Sékou Touré. Motif à lui transmettre : En réunion, revenez jeudi.');
    expect(present).toContain('Sans rendez-vous');
    const expected = section(p, 'expected')!.textContent!;
    expect(expected).toContain('16:30');
    expect(expected).toContain('Awa Camara');
    expect(expected).toContain('Pour Mariama Diallo');
    expect(expected).not.toContain('Alpha Bah');
    const done = section(p, 'done')!.textContent!;
    expect(done).toContain('Binta Barry');
    expect(done).toContain('Reparti');
    expect(done).toContain('Oumar Diallo');
    expect(done).toContain('Annulé');
  });

  it('arrivée par le code (lecteur USB ou saisie) : l’hôte est prévenu, le champ se vide et reste prêt', async () => {
    const p = await setup([visit()]);
    // Le lecteur QR « tape » le code puis Entrée ; minuscules, tiret et O / I lus correctement.
    await p.type('#code', 'k7mp-2qxo');
    enter(p.el.querySelector('#code')!);
    await p.flush();
    const req = p.http.expectOne('/api/agencies/a1/visits/check-in');
    expect(req.request.body).toEqual({ code: 'K7MP2QX0' });
    req.flush(visit({ status: 'ARRIVED', arrivedAt: at('14:50') }));
    await p.flush();
    expect(p.toasts('success')).toEqual(['Arrivée enregistrée — Mariama Diallo est prévenu(e) de l’arrivée d’Alpha Bah.']);
    expect((p.el.querySelector('#code') as HTMLInputElement).value).toBe('');
    expect(document.activeElement?.id).toBe('code');
    await reload(p, [visit({ status: 'ARRIVED', arrivedAt: at('14:50') })]);
    expect(section(p, 'present')!.textContent).toContain('Alpha Bah');
  });

  it('élision devant une voyelle : « la réponse d’Aminata »', async () => {
    const p = await setup([visit({ status: 'ARRIVED', arrivedAt: at('14:40'), hostName: 'Aminata Camara' })]);
    expect(section(p, 'present')!.textContent).toContain('En attente de la réponse d’Aminata Camara.');
  });

  it('code refusé (autre jour, déjà utilisé) : la raison s’affiche sous le champ et le code reste pour être corrigé', async () => {
    const p = await setup();
    const send = () => p.button('Enregistrer l’arrivée')!;
    await p.type('#code', 'K7MP');
    expect(send().disabled).toBe(true); // 8 caractères attendus
    await p.type('#code', 'K7MP2QXA');
    expect(send().disabled).toBe(false);
    await p.click('Enregistrer l’arrivée');
    const message = 'Ce rendez-vous était prévu le 26 décembre : il n’est plus valable. Demandez un nouveau rendez-vous à la personne que vous venez voir.';
    p.http.expectOne('/api/agencies/a1/visits/check-in').flush({ message }, { status: 400, statusText: 'Bad Request' });
    await p.flush();
    expect(p.el.querySelector('#code-error')?.textContent?.trim()).toBe(message);
    expect(p.el.querySelector('#code')!.getAttribute('aria-invalid')).toBe('true');
    expect((p.el.querySelector('#code') as HTMLInputElement).value).toBe('K7MP2QXA');
    expect(p.toasts('success')).toEqual([]);
    // Un nouveau code efface l'erreur.
    await p.type('#code', 'A');
    expect(p.el.querySelector('#code-error')).toBeNull();
  });

  it('visiteur sans rendez-vous : on choisit la personne demandée, règles de saisie, elle est prévenue', async () => {
    const p = await setup();
    await p.click('Visiteur sans rendez-vous');
    p.http.expectOne('/api/agencies/a1/visits/hosts').flush(HOSTS);
    await p.flush();
    const host = p.el.querySelector<HTMLSelectElement>('#w-host')!;
    expect([...host.options].map((o) => o.textContent?.trim())).toEqual(['Choisissez la personne', 'Mariama Diallo', 'Ibrahima Sow']);
    const send = () => p.button('Prévenir la personne demandée')!;
    expect(send().disabled).toBe(true);
    await p.type('#w-host', 'u-host');
    await p.type('#w-name', 'Kadiatou');
    p.el.querySelector('#w-name')!.dispatchEvent(new Event('blur'));
    await p.flush();
    expect(p.el.querySelector('#w-name-error')?.textContent).toBe('Indiquez le prénom et le nom, de 2 lettres au moins chacun (par exemple : Mariama Diallo).');
    await p.type('#w-name', 'Kadiatou Camara');
    await p.type('#w-phone', '00224622000002');
    expect((p.el.querySelector('#w-phone') as HTMLInputElement).value).toBe('622-00-00-02');
    await p.type('#w-purpose', 'Dépôt de dossier');
    expect(send().disabled).toBe(false);
    await p.click('Prévenir la personne demandée');
    const req = p.http.expectOne('/api/agencies/a1/visits/walk-in');
    expect(req.request.body).toEqual({
      hostUserId: 'u-host',
      visitorName: 'Kadiatou Camara',
      visitorPhone: '+224 622-00-00-02',
      purpose: 'Dépôt de dossier',
    });
    req.flush(visit({ id: 'w', kind: 'WALK_IN', status: 'ARRIVED', visitorName: 'Kadiatou Camara', scheduledAt: null, arrivedAt: at('14:00') }));
    await p.flush();
    expect(p.toasts('success')).toEqual(['Demande envoyée — Mariama Diallo est prévenu(e) et va répondre.']);
    expect(p.el.querySelector('#w-name')).toBeNull();
    await reload(p, []);
  });

  it('visiteur reparti : l’accueil le note, il passe dans « Terminés »', async () => {
    const accepted = visit({ status: 'ACCEPTED', arrivedAt: at('12:00'), scheduledAt: at('12:00') });
    const p = await setup([accepted]);
    await p.click('Reparti', section(p, 'present'));
    p.http.expectOne('/api/visits/v1/leave').flush({ ...accepted, status: 'LEFT' });
    await p.flush();
    expect(p.toasts('success')).toEqual(['Départ noté — Alpha Bah est reparti(e).']);
    await reload(p, [{ ...accepted, status: 'LEFT', leftAt: at('12:40') }]);
    expect(section(p, 'present')).toBeNull();
    expect(section(p, 'done')!.textContent).toContain('Alpha Bah');
  });

  it('en direct : la réponse de l’hôte recharge la liste ; l’agence suivie est demandée au serveur', async () => {
    const p = await setup([visit({ status: 'ARRIVED', arrivedAt: at('14:50') })]);
    const socket = p.sockets.at(-1)!;
    socket.serverEmit('connect');
    expect(socket.emitted).toContainEqual(['agency.watch', { agencyId: 'a1' }]);
    socket.serverEmit('visit.updated', { visitId: 'v1', status: 'ACCEPTED' });
    socket.serverEmit('visit.updated', { visitId: 'v1', status: 'ACCEPTED' });
    await new Promise((r) => setTimeout(r, 400));
    await reload(p, [visit({ status: 'ACCEPTED', arrivedAt: at('14:50') })]);
    expect(section(p, 'present')!.textContent).toContain('Mariama Diallo le reçoit');
    p.http.verify();
  });

  it('hôte sans réponse (10 min) : signalé en direct, passé en tête ; l’accueil est invité à l’appeler', async () => {
    const waiting = visit({ id: 'a1v', status: 'ARRIVED', arrivedAt: at('14:30') });
    const other = visit({ id: 'a2v', status: 'ARRIVED', visitorName: 'Moussa Keita', hostName: 'Ibrahima Sow', arrivedAt: at('14:20') });
    const p = await setup([other, waiting]);
    expect(p.toasts('warning')).toEqual([]);
    p.sockets.at(-1)!.serverEmit('visit.updated', { visitId: 'a1v', status: 'ARRIVED' });
    await new Promise((r) => setTimeout(r, 400));
    await reload(p, [other, { ...waiting, escalatedAt: at('14:40') }]);
    expect(p.toasts('warning')).toEqual(['Pas de réponse de Mariama Diallo — Appelez Mariama Diallo : Alpha Bah attend à l’accueil.']);
    expect([...section(p, 'present')!.querySelectorAll('h3')].map((h) => h.textContent)).toEqual(['Alpha Bah', 'Moussa Keita']);
    expect(section(p, 'present')!.textContent).toContain('Pas de réponse : appelez Mariama Diallo');
    // Déjà signalé : pas de nouveau message au rechargement suivant.
    p.sockets.at(-1)!.serverEmit('visit.updated', { visitId: 'a2v', status: 'ARRIVED' });
    await new Promise((r) => setTimeout(r, 400));
    await reload(p, [other, { ...waiting, escalatedAt: at('14:40') }]);
    expect(p.toasts('warning')).toHaveLength(1);
  });

  it('visiteur déjà signalé à l’ouverture de l’écran : le badge suffit, pas de message', async () => {
    const p = await setup([visit({ status: 'ARRIVED', arrivedAt: at('14:30'), escalatedAt: at('14:40') })]);
    expect(p.toasts('warning')).toEqual([]);
    expect(section(p, 'present')!.textContent).toContain('Pas de réponse : appelez Mariama Diallo');
  });

  it('administrateur du client : il choisit l’agence, la liste et le suivi suivent', async () => {
    const p = await setup([], { agencyId: null });
    const select = p.el.querySelector<HTMLSelectElement>('#agency')!;
    expect([...select.options].map((o) => o.textContent?.trim())).toEqual(['Agence de Kaloum', 'Agence de Ratoma']);
    await p.type('#agency', 'a2');
    await reload(p, [visit({ agencyId: 'a2', visitorName: 'Awa Camara' })], 'a2');
    expect(section(p, 'expected')!.textContent).toContain('Awa Camara');
    expect(p.sockets.at(-1)!.emitted).toContainEqual(['agency.watch', { agencyId: 'a2' }]);
  });

  it('liste impossible à charger : message clair et « Réessayer »', async () => {
    const p = await renderPage(ReceptionVisitsPage, { roles: ['RECEPTION'], agencyId: 'a1' });
    p.http.expectOne('/api/agencies').flush(AGENCIES);
    await p.flush();
    p.http.expectOne('/api/agencies/a1/visits').flush({}, { status: 503, statusText: 'Unavailable' });
    await p.flush();
    expect(p.el.querySelector('[role="alert"]')?.textContent).toBeTruthy();
    await p.click('Réessayer');
    await reload(p, [visit()]);
    expect(section(p, 'expected')!.textContent).toContain('Alpha Bah');
  });

  it('interface en anglais : consignes selon la réponse de l’hôte, attendus et terminés', async () => {
    const p = await setup([
      visit({ id: 'e1', visitorName: 'Awa Camara', scheduledAt: at('16:30') }),
      visit({ id: 'r1', status: 'ARRIVED', arrivedAt: at('14:40') }),
      visit({ id: 'w1', status: 'WAITING', visitorName: 'Moussa Keita', arrivedAt: at('13:00'), scheduledAt: at('13:00'), waitUntil: at('13:20') }),
      visit({ id: 'l1', status: 'LEFT', visitorName: 'Binta Barry', arrivedAt: at('09:00'), scheduledAt: at('09:00') }),
    ]);
    TestBed.inject(I18n).use('en');
    await p.flush();
    expect(p.el.querySelector('h1')?.textContent).toContain('Visitor reception');
    const present = section(p, 'present')!.textContent!;
    expect(present).toContain('Waiting for Mariama Diallo’s answer.');
    expect(present).toContain('Mariama Diallo asks the visitor to wait until 13:20.');
    expect(present).toContain('20 min early');
    expect(section(p, 'expected')!.textContent).toContain('For Mariama Diallo');
    expect(section(p, 'done')!.textContent).toContain('Left');
    expect(p.button('Record the arrival')).toBeTruthy();
  });
});
