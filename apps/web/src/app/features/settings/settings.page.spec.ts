import { TestBed } from '@angular/core/testing';
import { I18n } from '../../core/i18n';
import type { HttpTestingController } from '@angular/common/http/testing';
import { renderPage } from '../../../testing/render-page';
import type { PlatformSettings } from '../../core/models';
import { SettingsPage } from './settings.page';

const SETTINGS: PlatformSettings = {
  mode: 'agency',
  publicUrl: 'https://qms.exemple.gn',
  mail: { service: 'brevo', ready: true, senderName: 'QMS Guinée', senderEmail: 'noreply@exemple.gn' },
  loginCode: true,
  sessionHours: 12,
  kioskLockForced: true,
  centralServer: false,
  documents: { maxBytes: 5 * 1024 * 1024, types: ['application/pdf', 'image/jpeg', 'image/png'] },
};

let http: HttpTestingController;
afterEach(() => http?.verify());

async function setup(settings: Partial<PlatformSettings> = {}) {
  const p = await renderPage(SettingsPage, { roles: ['SUPER_ADMIN'] });
  http = p.http;
  http.expectOne('/api/platform/settings').flush({ ...SETTINGS, ...settings });
  await p.flush();
  return p;
}
const text = (e: Element | null) => e?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
const section = (el: HTMLElement, id: string) => el.querySelector(`[data-testid="${id}"]`);

describe('Paramètres de la plateforme', () => {
  it('réglages dits en clair, sans jargon', async () => {
    const { el } = await setup();
    expect(text(section(el, 'platform'))).toContain('Serveur de l’agence');
    expect(text(section(el, 'platform'))).toContain('https://qms.exemple.gn');
    expect(text(section(el, 'mail'))).toContain('Prêt');
    expect(text(section(el, 'mail'))).toContain('QMS Guinée');
    expect(text(section(el, 'mail'))).toContain('noreply@exemple.gn');
    expect(text(section(el, 'security'))).toContain('code envoyé par e-mail à chaque connexion');
    expect(text(section(el, 'security'))).toContain('12 heures');
    expect(text(section(el, 'security'))).toContain('Réservés aux équipements enregistrés');
    expect(text(el)).not.toMatch(/MAIL_TRANSPORT|OTP_MODE|brevo\b|\.env/);
    // Réglés au déploiement : on dit à qui s'adresser pour les changer.
    expect(text(el)).toContain('équipe technique');
  });

  it('dossier des clients : taille et formats ; les pièces se règlent par secteur dans l’onglet Secteurs', async () => {
    const { el } = await setup();
    const d = text(section(el, 'documents'));
    expect(d).toContain('5 Mo');
    expect(d).toContain('PDF, JPEG ou PNG');
    expect(section(el, 'documents')!.querySelector('a[href="/parametres/secteurs"]')).not.toBeNull();
    const tabs = [...el.querySelectorAll('nav.tabs a')].map((a) => [a.textContent!.trim(), a.getAttribute('href')]);
    expect(tabs).toEqual([['Général', '/parametres'], ['Secteurs d’activité', '/parametres/secteurs']]);
  });

  it('e-mail de test : envoyé à l’éditeur, confirmation claire', async () => {
    const p = await setup();
    await p.click('M’envoyer un e-mail de test');
    http.expectOne((r) => r.method === 'POST' && r.url === '/api/platform/test-email').flush({ sentTo: 'admin@b.c' });
    await p.flush();
    expect(p.toasts('success')).toEqual([
      'E-mail de test envoyé — Consultez la boîte de réception de admin@b.c, et les courriers indésirables s’il n’y est pas.',
    ]);
  });

  it('e-mail de test refusé : le message du serveur', async () => {
    const p = await setup();
    await p.click('M’envoyer un e-mail de test');
    http.expectOne('/api/platform/test-email').flush(
      { message: 'L’e-mail de test n’a pas pu être envoyé à admin@b.c. Vérifiez le service d’envoi avec l’équipe technique, puis réessayez.' },
      { status: 502, statusText: 'Bad Gateway' },
    );
    await p.flush();
    expect(p.toasts('error')[0]).toMatch(/^E-mail de test non envoyé — L’e-mail de test n’a pas pu être envoyé/);
  });

  it('aucun service d’envoi : signalé, et pas de test possible', async () => {
    const { el, button } = await setup({ mail: { service: 'none', ready: false, senderName: 'QMS', senderEmail: null }, loginCode: false });
    expect(text(section(el, 'mail'))).toContain('Non configuré');
    expect(text(section(el, 'mail'))).toMatch(/les accès des nouveaux comptes ne peuvent pas partir/i);
    expect(button('M’envoyer un e-mail de test')!.disabled).toBe(true);
    expect(text(section(el, 'security'))).toContain('Mot de passe seul');
  });

  it('serveur central : dit comme tel', async () => {
    const { el } = await setup({ mode: 'cloud', publicUrl: null });
    expect(text(section(el, 'platform'))).toContain('Serveur central');
    expect(text(section(el, 'platform'))).toContain('Non définie');
  });
});

describe('Paramètres en anglais', () => {
  it('réglages dits en anglais', async () => {
    const p = await setup();
    TestBed.inject(I18n).use('en');
    await p.flush();
    expect(text(section(p.el, 'platform'))).toContain('Agency server');
    expect(text(section(p.el, 'mail'))).toContain('Ready');
    expect(text(section(p.el, 'security'))).toContain('12 hours, then sign in again');
    expect(text(section(p.el, 'documents'))).toContain('PDF, JPEG or PNG file, 5 MB at most');
    expect(text(p.el)).toContain('Business sectors');
  });
});
