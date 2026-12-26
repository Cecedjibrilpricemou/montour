import { computed, inject, Injectable, signal } from '@angular/core';
import { clientDocuments } from '@qms/shared';
import { Api } from './api';
import { SECTORS, type ClientSector } from './labels';
import type { Client } from './models';

/** Pièces obligatoires du dossier d'un client encore à déposer. */
export function missingCount(c: Client): number {
  const have = new Set(c.documents.map((d) => d.code));
  return clientDocuments(c.sector).filter((d) => d.required && !have.has(d.code)).length;
}

/**
 * Clients de l'éditeur, partagés entre le menu (nombre de clients par secteur), le tableau de bord
 * et les pages Clients : une seule liste, rechargée après chaque création ou changement.
 */
@Injectable({ providedIn: 'root' })
export class ClientsStore {
  private readonly api = inject(Api);
  private pending: Promise<void> | null = null;

  readonly clients = signal<Client[]>([]);
  readonly loaded = signal(false);

  /** Nombre de clients, en tout et par secteur. */
  readonly counts = computed(() => {
    const list = this.clients();
    const by = Object.fromEntries(SECTORS.map((s) => [s, list.filter((c) => c.sector === s).length])) as Record<ClientSector, number>;
    return { all: list.length, ...by };
  });

  /** Chiffres du tableau de bord. */
  readonly totals = computed(() => {
    const list = this.clients();
    const agencies = list.flatMap((c) => c.agencies);
    return {
      agencies: agencies.length,
      counters: agencies.reduce((n, a) => n + a.counters, 0),
      admins: list.reduce((n, c) => n + c.admins, 0),
      complete: list.filter((c) => missingCount(c) === 0).length,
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
