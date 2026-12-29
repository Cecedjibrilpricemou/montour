/**
 * Application de la borne (lot 2.7) : fenêtre plein écran verrouillée sur la page de la borne
 * du serveur local, impression ESC/POS directe, signe de vie avec l'état de l'imprimante.
 *
 * Configuration : `config.json` dans le dossier commun de la machine
 * (Windows : C:\ProgramData\QMS\borne\config.json), ou chemin donné par QMS_KIOSK_CONFIG.
 * Sans configuration (ou avec `--configurer`), la fenêtre de premier démarrage s'ouvre.
 */
import { app, BrowserWindow, dialog, ipcMain, net, powerSaveBlocker, screen, session } from 'electron';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { PrintableTicket } from '@qms/shared';
import { kioskUrl, parseConfig, type KioskConfig } from './config.ts';
import { startHeartbeat } from './heartbeat.ts';
import { printTicket } from './print.ts';
import { createPrinter } from './printer.ts';
import { createServerTrust } from './trust.ts';
import { allowPermission, allowPermissionCheck } from './permissions.ts';
import { configFromSetup, resolveConfigPath, type SetupForm } from './setup.ts';
import { SETUP_PAGE } from './setup-page.ts';

const DEV = process.argv.includes('--dev');
/** Après un échec de chargement (serveur redémarré, coupure réseau), nouvel essai. */
const RETRY_MS = 5000;

const SETUP = process.argv.includes('--configurer');

function configPaths() {
  return resolveConfigPath({
    env: process.env.QMS_KIOSK_CONFIG,
    programData: process.env.PROGRAMDATA ?? app.getPath('appData'),
    userData: app.getPath('userData'),
    exists: existsSync,
  });
}

/** Configuration enregistrée, ou null s'il n'y en a pas encore (premier démarrage). */
function loadConfig(): KioskConfig | null {
  const { read } = configPaths();
  if (!read) return null;
  return parseConfig(JSON.parse(readFileSync(read, 'utf8')));
}

/** Fenêtre de premier démarrage : lien d'appairage, imprimante ; écrit config.json puis relance. */
function openSetup(): void {
  ipcMain.handle('qms:setup-current', () => {
    try {
      const c = loadConfig();
      if (!c) return null;
      return {
        link: `${c.serverUrl}/borne/${c.agencyId}?jeton=${encodeURIComponent(c.deviceToken)}`,
        printer: c.printer.type,
        printerHost: c.printer.type === 'tcp' ? c.printer.host : '',
        printerPort: c.printer.type === 'tcp' ? String(c.printer.port) : '9100',
        printerPath: c.printer.type === 'file' ? c.printer.path : '',
        caFile: c.caFile ?? '',
      };
    } catch {
      return null;
    }
  });
  ipcMain.handle('qms:setup-save', (_e, form: SetupForm) => {
    try {
      const cfg = configFromSetup(form);
      const { write } = configPaths();
      let target = write;
      try {
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, JSON.stringify(cfg, null, 2), 'utf8');
      } catch {
        // Dossier commun non accessible en écriture : dossier de l'utilisateur.
        target = join(app.getPath('userData'), 'config.json');
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, JSON.stringify(cfg, null, 2), 'utf8');
      }
      console.log(`[borne] configuration enregistrée : ${target}`);
      app.relaunch({ args: process.argv.slice(1).filter((a) => a !== '--configurer') });
      app.exit(0);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  });
  const win = new BrowserWindow({
    width: 820,
    height: 760,
    title: 'Configurer la borne',
    autoHideMenuBar: true,
    backgroundColor: '#f2f4f7',
    webPreferences: {
      preload: join(import.meta.dirname, 'setup-preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      devTools: DEV,
      spellcheck: false,
    },
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(SETUP_PAGE)}`);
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
  // Démarrage automatique : posé par l'installateur pour toute la machine (registre HKLM Run).
  let cfg: KioskConfig | null;
  try {
    cfg = SETUP ? null : loadConfig();
  } catch (e) {
    dialog.showErrorBox('Borne : configuration', `${e instanceof Error ? e.message : String(e)}\n\nLa fenêtre de configuration va s'ouvrir.`);
    cfg = null;
  }
  if (!cfg) {
    openSetup();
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

  // Caméra pour le QR code des rendez-vous, rien d'autre (voir permissions.ts).
  const serverUrl = cfg.serverUrl;
  session.defaultSession.setPermissionRequestHandler((_wc, permission, done, details) =>
    done(allowPermission(permission, details.requestingUrl, serverUrl, 'mediaTypes' in details ? (details.mediaTypes ?? []) : [])),
  );
  session.defaultSession.setPermissionCheckHandler((_wc, permission, origin) => allowPermissionCheck(permission, origin, serverUrl));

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
