import { inject, Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import type { Language, RejectOutcome, TicketPriority, UiLanguage, VisitAnswer } from '@qms/shared';
import type { AgentDesk, ClientDocumentFile, CreatedAgency, Agency, Client, Counter, CounterDisplayState, Dashboard, Device, DisplayState, Health, KioskConfig, KioskVisit, NewService, NewVisit, NewWalkIn, Visit, VisitAnswerPage, VisitHost, VisitNotification, PlatformSettings, Profile, ProvisionRequest, Sector, SectorInput, ProvisionResult, RejectReason, ServiceAdmin, SessionInfo, SyncStatus, SyncedAgency, Ticket, TicketReceipt, User } from './models';

/** Client de l'API du serveur local. Chaque méthode renvoie une promesse. */
@Injectable({ providedIn: 'root' })
export class Api {
  private readonly http = inject(HttpClient);
  private get = <T>(url: string, params?: Record<string, string>) =>
    firstValueFrom(this.http.get<T>(url, { params: params ? new HttpParams({ fromObject: params }) : undefined }));
  private post = <T>(url: string, body: unknown = {}) => firstValueFrom(this.http.post<T>(url, body));
  private patch = <T>(url: string, body: unknown) => firstValueFrom(this.http.patch<T>(url, body));
  private put = <T>(url: string, body: unknown) => firstValueFrom(this.http.put<T>(url, body));
  private del = <T>(url: string) => firstValueFrom(this.http.delete<T>(url));

  // Mon profil
  profile = () => this.get<Profile>('/api/me');
  updateProfile = (fullName: string) => this.patch<Profile>('/api/me', { fullName });
  setLanguage = (language: UiLanguage) => this.put<Profile>('/api/me/language', { language });
  changePassword = (currentPassword: string, newPassword: string) =>
    this.post<void>('/api/me/password', { currentPassword, newPassword });
  mySessions = () => this.get<SessionInfo[]>('/api/me/sessions');
  closeSession = (id: string) => this.del<void>(`/api/me/sessions/${id}`);
  closeOtherSessions = () => this.del<{ closed: number }>('/api/me/sessions');

  // Mes visiteurs (slides 7 et 8)
  myVisits = () => this.get<Visit[]>('/api/visits/mine');
  /** La carte (code et QR code) part à l'e-mail du visiteur ; e-mail non parti : 502, rien n'est créé. */
  inviteVisit = (body: NewVisit) => this.post<Visit & { cardSentTo: string }>('/api/visits', body);
  cancelVisit = (id: string) => this.post<Visit>(`/api/visits/${id}/cancel`);
  answerVisit = (id: string, body: { answer: VisitAnswer; waitMinutes?: number; comment?: string }) =>
    this.post<Visit>(`/api/visits/${id}/answer`, body);
  myNotifications = () => this.get<VisitNotification[]>('/api/me/notifications');
  readNotification = (id: string) => this.post<void>(`/api/me/notifications/${id}/read`);
  // Accueil des visiteurs (accueil, chef d'agence, administrateur, direction)
  agencyVisits = (agencyId: string) => this.get<Visit[]>(`/api/agencies/${agencyId}/visits`);
  deskHosts = (agencyId: string) => this.get<VisitHost[]>(`/api/agencies/${agencyId}/visits/hosts`);
  deskCheckIn = (agencyId: string, code: string) => this.post<Visit>(`/api/agencies/${agencyId}/visits/check-in`, { code });
  deskWalkIn = (agencyId: string, body: NewWalkIn) => this.post<Visit>(`/api/agencies/${agencyId}/visits/walk-in`, body);
  visitLeft = (id: string) => this.post<Visit>(`/api/visits/${id}/leave`);
  // Lien personnel de l'e-mail de l'hôte (public)
  visitByToken = (token: string) => this.get<VisitAnswerPage>(`/api/visits/by-token/${encodeURIComponent(token)}`);
  answerVisitByToken = (token: string, body: { answer: VisitAnswer; waitMinutes?: number; comment?: string }) =>
    this.post<VisitAnswerPage>(`/api/visits/by-token/${encodeURIComponent(token)}/answer`, body);

  // Borne et affichages
  kiosk = (agencyId: string) => this.get<KioskConfig>(`/api/agencies/${agencyId}/kiosk`);
  takeTicket = (agencyId: string, body: { serviceId: string; priority?: TicketPriority; language?: Language }) =>
    this.post<TicketReceipt>(`/api/agencies/${agencyId}/tickets`, body);
  /** Rendez-vous : code de la carte (QR code lu ou tapé) ; la personne visitée est prévenue. */
  kioskVisitCheckIn = (agencyId: string, code: string) =>
    this.post<KioskVisit>(`/api/agencies/${agencyId}/kiosk/visits/check-in`, { code });
  /** Sans rendez-vous : personnes que le visiteur peut demander (noms seulement). */
  kioskHosts = (agencyId: string) => this.get<VisitHost[]>(`/api/agencies/${agencyId}/kiosk/hosts`);
  /** Sans rendez-vous : la personne demandée est prévenue et répond ; l'accueil transmet. */
  kioskWalkIn = (agencyId: string, body: NewWalkIn) =>
    this.post<KioskVisit>(`/api/agencies/${agencyId}/kiosk/visits/walk-in`, body);
  display = (agencyId: string) => this.get<DisplayState>(`/api/agencies/${agencyId}/display`);
  /** Couleurs du client de l'agence (borne, écrans) ; `color` null : celles de la plateforme. */
  agencyBrand = (agencyId: string) => this.get<{ color: string | null; accent: string | null }>(`/api/agencies/${agencyId}/brand`);
  counterDisplay = (agencyId: string, counterId: string) =>
    this.get<CounterDisplayState>(`/api/agencies/${agencyId}/counters/${counterId}/display`);

  // Poste agent
  services = (agencyId: string) => this.get<ServiceAdmin[]>(`/api/agencies/${agencyId}/services`);
  counters = (agencyId: string) => this.get<Counter[]>(`/api/agencies/${agencyId}/counters`);
  openCounter = (id: string) => this.post<Counter>(`/api/counters/${id}/open`);
  pauseCounter = (id: string) => this.post<Counter>(`/api/counters/${id}/pause`);
  closeCounter = (id: string) => this.post<Counter>(`/api/counters/${id}/close`);
  currentTicket = async () => (await this.get<Ticket | null>('/api/agent/current')) || null;
  agentDesk = () => this.get<AgentDesk>('/api/agent/desk');
  rejectReasons = (agencyId: string) => this.get<RejectReason[]>(`/api/agencies/${agencyId}/reject-reasons`);
  accept = (id: string) => this.post<Ticket>(`/api/tickets/${id}/accept`);
  reject = (id: string, body: { comment: string; reasonId?: string; outcome?: RejectOutcome; targetServiceId?: string }) =>
    this.post<Ticket>(`/api/tickets/${id}/reject`, body);
  recall = (id: string) => this.post<Ticket>(`/api/tickets/${id}/recall`);
  start = (id: string) => this.post<Ticket>(`/api/tickets/${id}/start`);
  close = (id: string) => this.post<Ticket>(`/api/tickets/${id}/close`);
  noShow = (id: string) => this.post<Ticket>(`/api/tickets/${id}/no-show`);
  transfer = (id: string, targetServiceId: string) => this.post<Ticket>(`/api/tickets/${id}/transfer`, { targetServiceId });
  hold = (id: string, comment?: string) => this.post<Ticket>(`/api/tickets/${id}/hold`, comment ? { comment } : {});
  requeue = (id: string) => this.post<Ticket>(`/api/tickets/${id}/requeue`);
  cancel = (id: string, comment: string) => this.post<Ticket>(`/api/tickets/${id}/cancel`, { comment });

  // Supervision
  agencies = () => this.get<Agency[]>('/api/agencies');
  queue = (agencyId: string) => this.get<Ticket[]>(`/api/agencies/${agencyId}/queue`);
  dashboard = (agencyId: string) => this.get<Dashboard>(`/api/agencies/${agencyId}/dashboard`);
  devices = (agencyId: string) => this.get<Device[]>(`/api/agencies/${agencyId}/devices`);
  syncStatus = () => this.get<SyncStatus>('/api/sync/status');
  reportUrl = (agencyId: string, from: string, to: string, format: 'xlsx' | 'pdf') =>
    `/api/agencies/${agencyId}/reports?from=${from}&to=${to}&format=${format}`;
  reportFile = (agencyId: string, from: string, to: string, format: 'xlsx' | 'pdf') =>
    firstValueFrom(this.http.get(this.reportUrl(agencyId, from, to, format), { responseType: 'blob' }));

  // Clients (super-administrateur)
  health = () => this.get<Health>('/api/health');
  clients = () => this.get<Client[]>('/api/organizations');
  /** Formulaire multipart : champs du client et un fichier par pièce, nommé par son code. */
  provisionClient = (body: ProvisionRequest) => {
    const form = new FormData();
    form.set('organizationName', body.organizationName);
    form.set('sector', body.sector);
    form.set('admin[email]', body.admin.email);
    form.set('admin[fullName]', body.admin.fullName);
    if (body.brandColor) form.set('brandColor', body.brandColor);
    if (body.brandColor && body.accentColor) form.set('accentColor', body.accentColor);
    for (const [code, file] of Object.entries(body.files)) form.append(code, file, file.name);
    return this.post<ProvisionResult>('/api/organizations', form);
  };
  /** Adresse de téléchargement d'une pièce du dossier (ouverte dans un nouvel onglet). */
  clientDocumentUrl = (organizationId: string, code: string) =>
    `/api/organizations/${organizationId}/documents/${encodeURIComponent(code)}`;
  /** Dépose ou remplace le fichier d'une pièce. */
  uploadClientDocument = (organizationId: string, code: string, file: File) => {
    const form = new FormData();
    form.set('file', file, file.name);
    return this.put<ClientDocumentFile>(this.clientDocumentUrl(organizationId, code), form);
  };
  /** Retire une pièce conseillée. */
  removeClientDocument = (organizationId: string, code: string) => this.del<void>(this.clientDocumentUrl(organizationId, code));
  /** Par l'administrateur du client : une nouvelle agence (services du modèle, guichets). */
  addAgency = (organizationId: string, body: { agencyCode: string; agencyName: string; counterCount: number }) =>
    this.post<CreatedAgency>(`/api/organizations/${organizationId}/agencies`, body);
  /** Couleurs d'un client (null : celles de la plateforme). */
  updateClientBrand = (organizationId: string, body: { brandColor: string | null; accentColor: string | null }) =>
    this.patch<{ brandColor: string | null; accentColor: string | null }>(`/api/organizations/${organizationId}/brand`, body);
  // Secteurs d'activité (éditeur)
  sectors = () => this.get<Sector[]>('/api/sectors');
  createSector = (body: SectorInput) => this.post<Sector>('/api/sectors', body);
  updateSector = (code: string, body: Partial<SectorInput> & { active?: boolean }) =>
    this.patch<Sector>(`/api/sectors/${encodeURIComponent(code)}`, body);
  removeSector = (code: string) => this.del<void>(`/api/sectors/${encodeURIComponent(code)}`);
  /** Réglages de la plateforme (éditeur). */
  platformSettings = () => this.get<PlatformSettings>('/api/platform/settings');
  /** E-mail de test envoyé à l'éditeur connecté. */
  sendTestEmail = () => this.post<{ sentTo: string }>('/api/platform/test-email');
  syncAgencies = () => this.get<SyncedAgency[]>('/api/sync/agencies');
  issueSyncToken = (organizationId: string, agencyId: string) =>
    this.post<{ token: string }>('/api/sync/credentials', { organizationId, agencyId });

  // Administration
  users = () => this.get<User[]>('/api/users');
  /** Le mot de passe est généré par le serveur et envoyé au titulaire avec le lien de connexion. */
  createUser = (body: { email: string; fullName: string; roles: string[]; agencyId?: string }) =>
    this.post<User & { accessSentTo: string }>('/api/users', body);
  updateUser = (id: string, body: Partial<Pick<User, 'fullName' | 'roles' | 'agencyId' | 'active'>>) =>
    this.patch<User>(`/api/users/${id}`, body);
  /** Nouveau mot de passe généré et envoyé par e-mail au titulaire. */
  /** Adresse corrigée : un nouvel accès part vers elle (l'ancienne ne connecte plus). */
  changeEmail = (id: string, email: string) => this.post<User & { accessSentTo: string }>(`/api/users/${id}/email`, { email });
  resetPassword = (id: string) => this.post<{ ok: true; accessSentTo: string }>(`/api/users/${id}/reset-password`, {});
  updateService = (id: string, body: Partial<Omit<ServiceAdmin, 'id' | 'agencyId' | 'prefix'>>) =>
    this.patch<ServiceAdmin>(`/api/services/${id}`, body);
  createService = (agencyId: string, body: NewService) => this.post<ServiceAdmin>(`/api/agencies/${agencyId}/services`, body);
  removeService = (id: string) => this.del<void>(`/api/services/${id}`);
  setCounterServices = (id: string, serviceIds: string[]) => this.put<Counter>(`/api/counters/${id}/services`, { serviceIds });
  addRejectReason = (organizationId: string, label: string) =>
    this.post<RejectReason>(`/api/organizations/${organizationId}/reject-reasons`, { label });
  updateAgency = (id: string, body: Partial<Pick<Agency, 'name' | 'kioskLocked' | 'counterAgentDisplay'>>) =>
    this.patch<Pick<Agency, 'id' | 'name' | 'kioskLocked' | 'counterAgentDisplay'>>(`/api/agencies/${id}`, body);
  setUserPhoto = (id: string, image: string) => this.put<void>(`/api/users/${id}/photo`, { image });
  removeUserPhoto = (id: string) => this.del(`/api/users/${id}/photo`);
  registerDevice = (agencyId: string, type: string, name: string) =>
    this.post<{ device: Device; token: string }>(`/api/agencies/${agencyId}/devices`, { type, name });
  removeDevice = (id: string) => this.del(`/api/devices/${id}`);
}
