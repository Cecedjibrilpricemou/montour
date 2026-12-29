import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { normalizePersonName, personNameError } from '@qms/shared';
import { Api } from '../../core/api';
import { apiMessage } from '../../core/auth.store';
import { Toaster } from '../../core/toast';
import type { SessionInfo } from '../../core/models';
import { I18n, translateFr, type I18nKey, type Translate } from '../../core/i18n';
import { ProfileStore, roleLabel } from '../../core/profile.store';
import { LanguageSwitch } from '../../ui/language-switch';
import type { UiLanguage } from '@qms/shared';
import { Icon } from '../../ui/icon';
import { PHOTO_RESIZER } from '../../ui/photo';

/** Navigateur et système lisibles à partir de l'en-tête User-Agent (sans dépendance). */
export function describeDevice(ua: string | null, t: Translate = translateFr): { label: string; mobile: boolean } {
  if (!ua) return { label: t('device.unknown'), mobile: false };
  const browser = /Electron\//.test(ua)
    ? t('device.kiosk')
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
      ? t('device.ios')
      : /Windows/.test(ua)
        ? 'Windows'
        : /Mac OS X|Macintosh/.test(ua)
          ? 'Mac'
          : /Linux/.test(ua)
            ? 'Linux'
            : null;
  const label = browser && os ? t('device.on', { browser, os }) : (browser ?? os ?? ua.slice(0, 60));
  return { label, mobile: /Android|iPhone|iPad|iPod|Mobile/.test(ua) };
}

/** « à l'instant », « il y a 5 min », « il y a 3 h », sinon la date. */
export function since(iso: string, now = Date.now(), t: Translate = translateFr, locale = 'fr-FR'): string {
  const min = Math.round((now - Date.parse(iso)) / 60_000);
  if (min < 1) return t('since.now');
  if (min < 60) return t('since.min', { n: min });
  const h = Math.round(min / 60);
  if (h < 24) return t('since.hour', { n: h });
  return new Date(iso).toLocaleDateString(locale, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
}

/** Adresse réseau lisible : « Ce poste » pour la machine locale, IPv4 sans le préfixe IPv6. */
export function ipLabel(ip: string | null, t: Translate = translateFr): string {
  if (!ip) return t('device.ipUnknown');
  const v4 = ip.replace(/^::ffff:/, '');
  return v4 === '::1' || v4.startsWith('127.') ? t('device.thisPost') : v4;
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


/**
 * « Mon profil » : identité (photo, nom, e-mail, rôles, agence), nom modifiable, mot de passe,
 * appareils connectés. L'e-mail et les rôles se changent auprès de l'administrateur.
 */
@Component({
  selector: 'app-profile',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, LanguageSwitch],
  templateUrl: './profile.page.html',
  styleUrl: './profile.page.scss',
})
export class ProfilePage implements OnInit {
  private readonly api = inject(Api);
  private readonly toast = inject(Toaster);
  private readonly resize = inject(PHOTO_RESIZER);
  protected readonly store = inject(ProfileStore);
  protected readonly p = this.store.profile;
  private readonly i18n = inject(I18n);
  protected readonly t = this.i18n.t;
  protected readonly roleLabel = (r: string) => roleLabel(this.t, r);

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
  protected readonly scoreLabel = computed(() => this.t(`profile.pw.strength.${this.score()}` as I18nKey));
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
  protected readonly describe = (ua: string | null) => describeDevice(ua, this.t);
  protected readonly since = (iso: string) => since(iso, Date.now(), this.t, this.i18n.locale());
  protected readonly ipLabel = (ip: string | null) => ipLabel(ip, this.t);
  protected day(iso: string): string {
    return this.i18n.date(iso, { day: 'numeric', month: 'long', year: 'numeric' });
  }

  protected async chooseLanguage(lang: UiLanguage): Promise<void> {
    try {
      await this.store.chooseLanguage(lang);
    } catch (e) {
      this.toast.failure(this.t('shell.language.notSaved'), e);
    }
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
      this.toast.success(this.t('profile.info.saved'), this.t('profile.info.savedText', { name: updated.fullName }));
    } catch (e) {
      this.toast.failure(this.t('profile.info.notSaved'), e);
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
      this.toast.success(this.t('profile.photo.saved'), this.t('profile.photo.hint'));
    } catch (err) {
      this.toast.failure(this.t('profile.photo.notSaved'), err);
    } finally {
      this.photoBusy.set(false);
    }
  }

  protected async removePhoto(): Promise<void> {
    this.photoBusy.set(true);
    try {
      await this.api.removeUserPhoto('me');
      await this.store.load();
      this.toast.success(this.t('profile.photo.removed'), this.t('profile.photo.removedText'));
    } catch (err) {
      this.toast.failure(this.t('profile.photo.notRemoved'), err);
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
      this.toast.success(this.t('profile.pw.saved'), this.t('profile.pw.savedText'));
      await this.loadSessions();
    } catch (e) {
      this.toast.failure(this.t('profile.pw.notSaved'), e);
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
      this.toast.success(this.t('profile.dev.closed', { device: this.describe(s.userAgent).label }), this.t('profile.dev.closedText'));
    } catch (e) {
      this.toast.failure(this.t('profile.dev.notClosed'), e);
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
        closed ? this.i18n.tn('profile.dev.closedMany', closed) : this.t('profile.dev.closedNone'),
        this.t('profile.dev.closedManyText'),
      );
    } catch (e) {
      this.toast.failure(this.t('profile.dev.notClosedMany'), e);
    } finally {
      this.closing.set(null);
    }
  }
}
