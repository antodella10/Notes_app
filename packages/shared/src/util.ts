/**
 * Utility pure condivise (nessuna dipendenza da React Native / Expo).
 */

/** Timestamp corrente in formato ISO 8601 (UTC). */
export function nowIso(): string {
  return new Date().toISOString();
}

/**
 * UUID v4. Usa crypto.randomUUID quando disponibile (Expo SDK 51+, web),
 * altrimenti fallback RFC 4122 basato su Math.random.
 */
export function uuidv4(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = Math.floor(Math.random() * 16);
    const v = ch === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/** Pausa asincrona. */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
