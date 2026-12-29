import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { ShellState } from '../core/shell-state';
import type { Client, Profile, Sector, VisitNotification } from '../core/models';
import { ECOLE, sectorsFixture } from '../../testing/sectors';
import { renderPage } from '../../testing/render-page';
import { Shell } from './shell';

@Component({ template: 'page' })
class Blank {}
const ROUTES = provideRouter([
  { path: 'admin', component: Blank },
  { path: 'profil', component: Blank },
  { path: 'connexion', component: Blank },
]);

const PROFILE: Profile = {
  id: 'u-admin',
  email: 'admin@b.c',
  fullName: 'Kadiatou Barry',
  roles: ['ADMIN'],
  organizationId: 'o1',
  organizationName: 'Banque de démonstration',
  agencyId: 'a1',
  agencyName: 'Agence de Kaloum',
  hasPhoto: false,
  photoUpdatedAt: null,
  createdAt: '2026-01-10T09:00:00Z',
  brand: null,
  uiLanguage: 'fr',
};

const client = (id: string, sector: Client['sector']): Client => ({
  id, name: id, sector, brandColor: null, accentColor: null, createdAt: '2026-12-20T09:00:00Z', admins: 1, agencies: [], documents: [],
});

async function setup(
  roles: Profile['roles'] = ['ADMIN'],
  profile: Partial<Profile> = {},
  clients: Client[] = [],
  sectors: Sector[] = sectorsFixture(),
  notifications: VisitNotification[] = [],
) {
  const p = await renderPage(Shell, { roles, providers: [ROUTES] });
  p.http.expectOne('/api/me').flush({ ...PROFILE, roles, ...profile });
  // L'éditeur : le menu compte ses clients par secteur.
  if (roles.includes('SUPER_ADMIN')) {
    p.http.expectOne('/api/sectors').flush(sectors);
    p.http.expectOne('/api/organizations').flush(clients);
  } else {
    // Le personnel : ses messages de visite (pastille de « Mes visiteurs »).
    p.http.expectOne('/api/me/notifications').flush(notifications);
  }
  await p.flush();
  return p;
}
const navLinks = (el: HTMLElement) => [...el.querySelectorAll('.nav a.item')].map((a) => a.getAttribute('href'));
const dialog = (el: HTMLElement) => el.querySelector<HTMLElement>('[role=alertdialog]');

describe('Cadre du personnel (menu de gauche, compte, déconnexion)', () => {
  it('le menu ne montre que les espaces permis par le rôle', async () => {
    expect(navLinks((await setup(['ADMIN'])).el)).toEqual(['/supervision', '/visiteurs', '/accueil-visiteurs', '/admin']);
    TestBed.resetTestingModule();
    // L'éditeur a son espace : ni supervision ni administration d'une agence.
    expect(navLinks((await setup(['SUPER_ADMIN'])).el)).toEqual(['/editeur', '/clients', '/parametres']);
    TestBed.resetTestingModule();
    expect(navLinks((await setup(['AGENT'])).el)).toEqual(['/agent', '/visiteurs']);
    TestBed.resetTestingModule();
    expect(navLinks((await setup(['AGENT', 'SUPERVISOR'])).el)).toEqual(['/agent', '/supervision', '/visiteurs', '/accueil-visiteurs']);
    TestBed.resetTestingModule();
    // L'accueil : la file, ses visiteurs et l'accueil des visiteurs.
    expect(navLinks((await setup(['RECEPTION'])).el)).toEqual(['/supervision', '/visiteurs', '/accueil-visiteurs']);
  });

  it('« Mes visiteurs » : pastille des messages non lus ; un visiteur qui arrive est annoncé sur toute page', async () => {
    const msg = (id: string, readAt: string | null): VisitNotification => ({
      id, kind: 'VISIT_ARRIVED', title: 'Alpha Bah est à l’accueil', body: '…', visitId: 'v1', createdAt: '2026-12-27T10:00:00Z', readAt,
    });
    const p = await setup(['AGENT'], {}, [], sectorsFixture(), [msg('n1', null), msg('n2', '2026-12-27T09:00:00Z')]);
    const link = () => p.el.querySelector('.nav a[href="/visiteurs"]')!;
    expect(link().querySelector('.count')?.textContent?.trim()).toBe('1');
    const socket = p.sockets.find((s) => s.auth && 'staff' in s.auth)!;
    socket.serverEmit('visit.alert', { visitId: 'v2', title: 'Fanta Camara est à l’accueil' });
    await p.flush();
    expect(p.toasts('info')).toEqual(['Fanta Camara est à l’accueil — Répondez depuis « Mes visiteurs » : recevoir, patienter ou refuser.']);
    p.http.expectOne('/api/me/notifications').flush([msg('n3', null), msg('n1', null), msg('n2', '2026-12-27T09:00:00Z')]);
    await p.flush();
    expect(link().querySelector('.count')?.textContent?.trim()).toBe('2');
    // Rappel (l'hôte n'a pas répondu) : un avertissement, plus visible que l'alerte d'arrivée.
    socket.serverEmit('visit.alert', { visitId: 'v2', title: 'Rappel : Fanta Camara est à l’accueil', reminder: true });
    await p.flush();
    expect(p.toasts('warning')).toEqual(['Rappel : Fanta Camara est à l’accueil — Votre visiteur attend toujours votre réponse : recevoir, patienter ou refuser, depuis « Mes visiteurs ».']);
    p.http.expectOne('/api/me/notifications').flush([]);
    await p.flush();
  });

  it('éditeur : « Clients » se déplie sur les secteurs, avec le nombre de clients de chacun', async () => {
    const p = await setup(['SUPER_ADMIN'], {}, [client('a', 'BANK'), client('b', 'BANK'), client('c', 'HOSPITAL')]);
    const subs = () => [...p.el.querySelectorAll('#menu-clients a')];
    expect(subs().map((a) => a.textContent!.replace(/\s+/g, ' ').trim())).toEqual([
      'Tous les clients 3',
      'Banques 2',
      'Hôpitaux 1',
      'Cliniques 0',
      'Nouveau client',
    ]);
    expect(subs().map((a) => a.getAttribute('href'))).toEqual([
      '/clients',
      '/clients?secteur=BANK',
      '/clients?secteur=HOSPITAL',
      '/clients?secteur=CLINIC',
      '/clients/nouveau',
    ]);
    const toggle = p.el.querySelector<HTMLButtonElement>('button[aria-controls="menu-clients"]')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    toggle.click();
    await p.flush();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(p.el.querySelector('#menu-clients')).toBeNull();
  });

  it('éditeur : un secteur ajouté (école) entre dans le menu ; un secteur désactivé sans client en sort', async () => {
    const sectors = [...sectorsFixture({ CLINIC: { active: false, clients: 0 } }), ECOLE];
    const p = await setup(['SUPER_ADMIN'], {}, [client('a', 'ECOLE')], sectors);
    const labels = [...p.el.querySelectorAll('#menu-clients a')].map((a) => a.textContent!.replace(/\s+/g, ' ').trim());
    expect(labels).toEqual(['Tous les clients 1', 'Banques 0', 'Hôpitaux 0', 'Écoles 1', 'Nouveau client']);
  });

  it('personnel d’un client : son espace prend les couleurs de son client', async () => {
    await setup(['ADMIN'], { brand: { color: '#c8102e', accent: null } });
    expect(document.documentElement.style.getPropertyValue('--brand')).toBe('#c8102e');
    TestBed.resetTestingModule();
    expect(document.documentElement.style.getPropertyValue('--brand')).toBe('');
  });

  it('menu réduit à ses icônes, choix retenu sur ce poste', async () => {
    const p = await setup(['SUPER_ADMIN']);
    const host = p.fixture.nativeElement as HTMLElement;
    await p.click('Réduire le menu');
    expect(host.classList).toContain('rail');
    expect(localStorage.getItem('qms.menu.reduit')).toBe('1');
    // Chaque icône garde son nom (infobulle et lecteur d'écran).
    expect(p.el.querySelector('.nav a.item[href="/editeur"]')!.getAttribute('title')).toBe('Tableau de bord');
    await p.click('Agrandir le menu');
    expect(host.classList).not.toContain('rail');
    expect(localStorage.getItem('qms.menu.reduit')).toBe('0');
  });

  it('« Mon profil » et « Déconnexion » sont toujours en bas du menu', async () => {
    const { el } = await setup(['AGENT']);
    const foot = el.querySelector('.side-foot')!;
    expect(foot.querySelector('a')!.getAttribute('href')).toBe('/profil');
    expect(foot.textContent).toContain('Déconnexion');
  });

  it('dans l’administration, les rubriques apparaissent sous le menu et suivent l’adresse', async () => {
    const p = await setup(['ADMIN']);
    expect(p.el.querySelector('.sub')).toBeNull();
    await TestBed.inject(Router).navigateByUrl('/admin?section=services');
    await p.flush();
    const subs = [...p.el.querySelectorAll('.sub a')];
    expect(subs.map((a) => a.textContent!.trim())).toEqual([
      'Agences',
      'Utilisateurs',
      'Services',
      'Guichets',
      'Motifs de rejet',
      'Équipements',
    ]);
    expect(subs[2]!.getAttribute('href')).toBe('/admin?section=services');
    expect(subs[2]!.getAttribute('aria-current')).toBe('page');
    expect(p.el.querySelector('.nav > a.active')!.getAttribute('href')).toBe('/admin');
  });

  it('« Agences » n’est proposé qu’à l’administrateur du client, pas à celui d’une agence', async () => {
    const p = await renderPage(Shell, { roles: ['ADMIN'], agencyId: 'a1', providers: [ROUTES] });
    p.http.expectOne('/api/me').flush(PROFILE);
    await p.flush();
    await TestBed.inject(Router).navigateByUrl('/admin');
    await p.flush();
    const subs = [...p.el.querySelectorAll('.sub a')].map((a) => a.textContent!.trim());
    expect(subs).not.toContain('Agences');
    expect(subs[0]).toBe('Utilisateurs');
  });

  it('en-tête : agence, client, et le compte (initiales, nom, rôle principal)', async () => {
    const { el } = await setup(['SUPERVISOR']);
    expect(el.querySelector('.where')!.textContent).toContain('Agence de Kaloum');
    expect(el.querySelector('.where')!.textContent).toContain('Banque de démonstration');
    expect(el.querySelector('.account-btn .avatar')!.textContent!.trim()).toBe('KB');
    expect(el.querySelector('.account-btn')!.textContent).toContain('Chef d’agence');
  });

  it('porte la marque MonTour', async () => {
    const { el } = await setup(['AGENT']);
    expect(el.querySelector('.brand')!.textContent).toContain('MonTour');
    expect(el.textContent).not.toContain('QMS');
  });

  it('English : tout le cadre passe en anglais aussitôt, et le choix est enregistré sur le compte', async () => {
    const p = await setup(['SUPERVISOR']);
    const en = p.el.querySelector<HTMLButtonElement>('.head .lang button[lang=en]')!;
    en.click();
    p.fixture.detectChanges();
    expect(p.el.querySelector('.nav')!.textContent).toContain('Supervision');
    expect(p.el.querySelector('.nav')!.textContent).toContain('My visitors');
    expect(p.el.querySelector('.side-foot')!.textContent).toContain('Sign out');
    expect(p.el.querySelector('.account-btn')!.textContent).toContain('Branch manager');
    expect(document.documentElement.lang).toBe('en');
    const put = p.http.expectOne('/api/me/language');
    expect(put.request.body).toEqual({ language: 'en' });
    put.flush({ ...PROFILE, roles: ['SUPERVISOR'], uiLanguage: 'en' });
    await p.flush();
    expect(en.getAttribute('aria-pressed')).toBe('true');
  });

  it('un compte réglé en anglais ouvre le cadre en anglais', async () => {
    const { el } = await setup(['AGENT'], { uiLanguage: 'en' });
    expect(el.querySelector('.nav')!.textContent).toContain('Counter desk');
  });

  it('avec une photo, l’avatar la montre', async () => {
    const { el } = await setup(['ADMIN'], { hasPhoto: true, photoUpdatedAt: '2026-02-01T10:00:00Z' });
    expect(el.querySelector('.account-btn img')!.getAttribute('src')).toBe(
      '/api/me/photo?v=2026-02-01T10%3A00%3A00Z',
    );
  });

  it('menu du compte : s’ouvre, propose le profil et la sécurité, se ferme avec Échap', async () => {
    const p = await setup();
    const btn = p.el.querySelector<HTMLButtonElement>('.account-btn')!;
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    btn.click();
    await p.flush();
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    const menu = p.el.querySelector('[role=menu]')!;
    expect(menu.textContent).toContain('admin@b.c');
    expect([...menu.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['/profil', '/profil#securite']);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await p.flush();
    expect(p.el.querySelector('[role=menu]')).toBeNull();
  });

  it('déconnexion : demande confirmation ; « Annuler » ne déconnecte pas', async () => {
    const p = await setup();
    await p.click('Déconnexion', p.el.querySelector('.side-foot'));
    expect(dialog(p.el)!.textContent).toContain('Se déconnecter ?');
    await p.click('Annuler', dialog(p.el));
    expect(dialog(p.el)).toBeNull();
    p.http.expectNone('/api/auth/logout');
  });

  it('déconnexion confirmée : action préalable de la page, fin de session, retour à la connexion', async () => {
    const p = await setup(['AGENT']);
    const before = vi.fn().mockResolvedValue(undefined);
    TestBed.inject(ShellState).setLogoutPolicy({ note: 'Votre guichet (G2) sera fermé.', before });
    const go = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    await p.click('Déconnexion', p.el.querySelector('.side-foot'));
    expect(dialog(p.el)!.textContent).toContain('Votre guichet (G2) sera fermé.');
    await p.click('Se déconnecter', dialog(p.el));
    expect(before).toHaveBeenCalledOnce();
    p.http.expectOne('/api/auth/logout').flush({});
    await p.flush();
    expect(go).toHaveBeenCalledWith('/connexion');
    expect(dialog(p.el)).toBeNull();
    expect(p.toasts('success')).toEqual(['Vous êtes déconnecté — Votre guichet est fermé.']);
  });

  it('guichet impossible à fermer : déconnecté quand même, avec la consigne', async () => {
    const p = await setup(['AGENT']);
    TestBed.inject(ShellState).setLogoutPolicy({ note: 'Votre guichet (G2) sera fermé.', before: vi.fn().mockRejectedValue(new Error('hors ligne')) });
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    await p.click('Déconnexion', p.el.querySelector('.side-foot'));
    await p.click('Se déconnecter', dialog(p.el));
    p.http.expectOne('/api/auth/logout').flush({});
    await p.flush();
    expect(p.toasts('warning')).toEqual([
      'Déconnecté, guichet resté ouvert — Il n’a pas pu être fermé : prévenez votre chef d’agence, qui peut le fermer.',
    ]);
  });

  it('déconnexion depuis le menu du compte : même confirmation', async () => {
    const p = await setup();
    p.el.querySelector<HTMLButtonElement>('.account-btn')!.click();
    await p.flush();
    await p.click('Déconnexion', p.el.querySelector('[role=menu]'));
    expect(p.el.querySelector('[role=menu]')).toBeNull();
    expect(dialog(p.el)!.textContent).toContain('Se déconnecter ?');
  });

  it('déconnexion impossible tant qu’un client est au guichet : explication, aucun appel', async () => {
    const p = await setup(['AGENT']);
    TestBed.inject(ShellState).setLogoutPolicy({ blocked: 'Un client est appelé ou au guichet.' });
    await p.click('Déconnexion', p.el.querySelector('.side-foot'));
    const d = dialog(p.el)!;
    expect(d.textContent).toContain('Déconnexion impossible');
    expect(d.textContent).toContain('Un client est appelé ou au guichet.');
    expect(p.button('Se déconnecter', d)).toBeUndefined();
    await p.click('Retour', d);
    expect(dialog(p.el)).toBeNull();
    p.http.expectNone('/api/auth/logout');
  });
});
