import { computed, inject, Injectable, signal } from '@angular/core';
import { Api } from './api';
import type { Sector } from './models';

/**
 * Secteurs d'activité (banque, hôpital, école…), lus une fois puis partagés : menu, tableau de bord,
 * pages Clients et Paramètres. Rechargés après chaque changement dans Paramètres → Secteurs.
 */
@Injectable({ providedIn: 'root' })
export class SectorsStore {
  private readonly api = inject(Api);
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
    return this.get(code)?.label ?? code;
  }
  plural(code: string): string {
    return this.get(code)?.plural ?? code;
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
