/**
 * Schéma PostgreSQL (Drizzle ORM).
 * Identifiants UUIDv7 générés par l'application : uniques entre agences et triables dans le temps,
 * ce qui permet de fusionner les données de toutes les agences dans le cloud sans conflit.
 */
import { sql } from 'drizzle-orm';
import {
  boolean,
  customType,
  char,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type {
  Channel,
  ClientDocument,
  ServiceTemplate,
  CounterStatus,
  DeviceType,
  I18nText,
  Language,
  Role,
  Sector,
  SectorRules,
  TicketPriority,
  TicketStatus,
  UiLanguage,
  VisitKind,
  VisitStatus,
} from '@qms/shared';

const ts = (name: string) =>
  timestamp(name, { withTimezone: true, mode: 'date' });
const createdAt = () => ts('created_at').notNull().defaultNow();

/** Client (une banque, un hôpital…). */
export const organizations = pgTable('organizations', {
  id: uuid('id').primaryKey(),
  name: text('name').notNull(),
  /** Code du secteur (table `sectors`). */
  sector: text('sector').notNull(),
  /** Règles du métier, copiées depuis le modèle de secteur puis ajustables. */
  rules: jsonb('rules').$type<SectorRules>().notNull(),
  /** Couleur principale de sa charte (#rrggbb) : habille ses interfaces. Absente : celles de la plateforme. */
  brandColor: text('brand_color'),
  /** Couleur secondaire (accent), facultative. */
  accentColor: text('accent_color'),
  createdAt: createdAt(),
});

/**
 * Secteurs d'activité proposés aux clients (banque, hôpital, école…), gérés par l'éditeur.
 * Banque, hôpital et clinique sont créés au démarrage s'ils manquent (`builtIn`).
 */
export const sectors = pgTable('sectors', {
  code: text('code').primaryKey(),
  label: text('label').notNull(),
  plural: text('plural').notNull(),
  icon: text('icon').notNull(),
  color: text('color').notNull(),
  services: jsonb('services').$type<ServiceTemplate[]>().notNull(),
  rules: jsonb('rules').$type<SectorRules>().notNull(),
  documents: jsonb('documents').$type<ClientDocument[]>().notNull(),
  active: boolean('active').notNull().default(true),
  builtIn: boolean('built_in').notNull().default(false),
  position: integer('position').notNull().default(0),
  createdAt: createdAt(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

/** Agence, site ou établissement : possède son serveur local. */
export const agencies = pgTable(
  'agencies',
  {
    id: uuid('id').primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    code: text('code').notNull(),
    name: text('name').notNull(),
    timezone: text('timezone').notNull().default('Africa/Conakry'),
    /** Borne et affichages réservés aux équipements enregistrés (jeton d'appairage). */
    kioskLocked: boolean('kiosk_locked').notNull().default(false),
    /** Écran de guichet : rien, le nom, ou le nom et la photo de l'agent présent. */
    counterAgentDisplay: text('counter_agent_display').$type<'NONE' | 'NAME' | 'NAME_PHOTO'>().notNull().default('NONE'),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('agencies_org_code_uq').on(t.organizationId, t.code)],
);

export const services = pgTable(
  'services',
  {
    id: uuid('id').primaryKey(),
    agencyId: uuid('agency_id')
      .notNull()
      .references(() => agencies.id),
    prefix: char('prefix', { length: 1 }).notNull(),
    name: jsonb('name').$type<I18nText>().notNull(),
    icon: text('icon').notNull(),
    color: text('color').notNull(),
    avgServiceMinutes: integer('avg_service_minutes').notNull(),
    dailyQuota: integer('daily_quota'),
    active: boolean('active').notNull().default(true),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (t) => [uniqueIndex('services_agency_prefix_uq').on(t.agencyId, t.prefix)],
);

export const users = pgTable('users', {
  id: uuid('id').primaryKey(),
  organizationId: uuid('organization_id').references(() => organizations.id),
  /** Agence de rattachement ; null pour un administrateur du client. */
  agencyId: uuid('agency_id').references(() => agencies.id),
  email: text('email').notNull().unique(),
  fullName: text('full_name').notNull(),
  passwordHash: text('password_hash').notNull(),
  roles: text('roles').array().$type<Role[]>().notNull(),
  active: boolean('active').notNull().default(true),
  /** Langue de son interface, choisie par la personne (retrouvée sur tous ses appareils). */
  uiLanguage: text('ui_language').$type<UiLanguage>().notNull().default('fr'),
  createdAt: createdAt(),
});

/** Guichet, box, bureau de consultation… */
export const counters = pgTable(
  'counters',
  {
    id: uuid('id').primaryKey(),
    agencyId: uuid('agency_id')
      .notNull()
      .references(() => agencies.id),
    label: text('label').notNull(),
    status: text('status').$type<CounterStatus>().notNull().default('CLOSED'),
    currentAgentId: uuid('current_agent_id').references(() => users.id),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('counters_agency_label_uq').on(t.agencyId, t.label)],
);

/** Services traités par chaque guichet. */
export const counterServices = pgTable(
  'counter_services',
  {
    counterId: uuid('counter_id')
      .notNull()
      .references(() => counters.id, { onDelete: 'cascade' }),
    serviceId: uuid('service_id')
      .notNull()
      .references(() => services.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.counterId, t.serviceId] })],
);

/** Motifs de rejet proposés à l'agent (slide 6). */
export const rejectReasons = pgTable('reject_reasons', {
  id: uuid('id').primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id),
  label: text('label').notNull(),
  active: boolean('active').notNull().default(true),
});

/**
 * Compteur de numéros par agence, jour et préfixe. Incrémenté sous verrou de ligne
 * dans la transaction qui crée le ticket : ni doublon ni trou, même après une coupure.
 */
export const dailySequences = pgTable(
  'daily_sequences',
  {
    agencyId: uuid('agency_id')
      .notNull()
      .references(() => agencies.id),
    serviceDay: date('service_day', { mode: 'string' }).notNull(),
    prefix: char('prefix', { length: 1 }).notNull(),
    lastValue: integer('last_value').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.agencyId, t.serviceDay, t.prefix] })],
);

export const tickets = pgTable(
  'tickets',
  {
    id: uuid('id').primaryKey(),
    agencyId: uuid('agency_id')
      .notNull()
      .references(() => agencies.id),
    /** Numéro affiché : « C-045 ». */
    number: text('number').notNull(),
    prefix: char('prefix', { length: 1 }).notNull(),
    seq: integer('seq').notNull(),
    serviceDay: date('service_day', { mode: 'string' }).notNull(),
    /** Service où se trouve le ticket (change lors d'un transfert). */
    serviceId: uuid('service_id')
      .notNull()
      .references(() => services.id),
    priority: text('priority')
      .$type<TicketPriority>()
      .notNull()
      .default('NORMAL'),
    status: text('status').$type<TicketStatus>().notNull().default('WAITING'),
    channel: text('channel').$type<Channel>().notNull().default('KIOSK'),
    language: text('language').$type<Language>().notNull().default('fr'),
    /** Téléphone (réservation, SMS) : jamais affiché à l'écran. */
    phone: text('phone'),
    callCount: integer('call_count').notNull().default(0),
    counterId: uuid('counter_id').references(() => counters.id),
    agentId: uuid('agent_id').references(() => users.id),
    /** Agent à qui le ticket est proposé, et fin du délai de réponse (30 s). */
    offeredToUserId: uuid('offered_to_user_id').references(() => users.id),
    offerExpiresAt: ts('offer_expires_at'),
    /** Agents ayant refusé ou ignoré ce ticket à l'étape en cours : on ne le leur repropose pas. */
    declinedBy: uuid('declined_by')
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    createdAt: createdAt(),
    calledAt: ts('called_at'),
    servingAt: ts('serving_at'),
    closedAt: ts('closed_at'),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('tickets_number_uq').on(
      t.agencyId,
      t.serviceDay,
      t.prefix,
      t.seq,
    ),
    index('tickets_queue_idx').on(t.agencyId, t.status, t.serviceId),
  ],
);

/** Passage d'un ticket dans un service : un ticket hospitalier en a plusieurs. */
export const ticketSteps = pgTable(
  'ticket_steps',
  {
    id: uuid('id').primaryKey(),
    ticketId: uuid('ticket_id')
      .notNull()
      .references(() => tickets.id),
    serviceId: uuid('service_id')
      .notNull()
      .references(() => services.id),
    stepOrder: integer('step_order').notNull(),
    counterId: uuid('counter_id').references(() => counters.id),
    agentId: uuid('agent_id').references(() => users.id),
    enteredAt: ts('entered_at').notNull().defaultNow(),
    calledAt: ts('called_at'),
    servingAt: ts('serving_at'),
    closedAt: ts('closed_at'),
    /** DONE, TRANSFERRED, CANCELLED, NO_SHOW ; null tant que l'étape est en cours. */
    outcome: text('outcome'),
  },
  (t) => [uniqueIndex('ticket_steps_order_uq').on(t.ticketId, t.stepOrder)],
);

/** Journal append-only de tout ce qui arrive à un ticket : 100 % des passages tracés. */
export const ticketEvents = pgTable(
  'ticket_events',
  {
    id: uuid('id').primaryKey(),
    ticketId: uuid('ticket_id')
      .notNull()
      .references(() => tickets.id),
    type: text('type').notNull(),
    fromStatus: text('from_status').$type<TicketStatus>(),
    toStatus: text('to_status').$type<TicketStatus>().notNull(),
    actorUserId: uuid('actor_user_id').references(() => users.id),
    counterId: uuid('counter_id').references(() => counters.id),
    reasonId: uuid('reason_id').references(() => rejectReasons.id),
    comment: text('comment'),
    payload: jsonb('payload').$type<Record<string, unknown>>(),
    at: ts('at').notNull().defaultNow(),
  },
  (t) => [index('ticket_events_ticket_idx').on(t.ticketId, t.at)],
);

/** Équipements de l'agence : borne, imprimante, écrans… (slide 12). */
export const devices = pgTable(
  'devices',
  {
    id: uuid('id').primaryKey(),
    agencyId: uuid('agency_id')
      .notNull()
      .references(() => agencies.id),
    type: text('type').$type<DeviceType>().notNull(),
    name: text('name').notNull(),
    /** Empreinte du jeton d'appairage de l'équipement. */
    tokenHash: text('token_hash').notNull(),
    lastSeenAt: ts('last_seen_at'),
    state: jsonb('state').$type<Record<string, unknown>>(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('devices_token_hash_uq').on(t.tokenHash),
    index('devices_agency_idx').on(t.agencyId),
  ],
);

/** Journal d'audit des actions d'administration (slide 14). */
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id),
    actorUserId: uuid('actor_user_id').references(() => users.id),
    action: text('action').notNull(),
    entity: text('entity').notNull(),
    entityId: text('entity_id'),
    data: jsonb('data').$type<Record<string, unknown>>(),
    ip: text('ip'),
    at: ts('at').notNull().defaultNow(),
  },
  (t) => [index('audit_logs_at_idx').on(t.at)],
);

/** Événements à envoyer au cloud dès qu'Internet est disponible (synchronisation). */
export const outbox = pgTable(
  'outbox',
  {
    id: uuid('id').primaryKey(),
    aggregateType: text('aggregate_type').notNull(),
    aggregateId: text('aggregate_id').notNull(),
    eventType: text('event_type').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    createdAt: createdAt(),
    syncedAt: ts('synced_at'),
    attempts: integer('attempts').notNull().default(0),
  },
  (t) => [index('outbox_pending_idx').on(t.syncedAt, t.createdAt)],
);

/**
 * Serveur central : agences autorisées à envoyer leur activité, une ligne par agence.
 * Pas de clé étrangère : l'agence et son client n'existent dans le cloud qu'après le premier envoi.
 */
export const syncCredentials = pgTable(
  'sync_credentials',
  {
    agencyId: uuid('agency_id').primaryKey(),
    organizationId: uuid('organization_id').notNull(),
    /** Empreinte SHA-256 du jeton de synchronisation, montré une seule fois. */
    tokenHash: text('token_hash').notNull(),
    createdAt: createdAt(),
    lastSyncAt: ts('last_sync_at'),
  },
  (t) => [uniqueIndex('sync_credentials_token_hash_uq').on(t.tokenHash)],
);

/**
 * Sessions du personnel. Le navigateur ne garde qu'un cookie HttpOnly ; la base garde son
 * empreinte SHA-256 (`id`) : une session se révoque en supprimant la ligne.
 */
export const sessions = pgTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
    expiresAt: ts('expires_at').notNull(),
    lastSeenAt: ts('last_seen_at').notNull().defaultNow(),
    ip: text('ip'),
    userAgent: text('user_agent'),
  },
  (t) => [index('sessions_user_idx').on(t.userId), index('sessions_expires_idx').on(t.expiresAt)],
);

/**
 * Connexions en attente du code envoyé par e-mail. `id` = empreinte du défi remis au navigateur ;
 * `codeHash` = empreinte de (défi + code) : sans le défi, la base ne permet pas de retrouver le code.
 */
export const loginChallenges = pgTable(
  'login_challenges',
  {
    id: text('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    codeHash: text('code_hash').notNull(),
    attempts: integer('attempts').notNull().default(0),
    sends: integer('sends').notNull().default(1),
    lastSentAt: ts('last_sent_at').notNull().defaultNow(),
    expiresAt: ts('expires_at').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('login_challenges_user_idx').on(t.userId)],
);

/** Postes de confiance : plus de code pendant `OTP_TRUST_DAYS` (cookie `qms_trusted`, empreinte en base). */
export const trustedDevices = pgTable(
  'trusted_devices',
  {
    id: text('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
    expiresAt: ts('expires_at').notNull(),
    lastUsedAt: ts('last_used_at').notNull().defaultNow(),
    userAgent: text('user_agent'),
  },
  (t) => [index('trusted_devices_user_idx').on(t.userId)],
);

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' });

/** Photo d'un agent (écran de guichet). Reste sur le serveur de l'agence : jamais synchronisée. */
export const userPhotos = pgTable('user_photos', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  mime: text('mime').notNull(),
  data: bytea('data').notNull(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

/**
 * Pièces du dossier d'un client (registre du commerce, contrat…), déposées par l'éditeur : une par
 * code de la liste du secteur (packages/shared/src/client-documents.ts). PDF, JPEG ou PNG de 5 Mo au
 * plus. Jamais synchronisées : elles restent sur le serveur où le client a été créé.
 */
export const clientDocuments = pgTable(
  'client_documents',
  {
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    code: text('code').notNull(),
    filename: text('filename').notNull(),
    mime: text('mime').notNull(),
    size: integer('size').notNull(),
    data: bytea('data').notNull(),
    uploadedAt: ts('uploaded_at').notNull().defaultNow(),
    uploadedBy: uuid('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.code] })],
);

/**
 * Visites (slides 7 et 8) : rendez-vous annoncé par un membre du personnel (l'hôte), ou visiteur
 * arrivé sans rendez-vous. Le code de la carte (QR) et le jeton du lien de réponse envoyé à l'hôte
 * ne sont gardés qu'en empreinte SHA-256.
 */
export const visits = pgTable(
  'visits',
  {
    id: uuid('id').primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    agencyId: uuid('agency_id')
      .notNull()
      .references(() => agencies.id),
    hostUserId: uuid('host_user_id')
      .notNull()
      .references(() => users.id),
    kind: text('kind').$type<VisitKind>().notNull(),
    status: text('status').$type<VisitStatus>().notNull().default('EXPECTED'),
    visitorName: text('visitor_name').notNull(),
    visitorPhone: text('visitor_phone').notNull(),
    visitorEmail: text('visitor_email'),
    purpose: text('purpose').notNull(),
    /** Heure prévue (rendez-vous annoncé) ; nulle pour un visiteur sans rendez-vous. */
    scheduledAt: ts('scheduled_at'),
    /** Jour de la visite dans le fuseau de l'agence : le code n'est valable que ce jour-là. */
    visitDay: date('visit_day', { mode: 'string' }).notNull(),
    codeHash: text('code_hash'),
    answerTokenHash: text('answer_token_hash'),
    /** Lien du rappel envoyé à l'hôte : le lien du premier e-mail reste valable. */
    reminderTokenHash: text('reminder_token_hash'),
    /** Adresse de la plateforme vue à l'arrivée, pour les liens du rappel (sans `PUBLIC_URL`). */
    linkBaseUrl: text('link_base_url'),
    arrivedAt: ts('arrived_at'),
    waitUntil: ts('wait_until'),
    answeredAt: ts('answered_at'),
    answerComment: text('answer_comment'),
    reminderSentAt: ts('reminder_sent_at'),
    escalatedAt: ts('escalated_at'),
    leftAt: ts('left_at'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('visits_code_uq').on(t.codeHash),
    uniqueIndex('visits_answer_token_uq').on(t.answerTokenHash),
    uniqueIndex('visits_reminder_token_uq').on(t.reminderTokenHash),
    index('visits_agency_day_idx').on(t.agencyId, t.visitDay),
    index('visits_host_idx').on(t.hostUserId, t.visitDay),
  ],
);

/**
 * Messagerie du personnel sur la plateforme : copie des alertes envoyées par e-mail (visiteur à
 * l'accueil, relance…), avec la visite concernée pour répondre directement.
 */
export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    visitId: uuid('visit_id').references(() => visits.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    createdAt: createdAt(),
    readAt: ts('read_at'),
  },
  (t) => [index('notifications_user_idx').on(t.userId, t.createdAt)],
);
