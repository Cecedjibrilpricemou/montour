import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Toaster, type Toast, type ToastKind } from '../core/toast';
import { Icon } from './icon';

const ICON: Record<ToastKind, string> = { success: 'check', error: 'alert', warning: 'alert', info: 'info' };
/** Pour les lecteurs d'écran, avant le titre. */
const SPOKEN: Record<ToastKind, string> = { success: 'Réussi', error: 'Erreur', warning: 'Attention', info: 'Information' };

/** Une notification : sorte, titre, détail, croix, temps restant. */
@Component({
  selector: 'app-toast',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div [class]="'toast is-' + t().kind" [attr.data-kind]="t().kind" data-testid="toast"
      [style.--toast-ms]="t().duration + 'ms'"
      (mouseenter)="toaster.pause(t().id)" (mouseleave)="toaster.resume(t().id)"
      (focusin)="toaster.pause(t().id)" (focusout)="toaster.resume(t().id)">
      <span class="badge" aria-hidden="true"><app-icon [name]="icon[t().kind]" [size]="18" /></span>
      <div class="body">
        <p class="title"><span class="visually-hidden">{{ spoken[t().kind] }} : </span>{{ t().title }}</p>
        @if (t().text) { <p class="text">{{ t().text }}</p> }
      </div>
      <button class="close" type="button" (click)="toaster.dismiss(t().id)" aria-label="Fermer la notification">
        <app-icon name="x" [size]="18" />
      </button>
      <span class="time" aria-hidden="true"></span>
    </div>
  `,
  styles: `
    :host { display: block; pointer-events: auto; }
    .toast {
      --tone: var(--info); --tone-soft: var(--info-soft);
      position: relative; overflow: hidden; pointer-events: auto;
      display: grid; grid-template-columns: auto 1fr auto; align-items: start; gap: 0.75rem;
      padding: 0.85rem 0.6rem 0.95rem 0.95rem;
      background: var(--surface); color: var(--ink);
      border: 1px solid var(--line); border-left: 4px solid var(--tone); border-radius: var(--r-m);
      box-shadow: var(--shadow-float);
      animation: toast-in 220ms var(--ease) both;
    }
    .is-success { --tone: var(--ok); --tone-soft: var(--ok-soft); }
    .is-error { --tone: var(--alert); --tone-soft: var(--alert-soft); }
    .is-warning { --tone: var(--warn); --tone-soft: var(--warn-soft); }
    .badge { display: grid; place-items: center; width: 2rem; height: 2rem; border-radius: 50%; background: var(--tone-soft); color: var(--tone); }
    .body { min-width: 0; padding-top: 0.2rem; }
    .title { margin: 0; font-weight: 700; line-height: 1.3; }
    .text { margin: 0.2rem 0 0; color: var(--ink-2); line-height: 1.45; overflow-wrap: anywhere; }
    .close {
      display: grid; place-items: center; width: 36px; height: 36px; margin: -0.2rem 0 0;
      border: 0; border-radius: var(--r-s); background: transparent; color: inherit; cursor: pointer;
    }
    .close:hover { background: var(--paper); }
    .close:focus-visible { outline: 3px solid var(--focus); outline-offset: 1px; }
    /* Temps restant : se vide jusqu'à la fermeture, s'arrête au survol et au focus. */
    .time {
      position: absolute; left: 0; right: 0; bottom: 0; height: 3px; background: var(--tone); opacity: 0.55;
      transform-origin: left; animation: toast-time var(--toast-ms) linear forwards;
    }
    .toast:hover .time, .toast:focus-within .time { animation-play-state: paused; }
    @keyframes toast-in { from { opacity: 0; transform: translateY(12px); } }
    @keyframes toast-time { to { transform: scaleX(0); } }
    @media (prefers-reduced-motion: reduce) {
      .toast { animation: none; }
      .time { display: none; }
    }
  `,
})
export class ToastCard {
  readonly t = input.required<Toast>();
  protected readonly toaster = inject(Toaster);
  protected readonly icon = ICON;
  protected readonly spoken = SPOKEN;
}

/**
 * Pile des notifications passagères, posée une fois à la racine de l'application.
 * Les régions « live » existent dès le départ : un lecteur d'écran annonce chaque nouvelle
 * notification (tout de suite pour une erreur, après la phrase en cours sinon).
 */
@Component({
  selector: 'app-toasts',
  imports: [ToastCard],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="stack" aria-label="Notifications">
      <div class="live" aria-live="polite" aria-relevant="additions">
        @for (t of polite(); track t.id + '.' + t.round) { <app-toast [t]="t" /> }
      </div>
      <div class="live" role="alert" aria-relevant="additions">
        @for (t of alerts(); track t.id + '.' + t.round) { <app-toast [t]="t" /> }
      </div>
    </section>
  `,
  styles: `
    .stack {
      position: fixed; z-index: 60; bottom: 1.25rem; right: clamp(0.75rem, 2vw, 1.5rem);
      width: min(400px, calc(100vw - 1.5rem)); display: grid; gap: 0.6rem; pointer-events: none;
    }
    .live { display: grid; gap: 0.6rem; }
    @media (max-width: 640px) {
      .stack { bottom: 0.75rem; left: 0.75rem; right: 0.75rem; width: auto; }
    }
    @media print { .stack { display: none; } }
  `,
})
export class Toasts {
  private readonly toaster = inject(Toaster);
  protected readonly polite = computed(() => this.toaster.items().filter((t) => t.kind !== 'error'));
  protected readonly alerts = computed(() => this.toaster.items().filter((t) => t.kind === 'error'));
}
