/**
 * Imprimante thermique simulée (outil de développement, sans matériel) :
 * - écoute en RAW sur le port 9100 comme une imprimante réseau ;
 * - répond aux requêtes d'état DLE EOT 1-4 selon l'état choisi ;
 * - enregistre chaque ticket reçu (texte lisible + octets bruts) dans un dossier.
 *
 * Lancer : node apps/kiosk/src/tools/fake-printer.ts [port] [dossier]
 * Changer l'état en tapant dans le terminal : ok | low | out | cover | jam | offline
 * (ou par HTTP : curl -X POST localhost:9101/state/low)
 */
import { createServer } from 'node:net';
import { createServer as createHttp } from 'node:http';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { decodeEscPos } from './escpos-decode.ts';

type State = 'ok' | 'low' | 'out' | 'cover' | 'jam' | 'offline';
const STATES: State[] = ['ok', 'low', 'out', 'cover', 'jam', 'offline'];

const port = Number(process.argv[2] ?? 9100);
const dir = resolve(process.argv[3] ?? 'fake-printer-out');
mkdirSync(dir, { recursive: true });
let state: State = 'ok';
let count = 0;

/** Octets renvoyés aux requêtes DLE EOT 1 à 4 (bits fixes 1 et 4 : 0x12). */
function statusBytes(s: State): number[] {
  const base = 0x12;
  switch (s) {
    case 'ok': return [base, base, base, base];
    case 'low': return [base, base, base, base | 0x0c];
    case 'out': return [base | 0x08, base | 0x20, base, base | 0x60];
    case 'cover': return [base | 0x08, base | 0x04, base, base];
    case 'jam': return [base | 0x08, base | 0x40, base | 0x08, base];
    case 'offline': return [];
  }
}

function setState(s: string): boolean {
  if (!STATES.includes(s as State)) return false;
  state = s as State;
  console.log(`[imprimante] état : ${state}`);
  return true;
}

createServer((sock) => {
  const chunks: number[] = [];
  sock.on('data', (d) => {
    for (let i = 0; i < d.length; i++) {
      if (d[i] === 0x10 && d[i + 1] === 0x04 && d[i + 2] >= 1 && d[i + 2] <= 4) {
        const reply = statusBytes(state)[d[i + 2] - 1];
        if (reply !== undefined) sock.write(Buffer.from([reply]));
        i += 2;
      } else chunks.push(d[i]);
    }
  });
  sock.on('end', () => {
    if (!chunks.length) return;
    if (state !== 'ok' && state !== 'low') {
      console.log(`[imprimante] ticket refusé (état ${state})`);
      return;
    }
    const n = String(++count).padStart(3, '0');
    const { text, cut } = decodeEscPos(chunks);
    writeFileSync(join(dir, `ticket-${n}.bin`), Buffer.from(chunks));
    writeFileSync(join(dir, `ticket-${n}.txt`), text + (cut ? '\n--- coupe ---\n' : '\n'));
    console.log(`[imprimante] ticket ${n} imprimé${cut ? ' et coupé' : ''} :\n${text}\n`);
  });
  sock.on('error', () => undefined);
}).listen(port, () => console.log(`[imprimante] simulée sur le port ${port}, tickets dans ${dir}`));

createHttp((req, res) => {
  const m = req.url?.match(/^\/state\/(\w+)$/);
  if (req.method === 'POST' && m && setState(m[1])) res.end(`état : ${state}\n`);
  else if (req.method === 'GET' && req.url === '/state') res.end(JSON.stringify({ state, printed: count }));
  else {
    res.statusCode = 400;
    res.end(`états : ${STATES.join(', ')}\n`);
  }
}).listen(port + 1);

process.stdin.setEncoding('utf8');
process.stdin.on('data', (line: string) => {
  if (!setState(line.trim())) console.log(`états possibles : ${STATES.join(', ')}`);
});
