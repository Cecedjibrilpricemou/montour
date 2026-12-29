import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Api } from '../../core/api';
import { apiMessage } from '../../core/auth.store';
import { ClientsStore } from '../../core/clients.store';
import { SectorsStore } from '../../core/sectors.store';
import { ClientMark } from '../../ui/client-mark';
import { Icon } from '../../ui/icon';
import { I18n } from '../../core/i18n';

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
  private readonly i18n = inject(I18n);
  protected readonly t = this.i18n.t;
  protected readonly tn = this.i18n.tn;
  private readonly store = inject(ClientsStore);
  protected readonly sectorStore = inject(SectorsStore);
  protected readonly sectors = this.sectorStore.shown;

  protected readonly mode = signal<'agency' | 'cloud' | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly loaded = this.store.loaded;
  protected readonly clients = this.store.clients;
  protected readonly counts = this.store.counts;
  protected readonly totals = this.store.totals;

  /** Agences et guichets de chaque secteur. */
  protected readonly bySector = computed(() => {
    const out: Record<string, { agencies: number; counters: number }> = {};
    for (const s of this.sectors()) {
      const agencies = this.clients().filter((c) => c.sector === s.code).flatMap((c) => c.agencies);
      out[s.code] = { agencies: agencies.length, counters: agencies.reduce((n, a) => n + a.counters, 0) };
    }
    return out;
  });

  private readonly newestFirst = computed(() =>
    [...this.clients()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  );
  protected readonly recent = computed(() => this.newestFirst().slice(0, 5));
  protected readonly todo = computed(() =>
    this.newestFirst()
      .map((c) => ({ client: c, missing: this.store.missing(c) }))
      .filter((t) => t.missing > 0),
  );

  async ngOnInit(): Promise<void> {
    try {
      this.mode.set((await this.api.health()).mode);
      await Promise.all([this.sectorStore.refresh(), this.store.refresh()]);
    } catch (e) {
      this.error.set(apiMessage(e));
    }
  }

}
