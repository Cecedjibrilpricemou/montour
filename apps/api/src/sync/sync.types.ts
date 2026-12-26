import { z } from 'zod';

/** En-tête portant le jeton de synchronisation d'une agence. */
export const SYNC_TOKEN_HEADER = 'x-sync-token';

/**
 * Empreinte de mot de passe des fiches d'agents recopiées dans le cloud : ce n'est pas une
 * empreinte argon2, aucune connexion n'est possible avec ces fiches.
 */
export const SHADOW_PASSWORD = '!agence';

/** Adresse factice des fiches recopiées : l'adresse e-mail des agents ne quitte pas l'agence. */
export const shadowEmail = (userId: string) => `${userId}@agence.invalid`;

const id = z.uuid();
const ts = z.iso.datetime({ offset: true }).transform((v) => new Date(v));
const tsN = z.iso
  .datetime({ offset: true })
  .nullable()
  .transform((v) => (v === null ? null : new Date(v)));
const json = z.record(z.string(), z.unknown());

/**
 * Lot envoyé par une agence. Les clés inconnues sont retirées : même si une agence envoyait le
 * téléphone d'un client, le cloud ne le conserverait pas.
 */
export const syncBatchSchema = z.object({
  organization: z.object({
    id,
    name: z.string().min(1),
    sector: z.string().min(1),
    rules: json,
  }),
  agency: z.object({
    id,
    organizationId: id,
    code: z.string().min(1),
    name: z.string().min(1),
    timezone: z.string().min(1),
    kioskLocked: z.boolean(),
  }),
  services: z
    .array(
      z.object({
        id,
        agencyId: id,
        prefix: z.string().length(1),
        name: json,
        icon: z.string(),
        color: z.string(),
        avgServiceMinutes: z.number().int(),
        dailyQuota: z.number().int().nullable(),
        active: z.boolean(),
        sortOrder: z.number().int(),
      }),
    )
    .max(200),
  counters: z
    .array(
      z.object({
        id,
        agencyId: id,
        label: z.string().min(1),
        status: z.string(),
        currentAgentId: id.nullable(),
        updatedAt: ts,
      }),
    )
    .max(500),
  counterServices: z
    .array(z.object({ counterId: id, serviceId: id }))
    .max(10_000),
  rejectReasons: z
    .array(
      z.object({
        id,
        organizationId: id,
        label: z.string().min(1),
        active: z.boolean(),
      }),
    )
    .max(500),
  users: z
    .array(
      z.object({
        id,
        agencyId: id.nullable(),
        fullName: z.string().min(1),
        roles: z.array(z.string()).max(10),
      }),
    )
    .max(2_000),
  tickets: z
    .array(
      z.object({
        id,
        agencyId: id,
        number: z.string(),
        prefix: z.string().length(1),
        seq: z.number().int(),
        serviceDay: z.iso.date(),
        serviceId: id,
        priority: z.string(),
        status: z.string(),
        channel: z.string(),
        language: z.string(),
        callCount: z.number().int(),
        counterId: id.nullable(),
        agentId: id.nullable(),
        offeredToUserId: id.nullable(),
        offerExpiresAt: tsN,
        declinedBy: z.array(id),
        createdAt: ts,
        calledAt: tsN,
        servingAt: tsN,
        closedAt: tsN,
        updatedAt: ts,
      }),
    )
    .max(1_000),
  steps: z
    .array(
      z.object({
        id,
        ticketId: id,
        serviceId: id,
        stepOrder: z.number().int(),
        counterId: id.nullable(),
        agentId: id.nullable(),
        enteredAt: ts,
        calledAt: tsN,
        servingAt: tsN,
        closedAt: tsN,
        outcome: z.string().nullable(),
      }),
    )
    .max(5_000),
  events: z
    .array(
      z.object({
        id,
        ticketId: id,
        type: z.string(),
        fromStatus: z.string().nullable(),
        toStatus: z.string(),
        actorUserId: id.nullable(),
        counterId: id.nullable(),
        reasonId: id.nullable(),
        comment: z.string().nullable(),
        payload: json.nullable(),
        at: ts,
      }),
    )
    .max(10_000),
});

export type SyncBatch = z.infer<typeof syncBatchSchema>;

/** Agence à laquelle un jeton de synchronisation donne droit. */
export interface SyncIdentity {
  organizationId: string;
  agencyId: string;
}

export interface SyncResult {
  ok: boolean;
  /** Lignes de la boîte d'envoi marquées comme envoyées. */
  sent: number;
  error?: string;
}
