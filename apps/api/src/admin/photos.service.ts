import { BadRequestException, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { InjectDb, type Db } from '../db/db.module.js';
import { userPhotos } from '../db/schema.js';

const MAX_BYTES = 300 * 1024;

/** Type réel d'après les premiers octets (le type annoncé par le navigateur ne compte pas). */
function sniff(buf: Buffer): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 12 && buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

/** Photos des agents (écran de guichet), gardées en base sur le serveur de l'agence. */
@Injectable()
export class PhotosService {
  constructor(@InjectDb() private readonly db: Db) {}

  /** `image` : data URL (`data:image/…;base64,…`), 300 Ko au plus, JPEG, PNG ou WebP. */
  async set(userId: string, image: string): Promise<void> {
    const m = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(image.trim());
    if (!m) throw new BadRequestException('Image attendue au format JPEG, PNG ou WebP');
    const data = Buffer.from(m[1], 'base64');
    if (data.length > MAX_BYTES) throw new BadRequestException('Image trop lourde : 300 Ko au plus');
    const mime = sniff(data);
    if (!mime) throw new BadRequestException('Image attendue au format JPEG, PNG ou WebP');
    await this.db
      .insert(userPhotos)
      .values({ userId, mime, data, updatedAt: new Date() })
      .onConflictDoUpdate({ target: userPhotos.userId, set: { mime, data, updatedAt: new Date() } });
  }

  async get(userId: string): Promise<{ mime: string; data: Buffer; updatedAt: Date } | undefined> {
    const [row] = await this.db.select().from(userPhotos).where(eq(userPhotos.userId, userId));
    return row;
  }

  async remove(userId: string): Promise<void> {
    await this.db.delete(userPhotos).where(eq(userPhotos.userId, userId));
  }
}
