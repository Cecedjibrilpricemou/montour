import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { brandPalette, isHexColor, SERVICE_ICONS } from '@qms/shared';
import { Api } from '../../core/api';
import { apiMessage } from '../../core/auth.store';
import { Toaster } from '../../core/toast';
import { SERVICE_ICON_NAMES } from '../../core/labels';
import type { Agency, Counter, NewService, ServiceAdmin } from '../../core/models';
import { Icon } from '../../ui/icon';

interface Draft {
  name: string;
  prefix: string;
  icon: string;
  color: string;
  minutes: number;
  quota: string;
  counterIds: string[];
}

/** Couleurs proposées à un nouveau service (la première encore libre dans l'agence). */
const PALETTE = ['#0f6e8c', '#2da44e', '#8250df', '#bf8700', '#cf222e', '#1f6feb', '#e16f24', '#1b7a4b'];

/** Services de l'agence : nom, durée moyenne (estimation d'attente), quota, présence à la borne. */
@Component({
  selector: 'app-admin-services',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  styleUrl: './admin-section.scss',
  template: `
    <div class="head">
      <h2>Services</h2>
      @if (!draft()) {
        <button class="btn btn-primary" type="button" (click)="startCreate()">Ajouter un service</button>
      }
    </div>
    <p class="hint">Chaque modification est enregistrée dès que vous quittez le champ. La durée moyenne
      sert à estimer l’attente annoncée sur le ticket.</p>
    @if (error(); as e) { <p class="error banner" role="alert">{{ e }}</p> }

    @if (draft(); as d) {
      <form class="panel form svc-form" data-testid="service-form" (submit)="$event.preventDefault(); create()">
        <h3 class="wide">Nouveau service</h3>
        <div class="field"><label for="svc-name">Nom affiché à la borne</label>
          <input id="svc-name" name="svc-name" maxlength="60" placeholder="Ex. : Transfert d’argent" autocomplete="off"
            [value]="d.name" (input)="setName($event)" /></div>
        <div class="field"><label for="svc-prefix">Lettre des tickets</label>
          <input id="svc-prefix" name="svc-prefix" class="letter" maxlength="1" autocomplete="off"
            [value]="d.prefix" (input)="setPrefix($event)" />
          <small>Les tickets seront numérotés {{ d.prefix || '?' }}-001, {{ d.prefix || '?' }}-002…</small></div>
        <div class="field"><label for="svc-minutes">Durée moyenne (min)</label>
          <input id="svc-minutes" name="svc-minutes" type="number" min="1" max="240" [value]="d.minutes" (input)="setMinutes($event)" /></div>
        <div class="field"><label for="svc-quota">Tickets par jour</label>
          <input id="svc-quota" name="svc-quota" type="number" min="1" placeholder="illimité" [value]="d.quota" (input)="setDraftQuota($event)" /></div>
        <div class="field"><label for="svc-color">Couleur</label>
          <span class="color-pick">
            <input type="color" class="swatch" aria-label="Choisir la couleur" [value]="isHex(d.color) ? d.color : '#0f6e8c'" (input)="setColor($event)" />
            <input id="svc-color" name="svc-color" maxlength="7" [value]="d.color" (input)="setColor($event)" />
          </span></div>
        <fieldset class="wide icons">
          <legend>Pictogramme à la borne</legend>
          @for (i of icons; track i) {
            <label class="icon-choice" [class.on]="d.icon === i">
              <input type="radio" name="svc-icon" [value]="i" [checked]="d.icon === i" (change)="patch({ icon: i })" />
              <app-icon [name]="i" [size]="22" /> {{ iconNames[i] }}
            </label>
          }
        </fieldset>
        <fieldset class="wide">
          <legend>Guichets qui le traitent</legend>
          @for (c of counters(); track c.id) {
            <label class="choice"><input type="checkbox" name="svc-counter" [value]="c.id" [checked]="d.counterIds.includes(c.id)" (change)="toggleCounter(c.id)" /> {{ c.label }}</label>
          } @empty { <span class="quiet">Cette agence n’a pas encore de guichet.</span> }
        </fieldset>
        @if (problem(); as pb) { <p class="wide banner" data-testid="service-problem" role="status">{{ pb }}</p> }
        <div class="wide row">
          <button class="btn btn-primary" type="submit" [disabled]="busy() || !!problem()">Ajouter le service</button>
          <button class="btn" type="button" (click)="draft.set(null)">Annuler</button>
        </div>
      </form>
    }
    <div class="panel">
      <table>
        <thead><tr>
          <th scope="col">Lettre</th><th scope="col">Nom affiché</th><th scope="col">Nom en anglais</th><th scope="col" class="num">Durée moyenne (min)</th>
          <th scope="col" class="num">Tickets par jour</th><th scope="col">Borne</th><th scope="col"><span class="visually-hidden">Actions</span></th>
        </tr></thead>
        <tbody>
          @for (s of services(); track s.id) {
            <tr [class.inactive]="!s.active">
              <td><span class="prefix" [style.background]="s.color" [style.color]="inkOn(s.color)">{{ s.prefix }}</span></td>
              <td>
                <label class="visually-hidden" [for]="'n-' + s.id">Nom du service {{ s.prefix }}</label>
                <input class="cell text" [id]="'n-' + s.id" name="nameFr" [value]="s.name.fr" (change)="rename(s, $event)" />
              </td>
              <td>
                <label class="visually-hidden" [for]="'e-' + s.id">Nom en anglais de {{ s.name.fr }}</label>
                <input class="cell text" [id]="'e-' + s.id" name="nameEn" lang="en" [value]="s.name.en ?? ''" [placeholder]="s.name.fr" (change)="renameEn(s, $event)" />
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
              <td>
                <div class="actions">
                  @if (removing() === s.id) {
                    <span class="quiet">Retirer « {{ s.name.fr }} » ?</span>
                    <button class="btn small btn-danger" type="button" (click)="remove(s)" [disabled]="busy()">Confirmer</button>
                    <button class="btn small" type="button" (click)="removing.set(null)">Annuler</button>
                  } @else {
                    <button class="btn small" type="button" (click)="removing.set(s.id)">Retirer</button>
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
export class AdminServices {
  readonly agency = input.required<Agency>();
  private readonly api = inject(Api);
  protected readonly services = signal<ServiceAdmin[]>([]);
  private readonly toast = inject(Toaster);
  /** Liste impossible à charger : reste affiché dans la page. */
  protected readonly error = signal<string | null>(null);

  protected readonly icons = SERVICE_ICONS;
  protected readonly iconNames = SERVICE_ICON_NAMES;
  protected readonly isHex = isHexColor;
  /** Texte blanc ou foncé selon ce qui se lit le mieux sur la couleur du service. */
  protected inkOn(color: string): string {
    return isHexColor(color) ? brandPalette(color).brandInk : '#ffffff';
  }
  protected readonly counters = signal<Counter[]>([]);
  protected readonly draft = signal<Draft | null>(null);
  protected readonly busy = signal(false);
  protected readonly removing = signal<string | null>(null);
  /** La lettre a été saisie à la main : on ne la propose plus d'après le nom. */
  private prefixTouched = false;

  /** Ce qui empêche l'ajout, dit en clair ; null si tout est bon. */
  protected readonly problem = computed(() => {
    const d = this.draft();
    if (!d) return null;
    const name = d.name.trim();
    if (name.length < 2) return 'Indiquez le nom du service (au moins 2 caractères).';
    if (!/^[A-Z]$/.test(d.prefix)) return 'Choisissez la lettre des tickets, de A à Z.';
    const owner = this.services().find((s) => s.prefix === d.prefix);
    if (owner) return `La lettre ${d.prefix} est déjà utilisée par « ${owner.name.fr} » : choisissez-en une autre.`;
    if (!Number.isInteger(d.minutes) || d.minutes < 1 || d.minutes > 240) return 'Indiquez une durée moyenne de 1 à 240 minutes.';
    if (d.quota !== '' && (!Number.isInteger(Number(d.quota)) || Number(d.quota) < 1))
      return 'Le quota est un nombre entier de tickets (1 ou plus), ou vide pour ne pas limiter.';
    if (!isHexColor(d.color)) return 'La couleur doit être au format #RRGGBB (exemple : #FFCC00).';
    return null;
  });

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

  protected async startCreate(): Promise<void> {
    this.prefixTouched = false;
    const used = new Set(this.services().map((s) => s.color));
    const color = PALETTE.find((c) => !used.has(c)) ?? PALETTE[0]!;
    this.draft.set({ name: '', prefix: '', icon: 'ticket', color, minutes: 5, quota: '', counterIds: [] });
    try {
      this.counters.set(await this.api.counters(this.agency().id));
    } catch {
      this.counters.set([]);
    }
  }

  protected patch(p: Partial<Draft>): void {
    this.draft.update((d) => (d ? { ...d, ...p } : d));
  }

  protected setName(e: Event): void {
    const name = (e.target as HTMLInputElement).value;
    this.patch(this.prefixTouched ? { name } : { name, prefix: this.freeLetter(name) });
  }

  protected setPrefix(e: Event): void {
    const input = e.target as HTMLInputElement;
    const prefix = input.value.trim().toUpperCase().slice(0, 1);
    input.value = prefix;
    this.prefixTouched = prefix !== '';
    this.patch({ prefix });
  }

  protected setMinutes(e: Event): void {
    this.patch({ minutes: Number((e.target as HTMLInputElement).value) });
  }

  protected setDraftQuota(e: Event): void {
    this.patch({ quota: (e.target as HTMLInputElement).value.trim() });
  }

  protected setColor(e: Event): void {
    this.patch({ color: (e.target as HTMLInputElement).value.trim().toLowerCase() });
  }

  protected toggleCounter(id: string): void {
    const d = this.draft();
    if (!d) return;
    this.patch({ counterIds: d.counterIds.includes(id) ? d.counterIds.filter((x) => x !== id) : [...d.counterIds, id] });
  }

  /** Première lettre du nom encore libre dans l'agence, sinon la première libre de l'alphabet. */
  private freeLetter(name: string): string {
    const taken = new Set(this.services().map((s) => s.prefix));
    const fromName = name.normalize('NFD').replace(/[^A-Za-z]/g, '').toUpperCase().split('');
    return [...fromName, ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].find((l) => !taken.has(l)) ?? '';
  }

  protected async create(): Promise<void> {
    const d = this.draft();
    if (!d || this.problem() || this.busy()) return;
    const name = d.name.trim();
    const body: NewService = {
      name: { fr: name },
      prefix: d.prefix,
      icon: d.icon,
      color: d.color,
      avgServiceMinutes: d.minutes,
      dailyQuota: d.quota === '' ? null : Number(d.quota),
      counterIds: d.counterIds,
    };
    this.busy.set(true);
    try {
      const created = await this.api.createService(this.agency().id, body);
      this.services.update((list) => [...list, created]);
      this.draft.set(null);
      const where = this.counters()
        .filter((c) => d.counterIds.includes(c.id))
        .map((c) => c.label);
      if (where.length) {
        this.toast.success(
          `Service « ${created.name.fr} » ajouté`,
          `Ses tickets commencent par ${created.prefix} ; il est proposé à la borne et traité au ${where.join(', ')}.`,
        );
      } else {
        this.toast.warning(
          `Service « ${created.name.fr} » ajouté`,
          'Aucun guichet ne le traite encore : choisissez-en un dans Guichets, sinon ses tickets attendront.',
        );
      }
    } catch (e) {
      this.toast.failure('Service non ajouté', e);
    } finally {
      this.busy.set(false);
    }
  }

  protected async remove(s: ServiceAdmin): Promise<void> {
    this.busy.set(true);
    try {
      await this.api.removeService(s.id);
      this.services.update((list) => list.filter((x) => x.id !== s.id));
      this.toast.success(`Service « ${s.name.fr} » retiré`, 'Il n’apparaît plus à la borne ni aux guichets.');
    } catch (e) {
      this.toast.failure(`Service « ${s.name.fr} » non retiré`, e);
    } finally {
      this.removing.set(null);
      this.busy.set(false);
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

  /** Nom affiché à la borne aux visiteurs qui choisissent l'anglais ; vide, la borne garde le français. */
  protected renameEn(s: ServiceAdmin, e: Event): void {
    const en = (e.target as HTMLInputElement).value.trim().slice(0, 60);
    if (en === (s.name.en ?? '')) return;
    const name = { ...s.name };
    delete name.en;
    if (!en) {
      void this.save(s, { name }, `Nom anglais de « ${s.name.fr} » retiré`, 'La borne affiche le nom français aux visiteurs anglophones.');
      return;
    }
    void this.save(s, { name: { ...name, en } }, `Nom anglais de « ${s.name.fr} » : ${en}`, 'La borne l’affiche aux visiteurs qui choisissent l’anglais.');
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
