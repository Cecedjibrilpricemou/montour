import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { SECTOR_TEMPLATES } from '@qms/shared';
import { Api } from '../../core/api';
import { Toaster } from '../../core/toast';
import { apiMessage, AuthStore } from '../../core/auth.store';
import { SECTOR_LABELS } from '../../core/labels';
import type { Agency, Client, SyncedAgency } from '../../core/models';
import { Icon } from '../../ui/icon';

type Sector = Agency['sector'];

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  private readonly toast = inject(Toaster);
  private readonly auth = inject(AuthStore);

  protected readonly user = this.auth.user;
  protected readonly sectorLabels = SECTOR_LABELS;
  protected readonly sectors: Sector[] = ['BANK', 'HOSPITAL', 'CLINIC'];
  protected readonly origin = location.origin;

  protected readonly mode = signal<'agency' | 'cloud' | null>(null);
  protected readonly clients = signal<Client[]>([]);
  protected readonly linked = signal<SyncedAgency[]>([]);
  /** Page impossible à charger : reste affiché dans la page. */
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

  // Nouveau client
  protected readonly orgName = signal('');
  protected readonly sector = signal<Sector | ''>('');
  protected readonly adminName = signal('');
  protected readonly adminEmail = signal('');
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

  /** Liste relue après une création ; un échec ici n'annule pas ce qui vient d'être fait. */
  private async refreshList(): Promise<void> {
    try {
      await this.reload();
    } catch (e) {
      this.toast.failure('Liste des clients non rechargée', e, 'Rechargez la page pour la voir à jour.');
    }
  }

  /** Une action : en cas d'échec, une notification dit ce qui n'a pas été fait et pourquoi. */
  private async run(failure: string, fn: () => Promise<void>): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      await fn();
    } catch (e) {
      this.toast.failure(failure, e);
    } finally {
      this.busy.set(false);
    }
  }

  protected val(e: Event): string {
    return (e.target as HTMLInputElement).value;
  }

  protected create(): Promise<void> {
    return this.run('Client non créé', async () => {
      const sector = this.sector();
      if (!this.canCreate() || !sector) return;
      const r = await this.api.provisionClient({
        organizationName: this.orgName().trim(),
        sector,
        admin: { email: this.adminEmail().trim(), fullName: this.adminName().trim() },
      });
      this.toast.success(
        `Client « ${r.organization.name} » créé`,
        `Le lien de connexion et le mot de passe de son administrateur ont été envoyés à ${r.accessSentTo}. ` +
          'Il créera ensuite ses agences, son personnel et ses équipements.',
      );
      for (const s of [this.orgName, this.adminName, this.adminEmail]) s.set('');
      this.sector.set('');
      await this.refreshList();
    });
  }

  protected link(): Promise<void> {
    return this.run('Jeton non délivré', async () => {
      if (!this.canLink()) return;
      const r = await this.api.issueSyncToken(this.lOrg().trim(), this.lAgency().trim());
      this.token.set(r.token);
      this.lOrg.set('');
      this.lAgency.set('');
      this.toast.success('Jeton de l’agence délivré', 'Notez-le maintenant : il ne sera plus affiché.');
      await this.refreshList();
    });
  }

  protected async copy(text: string): Promise<void> {
    try {
      if (!navigator.clipboard) throw new Error('presse-papiers indisponible');
      await navigator.clipboard.writeText(text);
      this.toast.info('Réglages copiés', 'Collez-les dans apps/api/.env sur le serveur de l’agence, puis redémarrez l’API.');
    } catch {
      this.toast.warning('Copie impossible', 'Le navigateur refuse l’accès au presse-papiers : sélectionnez les deux lignes et copiez-les à la main.');
    }
  }
}
