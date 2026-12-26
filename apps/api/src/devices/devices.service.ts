import {
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { asc, eq } from 'drizzle-orm';
import { createHash, randomBytes } from 'node:crypto';
import {
  deviceProblems,
  isOnline,
  type DeviceState,
  type DeviceType,
} from '@qms/shared';
import { InjectDb, type Db } from '../db/db.module.js';
import { newId } from '../db/ids.js';
import { devices } from '../db/schema.js';
import { QueueEvents } from '../queue/queue-events.js';

export type DeviceRow = typeof devices.$inferSelect;

/** Seule l'empreinte du jeton est conservée : une fuite de la base ne donne pas les jetons. */
export const hashToken = (token: string) =>
  createHash('sha256').update(token).digest('hex');

export function toPublicDevice(d: DeviceRow, now = new Date()) {
  const { tokenHash: _h, ...rest } = d;
  return {
    ...rest,
    online: isOnline(d.lastSeenAt, now),
    problems: deviceProblems(d.state as DeviceState | null),
  };
}

/** Équipements de l'agence : appairage, signes de vie, alertes (slide 12). */
@Injectable()
export class DevicesService {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly events: QueueEvents,
  ) {}

  async register(agencyId: string, type: DeviceType, name: string) {
    const token = randomBytes(32).toString('base64url');
    const [d] = await this.db
      .insert(devices)
      .values({
        id: newId(),
        agencyId,
        type,
        name,
        tokenHash: hashToken(token),
      })
      .returning();
    return { device: toPublicDevice(d), token };
  }

  async list(agencyId: string) {
    const rows = await this.db
      .select()
      .from(devices)
      .where(eq(devices.agencyId, agencyId))
      .orderBy(asc(devices.name));
    const now = new Date();
    return rows.map((d) => toPublicDevice(d, now));
  }

  async findById(id: string) {
    const [d] = await this.db.select().from(devices).where(eq(devices.id, id));
    if (!d) throw new NotFoundException('Équipement introuvable');
    return d;
  }

  async remove(id: string) {
    await this.db.delete(devices).where(eq(devices.id, id));
  }

  /** Équipement correspondant au jeton, ou null. */
  async authenticate(
    token: string | undefined | null,
  ): Promise<DeviceRow | null> {
    if (!token) return null;
    const [d] = await this.db
      .select()
      .from(devices)
      .where(eq(devices.tokenHash, hashToken(token)));
    return d ?? null;
  }

  /** Enregistre le signe de vie ; alerte l'agence quand un nouveau problème apparaît. */
  async heartbeat(token: string | undefined, state: DeviceState) {
    const device = await this.authenticate(token);
    if (!device)
      throw new UnauthorizedException('Équipement inconnu ou retiré');

    const before = new Set(deviceProblems(device.state as DeviceState | null));
    const [updated] = await this.db
      .update(devices)
      .set({ lastSeenAt: new Date(), state })
      .where(eq(devices.id, device.id))
      .returning();

    const problems = deviceProblems(state);
    if (problems.some((p) => !before.has(p))) {
      this.events.emit([
        {
          type: 'device.alert',
          agencyId: device.agencyId,
          device: { id: device.id, name: device.name, type: device.type },
          problems,
        },
      ]);
    }
    return {
      device: toPublicDevice(updated),
      serverTime: new Date().toISOString(),
    };
  }
}
