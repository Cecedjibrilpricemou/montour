import { v7 } from 'uuid';

/** Identifiant UUIDv7 : unique entre agences et triable dans le temps. */
export const newId = (): string => v7();
