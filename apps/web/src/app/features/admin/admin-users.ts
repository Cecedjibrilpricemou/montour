import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import type { Role } from '@qms/shared';
import { Api } from '../../core/api';
import { apiMessage, AuthStore } from '../../core/auth.store';
import { ROLE_LABELS } from '../../core/labels';
import type { Agency, User } from '../../core/models';
import { PHOTO_RESIZER } from '../../ui/photo';

/** Rôles attribuables par l'administrateur du client (le super-administrateur est réservé à l'éditeur). */
const ASSIGNABLE: Role[] = ['AGENT', 'RECEPTION', 'SUPERVISOR', 'ADMIN', 'AUDITOR', 'MANAGER', 'CUSTOMER_EXPERIENCE'];

/** Comptes du personnel : création, rôles, désactivation, mot de passe (slide 11). */
@Component({
  selector: 'app-admin-users',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './admin-section.scss',
  template: `
    <div class="head">
      <h2>Utilisateurs</h2>
      @if (!creating()) {
        <button class="btn btn-primary" type="button" (click)="startCreate()">Ajouter un utilisateur</button>
      }
    </div>
    @if (error(); as e) { <p class="error banner" role="alert">{{ e }}</p> }
    @if (notice(); as n) { <p class="ok" role="status">{{ n }}</p> }

    @if (creating()) {
      <form class="panel form" (submit)="$event.preventDefault(); create()">
        <h3 class="wide">Nouveau compte</h3>
        <div class="field"><label for="u-name">Nom complet</label>
          <input id="u-name" autocomplete="off" [value]="fullName()" (input)="fullName.set(val($event))" /></div>
        <div class="field"><label for="u-email">E-mail</label>
          <input id="u-email" type="email" autocomplete="off" [value]="email()" (input)="email.set(val($event))" /></div>
        <div class="field"><label for="u-password">Mot de passe provisoire (8 caractères au moins)</label>
          <input id="u-password" type="text" autocomplete="new-password" [value]="password()" (input)="password.set(val($event))" /></div>
        <div class="field"><label for="u-scope">Rattachement</label>
          <select id="u-scope" [value]="scope()" (change)="scope.set(val($event) === 'org' ? 'org' : 'agency')">
            <option value="agency">{{ agency().name }}</option>
            <option value="org">Toutes les agences du client</option>
          </select></div>
        <fieldset class="wide">
          <legend>Rôles</legend>
          @for (r of assignable; track r) {
            <label class="choice"><input type="checkbox" name="role" [value]="r" [checked]="roles().includes(r)" (change)="toggleRole(r)" /> {{ roleLabels[r] }}</label>
          }
        </fieldset>
        <div class="row wide">
          <button class="btn btn-primary" type="submit" [disabled]="busy() || !valid()">Créer le compte</button>
          <button class="btn" type="button" (click)="creating.set(false)">Annuler</button>
        </div>
      </form>
    }

    <div class="panel">
      <table>
        <thead><tr><th scope="col">Nom</th><th scope="col">E-mail</th><th scope="col">Rôles</th><th scope="col">Agence</th><th scope="col"><span class="visually-hidden">Actions</span></th></tr></thead>
        <tbody>
          @for (u of visible(); track u.id) {
            <tr [class.inactive]="!u.active">
              <td>{{ u.fullName }} @if (!u.active) { <span class="tag off">Désactivé</span> }</td>
              <td>{{ u.email }}</td>
              <td>@for (r of u.roles; track r) { <span class="tag">{{ roleLabels[r] ?? r }}</span> }</td>
              <td>{{ u.agencyId ? agency().name : 'Toutes les agences' }}</td>
              <td>
                @if (resetFor() === u.id) {
                  <form class="inline" (submit)="$event.preventDefault(); savePassword(u)">
                    <label class="visually-hidden" [for]="'pwd-' + u.id">Nouveau mot de passe de {{ u.fullName }}</label>
                    <input class="cell text" [id]="'pwd-' + u.id" name="newPassword" type="text" autocomplete="new-password" [value]="newPassword()" (input)="newPassword.set(val($event))" />
                    <button class="btn small btn-primary" type="submit" [disabled]="busy() || newPassword().length < 8">Enregistrer le mot de passe</button>
                    <button class="btn small" type="button" (click)="resetFor.set(null)">Annuler</button>
                  </form>
                } @else {
                  <div class="actions">
                    <label class="btn small photo" [class.disabled]="busy()">
                      Photo
                      <input class="visually-hidden" type="file" accept="image/jpeg,image/png,image/webp" [name]="'photo-' + u.id"
                        [attr.aria-label]="'Photo de ' + u.fullName" [disabled]="busy()" (change)="uploadPhoto(u, $event)" />
                    </label>
                    <button class="btn small" type="button" (click)="startReset(u)">Nouveau mot de passe</button>
                    @if (u.id !== me()) {
                      <button class="btn small" [class.btn-danger]="u.active" type="button" (click)="toggleActive(u)" [disabled]="busy()">
                        {{ u.active ? 'Désactiver' : 'Réactiver' }}
                      </button>
                    }
                  </div>
                }
              </td>
            </tr>
          } @empty {
            <tr><td colspan="5" class="quiet">Aucun compte pour cette agence.</td></tr>
          }
        </tbody>
      </table>
    </div>
  `,
  styles: `
    .photo { position: relative; cursor: pointer; }
    .photo:focus-within { outline: 3px solid var(--focus); outline-offset: 2px; }
    .photo.disabled { opacity: 0.45; pointer-events: none; }
  `,
})
export class AdminUsers implements OnInit {
  readonly agency = input.required<Agency>();
  private readonly api = inject(Api);
  private readonly auth = inject(AuthStore);
  private readonly resize = inject(PHOTO_RESIZER);
  protected readonly me = computed(() => this.auth.user()?.id);

  protected readonly users = signal<User[]>([]);
  protected readonly visible = computed(() =>
    this.users().filter((u) => u.agencyId === this.agency().id || !u.agencyId),
  );
  protected readonly error = signal<string | null>(null);
  protected readonly notice = signal<string | null>(null);
  protected readonly busy = signal(false);

  protected readonly creating = signal(false);
  protected readonly email = signal('');
  protected readonly fullName = signal('');
  protected readonly password = signal('');
  protected readonly roles = signal<Role[]>([]);
  protected readonly scope = signal<'agency' | 'org'>('agency');
  protected readonly valid = computed(
    () =>
      /^\S+@\S+\.\S+$/.test(this.email().trim()) &&
      this.fullName().trim().length >= 2 &&
      this.password().length >= 8 &&
      this.roles().length > 0,
  );

  protected readonly resetFor = signal<string | null>(null);
  protected readonly newPassword = signal('');

  protected readonly assignable = ASSIGNABLE;
  protected readonly roleLabels = ROLE_LABELS;

  async ngOnInit(): Promise<void> {
    try {
      this.users.set(await this.api.users());
    } catch (e) {
      this.error.set(apiMessage(e));
    }
  }

  protected val(e: Event): string {
    return (e.target as HTMLInputElement).value;
  }

  protected startCreate(): void {
    this.email.set('');
    this.fullName.set('');
    this.password.set('');
    this.roles.set([]);
    this.scope.set('agency');
    this.notice.set(null);
    this.creating.set(true);
  }

  protected toggleRole(r: Role): void {
    this.roles.update((list) => (list.includes(r) ? list.filter((x) => x !== r) : [...list, r]));
  }

  private async run(fn: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    this.notice.set(null);
    try {
      await fn();
    } catch (e) {
      this.error.set(apiMessage(e));
    } finally {
      this.busy.set(false);
    }
  }

  protected create = () =>
    this.run(async () => {
      const created = await this.api.createUser({
        email: this.email().trim(),
        fullName: this.fullName().trim(),
        password: this.password(),
        roles: this.roles(),
        ...(this.scope() === 'agency' ? { agencyId: this.agency().id } : {}),
      });
      this.users.update((list) => [...list, created]);
      this.creating.set(false);
      this.notice.set(`Compte créé pour ${created.fullName}. Communiquez-lui son mot de passe provisoire.`);
    });

  protected toggleActive = (u: User) =>
    this.run(async () => {
      const updated = await this.api.updateUser(u.id, { active: !u.active });
      this.users.update((list) => list.map((x) => (x.id === u.id ? updated : x)));
    });

  /** Photo pour l'écran de guichet : recadrée et réduite dans le navigateur, puis envoyée. */
  protected uploadPhoto(u: User, e: Event): Promise<void> {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return Promise.resolve();
    return this.run(async () => {
      await this.api.setUserPhoto(u.id, await this.resize(file));
      this.notice.set(`Photo de ${u.fullName} enregistrée. Elle s’affiche si l’agence montre la photo sur l’écran de guichet.`);
    }).finally(() => (input.value = ''));
  }

  protected startReset(u: User): void {
    this.newPassword.set('');
    this.resetFor.set(u.id);
  }

  protected savePassword = (u: User) =>
    this.run(async () => {
      await this.api.resetPassword(u.id, this.newPassword());
      this.resetFor.set(null);
      this.notice.set(`Mot de passe modifié pour ${u.fullName}.`);
    });
}
