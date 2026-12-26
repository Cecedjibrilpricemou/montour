import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Api } from '../../core/api';
import { apiMessage } from '../../core/auth.store';
import { ClientsStore, missingCount } from '../../core/clients.store';
import { SECTOR_ICONS, SECTOR_LABELS, SECTOR_PLURAL, SECTORS, type ClientSector } from '../../core/labels';
import { ClientMark } from '../../ui/client-mark';
import { Icon } from '../../ui/icon';

/**
 * Tableau de bord de l'éditeur : ses clients par secteur, l'équipement déployé (agences,
 * guichets), les dossiers à compléter et les derniers clients créés.
 */
@Component({
  selector: 'app-editor-dashboard',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, RouterLink, Icon, ClientMark],
  templateUrl: './dashboard.page.html',
  styleUrl: './dashboard.page.scss',
})
export class DashboardPage implements OnInit {
  private readonly api = inject(Api);
  private readonly store = inject(ClientsStore);

  protected readonly sectors = SECTORS;
  protected readonly plural = SECTOR_PLURAL;
  protected readonly icons = SECTOR_ICONS;
  protected readonly labels = SECTOR_LABELS;

  protected readonly mode = signal<'agency' | 'cloud' | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly loaded = this.store.loaded;
  protected readonly clients = this.store.clients;
  protected readonly counts = this.store.counts;
  protected readonly totals = this.store.totals;

  /** Agences et guichets de chaque secteur. */
  protected readonly bySector = computed(() => {
    const out = {} as Record<ClientSector, { agencies: number; counters: number }>;
    for (const s of SECTORS) {
      const agencies = this.clients().filter((c) => c.sector === s).flatMap((c) => c.agencies);
      out[s] = { agencies: agencies.length, counters: agencies.reduce((n, a) => n + a.counters, 0) };
    }
    return out;
  });

  private readonly newestFirst = computed(() =>
    [...this.clients()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  );
  protected readonly recent = computed(() => this.newestFirst().slice(0, 5));
  protected readonly todo = computed(() =>
    this.newestFirst()
      .map((c) => ({ client: c, missing: missingCount(c) }))
      .filter((t) => t.missing > 0),
  );

  async ngOnInit(): Promise<void> {
    try {
      this.mode.set((await this.api.health()).mode);
      await this.store.refresh();
    } catch (e) {
      this.error.set(apiMessage(e));
    }
  }

  protected plural_(n: number, one: string, many: string): string {
    return `${n} ${n > 1 ? many : one}`;
  }
}
