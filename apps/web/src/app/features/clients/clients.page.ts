import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { SECTOR_TEMPLATES } from '@qms/shared';
import { Api } from '../../core/api';
import { apiMessage, AuthStore } from '../../core/auth.store';
import { SECTOR_LABELS } from '../../core/labels';
import type { Agency, Client, SyncedAgency } from '../../core/models';
import { Icon } from '../../ui/icon';

type Sector = Agency['sector'];

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
interface Created {
  name: string;
  email: string;
}

/**
 * Clients de l'éditeur (super-administrateur). On crée le compte du client (banque, clinique…) et
 * son administrateur, qui reçoit par e-mail son lien de connexion et son mot de passe ; c'est lui
 * qui crée ensuite ses agences et son personnel. Sur le serveur central : on y relie une agence
 * en lui délivrant son jeton.
 */
@Component({
  selector: 'app-clients',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, Icon],
  templateUrl: './clients.page.html',
  styleUrls: ['../admin/admin-section.scss', './clients.page.scss'],
})
export class ClientsPage implements OnInit {
  private readonly api = inject(Api);
  private readonly auth = inject(AuthStore);

  protected readonly user = this.auth.user;
  protected readonly sectorLabels = SECTOR_LABELS;
  protected readonly sectors: Sector[] = ['BANK', 'HOSPITAL', 'CLINIC'];
  protected readonly origin = location.origin;

  protected readonly mode = signal<'agency' | 'cloud' | null>(null);
  protected readonly clients = signal<Client[]>([]);
  protected readonly linked = signal<SyncedAgency[]>([]);
  protected readonly error = signal<string | null>(null);
  protected readonly notice = signal<string | null>(null);
  protected readonly busy = signal(false);

  // Nouveau client
  protected readonly orgName = signal('');
  protected readonly sector = signal<Sector | ''>('');
  protected readonly adminName = signal('');
  protected readonly adminEmail = signal('');
  protected readonly created = signal<Created | null>(null);
  protected readonly template = computed(() => {
    const s = this.sector();
    return s ? (SECTOR_TEMPLATES[s]?.services ?? []) : [];
  });
  protected readonly canCreate = computed(
    () =>
      this.orgName().trim().length >= 2 &&
      !!this.sector() &&
      this.adminName().trim().length >= 2 &&
      EMAIL.test(this.adminEmail().trim()),
  );

  // Serveur central : relier une agence
  protected readonly lOrg = signal('');
  protected readonly lAgency = signal('');
  protected readonly token = signal<string | null>(null);
  protected readonly canLink = computed(() => UUID.test(this.lOrg().trim()) && UUID.test(this.lAgency().trim()));

  async ngOnInit(): Promise<void> {
    try {
      this.mode.set((await this.api.health()).mode);
      await this.reload();
    } catch (e) {
      this.error.set(apiMessage(e));
    }
  }

  private async reload(): Promise<void> {
    const [clients, linked] = await Promise.all([
      this.api.clients(),
      this.mode() === 'cloud' ? this.api.syncAgencies() : Promise.resolve(null),
    ]);
    this.clients.set(clients);
    if (linked) this.linked.set(linked);
  }

  private async run(fn: () => Promise<void>): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    this.notice.set(null);
    try {
      await fn();
    } catch (e) {
      this.error.set(apiMessage(e));
    } finally {
      this.busy.set(false);
    }
  }

  protected val(e: Event): string {
    return (e.target as HTMLInputElement).value;
  }

  protected create(): Promise<void> {
    return this.run(async () => {
      const sector = this.sector();
      if (!this.canCreate() || !sector) return;
      const r = await this.api.provisionClient({
        organizationName: this.orgName().trim(),
        sector,
        admin: { email: this.adminEmail().trim(), fullName: this.adminName().trim() },
      });
      this.created.set({ name: r.organization.name, email: r.accessSentTo });
      for (const s of [this.orgName, this.adminName, this.adminEmail]) s.set('');
      this.sector.set('');
      await this.reload();
    });
  }

  protected link(): Promise<void> {
    return this.run(async () => {
      if (!this.canLink()) return;
      const r = await this.api.issueSyncToken(this.lOrg().trim(), this.lAgency().trim());
      this.token.set(r.token);
      this.lOrg.set('');
      this.lAgency.set('');
      await this.reload();
    });
  }

  protected copy(text: string): void {
    void navigator.clipboard?.writeText(text).catch(() => undefined);
  }
}
