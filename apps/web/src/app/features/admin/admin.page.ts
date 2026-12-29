import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { Api } from '../../core/api';
import { Toaster } from '../../core/toast';
import { apiMessage, AuthStore } from '../../core/auth.store';
import type { Agency } from '../../core/models';
import { Icon } from '../../ui/icon';
import { AdminAgencies } from './admin-agencies';
import { AdminCounters } from './admin-counters';
import { AdminDevices } from './admin-devices';
import { AdminReasons } from './admin-reasons';
import { AdminServices } from './admin-services';
import { AdminUsers } from './admin-users';
import { I18n } from '../../core/i18n';

type Tab = 'agencies' | 'users' | 'services' | 'counters' | 'reasons' | 'devices';
/** Rubriques propres à une agence (la rubrique « Agences » est celle de l'administrateur du client). */
const AGENCY_TABS: Tab[] = ['users', 'services', 'counters', 'reasons', 'devices'];

/**
 * Administration du client (slides 6 et 11) : ses agences (administrateur du client), puis pour
 * chaque agence le personnel, les services, les guichets, les motifs et les équipements.
 */
@Component({
  selector: 'app-admin',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, AdminAgencies, AdminUsers, AdminServices, AdminCounters, AdminReasons, AdminDevices],
  template: `
    <header class="context">
      <div class="where">
        <h1>{{ t('admin.title') }}</h1>
        @if (agencies().length > 1) {
          <label class="visually-hidden" for="agency">{{ t('admin.agency') }}</label>
          <select id="agency" name="agency" (change)="agencyId.set(val($event))">
            @for (a of agencies(); track a.id) { <option [value]="a.id" [selected]="a.id === agencyId()">{{ a.name }}</option> }
          </select>
        } @else if (agency(); as a) {
          <span class="agency"><app-icon name="building" [size]="18" /> {{ a.name }}</span>
        }
      </div>
    </header>

    @if (error(); as e) {
      <p class="notice is-alert banner" role="alert"><app-icon name="alert" [size]="18" /> {{ e }}</p>
    }

    @if (current() === 'agencies') {
      <div class="content">
        <app-admin-agencies [organizationId]="user()!.organizationId!" [agencies]="agencies()" (created)="agencyCreated($event)" />
      </div>
    } @else if (agency(); as a) {
      <div class="content">
        @switch (current()) {
          @case ('users') { <app-admin-users [agency]="a" /> }
          @case ('services') { <app-admin-services [agency]="a" /> }
          @case ('counters') { <app-admin-counters [agency]="a" (agencyChange)="replaceAgency($event)" /> }
          @case ('reasons') { <app-admin-reasons [agency]="a" /> }
          @case ('devices') { <app-admin-devices [agency]="a" (agencyChange)="replaceAgency($event)" /> }
        }
      </div>
    }
  `,
  styles: `
    :host { display: flex; flex-direction: column; flex: 1; }
    .context {
      display: grid; gap: 0.6rem; padding: 0.85rem max(clamp(1rem, 3vw, 2rem), calc((100% - 1280px) / 2 + clamp(1rem, 3vw, 2rem)));
      background: var(--surface); border-bottom: 1px solid var(--line);
    }
    .where { display: flex; flex-wrap: wrap; align-items: center; gap: 0.75rem; }
    .where h1 { font-size: var(--t2); font-weight: 750; line-height: 1.1; }
    .where select { font-size: var(--t0); font-weight: 650; min-height: 40px; padding: 0.3rem 0.6rem; border: 1px solid var(--line-strong); border-radius: var(--r-s); background: var(--surface); }
    .agency { display: inline-flex; align-items: center; gap: 0.4rem; color: var(--ink-2); font-weight: 600; }
    .banner { margin: 1rem clamp(1rem, 3vw, 2rem) 0; }
    .content { padding: clamp(1rem, 3vw, 2rem); max-width: 1280px; width: 100%; margin: 0 auto; }
  `,
})
export class AdminPage implements OnInit {
  private readonly api = inject(Api);
  private readonly i18n = inject(I18n);
  protected readonly t = this.i18n.t;
  protected readonly tn = this.i18n.tn;
  private readonly toast = inject(Toaster);
  private readonly auth = inject(AuthStore);

  protected readonly user = this.auth.user;
  protected readonly agencies = signal<Agency[]>([]);
  protected readonly agencyId = signal<string | null>(null);
  protected readonly agency = computed(() => this.agencies().find((a) => a.id === this.agencyId()) ?? null);
  /** Section affichée : `?section=` de l'adresse (menu de gauche), utilisateurs par défaut. */
  readonly section = input<string | undefined>();
  /** Administrateur du client (toutes agences) : il crée les agences. */
  protected readonly clientLevel = computed(() => !!this.user()?.organizationId && !this.user()?.agencyId);
  private readonly loaded = signal(false);
  protected readonly current = computed<Tab>(() => {
    const s = this.section();
    if (this.clientLevel() && (s === 'agencies' || (this.loaded() && !this.agencies().length))) return 'agencies';
    return AGENCY_TABS.includes(s as Tab) ? (s as Tab) : 'users';
  });
  protected readonly error = signal<string | null>(null);

  async ngOnInit(): Promise<void> {
    try {
      const list = await this.api.agencies();
      this.agencies.set(list);
      this.agencyId.set(list.find((a) => a.id === this.user()?.agencyId)?.id ?? list[0]?.id ?? null);
      this.loaded.set(true);
      if (!list.length && !this.clientLevel()) this.error.set(this.t('admin.noAgency'));
    } catch (e) {
      this.error.set(apiMessage(e));
    }
  }

  protected val(e: Event): string {
    return (e.target as HTMLInputElement).value;
  }

  /** Nouvelle agence : liste rechargée, et c'est elle qu'on administre ensuite. */
  protected async agencyCreated(id: string): Promise<void> {
    try {
      this.agencies.set(await this.api.agencies());
      this.agencyId.set(id);
    } catch (e) {
      this.toast.failure(this.t('admin.toast.agenciesNotReloaded'), e, this.t('admin.toast.agenciesNotReloadedHelp'));
    }
  }

  protected replaceAgency(a: Agency): void {
    this.agencies.update((list) => list.map((x) => (x.id === a.id ? a : x)));
  }
}
