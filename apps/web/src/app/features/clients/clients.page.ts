import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { SECTOR_TEMPLATES } from '@qms/shared';
import { Api } from '../../core/api';
import { apiMessage, AuthStore } from '../../core/auth.store';
import { SECTOR_LABELS } from '../../core/labels';
import type { Agency, Client, SyncedAgency } from '../../core/models';

type Sector = Agency['sector'];

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Sans caractères faciles à confondre (0/O, 1/l/I) : le mot de passe se dicte ou se recopie. */
const PASSWORD_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789#%+=';

const counterCount = (v: string): number | null => {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 50 ? n : null;
};

interface Created {
  name: string;
  organizationId: string;
  agencyId: string;
  agencyName: string;
  email: string;
  password: string;
}

/**
 * Clients du super-administrateur (slide 2 : un nouveau client paramétré en moins d'un jour).
 * Sur le serveur d'une agence : créer un client complet, ajouter ses agences. Sur le serveur
 * central : les clients arrivent des agences ; on y relie une agence en lui délivrant son jeton.
 */
@Component({
  selector: 'app-clients',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, RouterLink],
  templateUrl: './clients.page.html',
  styleUrls: ['../admin/admin-section.scss', './clients.page.scss'],
})
export class ClientsPage implements OnInit {
  private readonly api = inject(Api);
  private readonly auth = inject(AuthStore);
  private readonly router = inject(Router);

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
  protected readonly code = signal('');
  protected readonly agencyName = signal('');
  protected readonly counters = signal('5');
  protected readonly adminName = signal('');
  protected readonly adminEmail = signal('');
  protected readonly adminPassword = signal('');
  protected readonly created = signal<Created | null>(null);
  protected readonly template = computed(() => {
    const s = this.sector();
    return s ? (SECTOR_TEMPLATES[s]?.services ?? []) : [];
  });
  protected readonly canCreate = computed(
    () =>
      this.orgName().trim().length >= 2 &&
      !!this.sector() &&
      this.code().trim().length >= 1 &&
      this.agencyName().trim().length >= 2 &&
      counterCount(this.counters()) !== null &&
      this.adminName().trim().length >= 2 &&
      EMAIL.test(this.adminEmail().trim()) &&
      this.adminPassword().length >= 8,
  );

  // Nouvelle agence d'un client existant
  protected readonly addingFor = signal<string | null>(null);
  protected readonly aCode = signal('');
  protected readonly aName = signal('');
  protected readonly aCounters = signal('5');
  protected readonly canAdd = computed(
    () => this.aCode().trim().length >= 1 && this.aName().trim().length >= 2 && counterCount(this.aCounters()) !== null,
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

  protected suggestPassword(): void {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    this.adminPassword.set([...bytes].map((b) => PASSWORD_CHARS[b % PASSWORD_CHARS.length]).join(''));
  }

  protected create(): Promise<void> {
    return this.run(async () => {
      const sector = this.sector();
      if (!this.canCreate() || !sector) return;
      const password = this.adminPassword();
      const r = await this.api.provisionClient({
        organizationName: this.orgName().trim(),
        sector,
        agencyCode: this.code().trim(),
        agencyName: this.agencyName().trim(),
        counterCount: counterCount(this.counters())!,
        admin: { email: this.adminEmail().trim(), fullName: this.adminName().trim(), password },
      });
      this.created.set({
        name: r.organization.name,
        organizationId: r.organization.id,
        agencyId: r.agency.id,
        agencyName: r.agency.name,
        email: r.admin?.email ?? this.adminEmail().trim(),
        password,
      });
      for (const s of [this.orgName, this.code, this.agencyName, this.adminName, this.adminEmail, this.adminPassword]) s.set('');
      this.sector.set('');
      this.counters.set('5');
      await this.reload();
    });
  }

  protected startAdd(c: Client): void {
    this.addingFor.set(c.id);
    this.aCode.set('');
    this.aName.set('');
    this.aCounters.set('5');
  }

  protected addAgency(c: Client): Promise<void> {
    return this.run(async () => {
      if (!this.canAdd()) return;
      const r = await this.api.addAgency(c.id, {
        agencyCode: this.aCode().trim(),
        agencyName: this.aName().trim(),
        counterCount: counterCount(this.aCounters())!,
      });
      this.addingFor.set(null);
      await this.reload();
      this.notice.set(`Agence « ${r.agency.name} » créée chez ${c.name}.`);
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

  protected async logout(): Promise<void> {
    await this.auth.logout();
    await this.router.navigateByUrl('/connexion');
  }
}
