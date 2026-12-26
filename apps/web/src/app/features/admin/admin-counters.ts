import { ChangeDetectionStrategy, Component, effect, inject, input, linkedSignal, output, signal, untracked } from '@angular/core';
import { Api } from '../../core/api';
import { apiMessage } from '../../core/auth.store';
import { Toaster } from '../../core/toast';
import type { Agency, Counter, ServiceAdmin } from '../../core/models';

const STATUS: Record<Counter['status'], string> = { OPEN: 'Ouvert', PAUSED: 'En pause', CLOSED: 'Fermé' };

/** Ce que montrent désormais les écrans de guichet, après un changement de réglage. */
const AGENT_DISPLAY_DONE: Record<Agency['counterAgentDisplay'], string> = {
  NONE: 'Les écrans de guichet montrent seulement le guichet et le numéro appelé.',
  NAME: 'Les écrans de guichet montrent le prénom de l’agent présent.',
  NAME_PHOTO: 'Les écrans de guichet montrent le prénom et la photo de l’agent présent.',
};

const AGENT_DISPLAY: { value: Agency['counterAgentDisplay']; label: string; hint: string }[] = [
  { value: 'NONE', label: 'Rien', hint: 'Seulement le guichet et le numéro.' },
  { value: 'NAME', label: 'Le prénom', hint: '« Mariama D. » : prénom et initiale du nom.' },
  { value: 'NAME_PHOTO', label: 'Le prénom et la photo', hint: 'Photo ajoutée dans Utilisateurs. Elle reste sur le serveur de l’agence.' },
];

/** Guichets : services traités par chacun (un guichet garde au moins un service). */
@Component({
  selector: 'app-admin-counters',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './admin-section.scss',
  template: `
    <div class="head"><h2>Guichets</h2></div>
    <p class="hint">Un client n’est proposé qu’aux guichets qui traitent son service.</p>
    @if (error(); as e) { <p class="error banner" role="alert">{{ e }}</p> }

    <fieldset class="panel agent-display">
      <legend>Écran de guichet : afficher l’agent présent</legend>
      <div class="options">
        @for (o of agentDisplay; track o.value) {
          <label class="option" [class.selected]="mode() === o.value">
            <input type="radio" name="counterAgentDisplay" [value]="o.value" [checked]="mode() === o.value" [disabled]="busy()" (change)="setMode(o.value)" />
            <span><strong>{{ o.label }}</strong><small>{{ o.hint }}</small></span>
          </label>
        }
      </div>
    </fieldset>

    <div class="panel">
      <table>
        <thead><tr><th scope="col">Guichet</th><th scope="col">État</th><th scope="col">Services traités</th></tr></thead>
        <tbody>
          @for (c of counters(); track c.id) {
            <tr>
              <td><strong>{{ c.label }}</strong></td>
              <td>{{ status[c.status] }}</td>
              <td>
                <div class="row">
                  @for (s of services(); track s.id) {
                    <label class="choice">
                      <input type="checkbox" [value]="s.id" [checked]="c.serviceIds.includes(s.id)"
                        [disabled]="busy() || (c.serviceIds.length === 1 && c.serviceIds.includes(s.id))"
                        (change)="toggle(c, s.id)" />
                      {{ s.prefix }} {{ s.name.fr }}
                    </label>
                  }
                </div>
              </td>
            </tr>
          }
        </tbody>
      </table>
    </div>
  `,
  styles: `
    .agent-display { margin: 0; }
    .agent-display legend { float: left; width: 100%; font-weight: 700; font-size: var(--t1); margin-bottom: 0.8rem; }
    .options { clear: both; display: grid; grid-template-columns: repeat(auto-fit, minmax(13rem, 1fr)); gap: 0.6rem; }
    .option { display: flex; gap: 0.6rem; align-items: flex-start; padding: 0.75rem 0.85rem; border: 1px solid var(--line); border-radius: var(--r-s); cursor: pointer; }
    .option:hover { border-color: var(--ink-3); }
    .option.selected { border-color: var(--ink); box-shadow: inset 0 0 0 1px var(--ink); background: var(--surface-2); }
    .option input { margin-top: 0.2rem; accent-color: var(--ink); width: 1.05rem; height: 1.05rem; }
    .option span { display: grid; gap: 0.15rem; }
    .option small { color: var(--ink-3); font-size: var(--t-1); line-height: 1.35; }
  `,
})
export class AdminCounters {
  readonly agency = input.required<Agency>();
  /** L'agence modifiée (réglage de l'écran de guichet), pour que la page tienne sa liste à jour. */
  readonly agencyChange = output<Agency>();
  protected readonly agentDisplay = AGENT_DISPLAY;
  protected readonly mode = linkedSignal(() => this.agency().counterAgentDisplay ?? 'NONE');
  private readonly api = inject(Api);
  private readonly toast = inject(Toaster);
  protected readonly counters = signal<Counter[]>([]);
  protected readonly services = signal<ServiceAdmin[]>([]);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly status = STATUS;

  constructor() {
    effect(() => {
      const id = this.agency().id;
      untracked(() => void this.load(id));
    });
  }

  private async load(id: string): Promise<void> {
    try {
      const [counters, services] = await Promise.all([this.api.counters(id), this.api.services(id)]);
      this.counters.set(counters);
      this.services.set(services);
    } catch (e) {
      this.error.set(apiMessage(e));
    }
  }

  protected async setMode(value: Agency['counterAgentDisplay']): Promise<void> {
    this.busy.set(true);
    this.mode.set(value);
    try {
      const res = await this.api.updateAgency(this.agency().id, { counterAgentDisplay: value });
      this.agencyChange.emit({ ...this.agency(), counterAgentDisplay: res.counterAgentDisplay });
      this.toast.success('Écran de guichet mis à jour', AGENT_DISPLAY_DONE[res.counterAgentDisplay]);
    } catch (e) {
      this.mode.set(this.agency().counterAgentDisplay);
      this.toast.failure('Réglage de l’écran de guichet non enregistré', e);
    } finally {
      this.busy.set(false);
    }
  }

  protected async toggle(c: Counter, serviceId: string): Promise<void> {
    const next = c.serviceIds.includes(serviceId)
      ? c.serviceIds.filter((id) => id !== serviceId)
      : [...c.serviceIds, serviceId];
    const ordered = this.services()
      .map((s) => s.id)
      .filter((id) => next.includes(id));
    const added = next.includes(serviceId);
    const service = this.services().find((s) => s.id === serviceId);
    const name = service ? `${service.prefix} ${service.name.fr}` : 'ce service';
    this.busy.set(true);
    try {
      const updated = await this.api.setCounterServices(c.id, ordered);
      this.counters.update((list) => list.map((x) => (x.id === c.id ? { ...x, ...updated, serviceIds: ordered } : x)));
      if (added) this.toast.success(`${c.label} traite désormais « ${name} »`, 'Les clients de ce service peuvent y être appelés.');
      else this.toast.success(`${c.label} ne traite plus « ${name} »`, 'Ses clients sont appelés aux autres guichets qui traitent ce service.');
    } catch (e) {
      this.toast.failure(`${c.label} non modifié`, e);
      await this.load(this.agency().id);
    } finally {
      this.busy.set(false);
    }
  }
}
