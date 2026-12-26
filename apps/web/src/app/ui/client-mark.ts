import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { SECTOR_ICONS, type ClientSector } from '../core/labels';
import { Icon } from './icon';

/**
 * « Logo » d'un client : ses initiales sur la teinte de son secteur, avec le pictogramme du
 * secteur en pastille. Reconnaissable d'un coup d'œil dans les listes et le tableau de bord.
 */
@Component({
  selector: 'app-client-mark',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  host: { '[class]': '"mark s-" + sector()', '[style.--size.px]': 'size()', 'aria-hidden': 'true' },
  template: `
    <span class="initials">{{ initials() }}</span>
    <span class="badge"><app-icon [name]="icon()" [size]="size() > 40 ? 14 : 11" [stroke]="2.2" /></span>
  `,
  styles: `
    :host {
      position: relative; display: inline-grid; place-items: center; flex: none;
      width: var(--size); height: var(--size); border-radius: 28%;
      font-weight: 800; font-size: calc(var(--size) * 0.36); letter-spacing: 0.02em; color: #fff;
    }
    :host(.s-BANK) { background: var(--line-a); }
    :host(.s-HOSPITAL) { background: var(--alert); }
    :host(.s-CLINIC) { background: var(--line-b); }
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

  protected readonly icon = computed(() => SECTOR_ICONS[this.sector() as ClientSector] ?? 'building');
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
