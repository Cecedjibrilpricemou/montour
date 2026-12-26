import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { Api } from '../../core/api';
import { apiMessage } from '../../core/auth.store';
import type { Agency } from '../../core/models';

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
    <div class="head"><h2>Agences</h2></div>
    @if (error(); as e) { <p class="error banner" role="alert">{{ e }}</p> }
    @if (notice(); as n) { <p class="ok" role="status">{{ n }}</p> }

    @if (!agencies().length) {
      <div class="panel first">
        <h3>Créez votre première agence</h3>
        <p class="hint">Elle reçoit les services habituels de votre secteur et le nombre de guichets choisi ; tout se
          modifie ensuite. Vous y créerez le personnel et enregistrerez la borne et les écrans.</p>
      </div>
    } @else {
      <div class="panel" data-testid="agencies">
        <table>
          <thead><tr><th scope="col">Code</th><th scope="col">Agence</th></tr></thead>
          <tbody>
            @for (a of agencies(); track a.id) {
              <tr><td><code>{{ a.code }}</code></td><td>{{ a.name }}</td></tr>
            }
          </tbody>
        </table>
      </div>
    }

    <form class="panel form" (submit)="$event.preventDefault(); create()">
      <h3 class="wide">Nouvelle agence</h3>
      <div class="field"><label for="ag-code">Code (court, unique)</label>
        <input id="ag-code" name="agencyCode" autocomplete="off" maxlength="30" [value]="code()" (input)="code.set(val($event))" /></div>
      <div class="field"><label for="ag-name">Nom de l’agence</label>
        <input id="ag-name" name="agencyName" autocomplete="off" maxlength="120" [value]="name()" (input)="name.set(val($event))" /></div>
      <div class="field"><label for="ag-counters">Guichets (1 à 50)</label>
        <input id="ag-counters" name="counterCount" type="number" min="1" max="50" [value]="counters()" (input)="counters.set(val($event))" /></div>
      <div class="row wide">
        <button class="btn btn-primary" type="submit" [disabled]="busy() || !valid()">{{ busy() ? 'Création…' : 'Créer l’agence' }}</button>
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

  protected readonly code = signal('');
  protected readonly name = signal('');
  protected readonly counters = signal('5');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly notice = signal<string | null>(null);
  protected readonly valid = computed(
    () => this.code().trim().length >= 1 && this.name().trim().length >= 2 && counterCount(this.counters()) !== null,
  );

  protected val(e: Event): string {
    return (e.target as HTMLInputElement).value;
  }

  protected async create(): Promise<void> {
    if (!this.valid() || this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    this.notice.set(null);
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
      this.notice.set(
        `Agence « ${r.agency.name} » créée avec ${n} ${n > 1 ? 'guichets' : 'guichet'} et les services de votre secteur. ` +
          'Créez maintenant son personnel (Utilisateurs) et enregistrez ses équipements.',
      );
      this.created.emit(r.agency.id);
    } catch (e) {
      this.error.set(apiMessage(e));
    } finally {
      this.busy.set(false);
    }
  }
}
