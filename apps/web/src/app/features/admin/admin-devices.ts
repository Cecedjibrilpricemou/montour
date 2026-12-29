import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, linkedSignal, output, signal, untracked } from '@angular/core';
import { Api } from '../../core/api';
import { apiMessage } from '../../core/auth.store';
import { DEVICE_TYPE_LABELS, PROBLEM_LABELS } from '../../core/labels';
import { Toaster } from '../../core/toast';
import type { Agency, Counter, Device } from '../../core/models';

/** Types d'équipement que l'on appaire depuis l'interface web. */
const REGISTRABLE = ['KIOSK', 'MAIN_DISPLAY', 'COUNTER_DISPLAY', 'LED_DISPLAY'] as const;
type Registrable = (typeof REGISTRABLE)[number];

/**
 * Équipements (slide 12) : enregistrement avec jeton d'appairage affiché une seule fois,
 * état en direct, retrait, verrouillage de la borne et des écrans.
 */
@Component({
  selector: 'app-admin-devices',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe],
  styleUrl: './admin-section.scss',
  template: `
    <div class="head"><h2>Équipements</h2></div>
    @if (error(); as e) { <p class="error banner" role="alert">{{ e }}</p> }

    <div class="panel lock">
      <label class="choice">
        <input type="checkbox" name="kioskLocked" [checked]="locked()" [disabled]="busy() || forced()" (change)="setLocked(!locked())" />
        <strong>Borne et écrans verrouillés</strong>
      </label>
      @if (forced()) {
        <p class="hint">Verrouillage imposé par la plateforme, hébergée sur Internet : la borne et les écrans ne
          fonctionnent qu’avec le jeton d’un équipement enregistré ci-dessous. Enregistrez chaque équipement,
          puis ouvrez sur lui l’adresse avec jeton.</p>
      } @else {
        <p class="hint">Verrouillés, la borne et les écrans de cette agence ne fonctionnent qu’avec le jeton d’un
          équipement enregistré ci-dessous. À activer une fois tous les équipements appairés.</p>
      }
    </div>

    <div class="panel" data-testid="addresses">
      <h3>Adresses à ouvrir sur les équipements</h3>
      <p class="hint">Identifiant de l’agence : <code>{{ agency().id }}</code>. Identifiant du client :
        <code>{{ agency().organizationId }}</code> (tous deux servent à relier l’agence au serveur central).
        Quand la borne et les écrans sont verrouillés, utilisez l’adresse avec jeton donnée à
        l’enregistrement de l’équipement.</p>
      <table>
        <tbody>
          @for (a of addresses(); track a.url) {
            <tr>
              <th scope="row">{{ a.label }}</th>
              <td><code class="url">{{ a.url }}</code></td>
              <td><div class="actions"><button class="btn small" type="button" (click)="copy(a.url, 'Adresse « ' + a.label + ' » copiée')">Copier</button></div></td>
            </tr>
          }
        </tbody>
      </table>
    </div>

    @if (issued(); as t) {
      <div class="panel token" data-testid="token" role="status">
        <h3>Jeton de « {{ t.name }} »</h3>
        <p>Il ne sera plus affiché. Saisissez-le dans l’équipement, ou ouvrez une fois cette adresse sur l’équipement :</p>
        <code class="secret">{{ t.token }}</code>
        @if (t.link) { <code class="secret">{{ t.link }}</code> }
        <div class="row">
          <button class="btn" type="button" (click)="copy(t.link ?? t.token, t.link ? 'Adresse d’appairage copiée' : 'Valeur du jeton copiée')">Copier</button>
          <button class="btn btn-primary" type="button" (click)="issued.set(null)">J’ai noté le jeton</button>
        </div>
      </div>
    }

    <form class="panel form" (submit)="$event.preventDefault(); register()">
      <h3 class="wide">Enregistrer un équipement</h3>
      <div class="field"><label for="d-type">Type</label>
        <select id="d-type" name="type" [value]="type()" (change)="type.set($any(val($event)))">
          @for (k of registrable; track k) { <option [value]="k">{{ typeLabels[k] }}</option> }
        </select></div>
      @if (type() === 'COUNTER_DISPLAY') {
        <div class="field"><label for="d-counter">Guichet</label>
          <select id="d-counter" name="counter" [value]="counterId()" (change)="counterId.set(val($event))">
            <option value="">Choisir un guichet</option>
            @for (c of counters(); track c.id) { <option [value]="c.id">{{ c.label }}</option> }
          </select></div>
      }
      <div class="field"><label for="d-name">Nom</label>
        <input id="d-name" name="name" maxlength="80" placeholder="Borne de l’entrée" [value]="name()" (input)="name.set(val($event))" /></div>
      <div class="row">
        <button class="btn btn-primary" type="submit" [disabled]="busy() || !valid()">Enregistrer l’équipement</button>
      </div>
    </form>

    <div class="panel">
      <table>
        <thead><tr><th scope="col">Nom</th><th scope="col">Type</th><th scope="col">État</th><th scope="col">Dernier signe de vie</th><th scope="col"><span class="visually-hidden">Actions</span></th></tr></thead>
        <tbody>
          @for (d of devices(); track d.id) {
            <tr>
              <td><strong>{{ d.name }}</strong></td>
              <td>{{ typeLabels[d.type] ?? d.type }}</td>
              <td>
                @if (!d.online) { <span class="tag off">Hors ligne</span> }
                @else if (d.problems.length) { @for (p of d.problems; track p) { <span class="tag off">{{ problemLabels[p] ?? p }}</span> } }
                @else { <span class="tag">En service</span> }
              </td>
              <td>{{ d.lastSeenAt ? (d.lastSeenAt | date: 'dd/MM HH:mm') : 'Jamais' }}</td>
              <td><div class="actions"><button class="btn small btn-danger" type="button" (click)="remove(d)" [disabled]="busy()">Retirer</button></div></td>
            </tr>
          } @empty {
            <tr><td colspan="5" class="quiet">Aucun équipement enregistré.</td></tr>
          }
        </tbody>
      </table>
    </div>
  `,
  styles: `
    .lock .hint { margin-top: 0.4rem; }
    .token { border: 2px solid var(--ink); display: grid; gap: 0.6rem; }
    .token p { margin: 0; }
    .url { word-break: break-all; font-size: var(--t-1); }
    [data-testid='addresses'] th { color: var(--ink); white-space: nowrap; }
    .secret { display: block; padding: 0.6rem 0.8rem; background: var(--paper); border-radius: var(--r-s); word-break: break-all; font-size: var(--t-1); }
  `,
})
export class AdminDevices {
  readonly agency = input.required<Agency>();
  /** L'agence modifiée (verrouillage), pour que la page tienne sa liste à jour. */
  readonly agencyChange = output<Agency>();
  private readonly api = inject(Api);
  private readonly toast = inject(Toaster);

  protected readonly devices = signal<Device[]>([]);
  protected readonly counters = signal<Counter[]>([]);
  protected readonly locked = linkedSignal(() => this.agency().kioskLocked);
  protected readonly forced = computed(() => !!this.agency().kioskLockForced);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

  protected readonly type = signal<Registrable>('KIOSK');
  protected readonly counterId = signal('');
  protected readonly name = signal('');
  protected readonly valid = computed(
    () => this.name().trim().length >= 2 && (this.type() !== 'COUNTER_DISPLAY' || !!this.counterId()),
  );
  /** Adresses de la borne, du grand écran et de chaque écran de guichet sur ce serveur. */
  protected readonly addresses = computed(() => {
    const a = this.agency().id;
    const o = location.origin;
    return [
      { label: 'Borne', url: `${o}/borne/${a}` },
      { label: 'Grand écran d’appel', url: `${o}/ecran/${a}` },
      ...this.counters().map((c) => ({ label: `Écran ${c.label}`, url: `${o}/ecran/${a}/guichet/${c.id}` })),
    ];
  });
  protected readonly issued = signal<{ name: string; token: string; link: string | null } | null>(null);

  protected readonly registrable = REGISTRABLE;
  protected readonly typeLabels = DEVICE_TYPE_LABELS;
  protected readonly problemLabels = PROBLEM_LABELS;

  constructor() {
    effect(() => {
      const id = this.agency().id;
      untracked(() => void this.load(id));
    });
  }

  private async load(id: string): Promise<void> {
    try {
      const [devices, counters] = await Promise.all([this.api.devices(id), this.api.counters(id)]);
      this.devices.set(devices);
      this.counters.set(counters);
    } catch (e) {
      this.error.set(apiMessage(e));
    }
  }

  protected val(e: Event): string {
    return (e.target as HTMLInputElement).value;
  }

  /** Adresse à ouvrir une fois sur l'équipement : le jeton y est rangé puis retiré de l'adresse. */
  private pairingLink(type: Registrable, token: string): string | null {
    const a = this.agency().id;
    const path =
      type === 'KIOSK' ? `/borne/${a}` : type === 'MAIN_DISPLAY' ? `/ecran/${a}` : type === 'COUNTER_DISPLAY' ? `/ecran/${a}/guichet/${this.counterId()}` : null;
    return path ? `${location.origin}${path}?jeton=${encodeURIComponent(token)}` : null;
  }

  /** Une action : en cas d'échec, une notification dit ce qui n'a pas été fait et pourquoi. */
  private async run(failure: string, fn: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    try {
      await fn();
    } catch (e) {
      this.toast.failure(failure, e);
    } finally {
      this.busy.set(false);
    }
  }

  protected register = () =>
    this.run('Équipement non enregistré', async () => {
      const type = this.type();
      const { device, token } = await this.api.registerDevice(this.agency().id, type, this.name().trim());
      this.devices.update((list) => [...list, device].sort((x, y) => x.name.localeCompare(y.name, 'fr')));
      this.issued.set({ name: device.name, token, link: this.pairingLink(type, token) });
      this.name.set('');
      this.toast.success(`« ${device.name} » enregistré`, 'Notez son jeton maintenant : il ne sera plus affiché.');
    });

  protected remove = (d: Device) => {
    if (!confirm(`Retirer « ${d.name} » ? Son jeton ne fonctionnera plus.`)) return Promise.resolve();
    return this.run(`« ${d.name} » non retiré`, async () => {
      await this.api.removeDevice(d.id);
      this.devices.update((list) => list.filter((x) => x.id !== d.id));
      this.toast.success(`« ${d.name} » retiré`, 'Son jeton ne fonctionne plus.');
    });
  };

  protected setLocked = (value: boolean) =>
    this.run('Verrouillage non modifié', async () => {
      try {
        const res = await this.api.updateAgency(this.agency().id, { kioskLocked: value });
        this.locked.set(res.kioskLocked);
        this.agencyChange.emit({ ...this.agency(), kioskLocked: res.kioskLocked });
        if (res.kioskLocked)
          this.toast.success('Borne et écrans verrouillés', 'Seuls les équipements enregistrés, avec leur jeton, fonctionnent désormais.');
        else this.toast.success('Borne et écrans déverrouillés', 'Les adresses de la borne et des écrans s’ouvrent sans jeton sur le réseau.');
      } catch (e) {
        this.locked.set(this.agency().kioskLocked);
        throw e;
      }
    });

  protected async copy(text: string, done: string): Promise<void> {
    try {
      if (!navigator.clipboard) throw new Error('presse-papiers indisponible');
      await navigator.clipboard.writeText(text);
      this.toast.info(done, 'Collez-la avec Ctrl+V là où elle doit servir.');
    } catch {
      this.toast.warning('Copie impossible', 'Le navigateur refuse l’accès au presse-papiers : sélectionnez le texte et copiez-le à la main.');
    }
  }
}
