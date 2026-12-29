/**
 * Fenêtre de premier démarrage : seule l'action « enregistrer la configuration » est exposée.
 * Fichier CommonJS (.cts) : exigé pour un script de préchargement en bac à sable.
 */
const electron = require('electron') as typeof import('electron');

electron.contextBridge.exposeInMainWorld('qmsSetup', {
  save: (form: unknown): Promise<{ ok: true } | { ok: false; error: string }> => electron.ipcRenderer.invoke('qms:setup-save', form),
  current: (): Promise<{ link: string; printer: string; printerHost: string; printerPort: string; printerPath: string; caFile: string } | null> =>
    electron.ipcRenderer.invoke('qms:setup-current'),
});
