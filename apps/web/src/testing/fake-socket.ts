import type { Socket } from 'socket.io-client';
import type { RealtimeAuth } from '../app/core/realtime';

/** Fausse connexion Socket.IO : les tests déclenchent eux-mêmes les événements du serveur. */
export class FakeSocket {
  connected = false;
  auth?: RealtimeAuth;
  private handlers = new Map<string, Set<(p: unknown) => void>>();

  on(event: string, h: (p: unknown) => void) {
    if (!this.handlers.has(event)) this.handlers.set(event, new Set());
    this.handlers.get(event)!.add(h);
    return this;
  }
  off(event: string, h: (p: unknown) => void) {
    this.handlers.get(event)?.delete(h);
    return this;
  }
  /** Messages envoyés au serveur par l'application. */
  emitted: [string, unknown][] = [];
  emit(event: string, payload?: unknown) {
    this.emitted.push([event, payload]);
    return this;
  }
  disconnect() {
    this.serverEmit('disconnect');
    this.connected = false;
    return this;
  }
  /** Simule un message du serveur. */
  serverEmit(event: string, payload?: unknown) {
    if (event === 'connect') this.connected = true;
    for (const h of this.handlers.get(event) ?? []) h(payload);
  }
}

export function fakeSocketFactory(sockets: FakeSocket[]) {
  return (auth: RealtimeAuth) => {
    const s = new FakeSocket();
    s.auth = auth;
    sockets.push(s);
    return s as unknown as Socket;
  };
}
