import { DEFAULT_SECTORS } from '@qms/shared';
import type { DbOrTx } from '../db/db.module.js';
import { sectors } from '../db/schema.js';

/** Crée banque, hôpital et clinique s'ils manquent ; ne touche jamais à un secteur existant. */
export async function seedDefaultSectors(db: DbOrTx): Promise<void> {
  await db
    .insert(sectors)
    .values(
      DEFAULT_SECTORS.map((s, i) => ({
        ...structuredClone(s),
        services: structuredClone(s.services),
        documents: structuredClone(s.documents),
        builtIn: true,
        position: i,
      })),
    )
    .onConflictDoNothing({ target: sectors.code });
}
