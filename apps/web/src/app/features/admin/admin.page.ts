import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Api } from '../../core/api';
import { apiMessage, AuthStore } from '../../core/auth.store';
import type { Agency } from '../../core/models';
import { AdminCounters } from './admin-counters';
import { AdminDevices } from './admin-devices';
import { AdminReasons } from './admin-reasons';
import { AdminServices } from './admin-services';
import { AdminUsers } from './admin-users';

type Tab = 'users' | 'services' | 'counters' | 'reasons' | 'devices';

/** Administration du client (slides 6 et 11) : personnel, services, guichets, motifs, équipements. */
@Component({
  selector: 'app-admin',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, AdminUsers, AdminServices, AdminCounters, AdminReasons, AdminDevices],
  template: `
    <header class="bar">
      <div class="where">
        <h1>Administration</h1>
        @if (agencies().length > 1) {
          <label class="visually-hidden" for="agency">Agence</label>
          <select id="agency" name="agency" [value]="agencyId()" (change)="agencyId.set(val($event))">
            @for (a of agencies(); track a.id) { <option [value]="a.id">{{ a.name }}</option> }
          </select>
        } @else if (agency(); as a) {
          <span class="agency">{{ a.name }}</span>
        }
      </div>
      <div class="who">
        @if (isSuperAdmin()) { <a routerLink="/clients">Clients</a> }
        <a routerLink="/supervision">Supervision</a>
        <span class="name">{{ user()?.fullName }}</span>
        <button class="btn link" type="button" (click)="logout()">Déconnexion</button>
      </div>
    </header>

    @if (error(); as e) {
      <p class="error banner" role="alert">{{ e }}</p>
    }

    @if (agency(); as a) {
      <nav class="tabs" role="tablist" aria-label="Sections de l’administration">
        @for (t of tabs; track t.id) {
          <button type="button" role="tab" [attr.aria-selected]="tab() === t.id" [class.active]="tab() === t.id" (click)="tab.set(t.id)">{{ t.label }}</button>
        }
      </nav>
      <main class="content" role="tabpanel">
        @switch (tab()) {
          @case ('users') { <app-admin-users [agency]="a" /> }
          @case ('services') { <app-admin-services [agency]="a" /> }
          @case ('counters') { <app-admin-counters [agency]="a" (agencyChange)="replaceAgency($event)" /> }
          @case ('reasons') { <app-admin-reasons [agency]="a" /> }
          @case ('devices') { <app-admin-devices [agency]="a" (agencyChange)="replaceAgency($event)" /> }
        }
      </main>
    }
  `,
  styles: `
    :host { display: flex; flex-direction: column; min-height: 100dvh; }
    .bar { display: flex; flex-wrap: wrap; gap: 0.75rem 1.5rem; align-items: center; justify-content: space-between; padding: 0.75rem clamp(1rem, 3vw, 2rem); background: var(--surface); border-bottom: 1px solid var(--line); }
    .where, .who { display: flex; flex-wrap: wrap; align-items: center; gap: 0.75rem; }
    .where h1 { font-size: var(--t2); line-height: 1.1; }
    .where select { font: inherit; font-size: var(--t1); padding: 0.3rem 0.6rem; border: 1px solid var(--line); border-radius: var(--r-s); background: var(--surface); color: var(--ink); }
    .agency, .name { color: var(--ink-2); }
    .who a { color: var(--ink); font-weight: 700; }
    .btn.link { border-color: transparent; background: none; text-decoration: underline; }
    .banner { margin: 1rem clamp(1rem, 3vw, 2rem) 0; padding: 0.7rem 1rem; border-radius: var(--r-s); background: #fdecee; }
    .tabs { display: flex; flex-wrap: wrap; gap: 0.25rem; padding: 0 clamp(1rem, 3vw, 2rem); background: var(--surface); border-bottom: 1px solid var(--line); }
    .tabs button { font: inherit; padding: 0.8rem 1rem; border: 0; border-bottom: 3px solid transparent; background: none; color: var(--ink-2); cursor: pointer; }
    .tabs button.active { color: var(--ink); font-weight: 700; border-bottom-color: var(--ink); }
    .content { padding: clamp(1rem, 3vw, 2rem); max-width: 1280px; width: 100%; margin: 0 auto; }
  `,
})
export class AdminPage implements OnInit {
  private readonly api = inject(Api);
  private readonly auth = inject(AuthStore);
  private readonly router = inject(Router);

  protected readonly user = this.auth.user;
  protected readonly isSuperAdmin = computed(() => !!this.user()?.roles.includes('SUPER_ADMIN'));
  protected readonly agencies = signal<Agency[]>([]);
  protected readonly agencyId = signal<string | null>(null);
  protected readonly agency = computed(() => this.agencies().find((a) => a.id === this.agencyId()) ?? null);
  protected readonly tab = signal<Tab>('users');
  protected readonly error = signal<string | null>(null);
  protected readonly tabs: { id: Tab; label: string }[] = [
    { id: 'users', label: 'Utilisateurs' },
    { id: 'services', label: 'Services' },
    { id: 'counters', label: 'Guichets' },
    { id: 'reasons', label: 'Motifs de rejet' },
    { id: 'devices', label: 'Équipements' },
  ];

  async ngOnInit(): Promise<void> {
    try {
      const list = await this.api.agencies();
      this.agencies.set(list);
      this.agencyId.set(list.find((a) => a.id === this.user()?.agencyId)?.id ?? list[0]?.id ?? null);
      if (!list.length) this.error.set('Aucune agence pour ce compte.');
    } catch (e) {
      this.error.set(apiMessage(e));
    }
  }

  protected val(e: Event): string {
    return (e.target as HTMLInputElement).value;
  }

  protected replaceAgency(a: Agency): void {
    this.agencies.update((list) => list.map((x) => (x.id === a.id ? a : x)));
  }

  protected async logout(): Promise<void> {
    await this.auth.logout();
    await this.router.navigateByUrl('/connexion');
  }
}
