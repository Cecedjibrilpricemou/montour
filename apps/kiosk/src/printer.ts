import { connect, type Socket } from 'node:net';
import { writeFile } from 'node:fs/promises';
import type { PrinterConfig } from './config.ts';
import { parseStatus, STATUS_QUERIES, type PrinterState } from './escpos.ts';

export interface Printer {
  write(data: Uint8Array): Promise<void>;
  /** État lu sur l'imprimante, ou null si le raccordement ne permet pas de le lire. */
  status(): Promise<PrinterState | null>;
}

export function createPrinter(cfg: PrinterConfig & { timeoutMs?: number }): Printer {
  switch (cfg.type) {
    case 'tcp':
      return new TcpPrinter(cfg.host, cfg.port, cfg.timeoutMs ?? 3000);
    case 'file':
      return {
        write: (data) => writeFile(cfg.path, data),
        status: async () => null,
      };
    case 'none':
      return {
        write: async () => {
          throw new Error('Aucune imprimante configurée');
        },
        status: async () => null,
      };
  }
}

class TcpPrinter implements Printer {
  private readonly host: string;
  private readonly port: number;
  private readonly timeoutMs: number;

  constructor(host: string, port: number, timeoutMs: number) {
    this.host = host;
    this.port = port;
    this.timeoutMs = timeoutMs;
  }

  private open(): Promise<Socket> {
    return new Promise((resolve, reject) => {
      const sock = connect({ host: this.host, port: this.port });
      const timer = setTimeout(() => {
        sock.destroy();
        reject(new Error(`Imprimante injoignable (${this.host}:${this.port})`));
      }, this.timeoutMs);
      sock.once('connect', () => {
        clearTimeout(timer);
        resolve(sock);
      });
      sock.once('error', () => {
        clearTimeout(timer);
        reject(new Error(`Imprimante injoignable (${this.host}:${this.port})`));
      });
    });
  }

  async write(data: Uint8Array): Promise<void> {
    const sock = await this.open();
    await new Promise<void>((resolve, reject) => {
      sock.once('error', () => reject(new Error('Impression interrompue : imprimante déconnectée')));
      sock.end(data, () => resolve());
    });
  }

  async status(): Promise<PrinterState> {
    let sock: Socket;
    try {
      sock = await this.open();
    } catch {
      return { online: false };
    }
    const received: number[] = [];
    let wake: (() => void) | null = null;
    sock.on('data', (d) => {
      received.push(...d);
      wake?.();
    });
    sock.on('error', () => wake?.());
    try {
      for (let i = 0; i < STATUS_QUERIES.length; i++) {
        sock.write(STATUS_QUERIES[i]);
        const got = await new Promise<boolean>((resolve) => {
          if (received.length > i) return resolve(true);
          const timer = setTimeout(() => resolve(false), this.timeoutMs);
          wake = () => {
            if (received.length > i) {
              clearTimeout(timer);
              resolve(true);
            }
          };
        });
        if (!got) return { online: false };
      }
      return parseStatus(received.slice(0, 4));
    } finally {
      sock.destroy();
    }
  }
}
