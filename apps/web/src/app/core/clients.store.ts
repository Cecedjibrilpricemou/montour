import { computed, inject, Injectable, signal } from '@angular/core';
import { Api } from './api';
import type { Client } from './models';
import { SectorsStore } from './sectors.store';

/**
 * Clients de l'éditeur, partagés entre le menu (nombre de clients par secteur), le tableau de bord
 * et les pages Clients : une seule liste, rechargée après chaque création ou changement.
 */
@Injectable({ providedIn: 'root' })
export class ClientsStore {
  private readonly api = inject(Api);
  private readonly sectors = inject(SectorsStore);
  private pending: Promise<void> | null = null;

  readonly clients = signal<Client[]>([]);
  readonly loaded = signal(false);

  /** Nombre de clients : `all` en tout, puis un nombre par code de secteur. */
  readonly counts = computed(() => {
    const out: { all: number; [sector: string]: number } = { all: 0 };
    for (const s of this.sectors.sectors()) out[s.code] = 0;
    for (const c of this.clients()) {
      out.all++;
      out[c.sector] = (out[c.sector] ?? 0) + 1;
    }
    return out;
  });

  /** Pièces obligatoires du dossier d'un client encore à déposer (liste de son secteur). */
  missing(c: Client): number {
    const have = new Set(c.documents.map((d) => d.code));
    return this.sectors.documents(c.sector).filter((d) => d.required && !have.has(d.code)).length;
  }

  /** Chiffres du tableau de bord. */
  readonly totals = computed(() => {
    const list = this.clients();
    const agencies = list.flatMap((c) => c.agencies);
    return {
      agencies: agencies.length,
      counters: agencies.reduce((n, a) => n + a.counters, 0),
      admins: list.reduce((n, c) => n + c.admins, 0),
      complete: list.filter((c) => this.missing(c) === 0).length,
    };
  });

  /** Première lecture (le menu, au chargement) ; ne relit pas une liste déjà chargée. */
  load(): Promise<void> {
    return this.loaded() ? Promise.resolve() : this.refresh();
  }

  /** Relit la liste ; deux demandes simultanées n'en font qu'une. */
  refresh(): Promise<void> {
    this.pending ??= this.api
      .clients()
      .then((list) => {
        this.clients.set(list);
        this.loaded.set(true);
      })
      .finally(() => (this.pending = null));
    return this.pending;
  }

  /** Change un client de la liste (dossier mis à jour) sans tout relire. */
  patch(id: string, fn: (c: Client) => Client): Client | undefined {
    let changed: Client | undefined;
    this.clients.update((list) => list.map((c) => (c.id === id ? (changed = fn(c)) : c)));
    return changed;
  }
}
