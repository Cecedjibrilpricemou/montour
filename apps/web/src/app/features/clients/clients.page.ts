import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal, type WritableSignal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { clientDocuments, missingDocuments, SECTOR_TEMPLATES, type ClientDocument } from '@qms/shared';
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
  /** Pièces du dossier déjà reçues, cochées dans le formulaire. */
  protected readonly received = signal<string[]>([]);
  protected readonly documents = computed(() => clientDocuments(this.sector()));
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
      const received = this.documents()
        .map((d) => d.code)
        .filter((c) => this.received().includes(c));
      const r = await this.api.provisionClient({
        organizationName: this.orgName().trim(),
        sector,
        admin: { email: this.adminEmail().trim(), fullName: this.adminName().trim() },
        documents: received,
      });
      this.toast.success(
        `Client « ${r.organization.name} » créé`,
        `Le lien de connexion et le mot de passe de son administrateur ont été envoyés à ${r.accessSentTo}. ` +
          'Il créera ensuite ses agences, son personnel et ses équipements.',
      );
      const missing = missingDocuments(sector, received).length;
      if (missing)
        this.toast.warning(
          `Dossier de « ${r.organization.name} » incomplet`,
          `${missing} ${missing > 1 ? 'pièces obligatoires' : 'pièce obligatoire'} à recevoir. Cochez-les sur sa fiche à leur arrivée.`,
        );
      for (const s of [this.orgName, this.adminName, this.adminEmail]) s.set('');
      this.sector.set('');
      this.received.set([]);
      await this.refreshList();
    });
  }

  // Dossier du client
  protected readonly editing = signal<string | null>(null);
  protected readonly draft = signal<string[]>([]);

  protected docsOf(sector: string): readonly ClientDocument[] {
    return clientDocuments(sector);
  }

  protected toggle(list: WritableSignal<string[]>, code: string): void {
    const cur = list();
    list.set(cur.includes(code) ? cur.filter((c) => c !== code) : [...cur, code]);
  }

  /** « 2 sur 7 pièces obligatoires reçues », ou « Dossier complet ». */
  protected progress(sector: string, received: readonly string[]): { done: number; total: number; complete: boolean } {
    const required = clientDocuments(sector).filter((d) => d.required);
    const done = required.filter((d) => received.includes(d.code)).length;
    return { done, total: required.length, complete: done === required.length };
  }

  protected codes(c: Client): string[] {
    return c.documents.map((d) => d.code);
  }

  protected receivedAt(c: Client, code: string): string | null {
    return c.documents.find((d) => d.code === code)?.receivedAt ?? null;
  }

  protected openDossier(c: Client): void {
    if (this.editing() === c.id) return this.editing.set(null);
    this.draft.set(this.codes(c));
    this.editing.set(c.id);
  }

  protected saveDossier(c: Client): Promise<void> {
    return this.run(`Dossier de « ${c.name} » non enregistré`, async () => {
      const order = this.docsOf(c.sector).map((d) => d.code);
      const received = order.filter((code) => this.draft().includes(code));
      const { documents } = await this.api.updateClientDocuments(c.id, received);
      this.clients.update((list) => list.map((x) => (x.id === c.id ? { ...x, documents } : x)));
      this.editing.set(null);
      const p = this.progress(c.sector, documents.map((d) => d.code));
      this.toast.success(
        `Dossier de « ${c.name} » enregistré`,
        p.complete ? 'Dossier complet : toutes les pièces obligatoires sont reçues.' : `${p.done} sur ${p.total} pièces obligatoires reçues.`,
      );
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
