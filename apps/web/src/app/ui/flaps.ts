import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/**
 * Numéro de ticket en tuiles coupées en deux, comme un tableau des départs : la signature
 * visuelle de MonTour (connexion, écran d'appel, poste agent). Le tiret reste un simple signe.
 * Lu en entier par les lecteurs d'écran.
 */
@Component({
  selector: 'app-flaps',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'img', '[attr.aria-label]': 'value()' },
  template: `
    @for (c of chars(); track $index) {
      <span class="flap" [class.sep]="c === '-'" aria-hidden="true">{{ c }}</span>
    }
  `,
  styles: `
    :host { display: inline-flex; gap: 0.06em; line-height: 1; font-weight: 800; font-variant-numeric: tabular-nums; }
    .flap {
      position: relative; display: inline-grid; place-items: center;
      width: 0.74em; height: 1.08em; border-radius: 0.08em;
      background: var(--flap-bg, #1b2f52); color: var(--flap-ink, var(--signal));
    }
    .flap::after {
      content: ''; position: absolute; left: 0; right: 0; top: 50%;
      height: max(2px, 0.025em); background: var(--flap-split, var(--ink));
    }
    .flap.sep { width: 0.34em; background: transparent; }
    .flap.sep::after { display: none; }
  `,
})
export class Flaps {
  readonly value = input.required<string>();
  protected readonly chars = computed(() => [...this.value()]);
}
