import { DestroyRef, inject, Injectable, InjectionToken, signal, type Signal } from '@angular/core';
import { Observable } from 'rxjs';
import { io, type Socket } from 'socket.io-client';

/**
 * Personnel : `{ staff: true }`, le cookie de session part avec la poignée de main (même origine).
 * Équipement appairé : son jeton. Affichage d'une agence non verrouillée : son identifiant.
 */
export type RealtimeAuth = { staff: true } | { deviceToken: string } | { agencyId: string };

/** Fabrique de connexion Socket.IO (remplacée dans les tests). */
export const SOCKET_FACTORY = new InjectionToken<(auth: RealtimeAuth) => Socket>('SOCKET_FACTORY', {
  providedIn: 'root',
  factory: () => (auth) =>
    io({ path: '/socket.io', auth, transports: ['websocket', 'polling'], reconnectionDelayMax: 5000 }),
});

export interface RealtimeConnection {
  /** true tant que la connexion est établie ; se rétablit seule après une coupure. */
  readonly connected: Signal<boolean>;
  on<T>(event: string): Observable<T>;
  /** Appelé à chaque (re)connexion : recharger l'état complet par HTTP. */
  onConnect(fn: () => void): void;
  /** Envoie un message au serveur (ex. `agency.watch`). Hors connexion, il est mis en attente. */
  emit(event: string, payload?: unknown): void;
  close(): void;
}

/** Connexion temps réel au serveur local, fermée automatiquement avec le composant. */
@Injectable({ providedIn: 'root' })
export class Realtime {
  private readonly factory = inject(SOCKET_FACTORY);

  connect(auth: RealtimeAuth, destroyRef?: DestroyRef): RealtimeConnection {
    const socket = this.factory(auth);
    const connected = signal(socket.connected);
    socket.on('connect', () => connected.set(true));
    socket.on('disconnect', () => connected.set(false));
    const conn: RealtimeConnection = {
      connected: connected.asReadonly(),
      on: <T>(event: string) =>
        new Observable<T>((sub) => {
          const h = (p: T) => sub.next(p);
          socket.on(event, h);
          return () => socket.off(event, h);
        }),
      onConnect: (fn) => socket.on('connect', fn),
      emit: (event, payload) => void socket.emit(event, payload),
      close: () => socket.disconnect(),
    };
    destroyRef?.onDestroy(() => conn.close());
    return conn;
  }
}
