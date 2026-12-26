import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { isHexColor, SECTOR_ICONS, SECTOR_PRIORITIES, SERVICE_ICONS, type TicketPriority } from '@qms/shared';
import { Api } from '../../core/api';
import { apiMessage } from '../../core/auth.store';
import { PRIORITY_LABELS } from '../../core/labels';
import type { Sector, SectorInput } from '../../core/models';
import { SectorsStore } from '../../core/sectors.store';
import { Toaster } from '../../core/toast';
import { Icon } from '../../ui/icon';
import { SettingsTabs } from '../../ui/settings-tabs';

/** Nom de chaque pictogramme de secteur, pour le choisir. */
const SECTOR_ICON_NAMES: Record<string, string> = {
  bank: 'Banque',
  hospital: 'Hôpital',
  stethoscope: 'Santé',
  school: 'École',
  landmark: 'Administration',
  store: 'Commerce',
  briefcase: 'Entreprise',
  building: 'Bâtiment',
};

/** Nom de chaque pictogramme de service (borne). */
const SERVICE_ICON_NAMES: Record<string, string> = {
  reception: 'Accueil',
  cash: 'Caisse',
  'account-new': 'Nouveau compte',
  credit: 'Crédit',
  complaint: 'Réclamation',
  emergency: 'Urgence',
  doctor: 'Consultation',
  lab: 'Laboratoire',
  pharmacy: 'Pharmacie',
  file: 'Dossier',
  'id-card': 'Pièce d’identité',
  users: 'Groupe',
  mail: 'Courrier',
  ticket: 'Ticket',
};

type Svc = SectorInput['services'][number];
type Doc = SectorInput['documents'][number];

interface Draft extends SectorInput {
  /** Code du secteur modifié ; null pour un nouveau secteur. */
  code: string | null;
  pluralTouched: boolean;
}

const newService = (): Svc => ({ prefix: '', name: '', icon: 'reception', color: '#2c55b8', avgServiceMinutes: 10 });

/** Pluriel proposé : « École » → « Écoles », « Hôpital » → « Hôpitaux ». */
function pluralOf(label: string): string {
  const l = label.trim();
  if (!l) return '';
  if (/[sxz]$/i.test(l)) return l;
  if (/al$/i.test(l)) return l.slice(0, -2) + 'aux';
  if (/au$/i.test(l)) return l + 'x';
  return l + 's';
}

/**
 * Paramètres → Secteurs d'activité : les secteurs proposés à la création d'un client. Chacun
 * apporte ses services (borne), ses priorités et les pièces de son dossier ; un changement vaut
 * pour les clients et les agences créés ensuite.
 */
@Component({
  selector: 'app-sectors',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, SettingsTabs],
  templateUrl: './sectors.page.html',
  styleUrls: ['./settings.page.scss', './sectors.page.scss'],
})
export class SectorsPage implements OnInit {
  private readonly api = inject(Api);
  private readonly toast = inject(Toaster);
  private readonly store = inject(SectorsStore);

  protected readonly sectors = this.store.sectors;
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly draft = signal<Draft | null>(null);
  /** Secteur dont la suppression attend confirmation. */
  protected readonly confirming = signal<string | null>(null);

  protected readonly sectorIcons = SECTOR_ICONS;
  protected readonly sectorIconNames = SECTOR_ICON_NAMES;
  protected readonly serviceIcons = SERVICE_ICONS;
  protected readonly serviceIconNames = SERVICE_ICON_NAMES;
  protected readonly priorities = SECTOR_PRIORITIES;
  protected readonly priorityLabels = PRIORITY_LABELS;

  /** Première chose à corriger dans la saisie ; null si le secteur peut être enregistré. */
  protected readonly problem = computed(() => {
    const d = this.draft();
    if (!d) return null;
    if (d.label.trim().length < 2) return 'Donnez le nom du secteur (2 caractères au moins).';
    if (d.plural.trim().length < 2) return 'Donnez le nom du secteur au pluriel.';
    if (!isHexColor(d.color)) return 'Couleur du secteur : # suivi de 6 chiffres ou lettres, par exemple #1B7A4B.';
    if (!d.services.length) return 'Ajoutez au moins un service : la borne en propose au moins un.';
    for (const [i, s] of d.services.entries()) {
      if (!/^[A-Z]$/.test(s.prefix)) return `Service ${i + 1} : donnez-lui une lettre (A à Z), celle de ses tickets.`;
      if (s.name.trim().length < 2) return `Service ${i + 1} : donnez-lui un nom.`;
      if (!(s.avgServiceMinutes >= 1 && s.avgServiceMinutes <= 240)) return `Service ${i + 1} : durée moyenne de 1 à 240 minutes.`;
    }
    const prefixes = d.services.map((s) => s.prefix);
    const twice = prefixes.find((p, i) => prefixes.indexOf(p) !== i);
    if (twice) return `La lettre ${twice} est donnée à deux services : chaque service a sa propre lettre.`;
    for (const [i, doc] of d.documents.entries()) {
      if (doc.label.trim().length < 2) return `Pièce ${i + 1} : donnez-lui un nom, ou retirez-la.`;
    }
    return null;
  });

  async ngOnInit(): Promise<void> {
    try {
      await this.store.refresh();
    } catch (e) {
      this.error.set(apiMessage(e));
    }
  }

  protected val(e: Event): string {
    return (e.target as HTMLInputElement).value;
  }

  protected required(s: Sector): number {
    return s.documents.filter((d) => d.required).length;
  }

  protected n(count: number, one: string, many: string): string {
    return `${count} ${count > 1 ? many : one}`;
  }

  // Saisie
  protected startNew(): void {
    this.confirming.set(null);
    this.draft.set({
      code: null,
      label: '',
      plural: '',
      pluralTouched: false,
      icon: 'building',
      color: '#2c55b8',
      services: [newService()],
      documents: [],
      multiStepJourney: false,
      priorities: ['ELDERLY', 'DISABLED', 'PREGNANT'],
    });
    this.focusEditor();
  }

  protected edit(s: Sector): void {
    this.confirming.set(null);
    this.draft.set({
      code: s.code,
      label: s.label,
      plural: s.plural,
      pluralTouched: true,
      icon: s.icon,
      color: s.color,
      services: s.services.map((x) => ({ prefix: x.prefix, name: x.name.fr, icon: x.icon, color: x.color, avgServiceMinutes: x.avgServiceMinutes })),
      documents: s.documents.map((x) => ({ code: x.code, label: x.label, hint: x.hint, required: x.required })),
      multiStepJourney: s.multiStepJourney,
      priorities: s.priorities.filter((p) => p !== 'NORMAL'),
    });
    this.focusEditor();
  }

  private focusEditor(): void {
    queueMicrotask(() => document.querySelector<HTMLInputElement>('#s-label')?.focus());
  }

  private change(fn: (d: Draft) => Draft): void {
    this.draft.update((d) => (d ? fn(d) : d));
  }

  protected setLabel(label: string): void {
    this.change((d) => ({ ...d, label, plural: d.pluralTouched ? d.plural : pluralOf(label) }));
  }
  protected setPlural(plural: string): void {
    this.change((d) => ({ ...d, plural, pluralTouched: true }));
  }
  protected setIcon(icon: string): void {
    this.change((d) => ({ ...d, icon }));
  }
  protected setColor(value: string): void {
    const v = value.trim().toLowerCase();
    this.change((d) => ({ ...d, color: v && !v.startsWith('#') ? `#${v}` : v }));
  }
  protected setJourney(multiStepJourney: boolean): void {
    this.change((d) => ({ ...d, multiStepJourney }));
  }
  protected togglePriority(p: TicketPriority, on: boolean): void {
    this.change((d) => ({ ...d, priorities: on ? [...d.priorities.filter((x) => x !== p), p] : d.priorities.filter((x) => x !== p) }));
  }

  protected setService<K extends keyof Svc>(i: number, key: K, value: Svc[K]): void {
    this.change((d) => ({ ...d, services: d.services.map((s, j) => (j === i ? { ...s, [key]: value } : s)) }));
  }
  protected setPrefix(i: number, value: string): void {
    this.setService(i, 'prefix', value.trim().toUpperCase().slice(0, 1));
  }
  protected addService(): void {
    this.change((d) => ({ ...d, services: [...d.services, newService()] }));
  }
  protected removeService(i: number): void {
    this.change((d) => ({ ...d, services: d.services.filter((_, j) => j !== i) }));
  }

  protected setDoc<K extends keyof Doc>(i: number, key: K, value: Doc[K]): void {
    this.change((d) => ({ ...d, documents: d.documents.map((x, j) => (j === i ? { ...x, [key]: value } : x)) }));
  }
  protected addDoc(): void {
    this.change((d) => ({ ...d, documents: [...d.documents, { label: '', hint: '', required: false }] }));
  }
  protected removeDoc(i: number): void {
    this.change((d) => ({ ...d, documents: d.documents.filter((_, j) => j !== i) }));
  }

  private input(d: Draft): SectorInput {
    return {
      label: d.label.trim(),
      plural: d.plural.trim(),
      icon: d.icon,
      color: d.color,
      services: d.services.map((s) => ({ ...s, name: s.name.trim(), avgServiceMinutes: Number(s.avgServiceMinutes) })),
      documents: d.documents.map((x) => ({ ...(x.code ? { code: x.code } : {}), label: x.label.trim(), hint: x.hint.trim(), required: x.required })),
      multiStepJourney: d.multiStepJourney,
      priorities: d.priorities,
    };
  }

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

  protected async save(): Promise<void> {
    const d = this.draft();
    if (!d || this.problem()) return;
    const body = this.input(d);
    await this.run(d.code ? `Secteur « ${body.label} » non enregistré` : `Secteur « ${body.label} » non ajouté`, async () => {
      const saved = d.code ? await this.api.updateSector(d.code, body) : await this.api.createSector(body);
      this.store.put(saved);
      this.draft.set(null);
      if (d.code) {
        this.toast.success(
          `Secteur « ${saved.label} » enregistré`,
          'Services et priorités valent pour les clients et les agences créés ensuite ; la liste des pièces, pour tous ses clients.',
        );
      } else {
        this.toast.success(`Secteur « ${saved.label} » ajouté`, 'Il est proposé à la création d’un client.');
      }
    });
  }

  protected async toggle(s: Sector): Promise<void> {
    await this.run(s.active ? `« ${s.label} » non désactivé` : `« ${s.label} » non réactivé`, async () => {
      const saved = await this.api.updateSector(s.code, { active: !s.active });
      this.store.put(saved);
      if (saved.active) {
        this.toast.success(`« ${saved.label} » est de nouveau proposé`, 'Il apparaît à la création d’un client.');
      } else {
        const keep = saved.clients ? `${saved.clients > 1 ? `Ses ${saved.clients} clients le gardent` : 'Son client le garde'}. ` : '';
        this.toast.success(`« ${saved.label} » n’est plus proposé`, `${keep}Réactivez-le à tout moment.`);
      }
    });
  }

  protected async remove(s: Sector): Promise<void> {
    await this.run(`Secteur « ${s.label} » non supprimé`, async () => {
      await this.api.removeSector(s.code);
      this.store.drop(s.code);
      this.confirming.set(null);
      this.toast.success(`Secteur « ${s.label} » supprimé`);
    });
  }
}
