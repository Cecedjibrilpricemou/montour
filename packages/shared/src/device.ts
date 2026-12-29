/** État remonté par un équipement à chaque signe de vie (borne, écran…). */
export interface DeviceState {
  printer?: {
    paper?: 'OK' | 'LOW' | 'OUT';
    jam?: boolean;
    coverOpen?: boolean;
    online?: boolean;
  };
  /** Version du logiciel de l'équipement. */
  appVersion?: string;
  [key: string]: unknown;
}

export const DeviceProblem = {
  PAPER_LOW: 'PAPER_LOW',
  PAPER_OUT: 'PAPER_OUT',
  PAPER_JAM: 'PAPER_JAM',
  COVER_OPEN: 'COVER_OPEN',
  PRINTER_OFFLINE: 'PRINTER_OFFLINE',
} as const;
export type DeviceProblem = (typeof DeviceProblem)[keyof typeof DeviceProblem];

/** Un équipement envoie un signe de vie toutes les 15 s. */
export const HEARTBEAT_INTERVAL_SECONDS = 15;
/** Sans signe de vie depuis 60 s, il est considéré hors ligne. */
export const OFFLINE_AFTER_SECONDS = 60;

/** Problèmes à signaler à l'administrateur (slide 12 : papier absent, bourrage…). */
export function deviceProblems(state: DeviceState | null | undefined): DeviceProblem[] {
  const p = state?.printer;
  if (!p) return [];
  const out: DeviceProblem[] = [];
  if (p.paper === 'OUT') out.push(DeviceProblem.PAPER_OUT);
  if (p.paper === 'LOW') out.push(DeviceProblem.PAPER_LOW);
  if (p.jam) out.push(DeviceProblem.PAPER_JAM);
  if (p.coverOpen) out.push(DeviceProblem.COVER_OPEN);
  if (p.online === false) out.push(DeviceProblem.PRINTER_OFFLINE);
  return out;
}

export function isOnline(lastSeenAt: Date | null | undefined, now: Date = new Date()): boolean {
  if (!lastSeenAt) return false;
  return now.getTime() - lastSeenAt.getTime() <= OFFLINE_AFTER_SECONDS * 1000;
}
