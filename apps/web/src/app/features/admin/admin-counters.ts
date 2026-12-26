import { ChangeDetectionStrategy, Component, effect, inject, input, signal, untracked } from '@angular/core';
import { Api } from '../../core/api';
import { apiMessage } from '../../core/auth.store';
import type { Agency, Counter, ServiceAdmin } from '../../core/models';

const STATUS: Record<Counter['status'], string> = { OPEN: 'Ouvert', PAUSED: 'En pause', CLOSED: 'Fermé' };

/** Guichets : services traités par chacun (un guichet garde au moins un service). */
@Component({
  selector: 'app-admin-counters',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './admin-section.scss',
  template: `
    <div class="head"><h2>Guichets</h2></div>
    <p class="hint">Un client n’est proposé qu’aux guichets qui traitent son service.</p>
    @if (error(); as e) { <p class="error banner" role="alert">{{ e }}</p> }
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
})
export class AdminCounters {
  readonly agency = input.required<Agency>();
  private readonly api = inject(Api);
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

  protected async toggle(c: Counter, serviceId: string): Promise<void> {
    const next = c.serviceIds.includes(serviceId)
      ? c.serviceIds.filter((id) => id !== serviceId)
      : [...c.serviceIds, serviceId];
    const ordered = this.services()
      .map((s) => s.id)
      .filter((id) => next.includes(id));
    this.busy.set(true);
    this.error.set(null);
    try {
      const updated = await this.api.setCounterServices(c.id, ordered);
      this.counters.update((list) => list.map((x) => (x.id === c.id ? { ...x, ...updated, serviceIds: ordered } : x)));
    } catch (e) {
      this.error.set(apiMessage(e));
      await this.load(this.agency().id);
    } finally {
      this.busy.set(false);
    }
  }
}
