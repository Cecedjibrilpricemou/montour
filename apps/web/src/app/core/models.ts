/** Types des réponses de l'API (voir Swagger : /api/docs). */
import type { I18nText, Language, Role, TicketPriority, TicketStatus, UiLanguage, VisitStatus } from '@qms/shared';

export interface User {
  id: string;
  email: string;
  fullName: string;
  roles: Role[];
  organizationId: string | null;
  agencyId: string | null;
  active: boolean;
}

/** Mon profil (GET /api/me). */
export interface Profile {
  id: string;
  email: string;
  fullName: string;
  roles: Role[];
  organizationId: string | null;
  organizationName: string | null;
  agencyId: string | null;
  agencyName: string | null;
  hasPhoto: boolean;
  photoUpdatedAt: string | null;
  createdAt: string;
  /** Couleurs de son client : habillent son espace. Null : celles de la plateforme. */
  brand: BrandColors | null;
  /** Langue de son interface, retrouvée sur tous ses appareils. */
  uiLanguage: UiLanguage;
}

/** Couleurs d'un client pour ses interfaces (`accent` facultatif). */
export interface BrandColors {
  color: string;
  accent: string | null;
}

/** Secteur d'activité (Paramètres → Secteurs). */
export interface Sector {
  code: string;
  label: string;
  plural: string;
  icon: string;
  color: string;
  services: { prefix: string; name: I18nText; icon: string; color: string; avgServiceMinutes: number }[];
  documents: { code: string; label: string; hint: string; required: boolean }[];
  multiStepJourney: boolean;
  priorities: TicketPriority[];
  /** Proposé à la création d'un client. */
  active: boolean;
  /** Fourni avec la plateforme : se désactive, ne se supprime pas. */
  builtIn: boolean;
  clients: number;
}

/** Saisie d'un secteur : nom de service en clair, codes des pièces gardés à la modification. */
export interface SectorInput {
  label: string;
  plural: string;
  icon: string;
  color: string;
  services: { prefix: string; name: string; icon: string; color: string; avgServiceMinutes: number }[];
  documents: { code?: string; label: string; hint: string; required: boolean }[];
  multiStepJourney: boolean;
  priorities: TicketPriority[];
}

/** Un appareil où je suis connecté (GET /api/me/sessions). */
export interface SessionInfo {
  id: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  ip: string | null;
  userAgent: string | null;
  current: boolean;
}

export interface Agency {
  id: string;
  organizationId: string;
  organizationName: string;
  /** Code du secteur (BANK, HOSPITAL, ECOLE…). */
  sector: string;
  code: string;
  name: string;
  kioskLocked: boolean;
  /** Verrouillage imposé par le serveur (plateforme sur Internet) : la case est grisée. */
  kioskLockForced?: boolean;
  /** Écran de guichet : rien, le nom, ou le nom et la photo de l'agent présent. */
  counterAgentDisplay: 'NONE' | 'NAME' | 'NAME_PHOTO';
}

/** Client vu par le super-administrateur : agences, guichets, administrateurs actifs. */
export interface Client {
  id: string;
  name: string;
  sector: string;
  /** Couleurs de sa charte ; null : celles de la plateforme. */
  brandColor: string | null;
  accentColor: string | null;
  createdAt: string;
  agencies: { id: string; code: string; name: string; counters: number }[];
  admins: number;
  /** Dossier : pièces déposées par l'éditeur (codes de CLIENT_DOCUMENTS), sans leur contenu. */
  documents: ClientDocumentFile[];
}

/** Fichier d'une pièce du dossier ; il se télécharge à `/api/organizations/:id/documents/:code`. */
export interface ClientDocumentFile {
  code: string;
  filename: string;
  mime: string;
  size: number;
  uploadedAt: string;
}

/** Nouveau client : son compte et son administrateur (il crée ensuite ses agences). */
export interface ProvisionRequest {
  organizationName: string;
  sector: string;
  admin: { email: string; fullName: string };
  brandColor?: string | null;
  accentColor?: string | null;
  /** Fichier de chaque pièce jointe, par code (toutes les pièces obligatoires du secteur). */
  files: Record<string, File>;
}

export interface ProvisionResult {
  organization: { id: string; name: string; sector: Agency['sector'] };
  admin: { id: string; email: string; fullName: string };
  /** Adresse qui a reçu le lien de connexion et le mot de passe. */
  accessSentTo: string;
}

export interface CreatedAgency {
  agency: { id: string; organizationId: string; code: string; name: string };
}

/** Agence reliée au serveur central ; son nom n'est connu qu'après le premier envoi. */
export interface SyncedAgency {
  agencyId: string;
  organizationId: string;
  agencyName: string | null;
  lastSyncAt: string | null;
}

/** Réglages de la plateforme, lus par l'éditeur (aucun secret). */
export interface PlatformSettings {
  mode: 'agency' | 'cloud';
  publicUrl: string | null;
  mail: { service: 'none' | 'brevo' | 'log'; ready: boolean; senderName: string; senderEmail: string | null };
  loginCode: boolean;
  sessionHours: number;
  kioskLockForced: boolean;
  centralServer: boolean;
  documents: { maxBytes: number; types: string[] };
}

export interface Health {
  status: string;
  database: string;
  mode: 'agency' | 'cloud';
  time: string;
}

export interface KioskService {
  id: string;
  prefix: string;
  name: I18nText;
  icon: string;
  color: string;
  /** Tickets en attente pour ce service, et attente d'un ticket pris maintenant (min). */
  waiting?: number;
  estimatedWaitMinutes?: number;
}

/** Visite (slides 7 et 8) : rendez-vous annoncé par l'hôte, ou visiteur venu sans rendez-vous. */
export interface Visit {
  id: string;
  kind: 'INVITED' | 'WALK_IN';
  status: VisitStatus;
  visitorName: string;
  visitorPhone: string;
  visitorEmail: string | null;
  purpose: string;
  scheduledAt: string | null;
  /** Jour du rendez-vous, AAAA-MM-JJ. */
  visitDay: string;
  agencyId: string;
  agencyName: string;
  hostUserId: string;
  hostName: string;
  arrivedAt: string | null;
  waitUntil: string | null;
  answeredAt: string | null;
  answerComment: string | null;
  escalatedAt: string | null;
  leftAt: string | null;
}

/** Page de réponse ouverte depuis l'e-mail de l'hôte (sans le téléphone du visiteur). */
export interface VisitAnswerPage {
  visitorName: string;
  purpose: string;
  kind: 'INVITED' | 'WALK_IN';
  status: VisitStatus;
  hostName: string;
  /** Langue de l'interface choisie par l'hôte. */
  language?: UiLanguage;
  agencyId: string;
  agencyName: string;
  scheduledAt: string | null;
  arrivedAt: string | null;
  waitUntil: string | null;
  answerComment: string | null;
}

/** Personne qu'un visiteur sans rendez-vous peut demander. */
export interface VisitHost {
  id: string;
  fullName: string;
}

/** Visiteur sans rendez-vous, enregistré par l'accueil. */
export interface NewWalkIn {
  hostUserId: string;
  visitorName: string;
  visitorPhone: string;
  purpose: string;
}

export interface NewVisit {
  agencyId: string;
  visitorName: string;
  visitorPhone: string;
  visitorEmail: string;
  purpose: string;
  /** Date et heure, ISO 8601. */
  scheduledAt: string;
}

/** Message de la plateforme : copie de l'alerte envoyée par e-mail. */
export interface VisitNotification {
  id: string;
  kind: string;
  title: string;
  body: string;
  visitId: string | null;
  createdAt: string;
  readAt: string | null;
}

/** Rendez-vous reconnu à la borne : jamais le téléphone ni le motif. */
export interface KioskVisit {
  visitorName: string;
  hostName: string;
  status: string;
}

export interface KioskConfig {
  agencyId: string;
  agencyName: string;
  services: KioskService[];
  priorities: TicketPriority[];
  languages: Language[];
}

export interface TicketReceipt {
  id: string;
  number: string;
  serviceId: string;
  serviceName: string;
  priority: TicketPriority;
  peopleAhead: number;
  estimatedWaitMinutes: number;
  createdAt: string;
}

export interface Ticket {
  id: string;
  agencyId: string;
  number: string;
  serviceId: string;
  priority: TicketPriority;
  status: TicketStatus;
  language: Language;
  callCount: number;
  counterId: string | null;
  agentId: string | null;
  offeredToUserId: string | null;
  offerExpiresAt: string | null;
  createdAt: string;
  calledAt: string | null;
  servingAt: string | null;
  closedAt: string | null;
}

/** Poste agent : la file des services de son guichet, les prochains, sa journée. */
export interface AgentDesk {
  queue: { serviceId: string; prefix: string; color: string; waiting: number; oldestAt: string | null }[];
  next: { number: string; serviceId: string; priority: TicketPriority; createdAt: string }[];
  servedToday: number;
  /** Durée moyenne de service, en minutes ; null sans client servi. */
  averageMinutes: number | null;
}

export interface Call {
  ticketId: string;
  number: string;
  counterLabel: string;
  /** Dans la langue du ticket. */
  serviceName: string;
  serviceColor?: string;
  /** Langue choisie à la borne : celle de l'annonce et des consignes. */
  language?: string;
  calledAt: string;
  callCount?: number;
}

/** Bandeau du grand écran : personnes en attente par service. */
export interface ServiceWaiting {
  prefix: string;
  color: string;
  count: number;
}

export interface DisplayState {
  current: Call | null;
  recent: Call[];
  agencyName?: string;
  waiting?: ServiceWaiting[];
}

export interface Counter {
  id: string;
  agencyId: string;
  label: string;
  status: 'OPEN' | 'PAUSED' | 'CLOSED';
  currentAgentId: string | null;
  serviceIds: string[];
}

export interface CounterDisplayState {
  label: string;
  status: 'OPEN' | 'PAUSED' | 'CLOSED';
  current: Call | null;
  /** Agent présent, si l'agence l'affiche. */
  agent?: { name: string; photoUrl: string | null } | null;
}

export interface RejectReason {
  id: string;
  label: string;
}

export interface ServiceStats {
  serviceDay?: string;
  serviceId: string;
  prefix: string;
  name: string;
  /** Nom anglais, s'il existe (tableau de bord). */
  nameEn?: string;
  /** Couleur de ligne (tableau de bord). */
  color?: string;
  waiting?: number;
  issued: number;
  served: number;
  noShow: number;
  cancelled: number;
  transferred: number;
  avgWaitMinutes: number;
  avgServiceMinutes: number;
}

export interface AgentStats {
  agentId: string;
  fullName: string;
  served: number;
  rejected: number;
  ignored: number;
  noShow: number;
  avgServiceMinutes: number;
}

export interface Dashboard {
  agencyId: string;
  agencyName: string;
  serviceDay: string;
  generatedAt: string;
  waiting: number;
  inService: number;
  served: number;
  noShow: number;
  cancelled: number;
  avgWaitMinutes: number;
  avgServiceMinutes: number;
  counters: { open: number; paused: number; closed: number };
  services: ServiceStats[];
  agents: AgentStats[];
}

export interface Device {
  id: string;
  agencyId: string;
  type: string;
  name: string;
  lastSeenAt: string | null;
  state: Record<string, unknown> | null;
  online: boolean;
  problems: string[];
}

/** État de l'envoi vers le serveur central (serveur d'agence). */
export interface SyncStatus {
  mode: 'agency' | 'cloud';
  enabled: boolean;
  pending: number;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
}

/** Service ajouté par l'administrateur du client. */
export interface NewService {
  name: I18nText;
  prefix: string;
  icon: string;
  color: string;
  avgServiceMinutes: number;
  dailyQuota: number | null;
  counterIds: string[];
}

export interface ServiceAdmin {
  id: string;
  agencyId: string;
  prefix: string;
  name: I18nText;
  icon: string;
  color: string;
  avgServiceMinutes: number;
  dailyQuota: number | null;
  active: boolean;
  sortOrder: number;
}

/** Connexion en attente du code envoyé par e-mail (réponse 202 de `POST /api/auth/login`). */
export interface OtpChallenge {
  otpRequired: true;
  challenge: string;
  /** Adresse masquée (a***1@banque.gn). */
  email: string;
  expiresAt: string;
  resendInSeconds: number;
  /** Jours sans code si le poste est retenu (0 : option indisponible). */
  trustDays: number;
}
