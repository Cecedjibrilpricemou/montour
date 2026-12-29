import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { normalizePersonName, personNameError } from '@qms/shared';
import { Api } from '../../core/api';
import { apiMessage } from '../../core/auth.store';
import { Toaster } from '../../core/toast';
import type { SessionInfo } from '../../core/models';
import { ProfileStore, ROLE_LABELS } from '../../core/profile.store';
import { Icon } from '../../ui/icon';
import { PHOTO_RESIZER } from '../../ui/photo';

/** Navigateur et système lisibles à partir de l'en-tête User-Agent (sans dépendance). */
export function describeDevice(ua: string | null): { label: string; mobile: boolean } {
  if (!ua) return { label: 'Appareil inconnu', mobile: false };
  const browser = /Electron\//.test(ua)
    ? 'Borne QMS'
    : /Edg\//.test(ua)
      ? 'Edge'
      : /OPR\//.test(ua)
        ? 'Opera'
        : /Firefox\//.test(ua)
          ? 'Firefox'
          : /Chrome\//.test(ua)
            ? 'Chrome'
            : /Safari\//.test(ua)
              ? 'Safari'
              : null;
  const os = /Android/.test(ua)
    ? 'Android'
    : /iPhone|iPad|iPod/.test(ua)
      ? 'iPhone ou iPad'
      : /Windows/.test(ua)
        ? 'Windows'
        : /Mac OS X|Macintosh/.test(ua)
          ? 'Mac'
          : /Linux/.test(ua)
            ? 'Linux'
            : null;
  const label = browser && os ? `${browser} sur ${os}` : (browser ?? os ?? ua.slice(0, 60));
  return { label, mobile: /Android|iPhone|iPad|iPod|Mobile/.test(ua) };
}

/** « à l'instant », « il y a 5 min », « il y a 3 h », sinon la date. */
export function since(iso: string, now = Date.now()): string {
  const min = Math.round((now - Date.parse(iso)) / 60_000);
  if (min < 1) return 'à l’instant';
  if (min < 60) return `il y a ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `il y a ${h} h`;
  return new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
}

/** Adresse réseau lisible : « Ce poste » pour la machine locale, IPv4 sans le préfixe IPv6. */
export function ipLabel(ip: string | null): string {
  if (!ip) return 'Adresse inconnue';
  const v4 = ip.replace(/^::ffff:/, '');
  return v4 === '::1' || v4.startsWith('127.') ? 'Ce poste' : v4;
}

/** Solidité indicative d'un mot de passe : 0 (trop court) à 4. */
export function strength(pw: string): number {
  if (pw.length < 8) return 0;
  let score = 1;
  if (pw.length >= 12) score++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) score++;
  return Math.min(score, 4);
}
const STRENGTH_LABELS = ['Trop court', 'Faible', 'Moyen', 'Bon', 'Excellent'];

/**
 * « Mon profil » : identité (photo, nom, e-mail, rôles, agence), nom modifiable, mot de passe,
 * appareils connectés. L'e-mail et les rôles se changent auprès de l'administrateur.
 */
@Component({
  selector: 'app-profile',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  templateUrl: './profile.page.html',
  styleUrl: './profile.page.scss',
})
export class ProfilePage implements OnInit {
  private readonly api = inject(Api);
  private readonly toast = inject(Toaster);
  private readonly resize = inject(PHOTO_RESIZER);
  protected readonly store = inject(ProfileStore);
  protected readonly p = this.store.profile;
  protected readonly roleLabels = ROLE_LABELS;

  // Informations
  protected readonly fullName = signal('');
  protected readonly savingName = signal(false);
  /** Message affiché dès que le nom saisi diffère de l'actuel et ne respecte pas la règle. */
  protected readonly nameError = computed(() => {
    const v = normalizePersonName(this.fullName());
    return v === this.p()?.fullName ? null : personNameError(v);
  });
  protected readonly nameChanged = computed(() => {
    const v = normalizePersonName(this.fullName());
    return personNameError(v) === null && v !== this.p()?.fullName;
  });

  // Photo
  protected readonly photoBusy = signal(false);

  // Mot de passe
  protected readonly current = signal('');
  protected readonly next = signal('');
  protected readonly confirm = signal('');
  protected readonly reveal = signal(false);
  protected readonly savingPw = signal(false);
  protected readonly score = computed(() => strength(this.next()));
  protected readonly scoreLabel = computed(() => STRENGTH_LABELS[this.score()]);
  protected readonly mismatch = computed(() => !!this.confirm() && this.confirm() !== this.next());
  protected readonly pwValid = computed(
    () => !!this.current() && this.next().length >= 8 && this.next() === this.confirm(),
  );

  // Appareils
  protected readonly sessions = signal<SessionInfo[]>([]);
  protected readonly sessionsLoading = signal(true);
  /** Liste des appareils impossible à charger : reste affiché dans la page. */
  protected readonly sessionsError = signal<string | null>(null);
  protected readonly closing = signal<string | null>(null);
  protected readonly others = computed(() => this.sessions().filter((s) => !s.current).length);
  protected readonly describe = describeDevice;
  protected readonly since = since;
  protected readonly ipLabel = ipLabel;
  protected day(iso: string): string {
    return new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  }

  async ngOnInit(): Promise<void> {
    if (!this.p()) await this.store.load();
    this.fullName.set(this.p()?.fullName ?? '');
    await this.loadSessions();
  }

  protected val(e: Event): string {
    return (e.target as HTMLInputElement).value;
  }

  protected async saveName(): Promise<void> {
    if (!this.nameChanged() || this.savingName()) return;
    this.savingName.set(true);
    try {
      const updated = await this.api.updateProfile(normalizePersonName(this.fullName()));
      this.store.set(updated);
      this.fullName.set(updated.fullName);
      this.toast.success('Nom enregistré', `Vous apparaissez désormais sous le nom « ${updated.fullName} ».`);
    } catch (e) {
      this.toast.failure('Nom non enregistré', e);
    } finally {
      this.savingName.set(false);
    }
  }

  protected async pickPhoto(e: Event): Promise<void> {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.photoBusy.set(true);
    try {
      await this.api.setUserPhoto('me', await this.resize(file));
      await this.store.load();
      this.toast.success('Photo enregistrée', 'Elle apparaît dans votre compte et, si votre agence l’a choisi, sur l’écran de votre guichet.');
    } catch (err) {
      this.toast.failure('Photo non enregistrée', err);
    } finally {
      this.photoBusy.set(false);
    }
  }

  protected async removePhoto(): Promise<void> {
    this.photoBusy.set(true);
    try {
      await this.api.removeUserPhoto('me');
      await this.store.load();
      this.toast.success('Photo retirée', 'Vos initiales la remplacent.');
    } catch (err) {
      this.toast.failure('Photo non retirée', err);
    } finally {
      this.photoBusy.set(false);
    }
  }

  protected async changePassword(): Promise<void> {
    if (!this.pwValid() || this.savingPw()) return;
    this.savingPw.set(true);
    try {
      await this.api.changePassword(this.current(), this.next());
      this.current.set('');
      this.next.set('');
      this.confirm.set('');
      this.toast.success('Mot de passe changé', 'Vos autres appareils ont été déconnectés ; cet appareil reste connecté.');
      await this.loadSessions();
    } catch (e) {
      this.toast.failure('Mot de passe non changé', e);
    } finally {
      this.savingPw.set(false);
    }
  }

  private async loadSessions(): Promise<void> {
    try {
      this.sessions.set(await this.api.mySessions());
    } catch (e) {
      this.sessionsError.set(apiMessage(e));
    } finally {
      this.sessionsLoading.set(false);
    }
  }

  protected async closeSession(s: SessionInfo): Promise<void> {
    this.closing.set(s.id);
    try {
      await this.api.closeSession(s.id);
      this.sessions.update((list) => list.filter((x) => x.id !== s.id));
      this.toast.success(`${describeDevice(s.userAgent).label} déconnecté`, 'Il devra se reconnecter avec votre mot de passe.');
    } catch (e) {
      this.toast.failure('Appareil non déconnecté', e);
    } finally {
      this.closing.set(null);
    }
  }

  protected async closeOthers(): Promise<void> {
    this.closing.set('others');
    try {
      const { closed } = await this.api.closeOtherSessions();
      this.sessions.update((list) => list.filter((x) => x.current));
      this.toast.success(
        closed > 1 ? `${closed} appareils déconnectés` : closed === 1 ? 'Un appareil déconnecté' : 'Aucun autre appareil connecté',
        'Seul cet appareil reste connecté à votre compte.',
      );
    } catch (e) {
      this.toast.failure('Appareils non déconnectés', e);
    } finally {
      this.closing.set(null);
    }
  }
}
