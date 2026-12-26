import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { Api } from '../../core/api';
import { apiMessage } from '../../core/auth.store';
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
  private readonly resize = inject(PHOTO_RESIZER);
  protected readonly store = inject(ProfileStore);
  protected readonly p = this.store.profile;
  protected readonly roleLabels = ROLE_LABELS;

  // Informations
  protected readonly fullName = signal('');
  protected readonly savingName = signal(false);
  protected readonly nameMsg = signal<{ ok: boolean; text: string } | null>(null);
  protected readonly nameChanged = computed(() => {
    const v = this.fullName().trim();
    return v.length >= 2 && v !== this.p()?.fullName;
  });

  // Photo
  protected readonly photoBusy = signal(false);
  protected readonly photoMsg = signal<{ ok: boolean; text: string } | null>(null);

  // Mot de passe
  protected readonly current = signal('');
  protected readonly next = signal('');
  protected readonly confirm = signal('');
  protected readonly reveal = signal(false);
  protected readonly savingPw = signal(false);
  protected readonly pwMsg = signal<{ ok: boolean; text: string } | null>(null);
  protected readonly score = computed(() => strength(this.next()));
  protected readonly scoreLabel = computed(() => STRENGTH_LABELS[this.score()]);
  protected readonly mismatch = computed(() => !!this.confirm() && this.confirm() !== this.next());
  protected readonly pwValid = computed(
    () => !!this.current() && this.next().length >= 8 && this.next() === this.confirm(),
  );

  // Appareils
  protected readonly sessions = signal<SessionInfo[]>([]);
  protected readonly sessionsLoading = signal(true);
  protected readonly sessionsMsg = signal<{ ok: boolean; text: string } | null>(null);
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
    this.nameMsg.set(null);
    try {
      const updated = await this.api.updateProfile(this.fullName().trim());
      this.store.set(updated);
      this.fullName.set(updated.fullName);
      this.nameMsg.set({ ok: true, text: 'Nom enregistré.' });
    } catch (e) {
      this.nameMsg.set({ ok: false, text: apiMessage(e) });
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
    this.photoMsg.set(null);
    try {
      await this.api.setUserPhoto('me', await this.resize(file));
      await this.store.load();
      this.photoMsg.set({ ok: true, text: 'Photo enregistrée.' });
    } catch (err) {
      this.photoMsg.set({ ok: false, text: apiMessage(err) });
    } finally {
      this.photoBusy.set(false);
    }
  }

  protected async removePhoto(): Promise<void> {
    this.photoBusy.set(true);
    this.photoMsg.set(null);
    try {
      await this.api.removeUserPhoto('me');
      await this.store.load();
      this.photoMsg.set({ ok: true, text: 'Photo retirée.' });
    } catch (err) {
      this.photoMsg.set({ ok: false, text: apiMessage(err) });
    } finally {
      this.photoBusy.set(false);
    }
  }

  protected async changePassword(): Promise<void> {
    if (!this.pwValid() || this.savingPw()) return;
    this.savingPw.set(true);
    this.pwMsg.set(null);
    try {
      await this.api.changePassword(this.current(), this.next());
      this.current.set('');
      this.next.set('');
      this.confirm.set('');
      this.pwMsg.set({ ok: true, text: 'Mot de passe changé. Vos autres appareils ont été déconnectés.' });
      await this.loadSessions();
    } catch (e) {
      this.pwMsg.set({ ok: false, text: apiMessage(e) });
    } finally {
      this.savingPw.set(false);
    }
  }

  private async loadSessions(): Promise<void> {
    try {
      this.sessions.set(await this.api.mySessions());
    } catch (e) {
      this.sessionsMsg.set({ ok: false, text: apiMessage(e) });
    } finally {
      this.sessionsLoading.set(false);
    }
  }

  protected async closeSession(s: SessionInfo): Promise<void> {
    this.closing.set(s.id);
    this.sessionsMsg.set(null);
    try {
      await this.api.closeSession(s.id);
      this.sessions.update((list) => list.filter((x) => x.id !== s.id));
      this.sessionsMsg.set({ ok: true, text: `${describeDevice(s.userAgent).label} : déconnecté.` });
    } catch (e) {
      this.sessionsMsg.set({ ok: false, text: apiMessage(e) });
    } finally {
      this.closing.set(null);
    }
  }

  protected async closeOthers(): Promise<void> {
    this.closing.set('others');
    this.sessionsMsg.set(null);
    try {
      const { closed } = await this.api.closeOtherSessions();
      this.sessions.update((list) => list.filter((x) => x.current));
      this.sessionsMsg.set({ ok: true, text: closed > 1 ? `${closed} appareils déconnectés.` : 'Appareil déconnecté.' });
    } catch (e) {
      this.sessionsMsg.set({ ok: false, text: apiMessage(e) });
    } finally {
      this.closing.set(null);
    }
  }
}
