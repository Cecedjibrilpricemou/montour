import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { Api } from '../../core/api';
import { apiMessage, AuthStore } from '../../core/auth.store';
import type { Agency } from '../../core/models';
import { Icon } from '../../ui/icon';
import { Topbar } from '../../ui/topbar';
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
  imports: [Topbar, Icon, AdminUsers, AdminServices, AdminCounters, AdminReasons, AdminDevices],
  template: `
    <app-topbar />

    <header class="context">
      <div class="where">
        <h1>Administration</h1>
        @if (agencies().length > 1) {
          <label class="visually-hidden" for="agency">Agence</label>
          <select id="agency" name="agency" [value]="agencyId()" (change)="agencyId.set(val($event))">
            @for (a of agencies(); track a.id) { <option [value]="a.id">{{ a.name }}</option> }
          </select>
        } @else if (agency(); as a) {
          <span class="agency"><app-icon name="building" [size]="18" /> {{ a.name }}</span>
        }
      </div>
      @if (agency()) {
        <nav class="tabs" role="tablist" aria-label="Sections de l’administration">
          @for (t of tabs; track t.id) {
            <button type="button" role="tab" [attr.aria-selected]="tab() === t.id" [class.active]="tab() === t.id" (click)="tab.set(t.id)">
              <app-icon [name]="t.icon" [size]="18" /> {{ t.label }}
            </button>
          }
        </nav>
      }
    </header>

    @if (error(); as e) {
      <p class="notice is-alert banner" role="alert"><app-icon name="alert" [size]="18" /> {{ e }}</p>
    }

    @if (agency(); as a) {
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
    .context {
      display: grid; gap: 0.6rem; padding: 0.85rem max(clamp(1rem, 3vw, 2rem), calc((100% - 1280px) / 2 + clamp(1rem, 3vw, 2rem))) 0;
      background: var(--surface); border-bottom: 1px solid var(--line);
    }
    .where { display: flex; flex-wrap: wrap; align-items: center; gap: 0.75rem; }
    .where h1 { font-size: var(--t2); font-weight: 750; line-height: 1.1; }
    .where select { font-size: var(--t0); font-weight: 650; min-height: 40px; padding: 0.3rem 0.6rem; border: 1px solid var(--line-strong); border-radius: var(--r-s); background: var(--surface); }
    .agency { display: inline-flex; align-items: center; gap: 0.4rem; color: var(--ink-2); font-weight: 600; }
    .banner { margin: 1rem clamp(1rem, 3vw, 2rem) 0; }
    .tabs { display: flex; gap: 0.25rem; overflow-x: auto; margin: 0 -0.25rem; scrollbar-width: thin; }
    .tabs button {
      display: inline-flex; align-items: center; gap: 0.45rem; white-space: nowrap;
      min-height: 46px; padding: 0 0.9rem; border: 0; border-bottom: 3px solid transparent; background: none;
      color: var(--ink-2); font-weight: 600;
      transition: color 0.15s var(--ease), border-color 0.15s var(--ease);
    }
    .tabs button:hover { color: var(--ink); border-bottom-color: var(--line-strong); }
    .tabs button.active { color: var(--ink); font-weight: 750; border-bottom-color: var(--ink); }
    .content { padding: clamp(1rem, 3vw, 2rem); max-width: 1280px; width: 100%; margin: 0 auto; }
  `,
})
export class AdminPage implements OnInit {
  private readonly api = inject(Api);
  private readonly auth = inject(AuthStore);

  protected readonly user = this.auth.user;
  protected readonly agencies = signal<Agency[]>([]);
  protected readonly agencyId = signal<string | null>(null);
  protected readonly agency = computed(() => this.agencies().find((a) => a.id === this.agencyId()) ?? null);
  protected readonly tab = signal<Tab>('users');
  protected readonly error = signal<string | null>(null);
  protected readonly tabs: { id: Tab; label: string; icon: string }[] = [
    { id: 'users', label: 'Utilisateurs', icon: 'users' },
    { id: 'services', label: 'Services', icon: 'list' },
    { id: 'counters', label: 'Guichets', icon: 'door' },
    { id: 'reasons', label: 'Motifs de rejet', icon: 'complaint' },
    { id: 'devices', label: 'Équipements', icon: 'monitor' },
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
}
