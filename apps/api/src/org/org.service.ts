import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { documentType, type ClientDocument, type ServiceTemplate } from '@qms/shared';
import { and, desc, eq, sql } from 'drizzle-orm';
import { UsersService, type PublicUser } from '../auth/users.service.js';
import { InjectDb, type Db, type DbOrTx } from '../db/db.module.js';
import { newId } from '../db/ids.js';
import { cleanFilename, type UploadedDocument } from './document-upload.js';
import { SectorsService } from '../sectors/sectors.service.js';
import {
  agencies,
  clientDocuments,
  counterServices,
  counters,
  organizations,
  rejectReasons,
  services,
  users,
} from '../db/schema.js';

export interface AgencyInput {
  agencyCode: string;
  agencyName: string;
  counterCount: number;
}

export interface ProvisionInput extends AgencyInput {
  organizationName: string;
  /** Code du secteur (table `sectors`). */
  sector: string;
  /** Premier administrateur du client (toutes ses agences). */
  admin?: { email: string; fullName: string; password: string };
}

/** Motifs de rejet proposés par défaut à l'agent ; modifiables par l'administrateur. */
export const DEFAULT_REJECT_REASONS = [
  'Mauvais service choisi',
  'Dossier ou pièce manquante',
  'Hors de mes attributions',
  'Opération impossible pour le moment',
  'Autre',
];

type Organization = typeof organizations.$inferSelect;

/** Ce que l'on montre d'une pièce déposée : tout sauf son contenu. */
const DOCUMENT_META = {
  code: clientDocuments.code,
  filename: clientDocuments.filename,
  mime: clientDocuments.mime,
  size: clientDocuments.size,
  uploadedAt: clientDocuments.uploadedAt,
};

/** Violation d'unicité PostgreSQL, même enveloppée par Drizzle. */
function isUniqueViolation(e: unknown): boolean {
  const err = e as { code?: string; cause?: { code?: string } };
  return err?.code === '23505' || err?.cause?.code === '23505';
}

/** Libellé d'une pièce dans une liste ; son code si elle n'y figure pas. */
const labelIn = (documents: readonly ClientDocument[], code: string) =>
  documents.find((d) => d.code === code)?.label ?? code;

/** Couleurs du client : charte principale et accent, facultatives. */
export interface BrandColors {
  brandColor: string | null;
  accentColor: string | null;
}

@Injectable()
export class OrgService {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly users: UsersService,
    private readonly sectors: SectorsService,
  ) {}

  /** Secteur d'un client existant (même désactivé depuis). */
  private async sectorOf(organization: Organization) {
    const sector = await this.sectors.find(organization.sector);
    if (!sector) throw new BadRequestException('Le secteur d’activité de ce client n’existe plus.');
    return sector;
  }

  /**
   * Paramètre un nouveau client en une opération (objectif : moins d'un jour, slide 2) :
   * organisation, agence, services du modèle de secteur, guichets, motifs de rejet et, si fourni,
   * son premier administrateur. Tout ou rien : en cas d'erreur, rien n'est créé.
   */
  async provisionFromTemplate(input: ProvisionInput) {
    const template = await this.sectors.offered(input.sector);
    try {
      return await this.db.transaction(async (tx) => {
        const [organization] = await tx
          .insert(organizations)
          .values({
            id: newId(),
            name: input.organizationName.trim(),
            sector: input.sector,
            rules: structuredClone(template.rules),
          })
          .returning();

        const created = await this.createAgency(tx, organization!, input, template.services);

        const reasons = await tx
          .insert(rejectReasons)
          .values(
            DEFAULT_REJECT_REASONS.map((label) => ({
              id: newId(),
              organizationId: organization.id,
              label,
            })),
          )
          .returning();

        let admin: PublicUser | null = null;
        if (input.admin) {
          admin = await this.users.create(
            {
              ...input.admin,
              roles: ['ADMIN'],
              organizationId: organization.id,
              agencyId: null,
            },
            tx,
          );
        }

        return { organization, ...created, rejectReasons: reasons, admin };
      });
    } catch (e) {
      if (isUniqueViolation(e))
        throw new ConflictException('Un compte existe déjà avec cet e-mail');
      throw e;
    }
  }

  /**
   * Nouveau client : organisation (règles du modèle de son secteur), motifs de rejet par défaut,
   * administrateur et pièces de son dossier. Refusé tant qu'une pièce obligatoire manque.
   * `afterAdmin` s'exécute en dernier dans la transaction (envoi de l'accès) : s'il échoue, rien
   * n'est créé.
   */
  async createClient(
    input: {
      organizationName: string;
      sector: string;
      admin: { email: string; fullName: string; password: string };
    } & Partial<BrandColors>,
    files: UploadedDocument[],
    uploadedBy: string,
    afterAdmin: (admin: PublicUser) => Promise<void>,
  ) {
    const template = await this.sectors.offered(input.sector);
    const pieces = await this.checkDossier(template.documents, files);
    try {
      return await this.db.transaction(async (tx) => {
        const [organization] = await tx
          .insert(organizations)
          .values({
            id: newId(),
            name: input.organizationName.trim(),
            sector: input.sector,
            rules: structuredClone(template.rules),
            brandColor: input.brandColor ?? null,
            accentColor: input.accentColor ?? null,
          })
          .returning();
        await tx.insert(rejectReasons).values(
          DEFAULT_REJECT_REASONS.map((label) => ({ id: newId(), organizationId: organization!.id, label })),
        );
        const documents = await tx
          .insert(clientDocuments)
          .values(pieces.map((p) => ({ ...p, organizationId: organization!.id, uploadedBy })))
          .returning(DOCUMENT_META);
        const admin = await this.users.create(
          { ...input.admin, roles: ['ADMIN'], organizationId: organization!.id, agencyId: null },
          tx,
        );
        await afterAdmin(admin);
        return { organization: organization!, admin, documents };
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictException('Un compte existe déjà avec cet e-mail');
      throw e;
    }
  }

  /**
   * Pièces jointes à la création : codes de la liste du secteur, une fois chacun, fichiers valides,
   * et toutes les pièces obligatoires présentes. Rendues dans l'ordre de la liste.
   */
  private async checkDossier(documents: readonly ClientDocument[], files: UploadedDocument[]) {
    const codes = files.map((f) => f.fieldname);
    const known = new Set(documents.map((d) => d.code));
    const unknown = codes.filter((c) => !known.has(c));
    if (unknown.length) throw await this.notInDossier(unknown);
    const twice = codes.find((c, i) => codes.indexOf(c) !== i);
    if (twice) throw new BadRequestException(`« ${labelIn(documents, twice)} » est jointe deux fois : gardez un seul fichier.`);
    const pieces = files.map((f) => this.piece(labelIn(documents, f.fieldname), f.fieldname, f));
    const missing = documents.filter((d) => d.required && !codes.includes(d.code));
    if (missing.length) {
      const n = missing.length;
      throw new BadRequestException(
        `Dossier incomplet : ${n} ${n > 1 ? 'pièces obligatoires manquent' : 'pièce obligatoire manque'} : ` +
          `${missing.map((d) => d.label).join(', ')}. Le client n’est pas créé.`,
      );
    }
    const order = documents.map((d) => d.code);
    return pieces.sort((a, b) => order.indexOf(a.code) - order.indexOf(b.code));
  }

  /** Pièce hors de la liste du secteur, nommée par son libellé si un autre secteur la demande. */
  private async notInDossier(codes: string[]) {
    const labels = await Promise.all(codes.map((c) => this.sectors.documentLabel(c)));
    const names = labels.map((l) => `« ${l} »`).join(', ');
    return new BadRequestException(
      `${names} ne fait pas partie du dossier d’un client de ce secteur. Rechargez la page puis réessayez.`,
    );
  }

  /** Fichier d'une pièce, vérifié : non vide, PDF, JPEG ou PNG d'après son contenu. */
  private piece(label: string, code: string, file: UploadedDocument | undefined) {
    if (!file) throw new BadRequestException(`Aucun fichier reçu pour « ${label} ».`);
    const filename = cleanFilename(file.originalname);
    if (!file.size) throw new BadRequestException(`« ${label} » : le fichier ${filename} est vide.`);
    const mime = documentType(file.buffer);
    if (!mime) {
      throw new BadRequestException(
        `« ${label} » : le fichier ${filename} n’est ni un PDF ni une image JPEG ou PNG. ` +
          'Enregistrez le document en PDF, ou photographiez-le, puis déposez-le à nouveau.',
      );
    }
    return { code, filename, mime, size: file.size, data: file.buffer };
  }

  private async organization(organizationId: string) {
    const [organization] = await this.db.select().from(organizations).where(eq(organizations.id, organizationId));
    if (!organization) throw new NotFoundException('Client introuvable');
    return organization;
  }

  /** Dépose ou remplace le fichier d'une pièce du dossier d'un client. */
  async putDocument(organizationId: string, code: string, file: UploadedDocument | undefined, uploadedBy: string) {
    const organization = await this.organization(organizationId);
    const { documents } = await this.sectorOf(organization);
    if (!documents.some((d) => d.code === code)) throw await this.notInDossier([code]);
    const piece = this.piece(labelIn(documents, code), code, file);
    const [before] = await this.db
      .select({ code: clientDocuments.code })
      .from(clientDocuments)
      .where(and(eq(clientDocuments.organizationId, organizationId), eq(clientDocuments.code, code)));
    const row = { ...piece, organizationId, uploadedBy, uploadedAt: new Date() };
    const [document] = await this.db
      .insert(clientDocuments)
      .values(row)
      .onConflictDoUpdate({ target: [clientDocuments.organizationId, clientDocuments.code], set: row })
      .returning(DOCUMENT_META);
    return { document: document!, replaced: Boolean(before) };
  }

  /** Fichier d'une pièce, pour le téléchargement. */
  async getDocument(organizationId: string, code: string) {
    const { documents } = await this.sectorOf(await this.organization(organizationId));
    const [document] = await this.db
      .select()
      .from(clientDocuments)
      .where(and(eq(clientDocuments.organizationId, organizationId), eq(clientDocuments.code, code)));
    if (!document) throw new NotFoundException(`« ${labelIn(documents, code)} » n’a pas encore été déposée.`);
    return document;
  }

  /** Retire une pièce conseillée ; une pièce obligatoire se remplace, elle ne se retire pas. */
  async removeDocument(organizationId: string, code: string) {
    const organization = await this.organization(organizationId);
    const { documents } = await this.sectorOf(organization);
    if (documents.some((d) => d.code === code && d.required)) {
      throw new BadRequestException(
        `« ${labelIn(documents, code)} » est une pièce obligatoire : remplacez son fichier plutôt que de la retirer.`,
      );
    }
    const removed = await this.db
      .delete(clientDocuments)
      .where(and(eq(clientDocuments.organizationId, organizationId), eq(clientDocuments.code, code)))
      .returning({ filename: clientDocuments.filename });
    if (!removed.length) throw new NotFoundException(`« ${labelIn(documents, code)} » n’a pas encore été déposée.`);
    return removed[0]!;
  }

  /** Nouvelle agence d'un client existant, avec les services du modèle de son secteur. */
  async addAgency(organizationId: string, input: AgencyInput) {
    const [organization] = await this.db
      .select()
      .from(organizations)
      .where(eq(organizations.id, organizationId));
    if (!organization) throw new NotFoundException('Client introuvable');
    const code = input.agencyCode.trim();
    const [taken] = await this.db
      .select({ id: agencies.id })
      .from(agencies)
      .where(and(eq(agencies.organizationId, organizationId), eq(agencies.code, code)));
    const conflict = () =>
      new ConflictException(`Le code d’agence ${code} est déjà utilisé chez ce client`);
    if (taken) throw conflict();
    try {
      const { services: template } = await this.sectorOf(organization);
      return await this.db.transaction(async (tx) => ({
        organization,
        ...(await this.createAgency(tx, organization, input, template)),
      }));
    } catch (e) {
      if (isUniqueViolation(e)) throw conflict();
      throw e;
    }
  }

  /** Clients, du plus récent au plus ancien, avec leurs agences et leurs administrateurs actifs. */
  async listClients() {
    const orgs = await this.db
      .select()
      .from(organizations)
      .orderBy(desc(organizations.createdAt), desc(organizations.id));
    const agencyRows = await this.db
      .select({
        id: agencies.id,
        organizationId: agencies.organizationId,
        code: agencies.code,
        name: agencies.name,
      })
      .from(agencies)
      .orderBy(agencies.createdAt, agencies.code);
    const counterRows = await this.db
      .select({ agencyId: counters.agencyId, n: sql<number>`count(*)::int` })
      .from(counters)
      .groupBy(counters.agencyId);
    const counterCount = new Map(counterRows.map((r) => [r.agencyId, r.n]));
    const adminRows = await this.db
      .select({ organizationId: users.organizationId, n: sql<number>`count(*)::int` })
      .from(users)
      .where(and(eq(users.active, true), sql`'ADMIN' = any(${users.roles})`))
      .groupBy(users.organizationId);
    const admins = new Map(adminRows.map((r) => [r.organizationId, r.n]));
    const documentRows = await this.db
      .select({ organizationId: clientDocuments.organizationId, ...DOCUMENT_META })
      .from(clientDocuments);
    const lists = new Map((await this.sectors.list()).map((s) => [s.code, s.documents.map((d) => d.code)]));
    const order = (sector: string, code: string) => lists.get(sector)?.indexOf(code) ?? -1;
    return orgs.map((o) => ({
      id: o.id,
      name: o.name,
      sector: o.sector,
      brandColor: o.brandColor,
      accentColor: o.accentColor,
      createdAt: o.createdAt,
      agencies: agencyRows
        .filter((a) => a.organizationId === o.id)
        .map(({ organizationId: _o, ...a }) => ({ ...a, counters: counterCount.get(a.id) ?? 0 })),
      admins: admins.get(o.id) ?? 0,
      documents: documentRows
        .filter((d) => d.organizationId === o.id)
        .map(({ organizationId: _o, ...d }) => d)
        .sort((a, b) => order(o.sector, a.code) - order(o.sector, b.code)),
    }));
  }

  /** Couleurs du client : remplacent les précédentes (`null` : celles de la plateforme). */
  async updateBrand(organizationId: string, colors: BrandColors): Promise<BrandColors> {
    await this.organization(organizationId);
    const [row] = await this.db
      .update(organizations)
      .set(colors)
      .where(eq(organizations.id, organizationId))
      .returning({ brandColor: organizations.brandColor, accentColor: organizations.accentColor });
    return row!;
  }

  private async createAgency(tx: DbOrTx, organization: Organization, input: AgencyInput, template: ServiceTemplate[]) {
    const [agency] = await tx
      .insert(agencies)
      .values({
        id: newId(),
        organizationId: organization.id,
        code: input.agencyCode.trim(),
        name: input.agencyName.trim(),
      })
      .returning();

    const createdServices = await tx
      .insert(services)
      .values(
        template.map((s, i) => ({
          id: newId(),
          agencyId: agency.id,
          prefix: s.prefix,
          name: s.name,
          icon: s.icon,
          color: s.color,
          avgServiceMinutes: s.avgServiceMinutes,
          dailyQuota: s.dailyQuota ?? null,
          sortOrder: i,
        })),
      )
      .returning();

    const createdCounters = await tx
      .insert(counters)
      .values(
        Array.from({ length: input.counterCount }, (_, i) => ({
          id: newId(),
          agencyId: agency.id,
          label: `Guichet ${i + 1}`,
        })),
      )
      .returning();

    // Par défaut, chaque guichet traite tous les services.
    if (createdCounters.length && createdServices.length) {
      await tx.insert(counterServices).values(
        createdCounters.flatMap((c) =>
          createdServices.map((s) => ({ counterId: c.id, serviceId: s.id })),
        ),
      );
    }
    return { agency, services: createdServices, counters: createdCounters };
  }
}
