import { DOCUMENT } from '@angular/common';
import { inject, Injectable } from '@angular/core';
import { brandPalette } from '@qms/shared';
import { Api } from './api';

/** Variables CSS posées pour un client ; sans client, celles de styles.scss s'appliquent. */
const VARS = ['--brand', '--brand-ink', '--brand-hover', '--signal', '--signal-ink'] as const;

/**
 * Habille l'interface aux couleurs d'un client : menu et bouton principal du personnel, borne et
 * écrans. Le texte posé sur ces couleurs et l'accent sont choisis pour rester lisibles.
 */
@Injectable({ providedIn: 'root' })
export class BrandTheme {
  private readonly root = inject(DOCUMENT).documentElement;
  private readonly api = inject(Api);

  /** Borne et écrans : couleurs du client de l'agence. Sans réponse, celles de la plateforme. */
  async forAgency(agencyId: string): Promise<void> {
    try {
      const b = await this.api.agencyBrand(agencyId);
      this.apply(b.color, b.accent);
    } catch {
      this.reset();
    }
  }

  apply(color: string | null | undefined, accent?: string | null): void {
    if (!color) return this.reset();
    const p = brandPalette(color, accent);
    const values = [p.brand, p.brandInk, p.brandHover, p.accent, p.accentInk];
    VARS.forEach((name, i) => this.root.style.setProperty(name, values[i]!));
    this.root.dataset['brand'] = p.brand;
  }

  reset(): void {
    for (const name of VARS) this.root.style.removeProperty(name);
    delete this.root.dataset['brand'];
  }
}
