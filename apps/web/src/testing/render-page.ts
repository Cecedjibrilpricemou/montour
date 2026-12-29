import { TestBed } from '@angular/core/testing';
import type { EnvironmentProviders, Provider, Type } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import type { Role } from '@qms/shared';
import { AuthStore } from '../app/core/auth.store';
import { Toaster, type ToastKind } from '../app/core/toast';
import { SOCKET_FACTORY } from '../app/core/realtime';
import { FakeSocket, fakeSocketFactory } from './fake-socket';

/** Monte une page avec un utilisateur connecté, un faux serveur HTTP et une fausse connexion temps réel. */
export async function renderPage<T>(
  component: Type<T>,
  opts: { roles?: Role[]; agencyId?: string | null; inputs?: Record<string, unknown>; providers?: (Provider | EnvironmentProviders)[] } = {},
) {
  const sockets: FakeSocket[] = [];
  localStorage.clear();
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: SOCKET_FACTORY, useValue: fakeSocketFactory(sockets) },
      ...(opts.providers ?? []),
    ],
  });
  TestBed.inject(AuthStore).setUser({
    id: 'u-admin',
    email: 'admin@b.c',
    fullName: 'Kadiatou Barry',
    roles: opts.roles ?? ['ADMIN'],
    organizationId: 'o1',
    agencyId: opts.agencyId ?? null,
    active: true,
  });
  const http = TestBed.inject(HttpTestingController);
  const fixture = TestBed.createComponent(component);
  for (const [k, v] of Object.entries(opts.inputs ?? {})) fixture.componentRef.setInput(k, v);
  fixture.detectChanges();
  const el: HTMLElement = fixture.nativeElement;

  const flush = async () => {
    for (let i = 0; i < 3; i++) {
      await Promise.resolve();
      await fixture.whenStable();
    }
    fixture.detectChanges();
  };
  const within = (root: ParentNode | null) => root ?? el;
  const button = (label: string, root?: ParentNode | null) =>
    [...within(root ?? null).querySelectorAll('button')].find((b) => b.textContent?.trim().includes(label)) as
      | HTMLButtonElement
      | undefined;
  const click = async (label: string, root?: ParentNode | null) => {
    const b = button(label, root);
    if (!b) throw new Error(`Bouton « ${label} » introuvable dans : ${within(root ?? null).textContent}`);
    b.click();
    await flush();
  };
  /** Saisit une valeur dans un champ (input, select ou textarea). */
  const type = async (selector: string, value: string, root?: ParentNode | null) => {
    const f = within(root ?? null).querySelector<HTMLInputElement>(selector);
    if (!f) throw new Error(`Champ ${selector} introuvable`);
    f.value = value;
    f.dispatchEvent(new Event('input'));
    f.dispatchEvent(new Event('change'));
    await flush();
  };
  const check = async (selector: string, checked: boolean, root?: ParentNode | null) => {
    const f = within(root ?? null).querySelector<HTMLInputElement>(selector);
    if (!f) throw new Error(`Case ${selector} introuvable`);
    if (f.checked !== checked) f.click();
    await flush();
  };
  const row = (text: string) =>
    [...el.querySelectorAll('tr, li')].find((r) => r.textContent?.includes(text)) as HTMLElement | undefined;

  /** Notifications passagères affichées, « titre — détail », filtrées par sorte si demandé. */
  const toaster = TestBed.inject(Toaster);
  toaster.clear();
  const toasts = (kind?: ToastKind) =>
    toaster.items().filter((t) => !kind || t.kind === kind).map((t) => (t.text ? `${t.title} — ${t.text}` : t.title));

  await flush();
  return { fixture, http, el, sockets, flush, button, click, type, check, row, toasts };
}
