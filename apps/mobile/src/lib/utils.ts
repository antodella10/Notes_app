import { blocksToPlainText, uuidv4 } from '@note-app/shared';

import type { Note } from '@note-app/shared';

/** UUID v4 (da @note-app/shared). */
export const uid = uuidv4;

/** Data stile Samsung Notes: oggi -> HH:mm, ieri -> "Ieri HH:mm", altrimenti dd/mm/yyyy. */
export function formatDate(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const now = new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  if (d.toDateString() === now.toDateString()) return `${hh}:${mm}`;
  const yest = new Date(now);
  yest.setDate(now.getDate() - 1);
  if (d.toDateString() === yest.toDateString()) return `Ieri ${hh}:${mm}`;
  const dd = String(d.getDate()).padStart(2, '0');
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mo}/${d.getFullYear()}`;
}

export interface InlineSeg {
  text: string;
  bold?: boolean;
  italic?: boolean;
}

/** Parsing markdown-lite inline: **grassetto** e *corsivo*. */
export function parseInline(text: string): InlineSeg[] {
  const segs: InlineSeg[] = [];
  const re = /\*\*(.+?)\*\*|\*(.+?)\*/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) segs.push({ text: text.slice(last, m.index) });
    if (m[1] !== undefined) segs.push({ text: m[1], bold: true });
    else segs.push({ text: m[2] ?? '', italic: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) segs.push({ text: text.slice(last) });
  return segs.length > 0 ? segs : [{ text }];
}

export function stripInline(text: string): string {
  return text.replace(/\*\*(.+?)\*\*/g, '$1').replace(/\*(.+?)\*/g, '$1');
}

/** Testo di anteprima della nota (usato nella lista home): deriva dai blocchi via blocksToPlainText. */
export function previewOf(note: Note): string {
  const t = blocksToPlainText(note.content ?? []).trim();
  if (!t) return '';
  return t.split('\n').slice(0, 3).join(' · ').slice(0, 160);
}
