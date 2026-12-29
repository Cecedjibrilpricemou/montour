import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { Api } from '../../core/api';
import { Toaster } from '../../core/toast';
import type { Agency } from '../../core/models';
import { I18n } from '../../core/i18n';

const counterCount = (v: string): number | null => {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 50 ? n : null;
};

/**
 * Agences du client, créées par son administrateur : chacune reçoit les services du modèle de
 * son secteur et ses guichets ; il y crée ensuite le personnel et enregistre les équipements.
 */
@Component({
  selector: 'app-admin-agencies',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './admin-section.scss',
  template: `
    <div class="head"><h2>{{ t('admin.agencies.title') }}</h2></div>

    @if (!agencies().length) {
      <div class="panel first">
        <h3>{{ t('admin.agencies.first') }}</h3>
        <p class="hint">{{ t('admin.agencies.firstHelp') }}</p>
      </div>
    } @else {
      <div class="panel" data-testid="agencies">
        <table>
          <thead><tr><th scope="col">{{ t('admin.agencies.code') }}</th><th scope="col">{{ t('admin.agencies.name') }}</th></tr></thead>
          <tbody>
            @for (a of agencies(); track a.id) {
              <tr><td><code>{{ a.code }}</code></td><td>{{ a.name }}</td></tr>
            }
          </tbody>
        </table>
      </div>
    }

    <form class="panel form" (submit)="$event.preventDefault(); create()">
      <h3 class="wide">{{ t('admin.agencies.new') }}</h3>
      <div class="field"><label for="ag-code">{{ t('admin.agencies.codeLabel') }}</label>
        <input id="ag-code" name="agencyCode" autocomplete="off" maxlength="30" [value]="code()" (input)="code.set(val($event))" /></div>
      <div class="field"><label for="ag-name">{{ t('admin.agencies.nameLabel') }}</label>
        <input id="ag-name" name="agencyName" autocomplete="off" maxlength="120" [value]="name()" (input)="name.set(val($event))" /></div>
      <div class="field"><label for="ag-counters">{{ t('admin.agencies.counters') }}</label>
        <input id="ag-counters" name="counterCount" type="number" min="1" max="50" [value]="counters()" (input)="counters.set(val($event))" /></div>
      <div class="row wide">
        <button class="btn btn-primary" type="submit" [disabled]="busy() || !valid()">{{ busy() ? t('admin.agencies.creating') : t('admin.agencies.create') }}</button>
      </div>
    </form>
  `,
  styles: `
    .first h3 { font-size: var(--t1); font-weight: 750; margin-bottom: 0.35rem; }
    .first { margin-bottom: 1rem; }
  `,
})
export class AdminAgencies {
  readonly organizationId = input.required<string>();
  readonly agencies = input.required<Agency[]>();
  /** Agence créée : la page recharge la liste et l'affiche. */
  readonly created = output<string>();
  private readonly api = inject(Api);
  private readonly i18n = inject(I18n);
  protected readonly t = this.i18n.t;
  protected readonly tn = this.i18n.tn;
  private readonly toast = inject(Toaster);

  protected readonly code = signal('');
  protected readonly name = signal('');
  protected readonly counters = signal('5');
  protected readonly busy = signal(false);
  protected readonly valid = computed(
    () => this.code().trim().length >= 1 && this.name().trim().length >= 2 && counterCount(this.counters()) !== null,
  );

  protected val(e: Event): string {
    return (e.target as HTMLInputElement).value;
  }

  protected async create(): Promise<void> {
    if (!this.valid() || this.busy()) return;
    this.busy.set(true);
    try {
      const n = counterCount(this.counters())!;
      const r = await this.api.addAgency(this.organizationId(), {
        agencyCode: this.code().trim(),
        agencyName: this.name().trim(),
        counterCount: n,
      });
      this.code.set('');
      this.name.set('');
      this.counters.set('5');
      this.toast.success(
        this.t('admin.agencies.created', { name: r.agency.name }),
        this.tn('admin.agencies.createdText', n),
      );
      this.created.emit(r.agency.id);
    } catch (e) {
      this.toast.failure(this.t('admin.agencies.notCreated'), e);
    } finally {
      this.busy.set(false);
    }
  }
}
