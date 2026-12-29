import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  DOCUMENT_ACCEPT,
  emailError,
  isHexColor,
  MAX_DOCUMENT_BYTES,
  normalizeEmail,
  normalizePersonName,
  personNameError,
  type ClientDocument,
} from '@qms/shared';
import { Api } from '../../core/api';
import { apiMessage } from '../../core/auth.store';
import { ClientsStore } from '../../core/clients.store';
import { documentFileProblem } from '../../core/document-file';
import { fileSize } from '../../core/file-size';
import { ruleText } from '../../core/rule-text';
import { SectorsStore } from '../../core/sectors.store';
import { TouchedFields } from '../../core/touched';
import { Toaster } from '../../core/toast';
import { Icon } from '../../ui/icon';
import { BrandPicker } from '../../ui/brand-picker';
import { I18n } from '../../core/i18n';


/**
 * Création d'un client par l'éditeur : son compte et son secteur (banque, hôpital, école…), les
 * couleurs de sa charte (facultatives, elles habillent ses interfaces), son administrateur, qui
 * reçoit ses accès par e-mail, et son dossier (un fichier par pièce, toutes les pièces obligatoires
 * avant de pouvoir créer).
 */
@Component({
  selector: 'app-new-client',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, RouterLink, BrandPicker],
  templateUrl: './new-client.page.html',
  styleUrls: ['../admin/admin-section.scss', './clients.page.scss', './new-client.page.scss'],
})
export class NewClientPage implements OnInit {
  private readonly api = inject(Api);
  protected readonly i18n = inject(I18n);
  protected readonly t = this.i18n.t;
  protected readonly tn = this.i18n.tn;
  private readonly toast = inject(Toaster);
  private readonly store = inject(ClientsStore);
  private readonly router = inject(Router);

  protected readonly sectorStore = inject(SectorsStore);
  /** Secteurs proposés : les actifs (Paramètres → Secteurs). */
  protected readonly sectors = this.sectorStore.active;
  protected readonly mode = signal<'agency' | 'cloud' | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

  protected readonly orgName = signal('');
  protected readonly sector = signal('');
  /** Couleurs de la charte (#rrggbb), facultatives. */
  protected readonly brand = signal('');
  protected readonly accent = signal('');
  /** Couleur saisie mais pas encore au bon format : la création attend. */
  protected readonly colorsBad = computed(
    () => (!!this.brand() && !isHexColor(this.brand())) || (!!this.brand() && !!this.accent() && !isHexColor(this.accent())),
  );
  protected readonly adminName = signal('');
  protected readonly adminEmail = signal('');
  protected readonly touched = new TouchedFields();
  protected readonly nameError = computed(() => (this.touched.has('name') ? ruleText(this.i18n.lang(), personNameError(this.adminName())) : null));
  protected readonly emailErr = computed(() => (this.touched.has('email') ? ruleText(this.i18n.lang(), emailError(this.adminEmail())) : null));
  /** Fichier choisi pour chaque pièce du dossier, par code. */
  protected readonly picked = signal<Record<string, File>>({});
  /** Fichier refusé sur place, par code : la raison, affichée sous la pièce. */
  protected readonly refused = signal<Record<string, string>>({});
  protected readonly documents = computed<readonly ClientDocument[]>(() => this.sectorStore.documents(this.sector()));
  /** Pièces jointes qui comptent pour le secteur choisi. */
  protected readonly attached = computed(() => this.documents().map((d) => d.code).filter((c) => !!this.picked()[c]));
  /** Pièces obligatoires encore à joindre : la création reste bloquée tant qu'il en manque. */
  protected readonly missing = computed(() => this.documents().filter((d) => d.required && !this.attached().includes(d.code)));
  protected readonly accept = DOCUMENT_ACCEPT;
  protected readonly maxSize = computed(() => fileSize(this.i18n.lang(), MAX_DOCUMENT_BYTES));
  protected readonly template = computed(() => this.sectorStore.get(this.sector())?.services ?? []);
  protected readonly canCreate = computed(
    () =>
      this.orgName().trim().length >= 2 &&
      !!this.sector() &&
      personNameError(this.adminName()) === null &&
      emailError(this.adminEmail()) === null &&
      !this.colorsBad() &&
      this.missing().length === 0,
  );

  async ngOnInit(): Promise<void> {
    try {
      this.mode.set((await this.api.health()).mode);
      await this.sectorStore.refresh();
    } catch (e) {
      this.error.set(apiMessage(e));
    }
  }

  protected val(e: Event): string {
    return (e.target as HTMLInputElement).value;
  }

  protected async create(): Promise<void> {
    const sector = this.sector();
    if (this.busy() || !this.canCreate() || !sector) return;
    this.busy.set(true);
    let createdId: string | null = null;
    try {
      const files = Object.fromEntries(this.attached().map((c) => [c, this.picked()[c]!]));
      const r = await this.api.provisionClient({
        organizationName: this.orgName().trim(),
        sector,
        admin: { email: normalizeEmail(this.adminEmail()), fullName: normalizePersonName(this.adminName()) },
        brandColor: isHexColor(this.brand()) ? this.brand() : null,
        accentColor: isHexColor(this.brand()) && isHexColor(this.accent()) ? this.accent() : null,
        files,
      });
      createdId = r.organization.id;
      this.toast.success(
        this.t('newClient.toast.created', { name: r.organization.name }),
        this.t('newClient.toast.createdText', { email: r.accessSentTo }),
      );
    } catch (e) {
      this.toast.failure(this.t('newClient.toast.failed'), e);
    } finally {
      this.busy.set(false);
    }
    if (!createdId) return;
    try {
      await this.store.refresh();
    } catch {
      // La liste se relira à l'ouverture de la page Clients.
    }
    void this.router.navigate(['/clients'], { queryParams: { client: createdId } });
  }

  /** Fichier choisi dans un champ : vérifié sur place, rendu au champ vide pour pouvoir le rechoisir. */
  protected async pick(code: string, e: Event): Promise<void> {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const problem = await documentFileProblem(file, this.t, this.i18n.lang());
    const { [code]: _, ...others } = this.refused();
    if (problem) {
      this.refused.set({ ...others, [code]: problem });
      this.unpick(code);
    } else {
      this.refused.set(others);
      this.picked.update((p) => ({ ...p, [code]: file }));
    }
  }

  protected unpick(code: string): void {
    const { [code]: _, ...others } = this.picked();
    this.picked.set(others);
  }

  protected size(bytes: number): string {
    return fileSize(this.i18n.lang(), bytes);
  }

  /** « 2 sur 7 pièces obligatoires jointes », ou complet. */
  protected progress(): { done: number; total: number; complete: boolean } {
    const required = this.documents().filter((d) => d.required);
    const done = required.filter((d) => this.attached().includes(d.code)).length;
    return { done, total: required.length, complete: done === required.length };
  }

  /** « Joignez encore 2 pièces obligatoires pour créer le client : A, B. » */
  protected missingText(missing: readonly ClientDocument[]): string {
    const n = missing.length;
    return this.tn('newClient.missing', n, { list: missing.map((d) => d.label).join(', ') });
  }
}
