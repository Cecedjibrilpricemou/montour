/**
 * Pont entre la page de la borne et Electron : seule l'impression du ticket est exposée.
 * Fichier CommonJS (.cts) : exigé pour un script de préchargement en bac à sable.
 */
const electron = require('electron') as typeof import('electron');
import type { KioskBridge, PrintableTicket } from '@qms/shared';

const bridge: KioskBridge = {
  printTicket: (ticket: PrintableTicket) => electron.ipcRenderer.invoke('qms:print-ticket', ticket),
};

electron.contextBridge.exposeInMainWorld('qmsKiosk', bridge);
