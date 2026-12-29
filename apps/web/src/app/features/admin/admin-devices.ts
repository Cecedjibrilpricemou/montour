import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, linkedSignal, output, signal, untracked } from '@angular/core';
import { Api } from '../../core/api';
import { apiMessage } from '../../core/auth.store';
import { Toaster } from '../../core/toast';
import type { Agency, Counter, Device } from '../../core/models';
import type { I18nKey } from '../../core/i18n';
import { I18n } from '../../core/i18n';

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
    <div class="head"><h2>{{ t('admin.devices.title') }}</h2></div>
    @if (error(); as e) { <p class="error banner" role="alert">{{ e }}</p> }

    <div class="panel lock">
      <label class="choice">
        <input type="checkbox" name="kioskLocked" [checked]="locked()" [disabled]="busy() || forced()" (change)="setLocked(!locked())" />
        <strong>{{ t('admin.devices.locked') }}</strong>
      </label>
      @if (forced()) {
        <p class="hint">{{ t('admin.devices.forcedHint') }}</p>
      } @else {
        <p class="hint">{{ t('admin.devices.lockHint') }}</p>
      }
    </div>

    <div class="panel" data-testid="addresses">
      <h3>{{ t('admin.devices.addresses') }}</h3>
      <p class="hint">{{ t('admin.devices.agencyId') }} <code>{{ agency().id }}</code>. {{ t('admin.devices.orgId') }}
        <code>{{ agency().organizationId }}</code> {{ t('admin.devices.idsHint') }}</p>
      <table>
        <tbody>
          @for (a of addresses(); track a.url) {
            <tr>
              <th scope="row">{{ a.label }}</th>
              <td><code class="url">{{ a.url }}</code></td>
              <td><div class="actions"><button class="btn small" type="button" (click)="copy(a.url, t('admin.devices.copied', { label: a.label }))">{{ t('admin.devices.copy') }}</button></div></td>
            </tr>
          }
        </tbody>
      </table>
    </div>

    @if (issued(); as tok) {
      <div class="panel token" data-testid="token" role="status">
        <h3>{{ t('admin.devices.tokenOf', { name: tok.name }) }}</h3>
        <p>{{ t('admin.devices.tokenHint') }}</p>
        <code class="secret">{{ tok.token }}</code>
        @if (tok.link) { <code class="secret">{{ tok.link }}</code> }
        <div class="row">
          <button class="btn" type="button" (click)="copy(tok.link ?? tok.token, tok.link ? t('admin.devices.pairingCopied') : t('admin.devices.tokenCopied'))">{{ t('admin.devices.copy') }}</button>
          <button class="btn btn-primary" type="button" (click)="issued.set(null)">{{ t('admin.devices.tokenNoted') }}</button>
        </div>
      </div>
    }

    <form class="panel form" (submit)="$event.preventDefault(); register()">
      <h3 class="wide">{{ t('admin.devices.register') }}</h3>
      <div class="field"><label for="d-type">{{ t('admin.devices.type') }}</label>
        <select id="d-type" name="type" [value]="type()" (change)="type.set($any(val($event)))">
          @for (k of registrable; track k) { <option [value]="k">{{ typeLabel(k) }}</option> }
        </select></div>
      @if (type() === 'COUNTER_DISPLAY') {
        <div class="field"><label for="d-counter">{{ t('admin.devices.counter') }}</label>
          <select id="d-counter" name="counter" [value]="counterId()" (change)="counterId.set(val($event))">
            <option value="">{{ t('admin.devices.chooseCounter') }}</option>
            @for (c of counters(); track c.id) { <option [value]="c.id">{{ c.label }}</option> }
          </select></div>
      }
      <div class="field"><label for="d-name">{{ t('admin.devices.name') }}</label>
        <input id="d-name" name="name" maxlength="80" [placeholder]="t('admin.devices.namePlaceholder')" [value]="name()" (input)="name.set(val($event))" /></div>
      <div class="row">
        <button class="btn btn-primary" type="submit" [disabled]="busy() || !valid()">{{ t('admin.devices.registerSubmit') }}</button>
      </div>
    </form>

    <div class="panel">
      <table>
        <thead><tr><th scope="col">{{ t('admin.devices.name') }}</th><th scope="col">{{ t('admin.devices.type') }}</th><th scope="col">{{ t('admin.devices.col.status') }}</th><th scope="col">{{ t('admin.devices.col.lastSeen') }}</th><th scope="col"><span class="visually-hidden">{{ t('admin.devices.col.actions') }}</span></th></tr></thead>
        <tbody>
          @for (d of devices(); track d.id) {
            <tr>
              <td><strong>{{ d.name }}</strong></td>
              <td>{{ typeLabel(d.type) }}</td>
              <td>
                @if (!d.online) { <span class="tag off">{{ t('admin.devices.offline') }}</span> }
                @else if (d.problems.length) { @for (p of d.problems; track p) { <span class="tag off">{{ problemLabel(p) }}</span> } }
                @else { <span class="tag">{{ t('admin.devices.inService') }}</span> }
              </td>
              <td>{{ d.lastSeenAt ? (d.lastSeenAt | date: 'dd/MM HH:mm') : t('admin.devices.never') }}</td>
              <td><div class="actions"><button class="btn small btn-danger" type="button" (click)="remove(d)" [disabled]="busy()">{{ t('admin.devices.remove') }}</button></div></td>
            </tr>
          } @empty {
            <tr><td colspan="5" class="quiet">{{ t('admin.devices.empty') }}</td></tr>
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
  private readonly i18n = inject(I18n);
  protected readonly t = this.i18n.t;
  protected readonly tn = this.i18n.tn;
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
      { label: this.t('admin.devices.addr.kiosk'), url: `${o}/borne/${a}` },
      { label: this.t('admin.devices.addr.main'), url: `${o}/ecran/${a}` },
      ...this.counters().map((c) => ({ label: this.t('admin.devices.addr.counter', { counter: c.label }), url: `${o}/ecran/${a}/guichet/${c.id}` })),
    ];
  });
  protected readonly issued = signal<{ name: string; token: string; link: string | null } | null>(null);

  protected readonly registrable = REGISTRABLE;

  protected typeLabel(type: string): string {
    const key = `deviceType.${type}` as I18nKey;
    const text = this.t(key);
    return text === key ? type : text;
  }

  protected problemLabel(p: string): string {
    const key = `problem.${p}` as I18nKey;
    const text = this.t(key);
    return text === key ? p : text;
  }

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
    this.run(this.t('admin.devices.toast.notRegistered'), async () => {
      const type = this.type();
      const { device, token } = await this.api.registerDevice(this.agency().id, type, this.name().trim());
      this.devices.update((list) => [...list, device].sort((x, y) => x.name.localeCompare(y.name, this.i18n.lang())));
      this.issued.set({ name: device.name, token, link: this.pairingLink(type, token) });
      this.name.set('');
      this.toast.success(this.t('admin.devices.toast.registered', { name: device.name }), this.t('admin.devices.toast.registeredText'));
    });

  protected remove = (d: Device) => {
    if (!confirm(this.t('admin.devices.confirmRemove', { name: d.name }))) return Promise.resolve();
    return this.run(this.t('admin.devices.toast.notRemoved', { name: d.name }), async () => {
      await this.api.removeDevice(d.id);
      this.devices.update((list) => list.filter((x) => x.id !== d.id));
      this.toast.success(this.t('admin.devices.toast.removed', { name: d.name }), this.t('admin.devices.toast.removedText'));
    });
  };

  protected setLocked = (value: boolean) =>
    this.run(this.t('admin.devices.toast.lockFailed'), async () => {
      try {
        const res = await this.api.updateAgency(this.agency().id, { kioskLocked: value });
        this.locked.set(res.kioskLocked);
        this.agencyChange.emit({ ...this.agency(), kioskLocked: res.kioskLocked });
        if (res.kioskLocked)
          this.toast.success(this.t('admin.devices.toast.lockedOn'), this.t('admin.devices.toast.lockedOnText'));
        else this.toast.success(this.t('admin.devices.toast.lockedOff'), this.t('admin.devices.toast.lockedOffText'));
      } catch (e) {
        this.locked.set(this.agency().kioskLocked);
        throw e;
      }
    });

  protected async copy(text: string, done: string): Promise<void> {
    try {
      if (!navigator.clipboard) throw new Error('presse-papiers indisponible');
      await navigator.clipboard.writeText(text);
      this.toast.info(done, this.t('admin.devices.toast.copyHint'));
    } catch {
      this.toast.warning(this.t('admin.devices.toast.copyFailed'), this.t('admin.devices.toast.copyFailedText'));
    }
  }
}
