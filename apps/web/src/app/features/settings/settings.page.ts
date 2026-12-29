import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { fileSize } from '../../core/file-size';
import { Api } from '../../core/api';
import { apiMessage } from '../../core/auth.store';
import type { PlatformSettings } from '../../core/models';
import { Toaster } from '../../core/toast';
import { Icon } from '../../ui/icon';
import { SettingsTabs } from '../../ui/settings-tabs';
import { I18n } from '../../core/i18n';

/**
 * Paramètres de la plateforme, pour l'éditeur. Ils sont fixés au déploiement : la page les dit en
 * clair (jamais de clé ni de jeton) et permet de vérifier l'envoi des e-mails.
 */
@Component({
  selector: 'app-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, RouterLink, SettingsTabs],
  templateUrl: './settings.page.html',
  styleUrl: './settings.page.scss',
})
export class SettingsPage implements OnInit {
  private readonly api = inject(Api);
  private readonly i18n = inject(I18n);
  protected readonly t = this.i18n.t;
  protected readonly tn = this.i18n.tn;
  private readonly toast = inject(Toaster);

  protected readonly settings = signal<PlatformSettings | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly sending = signal(false);
  protected size(bytes: number): string {
    return fileSize(this.i18n.lang(), bytes);
  }

  async ngOnInit(): Promise<void> {
    try {
      this.settings.set(await this.api.platformSettings());
    } catch (e) {
      this.error.set(apiMessage(e));
    }
  }

  protected formats(types: string[]): string {
    const names = types.map((t) => ({ 'application/pdf': 'PDF', 'image/jpeg': 'JPEG', 'image/png': 'PNG' })[t] ?? t);
    return names.length > 1 ? `${names.slice(0, -1).join(', ')} ${this.t('settings.or')} ${names.at(-1)}` : (names[0] ?? '');
  }

  protected async testEmail(): Promise<void> {
    if (this.sending()) return;
    this.sending.set(true);
    try {
      const { sentTo } = await this.api.sendTestEmail();
      this.toast.success(this.t('settings.toast.testSent'), this.t('settings.toast.testSentText', { email: sentTo }));
    } catch (e) {
      this.toast.failure(this.t('settings.toast.testFailed'), e);
    } finally {
      this.sending.set(false);
    }
  }
}
