import { computed, inject, Injectable, signal } from '@angular/core';
import { DEFAULT_SECTORS } from '@qms/shared';
import { Api } from './api';
import { I18n, type I18nKey } from './i18n';
import type { Sector } from './models';

/**
 * Secteurs d'activité (banque, hôpital, école…), lus une fois puis partagés : menu, tableau de bord,
 * pages Clients et Paramètres. Rechargés après chaque changement dans Paramètres → Secteurs.
 */
@Injectable({ providedIn: 'root' })
export class SectorsStore {
  private readonly api = inject(Api);
  private readonly i18n = inject(I18n);
  private pending: Promise<void> | null = null;

  readonly sectors = signal<Sector[]>([]);
  readonly loaded = signal(false);

  private readonly byCode = computed(() => new Map(this.sectors().map((s) => [s.code, s])));
  /** Proposés à la création d'un client. */
  readonly active = computed(() => this.sectors().filter((s) => s.active));
  /** Montrés dans le menu et le tableau de bord : actifs, ou désactivés mais ayant encore des clients. */
  readonly shown = computed(() => this.sectors().filter((s) => s.active || s.clients > 0));

  get(code: string): Sector | undefined {
    return this.byCode().get(code);
  }
  label(code: string): string {
    const s = this.get(code);
    return s ? this.labelOf(s) : code;
  }
  plural(code: string): string {
    const s = this.get(code);
    return s ? this.pluralOf(s) : code;
  }
  /** Nom d'un secteur fourni avec la plateforme, traduit tant que l'éditeur ne l'a pas renommé. */
  labelOf(s: Pick<Sector, 'code' | 'label'>): string {
    return this.builtIn(s.code, 'label', s.label);
  }
  pluralOf(s: Pick<Sector, 'code' | 'plural'>): string {
    return this.builtIn(s.code, 'plural', s.plural);
  }
  private builtIn(code: string, field: 'label' | 'plural', value: string): string {
    if (this.i18n.lang() === 'fr') return value;
    const d = DEFAULT_SECTORS.find((x) => x.code === code);
    return d && d[field] === value ? this.i18n.t(`sector.${code}.${field}` as I18nKey) : value;
  }
  icon(code: string): string {
    return this.get(code)?.icon ?? 'building';
  }
  color(code: string): string {
    return this.get(code)?.color ?? '#45536d';
  }
  documents(code: string): Sector['documents'] {
    return this.get(code)?.documents ?? [];
  }

  load(): Promise<void> {
    return this.loaded() ? Promise.resolve() : this.refresh();
  }

  refresh(): Promise<void> {
    this.pending ??= this.api
      .sectors()
      .then((list) => {
        this.sectors.set(list);
        this.loaded.set(true);
      })
      .finally(() => (this.pending = null));
    return this.pending;
  }

  /** Remplace ou ajoute un secteur renvoyé par le serveur. */
  put(sector: Sector): void {
    this.sectors.update((list) =>
      list.some((s) => s.code === sector.code) ? list.map((s) => (s.code === sector.code ? sector : s)) : [...list, sector],
    );
  }

  drop(code: string): void {
    this.sectors.update((list) => list.filter((s) => s.code !== code));
  }
}
