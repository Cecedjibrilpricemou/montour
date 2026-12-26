import { ChangeDetectionStrategy, Component, effect, inject, input, signal, untracked } from '@angular/core';
import { Api } from '../../core/api';
import { apiMessage } from '../../core/auth.store';
import { Toaster } from '../../core/toast';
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
                <input class="cell text" [id]="'n-' + s.id" name="nameFr" [value]="s.name.fr" (change)="rename(s, $event)" />
              </td>
              <td class="num">
                <label class="visually-hidden" [for]="'a-' + s.id">Durée moyenne de {{ s.name.fr }}</label>
                <input class="cell" [id]="'a-' + s.id" name="avg" type="number" min="1" max="240" [value]="s.avgServiceMinutes" (change)="setAvg(s, $event)" />
              </td>
              <td class="num">
                <label class="visually-hidden" [for]="'q-' + s.id">Quota journalier de {{ s.name.fr }}</label>
                <input class="cell" [id]="'q-' + s.id" name="quota" type="number" min="1" placeholder="illimité" [value]="s.dailyQuota ?? ''" (change)="setQuota(s, $event)" />
              </td>
              <td>
                <label class="choice"><input type="checkbox" name="active" [checked]="s.active" (change)="setActive(s)" /> Proposé</label>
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
  private readonly toast = inject(Toaster);
  /** Liste impossible à charger : reste affiché dans la page. */
  protected readonly error = signal<string | null>(null);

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

  /** Valeur refusée : le champ reprend la valeur enregistrée et une notification dit quoi saisir. */
  private refuse(e: Event, kept: string, title: string, text: string): void {
    (e.target as HTMLInputElement).value = kept;
    this.toast.warning(title, text);
  }

  protected rename(s: ServiceAdmin, e: Event): void {
    const fr = (e.target as HTMLInputElement).value.trim();
    if (fr === s.name.fr) return;
    if (fr.length < 2) return this.refuse(e, s.name.fr, 'Nom non enregistré', 'Le nom d’un service compte au moins 2 caractères.');
    void this.save(s, { name: { ...s.name, fr } }, `Service ${s.prefix} renommé`, `« ${fr} » s’affiche désormais sur la borne et les écrans.`);
  }

  protected setAvg(s: ServiceAdmin, e: Event): void {
    const n = Number((e.target as HTMLInputElement).value);
    if (n === s.avgServiceMinutes) return;
    if (!Number.isInteger(n) || n < 1 || n > 240)
      return this.refuse(e, String(s.avgServiceMinutes), 'Durée non enregistrée', 'Indiquez un nombre entier de minutes, de 1 à 240.');
    void this.save(s, { avgServiceMinutes: n }, `Durée moyenne de « ${s.name.fr} » : ${n} min`, 'Elle sert à estimer l’attente annoncée sur le ticket.');
  }

  protected setQuota(s: ServiceAdmin, e: Event): void {
    const raw = (e.target as HTMLInputElement).value.trim();
    const n = raw === '' ? null : Number(raw);
    if (n === s.dailyQuota) return;
    if (n !== null && (!Number.isInteger(n) || n < 1))
      return this.refuse(e, s.dailyQuota === null ? '' : String(s.dailyQuota), 'Quota non enregistré', 'Indiquez un nombre entier de tickets (1 ou plus), ou laissez vide pour ne pas limiter.');
    void this.save(
      s,
      { dailyQuota: n },
      n === null ? `« ${s.name.fr} » sans limite de tickets` : `Quota de « ${s.name.fr} » : ${n} tickets par jour`,
      n === null ? 'La borne délivre des tickets toute la journée.' : 'Au-delà, la borne ne délivre plus de ticket pour ce service jusqu’au lendemain.',
    );
  }

  protected setActive(s: ServiceAdmin): void {
    void this.save(
      s,
      { active: !s.active },
      s.active ? `« ${s.name.fr} » retiré de la borne` : `« ${s.name.fr} » proposé à la borne`,
      s.active ? 'La borne ne délivre plus de ticket pour ce service.' : 'Les clients peuvent de nouveau prendre un ticket pour ce service.',
    );
  }

  protected async save(s: ServiceAdmin, patch: Partial<ServiceAdmin>, title: string, text: string): Promise<void> {
    try {
      const updated = await this.api.updateService(s.id, patch);
      this.services.update((list) => list.map((x) => (x.id === s.id ? { ...x, ...updated } : x)));
      this.toast.success(title, text);
    } catch (e) {
      this.toast.failure(`Service ${s.prefix} non enregistré`, e);
      await this.load(this.agency().id);
    }
  }
}
