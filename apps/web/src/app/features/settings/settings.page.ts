import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { clientDocuments, formatSize } from '@qms/shared';
import { Api } from '../../core/api';
import { apiMessage } from '../../core/auth.store';
import { SECTOR_ICONS, SECTOR_PLURAL, SECTORS } from '../../core/labels';
import type { PlatformSettings } from '../../core/models';
import { Toaster } from '../../core/toast';
import { Icon } from '../../ui/icon';

/**
 * Paramètres de la plateforme, pour l'éditeur. Ils sont fixés au déploiement : la page les dit en
 * clair (jamais de clé ni de jeton) et permet de vérifier l'envoi des e-mails.
 */
@Component({
  selector: 'app-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, RouterLink],
  templateUrl: './settings.page.html',
  styleUrl: './settings.page.scss',
})
export class SettingsPage implements OnInit {
  private readonly api = inject(Api);
  private readonly toast = inject(Toaster);

  protected readonly settings = signal<PlatformSettings | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly sending = signal(false);
  protected readonly sectors = SECTORS;
  protected readonly plural = SECTOR_PLURAL;
  protected readonly icons = SECTOR_ICONS;
  protected readonly docsOf = clientDocuments;
  protected readonly size = formatSize;

  async ngOnInit(): Promise<void> {
    try {
      this.settings.set(await this.api.platformSettings());
    } catch (e) {
      this.error.set(apiMessage(e));
    }
  }

  protected formats(types: string[]): string {
    const names = types.map((t) => ({ 'application/pdf': 'PDF', 'image/jpeg': 'JPEG', 'image/png': 'PNG' })[t] ?? t);
    return names.length > 1 ? `${names.slice(0, -1).join(', ')} ou ${names.at(-1)}` : (names[0] ?? '');
  }

  protected async testEmail(): Promise<void> {
    if (this.sending()) return;
    this.sending.set(true);
    try {
      const { sentTo } = await this.api.sendTestEmail();
      this.toast.success('E-mail de test envoyé', `Consultez la boîte de réception de ${sentTo}, et les courriers indésirables s’il n’y est pas.`);
    } catch (e) {
      this.toast.failure('E-mail de test non envoyé', e);
    } finally {
      this.sending.set(false);
    }
  }
}
