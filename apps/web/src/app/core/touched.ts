import { signal } from '@angular/core';

/**
 * Champs déjà quittés une fois : leur erreur s'affiche à partir de là (pas pendant la première
 * saisie, pour ne pas interrompre la personne).
 */
export class TouchedFields {
  private readonly set = signal<ReadonlySet<string>>(new Set());
  has(key: string): boolean {
    return this.set().has(key);
  }
  touch(key: string): void {
    if (!this.set().has(key)) this.set.update((s) => new Set(s).add(key));
  }
  reset(): void {
    this.set.set(new Set());
  }
}
