import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/**
 * Pictogrammes et icônes embarqués (SVG au trait sur une grille de 24) : aucun téléchargement,
 * fonctionnent sans Internet. Les premiers correspondent au champ `icon` des services (borne) ;
 * les suivants servent aux postes de travail. Décoratifs par défaut (aria-hidden) ; donner `label`
 * quand l'icône porte seule le sens.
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
  logout: 'M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l-5-5 5-5M5 12h11',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 20.5c1.3-3.5 4.3-5.5 8-5.5s6.7 2 8 5.5',
  users: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2.5 20c1-3.2 3.5-5 6.5-5s5.5 1.8 6.5 5M16 4.4a3.5 3.5 0 0 1 0 6.2M18 15.2c1.7.7 2.9 2.4 3.5 4.8',
  x: 'M6 6l12 12M18 6L6 18',
  play: 'M8 5.5v13l10.5-6.5L8 5.5Z',
  volume: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4v-5ZM16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7.5V12l3 2',
  hourglass: 'M7 3h10M7 21h10M8 3c0 4.5 8 5 8 9s-8 4.5-8 9M16 3c0 4.5-8 5-8 9s8 4.5 8 9',
  transfer: 'M4 8h13M13.5 4.5 17 8l-3.5 3.5M20 16H7M10.5 12.5 7 16l3.5 3.5',
  refresh: 'M20 11a8 8 0 0 0-14.3-4.5L4 8.5M4 4v4.5h4.5M4 13a8 8 0 0 0 14.3 4.5l1.7-2M20 20v-4.5h-4.5',
  alert: 'M12 4 2.8 19.5h18.4L12 4ZM12 10v4.2M12 17.2v.1',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 11v5.5M12 7.8v.1',
  'wifi-off': 'M3 3l18 18M8.5 16a5 5 0 0 1 7 0M5.5 12.5a9.5 9.5 0 0 1 4-2.4M14.2 10.2a9.5 9.5 0 0 1 4.3 2.3M2.5 9A14 14 0 0 1 6.8 6.3M10.4 5.1A14 14 0 0 1 21.5 9M12 19.5v.1',
  monitor: 'M3.5 4.5h17v11h-17v-11ZM9 20h6M12 15.5V20',
  kiosk: 'M7 2.5h10v12H7v-12ZM9.5 18.5h5M12 14.5v6M8 21h8M9.5 6h5M9.5 9h3',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM19.4 13.5l1.6 1-2 3.4-1.8-.6a7.6 7.6 0 0 1-2.2 1.3L14.6 20.5h-4l-.4-1.9A7.6 7.6 0 0 1 8 17.3l-1.8.6-2-3.4 1.6-1a7.5 7.5 0 0 1 0-2.6l-1.6-1 2-3.4 1.8.6A7.6 7.6 0 0 1 10.2 5.8l.4-1.9h4l.4 1.9a7.6 7.6 0 0 1 2.2 1.3l1.8-.6 2 3.4-1.6 1a7.5 7.5 0 0 1 0 2.6Z',
  building: 'M4 21V5.5L12 3v18M12 8.5l8 2.5V21M2.5 21h19M7 8v.1M7 11.5v.1M7 15v.1M15.5 13.5v.1M15.5 17v.1',
  plus: 'M12 5v14M5 12h14',
  trash: 'M4.5 6.5h15M9.5 6.5V4h5v2.5M6.5 6.5l1 13.5h9l1-13.5M10 10.5v6M14 10.5v6',
  download: 'M12 4v11M7.5 10.5 12 15l4.5-4.5M4.5 19.5h15',
  upload: 'M12 15V4M7.5 8.5 12 4l4.5 4.5M4.5 19.5h15',
  file: 'M6.5 3h7.5l4 4v14H6.5V3ZM14 3v4h4M9 12.5h6M9 16h6',
  chart: 'M4 20V4M4 20h16M8 16v-4M12 16V8M16 16v-6.5',
  shield: 'M12 3 4.5 6v5.5c0 4.6 3.1 8.2 7.5 9.5 4.4-1.3 7.5-4.9 7.5-9.5V6L12 3ZM9 12l2.2 2.2L15.5 10',
  mail: 'M3.5 5.5h17v13h-17v-13ZM4 6.5l8 6.5 8-6.5',
  lock: 'M6 10.5h12v10H6v-10ZM8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3M12 14.5v2.5',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12ZM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  'eye-off': 'M3 3l18 18M10.6 5.6A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.6 3.4M6.6 6.6C4 8.3 2.5 12 2.5 12S6 18.5 12 18.5a9 9 0 0 0 4.4-1.1M9.9 9.9a3 3 0 0 0 4.2 4.2',
  'chevron-left': 'M14.5 5.5 8 12l6.5 6.5',
  'chevron-right': 'M9.5 5.5 16 12l-6.5 6.5',
  'chevron-down': 'M6 9.5l6 6 6-6',
  menu: 'M4 6.5h16M4 12h16M4 17.5h16',
  camera: 'M4 8h3l1.8-2.5h6.4L17 8h3v11H4V8ZM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z',
  smartphone: 'M7.5 3h9v18h-9V3ZM11 18h2',
  globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3Z',
  'id-card': 'M3 5.5h18v13H3v-13ZM9 12.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM5.5 16c.6-1.5 1.9-2.3 3.5-2.3s2.9.8 3.5 2.3M14.5 10h4M14.5 13.5h3',
  'arrow-left': 'M19 12H5M11 6l-6 6 6 6',
  'arrow-right': 'M5 12h14M13 6l6 6-6 6',
  ticket: 'M3.5 7.5A1.5 1.5 0 0 1 5 6h14a1.5 1.5 0 0 1 1.5 1.5V10a2 2 0 0 0 0 4v2.5A1.5 1.5 0 0 1 19 18H5a1.5 1.5 0 0 1-1.5-1.5V14a2 2 0 0 0 0-4V7.5ZM14 6v12',
  list: 'M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5v.1M4.5 12v.1M4.5 17.5v.1',
  search: 'M10.5 17.5a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM15.5 15.5 20.5 20.5',
  link: 'M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1',
  key: 'M8 15.5a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM11.5 11.5H21M17.5 11.5V15M20.5 11.5v2.5',
  cloud: 'M7 18.5a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 11.5 1.5 3.8 3.8 0 0 1-.4 7.5H7Z',
  'user-x': 'M10 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM2.5 20.5c1.2-3.4 4-5.5 7.5-5.5 1.4 0 2.7.3 3.8.9M16 15l5 5M21 15l-5 5',
  stethoscope: 'M6 3.5v5a4 4 0 0 0 8 0v-5M10 12.5v2a5 5 0 0 0 10 0v-1.5M20 13a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6Z',
  bank: 'M3 9.5 12 4l9 5.5H3ZM5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20.5h18',
  hospital: 'M4.5 20.5V8.5L12 4l7.5 4.5v12M2.5 20.5h19M12 8.5v5M9.5 11h5M10 20.5v-3.5h4v3.5',
  dashboard: 'M4 4h7v9H4V4ZM13 4h7v5h-7V4ZM13 11h7v9h-7v-9ZM4 15h7v5H4v-5Z',
  'panel-left': 'M4 4.5h16v15H4v-15ZM9.5 4.5v15M15.5 10l-2 2 2 2',
  'panel-right': 'M4 4.5h16v15H4v-15ZM9.5 4.5v15M13.5 10l2 2-2 2',
  copy: 'M9 9h11v11H9V9ZM15 9V4H4v11h5',
  school: 'M2 9l10-5 10 5-10 5z M6 11v5c0 1.5 2.7 3 6 3s6-1.5 6-3v-5 M22 9v6',
  landmark: 'M3 21h18 M4 10h16 M12 3l8 5H4z M6 10v8 M10 10v8 M14 10v8 M18 10v8',
  store: 'M3 9l1.5-5h15L21 9 M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0 M5 12v9h14v-9 M10 21v-5h4v5',
  briefcase: 'M3 7h18v13H3z M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2 M3 13h18',
  palette: 'M12 3a9 9 0 1 0 0 18c1.1 0 1.6-.9 1.2-1.8-.5-1-.1-2.2 1.1-2.2H17a4 4 0 0 0 4-4c0-5.5-4-10-9-10z M7.5 11h.01 M10 7h.01 M15 7h.01 M17.5 11h.01',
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
    [attr.aria-hidden]="label() ? null : 'true'"
    [attr.role]="label() ? 'img' : null"
    [attr.aria-label]="label()"
    focusable="false"
  >
    <path [attr.d]="d()" />
  </svg>`,
  styles: `:host { display: inline-flex; line-height: 0; }`,
})
export class Icon {
  readonly name = input.required<string>();
  readonly size = input<number | string>(24);
  readonly stroke = input(2);
  readonly label = input<string | null>(null);
  protected readonly d = computed(() => PATHS[this.name()] ?? PATHS['none']);
}
