import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type AddressInfo, type Server } from 'node:net';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPrinter } from './printer.ts';

/** Fausse imprimante réseau : enregistre ce qu'elle reçoit, répond aux requêtes d'état. */
function fakePrinter(status: number[] | null) {
  const received: number[] = [];
  const server: Server = createServer((sock) => {
    sock.on('data', (d) => {
      received.push(...d);
      if (status && d[0] === 0x10 && d[1] === 0x04) sock.write(Buffer.from([status[d[2] - 1]]));
    });
  });
  return new Promise<{ port: number; received: number[]; close: () => void }>((resolve) =>
    server.listen(0, '127.0.0.1', () =>
      resolve({ port: (server.address() as AddressInfo).port, received, close: () => server.close() }),
    ),
  );
}

test('imprimante réseau : les octets du ticket arrivent', async () => {
  const fake = await fakePrinter(null);
  const p = createPrinter({ type: 'tcp', host: '127.0.0.1', port: fake.port });
  await p.write(Uint8Array.from([0x1b, 0x40, 0x41]));
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(fake.received, [0x1b, 0x40, 0x41]);
  fake.close();
});

test("imprimante réseau : état lu par DLE EOT (papier bientôt épuisé)", async () => {
  const fake = await fakePrinter([0x12, 0x12, 0x12, 0x1e]);
  const p = createPrinter({ type: 'tcp', host: '127.0.0.1', port: fake.port });
  assert.deepEqual(await p.status(), { online: true, paper: 'LOW', coverOpen: false, jam: false });
  fake.close();
});

test('imprimante muette ou absente : hors ligne, sans planter', async () => {
  const mute = await fakePrinter(null);
  const p = createPrinter({ type: 'tcp', host: '127.0.0.1', port: mute.port, timeoutMs: 200 });
  assert.deepEqual(await p.status(), { online: false });
  mute.close();
  const absent = createPrinter({ type: 'tcp', host: '127.0.0.1', port: mute.port, timeoutMs: 200 });
  assert.deepEqual(await absent.status(), { online: false });
  await assert.rejects(absent.write(Uint8Array.from([1])), /imprimante/i);
});

test("imprimante partagée (fichier) : écriture brute ; l'état n'est pas lisible", async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'qms-')), 'printer.bin');
  const p = createPrinter({ type: 'file', path });
  await p.write(Uint8Array.from([0x1b, 0x40]));
  assert.deepEqual([...readFileSync(path)], [0x1b, 0x40]);
  assert.equal(await p.status(), null);
});

test("sans imprimante : l'impression échoue avec un message clair", async () => {
  const p = createPrinter({ type: 'none' });
  await assert.rejects(p.write(Uint8Array.from([1])), /Aucune imprimante/);
  assert.equal(await p.status(), null);
});
