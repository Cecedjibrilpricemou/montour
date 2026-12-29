import { ChangeDetectionStrategy, Component, effect, inject, input, signal, untracked } from '@angular/core';
import { Api } from '../../core/api';
import { apiMessage } from '../../core/auth.store';
import { Toaster } from '../../core/toast';
import type { Agency, RejectReason } from '../../core/models';
import { I18n } from '../../core/i18n';

/** Motifs proposés à l'agent quand il rejette un client (communs à toutes les agences du client). */
@Component({
  selector: 'app-admin-reasons',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './admin-section.scss',
  template: `
    <div class="head"><h2>{{ t('admin.reasons.title') }}</h2></div>
    <p class="hint">{{ t('admin.reasons.hint', { org: agency().organizationName }) }}</p>
    @if (error(); as e) { <p class="error banner" role="alert">{{ e }}</p> }
    <div class="panel">
      <ul class="reasons">
        @for (r of reasons(); track r.id) {
          <li>{{ r.label }}</li>
        } @empty {
          <li class="quiet">{{ t('admin.reasons.empty') }}</li>
        }
      </ul>
      <form class="inline add" (submit)="$event.preventDefault(); add()">
        <label class="visually-hidden" for="reason-label">{{ t('admin.reasons.new') }}</label>
        <input class="cell text" id="reason-label" name="label" maxlength="120" [placeholder]="t('admin.reasons.new')" [value]="label()" (input)="label.set(val($event))" />
        <button class="btn btn-primary" type="submit" [disabled]="busy() || label().trim().length < 2">{{ t('admin.reasons.add') }}</button>
      </form>
    </div>
  `,
  styles: `
    .reasons { margin: 0 0 1rem; padding-left: 1.2rem; display: grid; gap: 0.35rem; }
    .add { max-width: 40rem; }
  `,
})
export class AdminReasons {
  readonly agency = input.required<Agency>();
  private readonly api = inject(Api);
  private readonly i18n = inject(I18n);
  protected readonly t = this.i18n.t;
  protected readonly tn = this.i18n.tn;
  private readonly toast = inject(Toaster);
  protected readonly reasons = signal<RejectReason[]>([]);
  protected readonly label = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    effect(() => {
      const id = this.agency().id;
      untracked(() => void this.load(id));
    });
  }

  private async load(id: string): Promise<void> {
    try {
      this.reasons.set(await this.api.rejectReasons(id));
    } catch (e) {
      this.error.set(apiMessage(e));
    }
  }

  protected val(e: Event): string {
    return (e.target as HTMLInputElement).value;
  }

  protected async add(): Promise<void> {
    this.busy.set(true);
    try {
      const r = await this.api.addRejectReason(this.agency().organizationId, this.label().trim());
      this.reasons.update((list) => [...list, r].sort((a, b) => a.label.localeCompare(b.label, this.i18n.lang())));
      this.label.set('');
      this.toast.success(this.t('admin.reasons.toast.added', { label: r.label }), this.t('admin.reasons.toast.addedText', { org: this.agency().organizationName }));
    } catch (e) {
      this.toast.failure(this.t('admin.reasons.toast.failed'), e);
    } finally {
      this.busy.set(false);
    }
  }
}
