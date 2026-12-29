import { I18n } from '../../core/i18n';
import { TestBed } from '@angular/core/testing';
import { renderPage } from '../../../testing/render-page';
import type { VisitAnswerPage } from '../../core/models';
import { VisitAnswerPageComponent } from './visit-answer.page';

const day = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const at = (hhmm: string) => new Date(`${day()}T${hhmm}:00`).toISOString();

const TOKEN = 'jeton-de-reponse-0123456789abcdef';
const page = (over: Partial<VisitAnswerPage> = {}): VisitAnswerPage => ({
  visitorName: 'Alpha Bah',
  purpose: 'Signature du contrat',
  kind: 'INVITED',
  status: 'ARRIVED',
  hostName: 'Mariama Diallo',
  agencyId: 'a1',
  agencyName: 'Agence de Kaloum',
  scheduledAt: at('15:00'),
  arrivedAt: at('14:40'),
  waitUntil: null,
  answerComment: null,
  ...over,
});

/**
 * Page ouverte depuis les boutons de l'e-mail de l'hôte (`/visite/<jeton>?choix=…`) : le choix
 * est présélectionné, mais rien n'est envoyé sans un clic de confirmation (un antivirus de
 * messagerie qui ouvre le lien ne répond jamais à la place de l'hôte).
 */
describe('Réponse depuis l’e-mail (/visite/…)', () => {
  async function setup(choix: string | undefined, visit: VisitAnswerPage | 'missing' = page()) {
    const p = await renderPage(VisitAnswerPageComponent, { inputs: { token: TOKEN, ...(choix ? { choix } : {}) } });
    const req = p.http.expectOne(`/api/visits/by-token/${TOKEN}`);
    if (visit === 'missing') req.flush({ message: 'Lien inconnu ou expiré.' }, { status: 404, statusText: 'Not Found' });
    else req.flush(visit);
    await p.flush();
    for (const r of p.http.match('/api/agencies/a1/brand')) r.flush({ color: null, accent: null });
    await p.flush();
    return p;
  }
  type Page = Awaited<ReturnType<typeof setup>>;
  const checked = (p: Page) => p.el.querySelector<HTMLInputElement>('input[name=answer]:checked')?.value ?? null;
  const confirm = (p: Page) => p.el.querySelector<HTMLButtonElement>('button[type=submit]')!;
  const post = (p: Page) => p.http.expectOne(`/api/visits/by-token/${TOKEN}/answer`);

  it('« Recevoir » depuis l’e-mail : choix présélectionné, rien n’est envoyé avant la confirmation', async () => {
    const p = await setup('recevoir');
    expect(p.el.querySelector('h1')?.textContent).toContain('Alpha Bah est à l’accueil');
    const text = p.el.textContent!;
    expect(text).toContain('Agence de Kaloum');
    expect(text).toContain('Signature du contrat');
    expect(text).toContain('Arrivé(e) à 14:40, prévu à 15:00');
    expect(text).toContain('en avance de 20 min');
    expect(checked(p)).toBe('recevoir');
    // Ouvrir le lien ne répond pas : aucune requête d'envoi.
    p.http.expectNone(`/api/visits/by-token/${TOKEN}/answer`);
    expect(confirm(p).textContent).toContain('Confirmer : recevoir Alpha Bah');
    confirm(p).click();
    const req = post(p);
    expect(req.request.body).toEqual({ answer: 'ACCEPT' });
    req.flush(page({ status: 'ACCEPTED' }));
    await p.flush();
    expect(p.el.querySelector('[role=status]')?.textContent).toContain('Réponse envoyée : l’accueil accompagne Alpha Bah jusqu’à vous.');
    expect(p.el.querySelector('input[name=answer]')).toBeNull();
    expect(p.el.querySelector('h1')?.textContent?.trim()).toBe('Visite d’Alpha Bah');
  });

  it('« Patienter 30 min » : délai envoyé ; on peut encore recevoir ou refuser ensuite', async () => {
    const p = await setup('patienter-30');
    expect(checked(p)).toBe('patienter-30');
    expect(confirm(p).textContent).toContain('Confirmer : faire patienter Alpha Bah 30 min');
    confirm(p).click();
    const req = post(p);
    expect(req.request.body).toEqual({ answer: 'WAIT', waitMinutes: 30 });
    req.flush(page({ status: 'WAITING', waitUntil: at('15:10') }));
    await p.flush();
    expect(p.el.querySelector('[role=status]')?.textContent).toContain('Réponse envoyée : Alpha Bah patiente jusqu’à 15:10.');
    // Toujours ouvert : les choix restent, sans présélection.
    expect(p.el.textContent).toContain('Vous pouvez encore répondre');
    expect(checked(p)).toBeNull();
    expect(confirm(p).disabled).toBe(true);
  });

  it('« Refuser » : motif obligatoire, transmis au visiteur par l’accueil', async () => {
    const p = await setup('refuser');
    expect(checked(p)).toBe('refuser');
    expect(confirm(p).disabled).toBe(true);
    expect(p.el.textContent).toContain('L’accueil le lui transmettra');
    await p.type('#motif', 'En réunion, revenez jeudi.');
    expect(confirm(p).disabled).toBe(false);
    expect(confirm(p).textContent).toContain('Confirmer le refus');
    confirm(p).click();
    const req = post(p);
    expect(req.request.body).toEqual({ answer: 'REFUSE', comment: 'En réunion, revenez jeudi.' });
    req.flush(page({ status: 'REFUSED', answerComment: 'En réunion, revenez jeudi.' }));
    await p.flush();
    expect(p.el.querySelector('[role=status]')?.textContent).toContain('Réponse envoyée : l’accueil explique à Alpha Bah que vous ne pouvez pas le recevoir.');
  });

  it('lien sans choix (ou choix inconnu) : rien de présélectionné, on choisit puis on confirme', async () => {
    const p = await setup('n-importe-quoi');
    expect(checked(p)).toBeNull();
    expect(confirm(p).disabled).toBe(true);
    expect([...p.el.querySelectorAll('input[name=answer]')].map((i) => (i as HTMLInputElement).value)).toEqual([
      'recevoir',
      'patienter-10',
      'patienter-20',
      'patienter-30',
      'refuser',
    ]);
    await p.check('input[value="patienter-10"]', true);
    expect(confirm(p).disabled).toBe(false);
    confirm(p).click();
    expect(post(p).request.body).toEqual({ answer: 'WAIT', waitMinutes: 10 });
  });

  it('visiteur sans rendez-vous : pas d’heure prévue, la mention le dit', async () => {
    const p = await setup(undefined, page({ kind: 'WALK_IN', scheduledAt: null, arrivedAt: at('11:05') }));
    expect(p.el.textContent).toContain('Sans rendez-vous');
    expect(p.el.textContent).toContain('Arrivé(e) à 11:05');
    expect(p.el.textContent).not.toContain('prévu à');
  });

  it('déjà répondu, annulé, reparti ou pas encore arrivé : la situation est dite, plus de choix', async () => {
    const cases: [Partial<VisitAnswerPage>, string][] = [
      [{ status: 'ACCEPTED' }, 'Vous avez déjà répondu : vous recevez Alpha Bah.'],
      [{ status: 'REFUSED', answerComment: 'Absent' }, 'Vous avez déjà répondu : visite refusée (motif : Absent).'],
      [{ status: 'LEFT' }, 'Alpha Bah est reparti(e).'],
      [{ status: 'CANCELLED' }, 'Ce rendez-vous a été annulé.'],
      [{ status: 'EXPECTED', arrivedAt: null }, 'Alpha Bah n’est pas encore arrivé(e) : vous serez prévenu(e) à son arrivée.'],
    ];
    for (const [over, message] of cases) {
      const p = await setup('recevoir', page(over));
      expect(p.el.querySelector('[role=status]')?.textContent?.trim()).toBe(message);
      expect(p.el.querySelector('input[name=answer]')).toBeNull();
      p.fixture.destroy();
      TestBed.resetTestingModule();
    }
  });

  it('lien inconnu ou expiré : message clair, sans détail technique', async () => {
    const p = await setup('recevoir', 'missing');
    expect(p.el.querySelector('h1')?.textContent).toContain('Ce lien n’est plus valable');
    expect(p.el.textContent).toContain('Lien inconnu ou expiré.');
    expect(p.el.querySelector('input[name=answer]')).toBeNull();
  });

  it('réponse donnée entre-temps (depuis la plateforme) : message du serveur, la page montre l’état réel', async () => {
    const p = await setup('refuser');
    await p.type('#motif', 'Pas disponible');
    confirm(p).click();
    post(p).flush({ message: 'Vous avez déjà répondu : vous recevez ce visiteur.' }, { status: 409, statusText: 'Conflict' });
    await p.flush();
    expect(p.el.querySelector('.answer-error')?.textContent).toContain('Vous avez déjà répondu : vous recevez ce visiteur.');
    p.http.expectOne(`/api/visits/by-token/${TOKEN}`).flush(page({ status: 'ACCEPTED' }));
    await p.flush();
    expect(p.el.querySelector('[role=status]')?.textContent?.trim()).toBe('Vous avez déjà répondu : vous recevez Alpha Bah.');
  });

  it('hôte qui a choisi l’anglais : la page lui parle en anglais', async () => {
    const p = await setup('patienter-20', page({ language: 'en' }));
    expect(TestBed.inject(I18n).lang()).toBe('en');
    expect(p.el.querySelector('h1')?.textContent).toContain('Alpha Bah is at reception');
    const text = p.el.textContent!;
    expect(text).toContain('For Mariama Diallo');
    expect(text).toContain('Arrived at 14:40, expected at 15:00');
    expect(text).toContain('20 min early');
    expect(text).toContain('Nothing is sent until you confirm.');
    expect(confirm(p).textContent).toContain('Confirm: ask Alpha Bah to wait 20 min');
  });
});
