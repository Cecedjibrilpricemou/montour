import { ChangeDetectionStrategy, Component, effect, inject, input, signal, untracked } from '@angular/core';
import { Api } from '../../core/api';
import { apiMessage } from '../../core/auth.store';
import type { Agency, ServiceAdmin } from '../../core/models';

/** Services de l'agence : nom, durée moyenne (estimation d'attente), quota, présence à la borne. */
@Component({
  selector: 'app-admin-services',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './admin-section.scss',
  template: `
    <div class="head"><h2>Services</h2></div>
    <p class="hint">Chaque modification est enregistrée dès que vous quittez le champ. La durée moyenne
      sert à estimer l’attente annoncée sur le ticket.</p>
    @if (error(); as e) { <p class="error banner" role="alert">{{ e }}</p> }
    @if (saved(); as s) { <p class="ok" role="status">{{ s }}</p> }
    <div class="panel">
      <table>
        <thead><tr>
          <th scope="col">Lettre</th><th scope="col">Nom affiché</th><th scope="col" class="num">Durée moyenne (min)</th>
          <th scope="col" class="num">Tickets par jour</th><th scope="col">Borne</th>
        </tr></thead>
        <tbody>
          @for (s of services(); track s.id) {
            <tr [class.inactive]="!s.active">
              <td><span class="prefix" [style.background]="s.color">{{ s.prefix }}</span></td>
              <td>
                <label class="visually-hidden" [for]="'n-' + s.id">Nom du service {{ s.prefix }}</label>
                <input class="cell text" [id]="'n-' + s.id" name="nameFr" [value]="s.name.fr" (change)="rename(s, val($event))" />
              </td>
              <td class="num">
                <label class="visually-hidden" [for]="'a-' + s.id">Durée moyenne de {{ s.name.fr }}</label>
                <input class="cell" [id]="'a-' + s.id" name="avg" type="number" min="1" max="240" [value]="s.avgServiceMinutes" (change)="setAvg(s, val($event))" />
              </td>
              <td class="num">
                <label class="visually-hidden" [for]="'q-' + s.id">Quota journalier de {{ s.name.fr }}</label>
                <input class="cell" [id]="'q-' + s.id" name="quota" type="number" min="1" placeholder="illimité" [value]="s.dailyQuota ?? ''" (change)="setQuota(s, val($event))" />
              </td>
              <td>
                <label class="choice"><input type="checkbox" name="active" [checked]="s.active" (change)="save(s, { active: !s.active })" /> Proposé</label>
              </td>
            </tr>
          }
        </tbody>
      </table>
    </div>
  `,
})
export class AdminServices {
  readonly agency = input.required<Agency>();
  private readonly api = inject(Api);
  protected readonly services = signal<ServiceAdmin[]>([]);
  protected readonly error = signal<string | null>(null);
  protected readonly saved = signal<string | null>(null);

  constructor() {
    effect(() => {
      const id = this.agency().id;
      untracked(() => void this.load(id));
    });
  }

  private async load(id: string): Promise<void> {
    try {
      this.services.set(await this.api.services(id));
    } catch (e) {
      this.error.set(apiMessage(e));
    }
  }

  protected val(e: Event): string {
    return (e.target as HTMLInputElement).value;
  }

  protected rename(s: ServiceAdmin, value: string): void {
    const fr = value.trim();
    if (fr.length >= 2 && fr !== s.name.fr) void this.save(s, { name: { ...s.name, fr } });
  }

  protected setAvg(s: ServiceAdmin, value: string): void {
    const n = Number(value);
    if (Number.isInteger(n) && n >= 1 && n !== s.avgServiceMinutes) void this.save(s, { avgServiceMinutes: n });
  }

  protected setQuota(s: ServiceAdmin, value: string): void {
    const n = value.trim() === '' ? null : Number(value);
    if (n !== null && (!Number.isInteger(n) || n < 1)) return;
    if (n !== s.dailyQuota) void this.save(s, { dailyQuota: n });
  }

  protected async save(s: ServiceAdmin, patch: Partial<ServiceAdmin>): Promise<void> {
    this.error.set(null);
    this.saved.set(null);
    try {
      const updated = await this.api.updateService(s.id, patch);
      this.services.update((list) => list.map((x) => (x.id === s.id ? { ...x, ...updated } : x)));
      this.saved.set(`Service ${s.prefix} enregistré.`);
    } catch (e) {
      this.error.set(apiMessage(e));
      await this.load(this.agency().id);
    }
  }
}
