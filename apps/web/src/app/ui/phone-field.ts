import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { formatGuineaPhoneInput } from '@qms/shared';

/**
 * Numéro guinéen : « +224 » affiché devant le champ, les tirets se placent seuls pendant la
 * saisie (« 625-45-33-44 »). Un numéro collé avec +224 ou 00224 est remis en forme. La valeur
 * émise est le numéro local ; le serveur enregistre « +224 625-45-33-44 ».
 */
@Component({
  selector: 'app-phone-field',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span class="phone" [class.invalid]="invalid()">
      <span class="prefix" aria-hidden="true">+224</span>
      <input
        [id]="inputId()"
        type="tel"
        inputmode="numeric"
        autocomplete="off"
        maxlength="20"
        placeholder="625-45-33-44"
        [attr.aria-describedby]="describedBy() || null"
        [attr.aria-invalid]="invalid() || null"
        [value]="value()"
        (input)="onInput($event)"
        (blur)="blurred.emit()"
      />
    </span>
  `,
  styles: `
    :host { display: block; }
    .phone {
      display: flex; align-items: stretch; min-height: 44px;
      border: 1px solid var(--line-strong); border-radius: var(--r-s); background: var(--surface);
      transition: border-color 0.15s var(--ease), box-shadow 0.15s var(--ease);
    }
    .phone:hover { border-color: var(--ink-3); }
    .phone:focus-within { border-color: var(--focus); box-shadow: 0 0 0 3px color-mix(in srgb, var(--focus) 25%, transparent); }
    .phone.invalid { border-color: var(--alert); }
    .prefix {
      display: grid; place-items: center; padding: 0 0.7rem; font-weight: 700; color: var(--ink-2);
      background: var(--surface-2); border-right: 1px solid var(--line); border-radius: var(--r-s) 0 0 var(--r-s);
      font-variant-numeric: tabular-nums;
    }
    input {
      flex: 1; min-width: 0; padding: 0.5rem 0.75rem; border: 0; background: transparent; outline: none;
      font-variant-numeric: tabular-nums; letter-spacing: 0.02em;
    }
  `,
})
export class PhoneField {
  readonly inputId = input.required<string>();
  readonly value = input('');
  readonly invalid = input(false);
  readonly describedBy = input('');
  readonly valueChange = output<string>();
  readonly blurred = output<void>();

  protected onInput(e: Event): void {
    const el = e.target as HTMLInputElement;
    const formatted = formatGuineaPhoneInput(el.value);
    if (el.value !== formatted) el.value = formatted;
    this.valueChange.emit(formatted);
  }
}
