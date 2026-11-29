// Lock note (PARITY-BACKLOG #17): PIN locale con hash SHA-256 + salt e sblocco
// biometrico via expo-local-authentication.
// - Il PIN hash e il salt vivono nel meta del DB locale (getMeta/setMeta di @note-app/shared).
// - Lo stato "locked" di ogni nota vive nel meta con chiave `lock.note.<id>`;
//   il campo Note.locked arriva da un altro batch: accesso difensivo (optional chaining).
// - Dopo MAX_ATTEMPTS PIN errati c'e' un cooldown temporaneo (parita' con Samsung Notes).
import * as LocalAuthentication from 'expo-local-authentication';

import { sha256Hex, utf8ToBytes } from './binary';
import { ensureDb, getMeta, getNoteLocal, setMeta } from './db';

export const PIN_MIN_LENGTH = 4;
export const PIN_MAX_LENGTH = 6;

const META_PIN_HASH = 'lock.pinHash';
const META_PIN_SALT = 'lock.pinSalt';
const META_NOTE_PREFIX = 'lock.note.';
const META_FAIL_COUNT = 'lock.failCount';
const META_FAIL_UNTIL = 'lock.failUntil';

const MAX_ATTEMPTS = 5;
const LOCKOUT_MS = 30_000; // 30 s di blocco dopo troppi tentativi errati

/** PIN valido: 4-6 cifre. */
export function isValidPin(pin: string): boolean {
  return new RegExp(`^\\d{${PIN_MIN_LENGTH},${PIN_MAX_LENGTH}}$`).test(pin);
}

function hashPin(pin: string, salt: string): string {
  return sha256Hex(utf8ToBytes(`${salt}:${pin}`));
}

function randomSalt(): string {
  let s = '';
  for (let i = 0; i < 32; i++) s += Math.floor(Math.random() * 16).toString(16);
  return s;
}

/** True se l'utente ha gia' configurato un PIN per il lock delle note. */
export function isLockEnabled(): boolean {
  ensureDb();
  const hash = getMeta(META_PIN_HASH);
  return hash !== null && hash.length > 0;
}

/** Imposta (o sostituisce) il PIN di lock. Lancia se il PIN non e' 4-6 cifre. */
export function setupPin(pin: string): void {
  ensureDb();
  if (!isValidPin(pin)) {
    throw new Error(`PIN non valido: servono da ${PIN_MIN_LENGTH} a ${PIN_MAX_LENGTH} cifre`);
  }
  const salt = randomSalt();
  setMeta(META_PIN_SALT, salt);
  setMeta(META_PIN_HASH, hashPin(pin, salt));
  resetFailures();
}

/** Rimuove il PIN (da chiamare solo dopo un verifyPin riuscito). */
export function clearPin(): void {
  ensureDb();
  setMeta(META_PIN_HASH, '');
  setMeta(META_PIN_SALT, '');
  resetFailures();
}

function resetFailures(): void {
  setMeta(META_FAIL_COUNT, '0');
  setMeta(META_FAIL_UNTIL, '0');
}

function registerFailure(): void {
  const count = (parseInt(getMeta(META_FAIL_COUNT) ?? '0', 10) || 0) + 1;
  setMeta(META_FAIL_COUNT, String(count));
  if (count >= MAX_ATTEMPTS) {
    setMeta(META_FAIL_UNTIL, String(Date.now() + LOCKOUT_MS));
    setMeta(META_FAIL_COUNT, '0');
  }
}

/** ms rimanenti di cooldown dopo troppi tentativi errati (0 se non attivo). */
export function getLockoutRemainingMs(): number {
  ensureDb();
  const until = parseInt(getMeta(META_FAIL_UNTIL) ?? '0', 10) || 0;
  return Math.max(0, until - Date.now());
}

/** True se il cooldown anti brute-force e' attivo. */
export function isLockedOut(): boolean {
  return getLockoutRemainingMs() > 0;
}

/** Verifica il PIN contro l'hash salvato. Registra il fallimento se errato. */
export function verifyPin(pin: string): boolean {
  ensureDb();
  if (isLockedOut() || !isValidPin(pin)) return false;
  const hash = getMeta(META_PIN_HASH);
  const salt = getMeta(META_PIN_SALT);
  if (!hash || !salt || hash.length === 0) return false;
  if (hashPin(pin, salt) === hash) {
    resetFailures();
    return true;
  }
  registerFailure();
  return false;
}

// ------------------------------------------------------------- biometrico ---

/** True se il device ha hardware biometrico (impronta/viso) con almeno un enrolled. */
export async function hasBiometricHardwareAsync(): Promise<boolean> {
  const hasHardware = await LocalAuthentication.hasHardwareAsync();
  if (!hasHardware) return false;
  return await LocalAuthentication.isEnrolledAsync();
}

/** Sblocco biometrico di sistema (impronta/viso/FaceID). */
export async function biometricUnlockAsync(
  promptMessage = 'Sblocca la nota',
): Promise<boolean> {
  const result = await LocalAuthentication.authenticateAsync({
    promptMessage,
    cancelLabel: 'Annulla',
    disableDeviceFallback: false,
  });
  return result.success;
}

// ---------------------------------------------------- stato lock per nota ---

/** True se la nota e' bloccata (meta locale, piu' eventuale campo Note.locked futuro). */
export function isNoteLocked(noteId: string): boolean {
  ensureDb();
  if (getMeta(`${META_NOTE_PREFIX}${noteId}`) === '1') return true;
  // Campo Note.locked (aggiunto in un batch successivo): accesso difensivo.
  const note = getNoteLocal(noteId) as ({ locked?: boolean } | null) | undefined;
  return Boolean(note?.locked);
}

/** Blocca la nota: persiste il flag nel meta del DB locale. */
export function lockNote(noteId: string): void {
  ensureDb();
  setMeta(`${META_NOTE_PREFIX}${noteId}`, '1');
}

/** Sblocca la nota: persiste il flag nel meta del DB locale. */
export function unlockNote(noteId: string): void {
  ensureDb();
  setMeta(`${META_NOTE_PREFIX}${noteId}`, '0');
}
