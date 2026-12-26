import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import {
  clientDocuments,
  DOCUMENT_ACCEPT,
  formatSize,
  MAX_DOCUMENT_BYTES,
  missingDocuments,
  SECTOR_TEMPLATES,
  type ClientDocument,
} from '@qms/shared';
import { documentFileProblem } from '../../core/document-file';
import { Api } from '../../core/api';
import { Toaster } from '../../core/toast';
import { apiMessage, AuthStore } from '../../core/auth.store';
import { SECTOR_LABELS } from '../../core/labels';
import type { Agency, Client, ClientDocumentFile, SyncedAgency } from '../../core/models';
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
  /** Fichier choisi pour chaque pièce du dossier, par code. */
  protected readonly picked = signal<Record<string, File>>({});
  /** Fichier refusé sur place, par code : la raison, affichée sous la pièce. */
  protected readonly refused = signal<Record<string, string>>({});
  protected readonly documents = computed(() => clientDocuments(this.sector()));
  /** Pièces jointes qui comptent pour le secteur choisi. */
  protected readonly attached = computed(() => this.documents().map((d) => d.code).filter((c) => !!this.picked()[c]));
  /** Pièces obligatoires encore à joindre : la création reste bloquée tant qu'il en manque. */
  protected readonly missing = computed(() => (this.sector() ? missingDocuments(this.sector(), this.attached()) : []));
  protected readonly accept = DOCUMENT_ACCEPT;
  protected readonly maxSize = formatSize(MAX_DOCUMENT_BYTES);
  protected readonly template = computed(() => {
    const s = this.sector();
    return s ? (SECTOR_TEMPLATES[s]?.services ?? []) : [];
  });
  protected readonly canCreate = computed(
    () =>
      this.orgName().trim().length >= 2 &&
      !!this.sector() &&
      this.adminName().trim().length >= 2 &&
      EMAIL.test(this.adminEmail().trim()) &&
      this.missing().length === 0,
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
      const files = Object.fromEntries(this.attached().map((c) => [c, this.picked()[c]!]));
      const r = await this.api.provisionClient({
        organizationName: this.orgName().trim(),
        sector,
        admin: { email: this.adminEmail().trim(), fullName: this.adminName().trim() },
        files,
      });
      this.toast.success(
        `Client « ${r.organization.name} » créé`,
        `Le lien de connexion et le mot de passe de son administrateur ont été envoyés à ${r.accessSentTo}. ` +
          'Il créera ensuite ses agences, son personnel et ses équipements.',
      );
      for (const s of [this.orgName, this.adminName, this.adminEmail]) s.set('');
      this.sector.set('');
      this.picked.set({});
      this.refused.set({});
      await this.refreshList();
    });
  }

  /** Fichier choisi dans un champ : vérifié sur place, rendu au champ vide pour pouvoir le rechoisir. */
  private async chosen(e: Event): Promise<{ file: File; problem: string | null } | null> {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return null;
    return { file, problem: await documentFileProblem(file) };
  }

  protected async pick(code: string, e: Event): Promise<void> {
    const r = await this.chosen(e);
    if (!r) return;
    const { [code]: _, ...others } = this.refused();
    if (r.problem) {
      this.refused.set({ ...others, [code]: r.problem });
      this.unpick(code);
    } else {
      this.refused.set(others);
      this.picked.update((p) => ({ ...p, [code]: r.file }));
    }
  }

  protected unpick(code: string): void {
    const { [code]: _, ...others } = this.picked();
    this.picked.set(others);
  }

  protected size(bytes: number): string {
    return formatSize(bytes);
  }

  /** « Joignez encore 2 pièces obligatoires pour créer le client : A, B. » */
  protected missingText(missing: readonly ClientDocument[]): string {
    const n = missing.length;
    return `Joignez encore ${n} ${n > 1 ? 'pièces obligatoires' : 'pièce obligatoire'} pour créer le client : ${missing.map((d) => d.label).join(', ')}.`;
  }

  // Dossier d'un client existant
  protected readonly editing = signal<string | null>(null);
  /** Pièce en cours d'envoi (« clientId/code »). */
  protected readonly sending = signal<string | null>(null);

  protected docsOf(sector: string): readonly ClientDocument[] {
    return clientDocuments(sector);
  }

  /** « 2 sur 7 pièces obligatoires », ou complet. */
  protected progress(sector: string, received: readonly string[]): { done: number; total: number; complete: boolean } {
    const required = clientDocuments(sector).filter((d) => d.required);
    const done = required.filter((d) => received.includes(d.code)).length;
    return { done, total: required.length, complete: done === required.length };
  }

  protected codes(c: Client): string[] {
    return c.documents.map((d) => d.code);
  }

  protected fileOf(c: Client, code: string): ClientDocumentFile | null {
    return c.documents.find((d) => d.code === code) ?? null;
  }

  protected fileUrl(c: Client, code: string): string {
    return this.api.clientDocumentUrl(c.id, code);
  }

  protected openDossier(c: Client): void {
    this.editing.set(this.editing() === c.id ? null : c.id);
  }

  private dossierState(c: Client): string {
    const p = this.progress(c.sector, this.codes(c));
    return p.complete ? 'Dossier complet.' : `Dossier : ${p.done} sur ${p.total} pièces obligatoires.`;
  }

  private setDocuments(id: string, documents: (c: Client) => ClientDocumentFile[]): Client {
    let updated!: Client;
    this.clients.update((list) =>
      list.map((x) => {
        if (x.id !== id) return x;
        const order = this.docsOf(x.sector).map((d) => d.code);
        updated = { ...x, documents: documents(x).sort((a, b) => order.indexOf(a.code) - order.indexOf(b.code)) };
        return updated;
      }),
    );
    return updated;
  }

  /** Dépose ou remplace le fichier d'une pièce, aussitôt choisi. */
  protected async upload(c: Client, d: ClientDocument, e: Event): Promise<void> {
    const r = await this.chosen(e);
    if (!r) return;
    if (r.problem) {
      this.toast.warning('Fichier refusé', `« ${d.label} » : ${r.problem.charAt(0).toLowerCase()}${r.problem.slice(1)}`);
      return;
    }
    const replaced = !!this.fileOf(c, d.code);
    this.sending.set(`${c.id}/${d.code}`);
    try {
      const doc = await this.api.uploadClientDocument(c.id, d.code, r.file);
      const updated = this.setDocuments(c.id, (x) => [...x.documents.filter((y) => y.code !== d.code), doc]);
      this.toast.success(`« ${d.label} » ${replaced ? 'remplacée' : 'déposée'}`, this.dossierState(updated));
    } catch (err) {
      this.toast.failure(`« ${d.label} » non déposée`, err);
    } finally {
      this.sending.set(null);
    }
  }

  protected remove(c: Client, d: ClientDocument): Promise<void> {
    return this.run(`« ${d.label} » non retirée`, async () => {
      await this.api.removeClientDocument(c.id, d.code);
      const updated = this.setDocuments(c.id, (x) => x.documents.filter((y) => y.code !== d.code));
      this.toast.success(`« ${d.label} » retirée`, this.dossierState(updated));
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
      this.toast.info('Réglages copiés', 'Transmettez-les au technicien chargé du serveur de l’agence : il les enregistre puis relance le serveur.');
    } catch {
      this.toast.warning('Copie impossible', 'Le navigateur refuse l’accès au presse-papiers : sélectionnez les deux lignes et copiez-les à la main.');
    }
  }
}
