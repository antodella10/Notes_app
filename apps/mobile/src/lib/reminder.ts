// Promemoria nota (PARITY-BACKLOG #10): pianifica una notifica locale con
// expo-notifications alla data/ora di Note.reminderAt.
//
// - L'id della notifica pianificata è persistito nel meta del DB locale
//   (`reminder.note.<id>`), così il promemoria può essere cancellato o
//   ripristinato anche dopo il riavvio dell'app.
// - syncNoteReminderAsync rialinea lo stato pianificato a Note.reminderAt
//   quando la nota viene aperta (o il campo cambia via sync).
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';

import { ensureDb, getMeta, setMeta } from './db';

const CHANNEL_ID = 'note-reminders';
const META_PREFIX = 'reminder.note.';

/** Metadati del promemoria pianificato per una nota. */
interface ReminderInfo {
  /** id della notifica ritornato da scheduleNotificationAsync */
  notifId: string;
  /** ISO 8601 della data pianificata (normalizzata) */
  at: string;
}

function readInfo(noteId: string): ReminderInfo | null {
  ensureDb();
  const raw = getMeta(`${META_PREFIX}${noteId}`);
  if (!raw) return null;
  try {
    const info = JSON.parse(raw) as ReminderInfo;
    return info?.notifId && info?.at ? info : null;
  } catch {
    return null;
  }
}

function writeInfo(noteId: string, info: ReminderInfo | null): void {
  ensureDb();
  setMeta(`${META_PREFIX}${noteId}`, info ? JSON.stringify(info) : '');
}

let handlerInstalled = false;

/**
 * Prepara l'ambiente notifiche (handler foreground + canale Android) e chiede
 * il permesso se manca. Ritorna true se le notifiche possono essere mostrate.
 */
export async function ensureReminderEnvAsync(): Promise<boolean> {
  if (!handlerInstalled) {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowAlert: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
    handlerInstalled = true;
  }
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: 'Promemoria note',
      importance: Notifications.AndroidImportance.HIGH,
      sound: null,
    });
  }
  const settings = await Notifications.getPermissionsAsync();
  if (settings.granted) return true;
  if (settings.canAskAgain) {
    const req = await Notifications.requestPermissionsAsync();
    return req.granted;
  }
  return false;
}

/** Cancella il promemoria pianificato di una nota (idempotente). */
export async function cancelNoteReminderAsync(noteId: string): Promise<void> {
  const info = readInfo(noteId);
  if (info) {
    try {
      await Notifications.cancelScheduledNotificationAsync(info.notifId);
    } catch {
      // notifica già scattata o rimossa: niente da fare
    }
  }
  writeInfo(noteId, null);
}

/**
 * Pianifica il promemoria di una nota alla data indicata. Ritorna false se la
 * data non è valida / è nel passato / il permesso è negato.
 */
export async function scheduleNoteReminderAsync(
  noteId: string,
  title: string,
  atIso: string,
): Promise<boolean> {
  const at = new Date(atIso);
  if (isNaN(at.getTime()) || at.getTime() <= Date.now()) return false;
  const ok = await ensureReminderEnvAsync();
  if (!ok) return false;
  await cancelNoteReminderAsync(noteId);
  const notifId = await Notifications.scheduleNotificationAsync({
    content: {
      title: title.trim() || 'Nota',
      body: 'Promemoria della nota',
      sound: 'default',
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: at,
      channelId: CHANNEL_ID,
    },
  });
  writeInfo(noteId, { notifId, at: at.toISOString() });
  return true;
}

/**
 * Rialinea il promemoria pianificato a note.reminderAt: pianifica se manca,
 * ripianifica se la data è cambiata, cancella se il campo è stato rimosso.
 */
export async function syncNoteReminderAsync(
  noteId: string,
  title: string,
  reminderAt: string | null | undefined,
): Promise<void> {
  if (!reminderAt) {
    await cancelNoteReminderAsync(noteId);
    return;
  }
  const at = new Date(reminderAt);
  if (isNaN(at.getTime())) {
    await cancelNoteReminderAsync(noteId);
    return;
  }
  const info = readInfo(noteId);
  if (info && info.at === at.toISOString()) return; // già pianificato
  await scheduleNoteReminderAsync(noteId, title, at.toISOString());
}

// ------------------------------------------------------------ input UI ----

const pad2 = (n: number) => String(n).padStart(2, '0');

/** Date -> "gg/mm/aaaa HH:mm" (fuso locale). */
export function formatDateTimeInput(d: Date): string {
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** Parsa "gg/mm/aaaa HH:mm" (o "gg/mm/aaaa") in Date locale; null se invalido. */
export function parseDateTimeInput(s: string): Date | null {
  const m = s.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2}))?$/);
  if (!m) return null;
  const d = new Date(
    Number(m[3]),
    Number(m[2]) - 1,
    Number(m[1]),
    m[4] !== undefined ? Number(m[4]) : 9,
    m[5] !== undefined ? Number(m[5]) : 0,
  );
  return isNaN(d.getTime()) ? null : d;
}
