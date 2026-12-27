import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { emailError, normalizeEmail, normalizePersonName, personNameError, type Role } from '@qms/shared';
import { TouchedFields } from '../../core/touched';
import { Api } from '../../core/api';
import { apiMessage, AuthStore } from '../../core/auth.store';
import { ROLE_LABELS } from '../../core/labels';
import { Toaster } from '../../core/toast';
import type { Agency, User } from '../../core/models';
import { PHOTO_RESIZER } from '../../ui/photo';

/** Rôles attribuables par l'administrateur du client (le super-administrateur est réservé à l'éditeur). */
const ASSIGNABLE: Role[] = ['AGENT', 'RECEPTION', 'SUPERVISOR', 'ADMIN', 'AUDITOR', 'MANAGER', 'CUSTOMER_EXPERIENCE'];

/**
 * Comptes du personnel : création, rôles, adresse corrigée, désactivation (slide 11). Les mots de passe sont générés
 * par le serveur et envoyés par e-mail au titulaire : ils ne s'affichent ni ne se saisissent ici.
 */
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

    @if (creating()) {
      <form class="panel form" (submit)="$event.preventDefault(); create()">
        <h3 class="wide">Nouveau compte</h3>
        <div class="field"><label for="u-name">Prénom et nom</label>
          <input id="u-name" autocomplete="off" maxlength="80" placeholder="Mariama Diallo" [value]="fullName()" (input)="fullName.set(val($event))"
            (blur)="touched.touch('name')" [attr.aria-invalid]="nameError() ? true : null" [attr.aria-describedby]="nameError() ? 'u-name-error' : null" />
          @if (nameError(); as e) { <span class="field-error" id="u-name-error">{{ e }}</span> }</div>
        <div class="field"><label for="u-email">E-mail</label>
          <input id="u-email" type="email" autocomplete="off" maxlength="254" placeholder="prenom.nom@banque.gn" [value]="email()" (input)="email.set(val($event))"
            (blur)="touched.touch('email')" [attr.aria-invalid]="emailErr() ? true : null" [attr.aria-describedby]="emailErr() ? 'u-email-error' : null" />
          @if (emailErr(); as e) { <span class="field-error" id="u-email-error">{{ e }}</span> }</div>
        <div class="field"><label for="u-scope">Rattachement</label>
          <select id="u-scope" [value]="scope()" (change)="scope.set(val($event) === 'org' ? 'org' : 'agency')">
            <option value="agency">{{ agency().name }}</option>
            @if (clientLevel()) { <option value="org">Toutes les agences du client</option> }
          </select></div>
        <p class="hint wide">La personne recevra par e-mail son lien de connexion et un mot de passe généré par la
          plateforme, à changer dans « Mon profil ». Personne d’autre ne le voit.</p>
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
                  <div class="inline confirm" role="group" [attr.aria-label]="'Nouveau mot de passe pour ' + u.fullName">
                    <span class="hint">Un nouveau mot de passe sera envoyé à {{ u.email }} ; l’actuel ne fonctionnera plus.</span>
                    <button class="btn small btn-primary" type="button" (click)="sendPassword(u)" [disabled]="busy()">Envoyer</button>
                    <button class="btn small" type="button" (click)="resetFor.set(null)">Annuler</button>
                  </div>
                } @else if (emailFor() === u.id) {
                  <form class="inline confirm" (submit)="$event.preventDefault(); sendEmail(u)"
                    [attr.aria-label]="'Corriger l’adresse de ' + u.fullName">
                    <label class="visually-hidden" [for]="'email-' + u.id">Nouvelle adresse de {{ u.fullName }}</label>
                    <input [id]="'email-' + u.id" type="email" autocomplete="off" [value]="newEmail()" (input)="newEmail.set(val($event))" />
                    <span class="hint">Un nouveau mot de passe sera envoyé à la nouvelle adresse ; l’ancienne ne permettra plus de se connecter.</span>
                    <button class="btn small btn-primary" type="submit" [disabled]="busy() || !emailValid(u)">Envoyer l’accès</button>
                    <button class="btn small" type="button" (click)="emailFor.set(null)">Annuler</button>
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
                      <button class="btn small" type="button" (click)="startEmail(u)">Corriger l’e-mail</button>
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
    .confirm { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; max-width: 28rem; }
    .confirm input[type=email] { flex: 1 1 16rem; min-width: 0; }
    .photo { position: relative; cursor: pointer; }
    .photo:focus-within { outline: 3px solid var(--focus); outline-offset: 2px; }
    .photo.disabled { opacity: 0.45; pointer-events: none; }
  `,
})
export class AdminUsers implements OnInit {
  readonly agency = input.required<Agency>();
  private readonly api = inject(Api);
  private readonly auth = inject(AuthStore);
  private readonly toast = inject(Toaster);
  private readonly resize = inject(PHOTO_RESIZER);
  protected readonly me = computed(() => this.auth.user()?.id);

  protected readonly users = signal<User[]>([]);
  protected readonly visible = computed(() =>
    this.users().filter((u) => u.agencyId === this.agency().id || !u.agencyId),
  );
  /** Liste impossible à charger : reste affiché dans la page. */
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

  protected readonly creating = signal(false);
  protected readonly email = signal('');
  protected readonly fullName = signal('');
  protected readonly roles = signal<Role[]>([]);
  protected readonly scope = signal<'agency' | 'org'>('agency');
  protected readonly touched = new TouchedFields();
  protected readonly nameError = computed(() => (this.touched.has('name') ? personNameError(this.fullName()) : null));
  protected readonly emailErr = computed(() => (this.touched.has('email') ? emailError(this.email()) : null));
  protected readonly valid = computed(
    () => emailError(this.email()) === null && personNameError(this.fullName()) === null && this.roles().length > 0,
  );

  protected readonly resetFor = signal<string | null>(null);
  protected readonly emailFor = signal<string | null>(null);
  protected readonly newEmail = signal('');
  /** Administrateur du client (toutes agences) : peut créer des comptes valables pour toutes ses agences. */
  protected readonly clientLevel = computed(() => !this.auth.user()?.agencyId);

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
    this.touched.reset();
    this.roles.set([]);
    this.scope.set('agency');
    this.creating.set(true);
  }

  protected toggleRole(r: Role): void {
    this.roles.update((list) => (list.includes(r) ? list.filter((x) => x !== r) : [...list, r]));
  }

  /** Une action : en cas d'échec, une notification dit ce qui n'a pas été fait et pourquoi. */
  private async run(failure: string, fn: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    try {
      await fn();
    } catch (e) {
      this.toast.failure(failure, e);
    } finally {
      this.busy.set(false);
    }
  }

  protected create = () =>
    this.run('Compte non créé', async () => {
      const created = await this.api.createUser({
        email: normalizeEmail(this.email()),
        fullName: normalizePersonName(this.fullName()),
        roles: this.roles(),
        ...(this.scope() === 'agency' ? { agencyId: this.agency().id } : {}),
      });
      this.users.update((list) => [...list, created]);
      this.creating.set(false);
      this.toast.success(
        `Compte créé pour ${created.fullName}`,
        `Son lien de connexion et son mot de passe ont été envoyés à ${created.accessSentTo}.`,
      );
    });

  protected toggleActive = (u: User) =>
    this.run(u.active ? 'Compte non désactivé' : 'Compte non réactivé', async () => {
      const updated = await this.api.updateUser(u.id, { active: !u.active });
      this.users.update((list) => list.map((x) => (x.id === u.id ? updated : x)));
      if (updated.active) this.toast.success(`Compte de ${u.fullName} réactivé`, 'La personne peut de nouveau se connecter.');
      else this.toast.success(`Compte de ${u.fullName} désactivé`, 'Ses sessions sont fermées et ce compte ne permet plus de se connecter.');
    });

  /** Photo pour l'écran de guichet : recadrée et réduite dans le navigateur, puis envoyée. */
  protected uploadPhoto(u: User, e: Event): Promise<void> {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return Promise.resolve();
    return this.run('Photo non enregistrée', async () => {
      await this.api.setUserPhoto(u.id, await this.resize(file));
      this.toast.success(
        `Photo de ${u.fullName} enregistrée`,
        'Elle s’affiche sur l’écran de guichet si l’agence a choisi de montrer la photo.',
      );
    }).finally(() => (input.value = ''));
  }

  protected startReset(u: User): void {
    this.emailFor.set(null);
    this.resetFor.set(u.id);
  }

  protected startEmail(u: User): void {
    this.resetFor.set(null);
    this.newEmail.set(u.email);
    this.emailFor.set(u.id);
  }

  private cleanEmail(): string {
    return normalizeEmail(this.newEmail());
  }

  protected emailValid(u: User): boolean {
    const e = this.cleanEmail();
    return emailError(e) === null && e !== u.email;
  }

  protected sendEmail = (u: User) =>
    this.run('Adresse non corrigée', async () => {
      const { accessSentTo, ...updated } = await this.api.changeEmail(u.id, this.cleanEmail());
      this.users.update((list) => list.map((x) => (x.id === u.id ? updated : x)));
      this.emailFor.set(null);
      this.toast.success(
        `Adresse de ${u.fullName} corrigée`,
        `Son lien de connexion et un nouveau mot de passe ont été envoyés à ${accessSentTo}. L’ancienne adresse ne permet plus de se connecter.`,
      );
    });

  protected sendPassword = (u: User) =>
    this.run('Mot de passe non envoyé', async () => {
      const r = await this.api.resetPassword(u.id);
      this.resetFor.set(null);
      this.toast.success('Nouveau mot de passe envoyé', `À ${r.accessSentTo}. L’ancien ne fonctionne plus.`);
    });
}
