/**
 * Application de la borne (lot 2.7) : fenêtre plein écran verrouillée sur la page de la borne
 * du serveur local, impression ESC/POS directe, signe de vie avec l'état de l'imprimante.
 *
 * Configuration : `config.json` dans le dossier de données de l'application
 * (Windows : %APPDATA%\@qms\kiosk\config.json), ou chemin donné par QMS_KIOSK_CONFIG.
 */
import { app, BrowserWindow, dialog, ipcMain, net, powerSaveBlocker, screen, session } from 'electron';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PrintableTicket } from '@qms/shared';
import { kioskUrl, parseConfig, type KioskConfig } from './config.ts';
import { startHeartbeat } from './heartbeat.ts';
import { printTicket } from './print.ts';
import { createPrinter } from './printer.ts';
import { createServerTrust } from './trust.ts';

const DEV = process.argv.includes('--dev');
/** Après un échec de chargement (serveur redémarré, coupure réseau), nouvel essai. */
const RETRY_MS = 5000;

function configPath(): string {
  return process.env.QMS_KIOSK_CONFIG ?? join(app.getPath('userData'), 'config.json');
}

function loadConfig(): KioskConfig {
  const path = configPath();
  if (!existsSync(path)) throw new Error(`Fichier de configuration absent : ${path}\nVoir apps/kiosk/README.md.`);
  return parseConfig(JSON.parse(readFileSync(path, 'utf8')));
}

function isPrintableTicket(t: unknown): t is PrintableTicket {
  const x = t as PrintableTicket;
  return (
    !!x &&
    typeof x.agencyName === 'string' &&
    typeof x.number === 'string' &&
    typeof x.serviceName === 'string' &&
    Number.isFinite(x.peopleAhead) &&
    Number.isFinite(x.estimatedWaitMinutes) &&
    typeof x.createdAt === 'string'
  );
}

function createWindow(cfg: KioskConfig): BrowserWindow {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  const kiosk = cfg.kiosk && !DEV;
  const win = new BrowserWindow({
    width,
    height,
    kiosk,
    fullscreen: kiosk,
    autoHideMenuBar: true,
    backgroundColor: '#f5f7fa',
    webPreferences: {
      preload: join(import.meta.dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      devTools: DEV,
      spellcheck: false,
    },
  });

  const allowed = new URL(cfg.serverUrl).origin;
  // La borne ne quitte jamais le serveur de l'agence : ni lien externe, ni nouvelle fenêtre.
  win.webContents.on('will-navigate', (e, url) => {
    if (new URL(url).origin !== allowed) e.preventDefault();
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // Pas de zoom au pincement ni de menu contextuel sur un écran tactile public.
  win.webContents.on('did-finish-load', () => void win.webContents.setVisualZoomLevelLimits(1, 1).catch(() => undefined));
  win.webContents.on('context-menu', (e) => e.preventDefault());

  const load = () => void win.loadURL(kioskUrl(cfg)).catch(() => undefined);
  win.webContents.on('did-fail-load', (_e, _code, _desc, _url, isMainFrame) => {
    if (isMainFrame) setTimeout(load, RETRY_MS);
  });
  win.webContents.on('render-process-gone', () => setTimeout(load, 1000));
  win.webContents.on('unresponsive', () => win.webContents.reload());
  load();
  return win;
}

app.whenReady().then(() => {
  let cfg: KioskConfig;
  try {
    cfg = loadConfig();
  } catch (e) {
    dialog.showErrorBox('Borne : configuration', e instanceof Error ? e.message : String(e));
    app.exit(1);
    return;
  }

  if (cfg.caFile) {
    // Serveur en https avec l'autorité de l'agence : la page comme le signe de vie (net.fetch,
    // même session) n'acceptent que le certificat du serveur configuré, signé par elle.
    try {
      const trust = createServerTrust(readFileSync(cfg.caFile, 'utf8'), cfg.serverUrl);
      session.defaultSession.setCertificateVerifyProc((req, done) =>
        done(trust(req.hostname, req.certificate.data) === 'accept' ? 0 : -3),
      );
    } catch (e) {
      dialog.showErrorBox('Borne : certificat', e instanceof Error ? e.message : String(e));
      app.exit(1);
      return;
    }
  }

  const printer = createPrinter(cfg.printer);
  ipcMain.handle('qms:print-ticket', async (_e, ticket: unknown) => {
    if (!isPrintableTicket(ticket)) throw new Error('Ticket invalide');
    await printTicket(printer, ticket);
  });

  powerSaveBlocker.start('prevent-display-sleep');
  // Journal des changements d'état du signe de vie (dépannage sur site).
  let last: boolean | undefined;
  startHeartbeat(cfg, printer, app.getVersion(), (ok) => {
    if (ok !== last) console.log(`[borne] signe de vie ${ok ? 'accepté par le serveur' : 'REFUSÉ ou serveur injoignable'}`);
    last = ok;
  }, (input, init) => net.fetch(input instanceof URL ? input.href : input, init));
  createWindow(cfg);
});

// Une seule instance : un second lancement ramène la fenêtre existante.
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => BrowserWindow.getAllWindows()[0]?.focus());
app.on('window-all-closed', () => app.quit());
