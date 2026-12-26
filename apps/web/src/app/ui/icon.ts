import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/**
 * Pictogrammes embarqués (SVG, trait de 2 px sur une grille de 24) : aucun téléchargement,
 * fonctionnent sans Internet. Les noms correspondent au champ `icon` des services.
 */
const PATHS: Record<string, string> = {
  cash: 'M3 7h18v10H3z M7 12h.01 M17 12h.01 M12 9.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z',
  'account-new': 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M2 21v-1a6 6 0 0 1 10.5-4 M19 14v6 M16 17h6',
  credit: 'M4 20h16 M5 20V10 M19 20V10 M9 20v-6 M15 20v-6 M2 10l10-6 10 6z',
  complaint: 'M4 4h16v12H8l-4 4z M12 7v4 M12 13.5h.01',
  reception: 'M3 20h18 M5 20v-6h14v6 M12 4a3 3 0 1 1 0 6 3 3 0 0 1 0-6z M8 14v-1a4 4 0 0 1 8 0v1',
  emergency: 'M10 3h4v7h7v4h-7v7h-4v-7H3v-4h7z',
  doctor: 'M6 3v6a6 6 0 0 0 12 0V3 M12 15v2a4 4 0 0 0 8 0v-2 M20 13a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3z M6 3H4 M18 3h2',
  lab: 'M9 3h6 M10 3v6L4 19a1.5 1.5 0 0 0 1.3 2h13.4a1.5 1.5 0 0 0 1.3-2L14 9V3 M7 15h10',
  pharmacy: 'M8.5 3.5a5 5 0 0 1 7 7l-5 5a5 5 0 0 1-7-7z M6 11l7 7',
  elderly: 'M12 3a2 2 0 1 1 0 4 2 2 0 0 1 0-4z M10 21l1-7-2-3 2-3 3 3 2 1 M17 11v10',
  pregnant: 'M11 3a2 2 0 1 1 0 4 2 2 0 0 1 0-4z M10 21v-6l-1-4 2-3h2a4 4 0 0 1 2 7.5V21',
  disabled: 'M11 3a2 2 0 1 1 0 4 2 2 0 0 1 0-4z M11 8v6h6l2 5 M8 11a6 6 0 1 0 8 8',
  none: 'M12 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8z M4 21v-1a8 8 0 0 1 16 0v1',
  speaker: 'M4 9h4l5-4v14l-5-4H4z M17 9a4 4 0 0 1 0 6 M19.5 6.5a8 8 0 0 1 0 11',
  back: 'M15 18l-6-6 6-6',
  check: 'M5 12l5 5 9-11',
  close: 'M6 6l12 12 M18 6L6 18',
  printer: 'M6 9V3h12v6 M6 18H4v-7h16v7h-2 M6 14h12v7H6z',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4z M10 21h4',
  wifi: 'M2 9a15 15 0 0 1 20 0 M5 12.5a10 10 0 0 1 14 0 M8.5 16a5 5 0 0 1 7 0 M12 19.5h.01',
  pause: 'M8 5v14 M16 5v14',
  door: 'M5 21V4h10v17 M15 21h4 M12 12h.01',
};

@Component({
  selector: 'app-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<svg
    [attr.width]="size()"
    [attr.height]="size()"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    [attr.stroke-width]="stroke()"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path [attr.d]="d()" />
  </svg>`,
  styles: `:host { display: inline-flex; line-height: 0; }`,
})
export class Icon {
  readonly name = input.required<string>();
  readonly size = input<number | string>(24);
  readonly stroke = input(2);
  protected readonly d = computed(() => PATHS[this.name()] ?? PATHS['none']);
}
