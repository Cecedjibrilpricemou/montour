import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  type OnModuleInit,
} from '@nestjs/common';
import {
  defaultRules,
  documentCode,
  sectorCode,
  type ClientDocument,
  type SectorDefinition,
  type SectorRules,
  type ServiceTemplate,
  type TicketPriority,
} from '@qms/shared';
import { asc, eq, sql } from 'drizzle-orm';
import { InjectDb, type Db } from '../db/db.module.js';
import { organizations, sectors } from '../db/schema.js';
import { seedDefaultSectors } from './sectors.defaults.js';
import type { CreateSectorDto, SectorDocumentDto, SectorServiceDto, UpdateSectorDto } from './sectors.dto.js';

type SectorRow = typeof sectors.$inferSelect;

/** Secteur tel que le voit l'éditeur : définition, état et nombre de clients. */
export interface SectorView extends SectorDefinition {
  multiStepJourney: boolean;
  priorities: TicketPriority[];
  active: boolean;
  builtIn: boolean;
  clients: number;
}

/**
 * Secteurs d'activité proposés aux clients. Les trois secteurs pilotes sont créés au démarrage s'ils
 * manquent ; l'éditeur ajoute les autres. Un client garde la copie des règles et des services reçue
 * à sa création : modifier un secteur vaut pour les clients et les agences créés ensuite.
 */
@Injectable()
export class SectorsService implements OnModuleInit {
  constructor(@InjectDb() private readonly db: Db) {}

  async onModuleInit() {
    await seedDefaultSectors(this.db);
  }

  async list(): Promise<SectorView[]> {
    const rows = await this.db.select().from(sectors).orderBy(asc(sectors.position), asc(sectors.createdAt));
    const counts = await this.db
      .select({ sector: organizations.sector, n: sql<number>`count(*)::int` })
      .from(organizations)
      .groupBy(organizations.sector);
    const clients = new Map(counts.map((c) => [c.sector, c.n]));
    return rows.map((r) => this.view(r, clients.get(r.code) ?? 0));
  }

  /** Définition d'un secteur ; `null` s'il n'existe pas. */
  async find(code: string): Promise<SectorRow | null> {
    const [row] = await this.db.select().from(sectors).where(eq(sectors.code, code));
    return row ?? null;
  }

  /** Secteur proposé à la création d'un client (existant et actif), sinon 400. */
  async offered(code: string): Promise<SectorRow> {
    const row = await this.find(code);
    if (!row?.active) throw new BadRequestException('Ce secteur d’activité n’est pas proposé.');
    return row;
  }

  /** Libellé d'une pièce d'après son code, tous secteurs confondus ; le code s'il est inconnu. */
  async documentLabel(code: string): Promise<string> {
    const rows = await this.db.select({ documents: sectors.documents }).from(sectors);
    for (const r of rows) {
      const d = r.documents.find((x) => x.code === code);
      if (d) return d.label;
    }
    return code;
  }

  async create(dto: CreateSectorDto): Promise<SectorView> {
    const code = sectorCode(dto.label);
    if (code.length < 2) throw new BadRequestException('Le nom du secteur doit contenir au moins deux lettres.');
    const existing = await this.find(code);
    if (existing) throw new ConflictException(`Un secteur « ${existing.label} » existe déjà.`);
    const [{ next }] = (await this.db
      .select({ next: sql<number>`coalesce(max(${sectors.position}), -1)::int + 1` })
      .from(sectors)) as [{ next: number }];
    const [row] = await this.db
      .insert(sectors)
      .values({
        code,
        label: dto.label,
        plural: dto.plural,
        icon: dto.icon,
        color: dto.color,
        services: this.services(dto.services),
        documents: this.documents(dto.documents, []),
        rules: defaultRules({ multiStepJourney: dto.multiStepJourney, priorities: dto.priorities }),
        position: next,
      })
      .returning();
    return this.view(row!, 0);
  }

  async update(code: string, dto: UpdateSectorDto): Promise<SectorView> {
    const row = await this.find(code);
    if (!row) throw new NotFoundException('Secteur introuvable');
    const rules: SectorRules = { ...row.rules };
    if (dto.multiStepJourney !== undefined) rules.multiStepJourney = dto.multiStepJourney;
    if (dto.priorities) rules.priorities = defaultRules({ priorities: dto.priorities }).priorities;
    const [updated] = await this.db
      .update(sectors)
      .set({
        ...(dto.label !== undefined && { label: dto.label }),
        ...(dto.plural !== undefined && { plural: dto.plural }),
        ...(dto.icon !== undefined && { icon: dto.icon }),
        ...(dto.color !== undefined && { color: dto.color }),
        ...(dto.services && { services: this.services(dto.services) }),
        ...(dto.documents && { documents: this.documents(dto.documents, row.documents) }),
        ...(dto.active !== undefined && { active: dto.active }),
        rules,
        updatedAt: new Date(),
      })
      .where(eq(sectors.code, code))
      .returning();
    return this.view(updated!, await this.clientCount(code));
  }

  /** Supprime un secteur ajouté et sans client ; sinon on le désactive. */
  async remove(code: string): Promise<SectorRow> {
    const row = await this.find(code);
    if (!row) throw new NotFoundException('Secteur introuvable');
    if (row.builtIn) {
      throw new BadRequestException(`« ${row.label} » est fourni avec la plateforme : désactivez-le plutôt que de le supprimer.`);
    }
    const n = await this.clientCount(code);
    if (n) {
      throw new ConflictException(
        `« ${row.label} » a ${n} ${n > 1 ? 'clients' : 'client'} : désactivez-le pour ne plus le proposer ; ses clients le gardent.`,
      );
    }
    await this.db.delete(sectors).where(eq(sectors.code, code));
    return row;
  }

  private async clientCount(code: string): Promise<number> {
    const [r] = await this.db
      .select({ n: sql<number>`count(*)::int` })
      .from(organizations)
      .where(eq(organizations.sector, code));
    return r?.n ?? 0;
  }

  private services(input: SectorServiceDto[]): ServiceTemplate[] {
    const prefixes = input.map((s) => s.prefix);
    const twice = prefixes.find((p, i) => prefixes.indexOf(p) !== i);
    if (twice) {
      throw new BadRequestException(`La lettre ${twice} est donnée à deux services : chaque service a sa propre lettre.`);
    }
    return input.map((s) => ({
      prefix: s.prefix,
      name: { fr: s.name },
      icon: s.icon,
      color: s.color,
      avgServiceMinutes: s.avgServiceMinutes,
    }));
  }

  /** Pièces du dossier : un code stable par pièce (gardé à la modification, tiré du libellé sinon). */
  private documents(input: SectorDocumentDto[], before: ClientDocument[]): ClientDocument[] {
    const known = new Set(before.map((d) => d.code));
    const out = input.map((d) => ({
      code: d.code && known.has(d.code) ? d.code : documentCode(d.label),
      label: d.label,
      hint: d.hint ?? '',
      required: d.required,
    }));
    const codes = out.map((d) => d.code);
    const twice = out.find((d, i) => d.code.length < 2 || codes.indexOf(d.code) !== i);
    if (twice) {
      throw new BadRequestException(
        twice.code.length < 2
          ? `Le nom de la pièce « ${twice.label} » doit contenir au moins deux lettres.`
          : `La pièce « ${twice.label} » figure deux fois dans le dossier : gardez-la une seule fois.`,
      );
    }
    return out;
  }

  private view(r: SectorRow, clients: number): SectorView {
    return {
      code: r.code,
      label: r.label,
      plural: r.plural,
      icon: r.icon,
      color: r.color,
      services: r.services,
      rules: r.rules,
      documents: r.documents,
      multiStepJourney: r.rules.multiStepJourney,
      priorities: r.rules.priorities,
      active: r.active,
      builtIn: r.builtIn,
      clients,
    };
  }
}
