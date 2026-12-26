/**
 * Essai de bout en bout de la borne Electron, sans matériel : pilote la fenêtre par le
 * protocole de débogage de Chromium et prend un ticket comme le ferait un visiteur.
 *
 * 1. Lancer l'imprimante simulée : node apps/kiosk/src/tools/fake-printer.ts
 * 2. Lancer la borne :             npx electron apps/kiosk --dev --remote-debugging-port=9333
 * 3. Lancer l'essai :              node apps/kiosk/src/tools/smoke.ts [port] [dossier des captures]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const port = Number(process.argv[2] ?? 9333);
const outDir = resolve(process.argv[3] ?? 'smoke-out');
mkdirSync(outDir, { recursive: true });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function findKioskPage(): Promise<string> {
  for (let i = 0; i < 60; i++) {
    try {
      const list = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as {
        type: string;
        url: string;
        webSocketDebuggerUrl: string;
      }[];
      const page = list.find((t) => t.type === 'page' && t.url.includes('/borne/'));
      if (page) return page.webSocketDebuggerUrl;
    } catch {
      /* fenêtre pas encore prête */
    }
    await sleep(500);
  }
  throw new Error('Fenêtre de la borne introuvable');
}

const ws = new WebSocket(await findKioskPage());
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let seq = 0;
const pending = new Map<number, (v: { result?: unknown; error?: { message: string } }) => void>();
ws.addEventListener('message', (e) => {
  const msg = JSON.parse(String(e.data));
  pending.get(msg.id)?.(msg);
  pending.delete(msg.id);
});
function send<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
  const id = ++seq;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) =>
    pending.set(id, (m) => (m.error ? reject(new Error(m.error.message)) : resolve(m.result as T))),
  );
}
async function evaluate<T>(expression: string): Promise<T> {
  const r = await send<{ result: { value: T }; exceptionDetails?: unknown }>('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (r.exceptionDetails) throw new Error(`Erreur dans la page : ${JSON.stringify(r.exceptionDetails)}`);
  return r.result.value;
}
async function waitFor(selector: string, ms = 15000): Promise<void> {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (await evaluate<boolean>(`!!document.querySelector(${JSON.stringify(selector)})`)) return;
    await sleep(200);
  }
  throw new Error(`Élément ${selector} absent après ${ms} ms`);
}
async function click(selector: string): Promise<void> {
  await waitFor(selector);
  await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  await sleep(400);
}
async function shot(name: string): Promise<void> {
  const { data } = await send<{ data: string }>('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(outDir, `${name}.png`), Buffer.from(data, 'base64'));
  console.log(`capture : ${join(outDir, `${name}.png`)}`);
}

// Format d'écran : SMOKE_SIZE=1080x1920 simule une borne en portrait.
const size = process.env.SMOKE_SIZE?.match(/^(\d+)x(\d+)$/);
if (size) {
  await send('Emulation.setDeviceMetricsOverride', {
    width: Number(size[1]),
    height: Number(size[2]),
    deviceScaleFactor: 1,
    mobile: false,
  });
}
await send('Page.reload', { ignoreCache: true });
await sleep(1000);
await waitFor('button.language');

const t0 = Date.now();
const bridge = await evaluate<string>('typeof window.qmsKiosk?.printTicket');
console.log(`pont d'impression Electron : ${bridge === 'function' ? 'présent' : 'ABSENT'}`);
const jeton = await evaluate<string | null>(`localStorage.getItem('qms.deviceToken') && 'rangé'`);
console.log(`jeton d'équipement : ${jeton ?? 'absent'} ; adresse : ${await evaluate<string>('location.href')}`);

await shot('1-langue');
await click('button.language');
await shot('2-service');
await click('button.tile');
await shot('3-priorite');
await click('button.priority.none');
await waitFor('button.done');
const seconds = ((Date.now() - t0) / 1000).toFixed(1);
await sleep(500); // fin de l'animation du ticket
await shot('4-ticket');
const fits = await evaluate<{ overflow: boolean; numberLines: number }>(`(() => {
  const n = document.querySelector('.ticket-number');
  const lh = parseFloat(getComputedStyle(n).lineHeight) || n.getBoundingClientRect().height;
  return {
    overflow: document.documentElement.scrollHeight > innerHeight + 1,
    numberLines: Math.round(n.getBoundingClientRect().height / lh),
  };
})()`);
console.log(`numéro sur ${fits.numberLines} ligne(s) ; ${fits.overflow ? 'DÉBORDEMENT vertical' : 'tout tient à l’écran'}`);
if (size) await send('Emulation.clearDeviceMetricsOverride');
const text = await evaluate<string>('document.querySelector("main")?.innerText ?? document.body.innerText');
console.log(`ticket pris en ${seconds} s (pilotage automatique, pauses comprises)`);
console.log(text.replace(/\n+/g, ' | '));
ws.close();
