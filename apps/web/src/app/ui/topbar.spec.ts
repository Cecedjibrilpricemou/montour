import { Router } from '@angular/router';
import { TestBed } from '@angular/core/testing';
import { renderPage } from '../../testing/render-page';
import { Topbar } from './topbar';

describe('Bandeau du personnel', () => {
  const links = (el: HTMLElement) => [...el.querySelectorAll('nav a')].map((a) => a.getAttribute('href'));

  it('ne montre que les espaces permis par le rôle', async () => {
    const admin = await renderPage(Topbar, { roles: ['ADMIN'] });
    expect(links(admin.el)).toEqual(['/supervision', '/admin']);
    TestBed.resetTestingModule();

    const superAdmin = await renderPage(Topbar, { roles: ['SUPER_ADMIN'] });
    expect(links(superAdmin.el)).toEqual(['/supervision', '/admin', '/clients']);
    TestBed.resetTestingModule();

    // Un seul espace : pas de navigation à afficher.
    const agent = await renderPage(Topbar, { roles: ['AGENT'] });
    expect(agent.el.querySelector('nav')).toBeNull();
  });

  it('affiche le compte : initiales, nom et rôle principal', async () => {
    const { el } = await renderPage(Topbar, { roles: ['SUPERVISOR'] });
    expect(el.querySelector('.avatar')!.textContent).toBe('KB');
    expect(el.textContent).toContain('Kadiatou Barry');
    expect(el.textContent).toContain('Chef d’agence');
  });

  it('déconnexion : exécute l’action préalable, ferme la session, revient à la connexion', async () => {
    const before = vi.fn().mockResolvedValue(undefined);
    const p = await renderPage(Topbar, { roles: ['AGENT'], inputs: { beforeLogout: before } });
    const go = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    p.button('Déconnexion')!.click();
    await p.flush();
    expect(before).toHaveBeenCalledOnce();
    p.http.expectOne('/api/auth/logout').flush({});
    await p.flush();
    expect(go).toHaveBeenCalledWith('/connexion');
  });

  it('déconnexion impossible tant qu’un client est en cours', async () => {
    const p = await renderPage(Topbar, { roles: ['AGENT'], inputs: { logoutDisabled: true } });
    const b = p.button('Déconnexion')!;
    expect(b.disabled).toBe(true);
    expect(b.title).toContain('client en cours');
  });
});
