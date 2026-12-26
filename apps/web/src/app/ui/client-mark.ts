import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { brandPalette } from '@qms/shared';
import { SectorsStore } from '../core/sectors.store';
import { Icon } from './icon';

/**
 * « Logo » d'un client : ses initiales sur sa couleur (celle de sa charte, sinon celle de son
 * secteur), avec le pictogramme du secteur en pastille. Reconnaissable d'un coup d'œil.
 */
@Component({
  selector: 'app-client-mark',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  host: {
    class: 'mark',
    '[style.--size.px]': 'size()',
    '[style.background]': 'palette().brand',
    '[style.color]': 'palette().brandInk',
    'aria-hidden': 'true',
  },
  template: `
    <span class="initials">{{ initials() }}</span>
    <span class="badge"><app-icon [name]="icon()" [size]="size() > 40 ? 14 : 11" [stroke]="2.2" /></span>
  `,
  styles: `
    :host {
      position: relative; display: inline-grid; place-items: center; flex: none;
      width: var(--size); height: var(--size); border-radius: 28%;
      font-weight: 800; font-size: calc(var(--size) * 0.36); letter-spacing: 0.02em;
    }
    .badge {
      position: absolute; right: -4px; bottom: -4px; display: grid; place-items: center;
      width: calc(var(--size) * 0.46); height: calc(var(--size) * 0.46); min-width: 18px; min-height: 18px;
      border-radius: 50%; background: var(--surface); color: var(--ink); box-shadow: 0 0 0 2px var(--surface);
    }
  `,
})
export class ClientMark {
  readonly name = input.required<string>();
  readonly sector = input.required<string>();
  readonly size = input(40);
  /** Couleur de la charte du client, si elle est connue. */
  readonly color = input<string | null>(null);

  private readonly sectors = inject(SectorsStore);
  protected readonly icon = computed(() => this.sectors.icon(this.sector()));
  protected readonly palette = computed(() => brandPalette(this.color() ?? this.sectors.color(this.sector())));
  protected readonly initials = computed(() => {
    const words = this.name()
      .replace(/[’'"«»().,-]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 2 || /^[A-Z]{2,}$/.test(w));
    const pick = words.length ? words : this.name().split(/\s+/);
    if (pick.length === 1) return pick[0]!.slice(0, 2).toUpperCase();
    return (pick[0]![0]! + pick.at(-1)![0]!).toUpperCase();
  });
}
