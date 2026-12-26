import { ChangeDetectionStrategy, Component, computed, input, model } from '@angular/core';
import { brandPalette, contrastRatio, isHexColor } from '@qms/shared';

/** Teintes proposées d'un clic (charte fréquente des banques et des établissements de santé). */
const PRESETS = ['#c8102e', '#e30613', '#004b87', '#0f6e8c', '#1b7a4b', '#00843d', '#7b3fa0', '#f39200', '#13233f', '#000000'];

/**
 * Couleurs de la charte d'un client : principale (obligatoire pour habiller ses interfaces) et
 * secondaire (facultative). L'aperçu montre le menu du personnel et un numéro appelé, avec le texte
 * et l'accent effectivement employés : la plateforme garde toujours un contraste lisible.
 */
@Component({
  selector: 'app-brand-picker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="layout">
    <div class="fields">
      <div class="field">
        <label [for]="uid() + '-brand'">Couleur principale</label>
        <div class="pick">
          <input type="color" class="swatch" [value]="brandOk() ? brand() : '#13233f'" (input)="brand.set(val($event))"
            [attr.aria-label]="'Choisir la couleur principale dans la palette'" />
          <input [id]="uid() + '-brand'" type="text" inputmode="text" maxlength="7" spellcheck="false" autocomplete="off"
            placeholder="#C8102E" [value]="brand()" (input)="brand.set(clean($event))" [attr.aria-invalid]="brandBad()"
            [attr.aria-describedby]="uid() + '-brand-help'" />
        </div>
        <small [id]="uid() + '-brand-help'" [class.bad]="brandBad()">
          {{ brandBad() ? 'Format attendu : # suivi de 6 chiffres ou lettres, par exemple #C8102E.' : 'Code de la charte du client, ou choisissez dans la palette.' }}
        </small>
        <div class="presets" role="group" aria-label="Teintes proposées">
          @for (c of presets; track c) {
            <button type="button" class="preset" [style.background]="c" [class.on]="brand() === c" [attr.aria-label]="'Couleur ' + c" (click)="brand.set(c)"></button>
          }
        </div>
      </div>
      <div class="field">
        <label [for]="uid() + '-accent'">Couleur secondaire <span class="opt">(facultative)</span></label>
        <div class="pick">
          <input type="color" class="swatch" [value]="accentOk() ? accent() : '#ffc72c'" [disabled]="!brandOk()" (input)="accent.set(val($event))"
            [attr.aria-label]="'Choisir la couleur secondaire dans la palette'" />
          <input [id]="uid() + '-accent'" type="text" maxlength="7" spellcheck="false" autocomplete="off" placeholder="#FFFFFF"
            [disabled]="!brandOk()" [value]="accent()" (input)="accent.set(clean($event))" [attr.aria-invalid]="accentBad()"
            [attr.aria-describedby]="uid() + '-accent-help'" />
          @if (accent()) {
            <button type="button" class="btn small btn-ghost" (click)="accent.set('')">Retirer</button>
          }
        </div>
        <small [id]="uid() + '-accent-help'" [class.bad]="accentBad()">
          @if (accentBad()) {
            Format attendu : # suivi de 6 chiffres ou lettres, par exemple #FFFFFF.
          } @else if (accentReplaced()) {
            Elle se lit mal sur la couleur principale : une teinte lisible la remplace à l’écran.
          } @else {
            Met en avant le numéro appelé et l’entrée active du menu.
          }
        </small>
      </div>
    </div>

    <figure class="preview" data-testid="brand-preview" [style.--b]="palette().brand" [style.--bi]="palette().brandInk"
      [style.--a]="palette().accent" [style.--ai]="palette().accentInk">
      <div class="side">
        <span class="logo">{{ initials() }}</span>
        <span class="row on">File d’attente</span>
        <span class="row">Supervision</span>
      </div>
      <div class="screen">
        <span class="cap">Numéro appelé</span>
        <span class="num">C-045</span>
        <span class="btn-like">Appeler le suivant</span>
      </div>
      <figcaption>{{ brandOk() ? 'Aperçu aux couleurs du client' : 'Aperçu aux couleurs de la plateforme' }}</figcaption>
    </figure>
    </div>
  `,
  styles: `
    :host { display: block; container-type: inline-size; }
    .layout { display: grid; gap: 1rem; grid-template-columns: minmax(0, 1fr) minmax(12rem, 15rem); align-items: start; }
    .fields { display: grid; gap: 0.9rem; }
    .field { display: grid; gap: 0.35rem; }
    .field label { font-weight: 650; font-size: var(--t-1); }
    .opt { color: var(--ink-3); font-weight: 500; }
    .pick { display: flex; align-items: center; gap: 0.5rem; }
    .field .pick input[type='text'] { width: 8.5rem; font-variant-numeric: tabular-nums; text-transform: uppercase; }
    .field .pick input.swatch { flex: none; width: 2.75rem; min-height: 0; inline-size: 2.75rem; block-size: 2.6rem; padding: 2px; border: 1px solid var(--line-strong); border-radius: var(--r-s); background: var(--surface); cursor: pointer; }
    .swatch:disabled { opacity: 0.4; cursor: not-allowed; }
    small { color: var(--ink-3); font-size: var(--t-1); }
    small.bad { color: var(--alert); font-weight: 600; }
    .presets { display: flex; flex-wrap: wrap; gap: 0.35rem; }
    .preset { inline-size: 1.6rem; block-size: 1.6rem; border-radius: 50%; border: 2px solid var(--surface); box-shadow: 0 0 0 1px var(--line-strong); cursor: pointer; padding: 0; }
    .preset.on { box-shadow: 0 0 0 2px var(--ink); }
    .preview { margin: 0; display: grid; grid-template-columns: 5.5rem 1fr; border-radius: var(--r-m); overflow: hidden; border: 1px solid var(--line); background: var(--paper); }
    .side { display: grid; align-content: start; gap: 0.3rem; padding: 0.6rem 0.45rem; background: var(--b); color: color-mix(in srgb, var(--bi) 75%, transparent); font-size: var(--t-2); font-weight: 650; }
    .logo { display: grid; place-items: center; inline-size: 1.6rem; block-size: 1.6rem; border-radius: 6px; background: var(--a); color: var(--ai); font-weight: 900; margin-bottom: 0.2rem; }
    .row { padding: 0.2rem 0.3rem; border-radius: 4px; }
    .row.on { color: var(--bi); background: color-mix(in srgb, var(--bi) 12%, transparent); box-shadow: inset 3px 0 0 var(--a); }
    .screen { display: grid; justify-items: center; align-content: center; gap: 0.2rem; padding: 0.8rem 0.5rem; background: var(--b); color: var(--bi); border-left: 1px solid color-mix(in srgb, var(--bi) 15%, transparent); }
    .cap { font-size: var(--t-2); opacity: 0.8; }
    .num { font-size: 1.9rem; font-weight: 850; line-height: 1; color: var(--a); font-variant-numeric: tabular-nums; }
    .btn-like { margin-top: 0.35rem; padding: 0.2rem 0.5rem; border-radius: 4px; background: var(--bi); color: var(--b); font-size: var(--t-2); font-weight: 700; }
    figcaption { grid-column: 1 / -1; padding: 0.35rem 0.6rem; font-size: var(--t-2); color: var(--ink-3); background: var(--surface); border-top: 1px solid var(--line); }
    @container (max-width: 32rem) { .layout { grid-template-columns: 1fr; } .preview { max-width: 18rem; } }
  `,
})
export class BrandPicker {
  readonly brand = model('');
  readonly accent = model('');
  /** Nom du client, pour les initiales de l'aperçu. */
  readonly name = input('');
  /** Préfixe des identifiants (plusieurs sélecteurs dans une page). */
  readonly uid = input('brand');

  protected readonly presets = PRESETS;
  protected readonly brandOk = computed(() => isHexColor(this.brand()));
  protected readonly accentOk = computed(() => isHexColor(this.accent()));
  protected readonly brandBad = computed(() => this.brand().length > 0 && !this.brandOk());
  protected readonly accentBad = computed(() => this.accent().length > 0 && !this.accentOk());
  protected readonly palette = computed(() =>
    brandPalette(this.brandOk() ? this.brand() : '#13233f', this.brandOk() && this.accentOk() ? this.accent() : null),
  );
  protected readonly accentReplaced = computed(
    () => this.brandOk() && this.accentOk() && contrastRatio(this.accent(), this.brand()) < 3,
  );
  protected readonly initials = computed(() => {
    const words = this.name().trim().split(/\s+/).filter(Boolean);
    return words.length ? (words[0]![0]! + (words[1]?.[0] ?? '')).toUpperCase() : 'Q';
  });

  protected val(e: Event): string {
    return (e.target as HTMLInputElement).value.toLowerCase();
  }

  /** Saisie libre : « c8102e » devient « #c8102e ». */
  protected clean(e: Event): string {
    const v = (e.target as HTMLInputElement).value.trim().toLowerCase();
    return v && !v.startsWith('#') ? `#${v}` : v;
  }
}
