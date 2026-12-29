import { Injectable, type ExecutionContext } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { createHash } from 'node:crypto';
import { DEVICE_TOKEN_HEADER } from '../devices/kiosk-access.guard.js';

/**
 * Limite de prise de tickets (`TICKET_RATE_LIMIT` par minute) : par borne quand elle présente son
 * jeton (plusieurs bornes derrière la même adresse ne se gênent pas), sinon par adresse IP.
 * Empêche de remplir la file à distance quand la plateforme est sur Internet.
 */
@Injectable()
export class TicketThrottlerGuard extends ThrottlerGuard {
  protected override async getTracker(req: Record<string, any>): Promise<string> {
    const token = req.headers?.[DEVICE_TOKEN_HEADER];
    return token
      ? `device:${createHash('sha256').update(String(token)).digest('hex')}`
      : `ip:${req.ip}`;
  }

  protected override async getErrorMessage(_context: ExecutionContext): Promise<string> {
    return 'Trop de tickets demandés depuis cet appareil. Réessayez dans une minute.';
  }
}
