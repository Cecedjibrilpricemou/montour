import { ChangeDetectionStrategy, Component, computed, effect, inject, OnInit, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { DOCUMENT_ACCEPT, isHexColor, MAX_DOCUMENT_BYTES, type ClientDocument } from '@qms/shared';
import { fileSize } from '../../core/file-size';
import { documentFileProblem } from '../../core/document-file';
import { Api } from '../../core/api';
import { Toaster } from '../../core/toast';
import { apiMessage } from '../../core/auth.store';
import { ClientsStore } from '../../core/clients.store';
import { SectorsStore } from '../../core/sectors.store';
import type { Client, ClientDocumentFile, SyncedAgency } from '../../core/models';
import { ClientMark } from '../../ui/client-mark';
import { Icon } from '../../ui/icon';
import { BrandPicker } from '../../ui/brand-picker';
import { I18n } from '../../core/i18n';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Comparaison sans accents ni majuscules, pour la recherche. */
const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/**
 * Clients de l'éditeur (super-administrateur) : liste filtrée par secteur (adresse `?secteur=`),
 * recherche, et pour chacun ses agences et son dossier (pièces déposées, à déposer). `?client=`
 * ouvre le dossier d'un client. La création a sa page (/clients/nouveau). Sur le serveur central :
 * on y relie une agence en lui délivrant son jeton.
 */
@Component({
  selector: 'app-clients',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, Icon, RouterLink, ClientMark, BrandPicker],
  templateUrl: './clients.page.html',
  styleUrls: ['../admin/admin-section.scss', './clients.page.scss'],
})
export class ClientsPage implements OnInit {
  private readonly api = inject(Api);
  private readonly i18n = inject(I18n);
  protected readonly t = this.i18n.t;
  protected readonly tn = this.i18n.tn;
  private readonly toast = inject(Toaster);
  private readonly store = inject(ClientsStore);
  private readonly route = inject(ActivatedRoute);

  protected readonly sectorStore = inject(SectorsStore);
  protected readonly sectors = this.sectorStore.shown;
  protected readonly origin = location.origin;
  protected readonly accept = DOCUMENT_ACCEPT;
  protected readonly maxSize = computed(() => fileSize(this.i18n.lang(), MAX_DOCUMENT_BYTES));

  protected readonly mode = signal<'agency' | 'cloud' | null>(null);
  protected readonly clients = this.store.clients;
  protected readonly counts = this.store.counts;
  protected readonly linked = signal<SyncedAgency[]>([]);
  /** Page impossible à charger : reste affiché dans la page. */
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

  private readonly params = toSignal(this.route.queryParamMap.pipe(map((q) => ({ sector: q.get('secteur'), client: q.get('client') }))), {
    initialValue: { sector: null, client: null },
  });
  /** Secteur filtré (adresse `?secteur=`), ou tous. */
  protected readonly filter = computed<string | null>(() => {
    const s = this.params().sector;
    return s && this.sectorStore.get(s) ? s : null;
  });
  protected readonly query = signal('');
  protected readonly shown = computed(() => {
    const f = this.filter();
    const q = fold(this.query());
    return this.clients().filter((c) => (!f || c.sector === f) && (!q || fold(c.name).includes(q)));
  });

  // Serveur central : relier une agence
  protected readonly lOrg = signal('');
  protected readonly lAgency = signal('');
  protected readonly token = signal<string | null>(null);
  protected readonly canLink = computed(() => UUID.test(this.lOrg().trim()) && UUID.test(this.lAgency().trim()));

  constructor() {
    // Lien du tableau de bord ou d'une création : le dossier de ce client s'ouvre.
    effect(() => {
      const id = this.params().client;
      if (id && this.clients().some((c) => c.id === id)) {
        this.editing.set(id);
        queueMicrotask(() => document.querySelector(`[data-client="${id}"]`)?.scrollIntoView?.({ block: 'start' }));
      }
    });
  }

  async ngOnInit(): Promise<void> {
    try {
      this.mode.set((await this.api.health()).mode);
      await this.reload();
    } catch (e) {
      this.error.set(apiMessage(e));
    }
  }

  private async reload(): Promise<void> {
    const [, , linked] = await Promise.all([
      this.sectorStore.refresh(),
      this.store.refresh(),
      this.mode() === 'cloud' ? this.api.syncAgencies() : Promise.resolve(null),
    ]);
    if (linked) this.linked.set(linked);
  }

  /** Liste relue après une création ; un échec ici n'annule pas ce qui vient d'être fait. */
  private async refreshList(): Promise<void> {
    try {
      await this.reload();
    } catch (e) {
      this.toast.failure(this.t('clients.toast.listFailed'), e, this.t('clients.toast.listFailedHelp'));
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

  /** Fichier choisi dans un champ : vérifié sur place, rendu au champ vide pour pouvoir le rechoisir. */
  private async chosen(e: Event): Promise<{ file: File; problem: string | null } | null> {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return null;
    return { file, problem: await documentFileProblem(file, this.t, this.i18n.lang()) };
  }

  protected size(bytes: number): string {
    return fileSize(this.i18n.lang(), bytes);
  }

  // Couleurs d'un client existant
  /** Client dont on modifie les couleurs, et la saisie en cours. */
  protected readonly coloring = signal<string | null>(null);
  protected readonly cBrand = signal('');
  protected readonly cAccent = signal('');
  protected readonly colorsOk = computed(
    () => (!this.cBrand() || isHexColor(this.cBrand())) && (!this.cBrand() || !this.cAccent() || isHexColor(this.cAccent())),
  );

  protected openColors(c: Client): void {
    if (this.coloring() === c.id) return this.coloring.set(null);
    this.cBrand.set(c.brandColor ?? '');
    this.cAccent.set(c.accentColor ?? '');
    this.coloring.set(c.id);
  }

  protected async saveColors(c: Client): Promise<void> {
    if (!this.colorsOk()) return;
    const brandColor = this.cBrand() || null;
    const accentColor = brandColor && this.cAccent() ? this.cAccent() : null;
    await this.run(this.t('clients.toast.colorsFailed', { name: c.name }), async () => {
      const saved = await this.api.updateClientBrand(c.id, { brandColor, accentColor });
      this.store.patch(c.id, (x) => ({ ...x, ...saved }));
      this.coloring.set(null);
      this.toast.success(
        saved.brandColor ? this.t('clients.toast.colorsSaved', { name: c.name }) : this.t('clients.toast.colorsReset', { name: c.name }),
        this.t('clients.toast.colorsText'),
      );
    });
  }

  // Dossier d'un client existant
  protected readonly editing = signal<string | null>(null);
  /** Pièce en cours d'envoi (« clientId/code »). */
  protected readonly sending = signal<string | null>(null);

  protected docsOf(sector: string): readonly ClientDocument[] {
    return this.sectorStore.documents(sector);
  }

  /** « 2 sur 7 pièces obligatoires », ou complet. */
  protected progress(sector: string, received: readonly string[]): { done: number; total: number; complete: boolean } {
    const required = this.docsOf(sector).filter((d) => d.required);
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
    return p.complete ? this.t('clients.state.complete') : this.t('clients.state.progress', { done: p.done, total: p.total });
  }

  private setDocuments(id: string, documents: (c: Client) => ClientDocumentFile[]): Client {
    return this.store.patch(id, (x) => {
      const order = this.docsOf(x.sector).map((d) => d.code);
      return { ...x, documents: documents(x).sort((a, b) => order.indexOf(a.code) - order.indexOf(b.code)) };
    })!;
  }

  /** Dépose ou remplace le fichier d'une pièce, aussitôt choisi. */
  protected async upload(c: Client, d: ClientDocument, e: Event): Promise<void> {
    const r = await this.chosen(e);
    if (!r) return;
    if (r.problem) {
      this.toast.warning(this.t('clients.toast.fileRefused'), this.t('clients.toast.fileRefusedText', { label: d.label, problem: `${r.problem.charAt(0).toLowerCase()}${r.problem.slice(1)}` }));
      return;
    }
    const replaced = !!this.fileOf(c, d.code);
    this.sending.set(`${c.id}/${d.code}`);
    try {
      const doc = await this.api.uploadClientDocument(c.id, d.code, r.file);
      const updated = this.setDocuments(c.id, (x) => [...x.documents.filter((y) => y.code !== d.code), doc]);
      this.toast.success(this.t(replaced ? 'clients.toast.replaced' : 'clients.toast.uploaded', { label: d.label }), this.dossierState(updated));
    } catch (err) {
      this.toast.failure(this.t('clients.toast.notUploaded', { label: d.label }), err);
    } finally {
      this.sending.set(null);
    }
  }

  protected remove(c: Client, d: ClientDocument): Promise<void> {
    return this.run(this.t('clients.toast.notRemoved', { label: d.label }), async () => {
      await this.api.removeClientDocument(c.id, d.code);
      const updated = this.setDocuments(c.id, (x) => x.documents.filter((y) => y.code !== d.code));
      this.toast.success(this.t('clients.toast.removed', { label: d.label }), this.dossierState(updated));
    });
  }

  protected link(): Promise<void> {
    return this.run(this.t('clients.toast.tokenFailed'), async () => {
      if (!this.canLink()) return;
      const r = await this.api.issueSyncToken(this.lOrg().trim(), this.lAgency().trim());
      this.token.set(r.token);
      this.lOrg.set('');
      this.lAgency.set('');
      this.toast.success(this.t('clients.toast.tokenIssued'), this.t('clients.toast.tokenIssuedText'));
      await this.refreshList();
    });
  }

  protected async copy(text: string): Promise<void> {
    try {
      if (!navigator.clipboard) throw new Error('presse-papiers indisponible');
      await navigator.clipboard.writeText(text);
      this.toast.info(this.t('clients.toast.copied'), this.t('clients.toast.copiedText'));
    } catch {
      this.toast.warning(this.t('admin.devices.toast.copyFailed'), this.t('clients.toast.copyFailedText'));
    }
  }
}
