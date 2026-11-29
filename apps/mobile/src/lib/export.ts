// Export & share di una nota (docs/PARITY-BACKLOG.md #22, P0):
// - noteToMarkdown / noteToPlainText: serializzazione dei blocchi in testo
// - exportPdf: HTML generato dai blocchi -> expo-print printToFileAsync
// - exportImage: blocchi disegno (stroke JSON) -> file SVG
// - shareFile: apre la share sheet nativa via expo-sharing
//
// Nota: i file esportati finiscono in FileSystem.cacheDirectory; il PDF
// incorpora le immagini come data-URI base64 (limite ~qualche MB di HTML,
// WebView di expo-print su Android).
import * as FileSystem from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';

import { blocksToPlainText, getAttachmentLocal } from '@note-app/shared';
import type { Note, NoteBlock } from '@note-app/shared';

import type { Stroke } from '../types';

import { ensureAttachmentUri, loadDrawingStrokes } from './attachments';
import { formatDate, parseInline } from './utils';

/** MIME type dei formati esportabili. */
export const MIME = {
  pdf: 'application/pdf',
  txt: 'text/plain; charset=utf-8',
  md: 'text/markdown; charset=utf-8',
  svg: 'image/svg+xml',
} as const;

export type ExportFormat = keyof typeof MIME;

/** Nome file sicuro (senza caratteri proibiti) derivato dal titolo della nota. */
export function safeFileName(note: Note): string {
  const base = (note.title || 'nota')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
  return base || 'nota';
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Segmento markdown-lite -> markup HTML (riusa parseInline di utils). */
function inlineToHtml(text: string): string {
  return parseInline(text)
    .map((seg) => {
      const t = escapeHtml(seg.text);
      if (seg.bold) return `<strong>${t}</strong>`;
      if (seg.italic) return `<em>${t}</em>`;
      return t;
    })
    .join('');
}

/** Serializza la nota in Markdown (title H1, checklist, math in $$…$$). */
export function noteToMarkdown(note: Note): string {
  const parts: string[] = [];
  if (note.title) parts.push(`# ${note.title}`, '');
  for (const b of note.content) {
    switch (b.type) {
      case 'text':
        if (b.payload.text) parts.push(b.payload.text, '');
        break;
      case 'checklist':
        if (b.payload.items.length) {
          parts.push(
            b.payload.items.map((i) => `- [${i.checked ? 'x' : ' '}] ${i.text}`).join('\n'),
            '',
          );
        }
        break;
      case 'image':
        parts.push(`![${b.payload.caption ?? 'Immagine'}](attachment://${b.payload.attachmentId})`, '');
        break;
      case 'drawing':
        parts.push(`![Disegno](attachment://${b.payload.attachmentId})`, '');
        break;
      case 'math':
        parts.push('$$', b.payload.latex, '$$', '');
        if (b.payload.result) parts.push(`> = ${b.payload.result}`, '');
        break;
    }
  }
  return `${parts.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
}

/** Testo piano della nota (titolo + blocchi, senza marcatori markdown). */
export function noteToPlainText(note: Note): string {
  const body = blocksToPlainText(note.content);
  return note.title ? `${note.title}\n\n${body}` : body;
}

/**
 * SVG standalone degli stroke di un disegno. Il fondo è bianco e le stroke
 * "eraser" sono ridisegnate in bianco (nell'app usano theme.colors.card, che
 * in tema chiaro è bianco: stesso effetto visivo).
 */
export function strokesToSvg(strokes: Stroke[], width = 640, height = 360): string {
  const all = strokes.flatMap((s) => s.points);
  const pad = 12;
  const minX = Math.min(...all.map((p) => p.x));
  const maxX = Math.max(...all.map((p) => p.x));
  const minY = Math.min(...all.map((p) => p.y));
  const maxY = Math.max(...all.map((p) => p.y));
  const w = Math.max(maxX - minX, 1);
  const h = Math.max(maxY - minY, 1);
  const scale = Math.min((width - pad * 2) / w, (height - pad * 2) / h);
  const offsetX = (width - pad * 2 - w * scale) / 2;
  const offsetY = (height - pad * 2 - h * scale) / 2;
  const px = (x: number) => pad + (x - minX) * scale + offsetX;
  const py = (y: number) => pad + (y - minY) * scale + offsetY;
  const polylines = strokes
    .filter((s) => s.points.length > 0)
    .map(
      (s) =>
        `<polyline points="${s.points
          .map((p) => `${px(p.x).toFixed(1)},${py(p.y).toFixed(1)}`)
          .join(' ')}" fill="none" stroke="${s.eraser ? '#ffffff' : s.color}" stroke-width="${s.width}" stroke-linecap="round" stroke-linejoin="round"/>`,
    )
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect x="0" y="0" width="${width}" height="${height}" fill="#ffffff"/>${polylines}</svg>`;
}

/** HTML di un singolo blocco per il PDF (immagini come data-URI base64, disegni come SVG inline). */
async function blockToHtml(b: NoteBlock): Promise<string> {
  switch (b.type) {
    case 'text':
      return b.payload.text.trim() ? `<p>${inlineToHtml(b.payload.text)}</p>` : '';
    case 'checklist':
      return b.payload.items.length
        ? `<ul class="checklist">${b.payload.items
            .map((i) => `<li>${i.checked ? '☑' : '☐'} ${escapeHtml(i.text)}</li>`)
            .join('')}</ul>`
        : '';
    case 'image': {
      const uri = await ensureAttachmentUri(b.payload.attachmentId);
      if (!uri) return `<p class="missing">[immagine non disponibile in locale]</p>`;
      const b64 = await FileSystem.readAsStringAsync(uri, {
        encoding: FileSystem.EncodingType.Base64,
      });
      const mime = getAttachmentLocal(b.payload.attachmentId)?.mimeType ?? 'image/jpeg';
      const caption = b.payload.caption
        ? `<figcaption>${escapeHtml(b.payload.caption)}</figcaption>`
        : '';
      return `<figure><img src="data:${mime};base64,${b64}"/>${caption}</figure>`;
    }
    case 'drawing': {
      const strokes = await loadDrawingStrokes(b.payload.attachmentId);
      return strokes.length ? `<figure>${strokesToSvg(strokes)}</figure>` : '';
    }
    case 'math':
      return (
        `<div class="math">ƒ ${escapeHtml(b.payload.latex)}</div>` +
        (b.payload.result ? `<div class="math-result">= ${escapeHtml(b.payload.result)}</div>` : '')
      );
    default:
      return '';
  }
}

/** HTML completo della nota (per printToFileAsync). */
export async function noteToHtml(note: Note): Promise<string> {
  const body = (await Promise.all(note.content.map(blockToHtml))).join('\n');
  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"/>
<style>
  body { font-family: -apple-system, 'Segoe UI', Roboto, sans-serif; color: #1a1a1a; padding: 24px 28px; margin: 0; }
  h1 { font-size: 24px; margin: 0; }
  .date { color: #8a8a8a; font-size: 12px; margin: 4px 0 18px; }
  p { font-size: 15px; line-height: 1.5; margin: 8px 0; }
  ul.checklist { list-style: none; padding-left: 0; margin: 8px 0; }
  ul.checklist li { font-size: 15px; line-height: 1.6; }
  figure { margin: 12px 0; text-align: center; }
  figure img, figure svg { max-width: 100%; height: auto; border-radius: 8px; }
  figcaption { color: #8a8a8a; font-size: 12px; margin-top: 4px; }
  .math { font-family: 'Cambria Math', Georgia, serif; font-size: 17px; background: #f5f5f7; border-radius: 8px; padding: 8px 12px; margin: 8px 0; }
  .math-result { font-size: 15px; color: #3b7ded; margin: -4px 0 8px 12px; }
  .missing { color: #8a8a8a; font-style: italic; }
</style>
</head>
<body>
<h1>${escapeHtml(note.title || 'Nota')}</h1>
<div class="date">${escapeHtml(formatDate(note.updatedAt))}</div>
${body}
</body>
</html>`;
}

function cachePath(name: string): string {
  return `${FileSystem.cacheDirectory ?? ''}${name}`;
}

/** Esporta la nota in PDF (via expo-print) e ritorna l'uri del file. */
export async function exportPdf(note: Note): Promise<string> {
  const html = await noteToHtml(note);
  const { uri } = await Print.printToFileAsync({ html });
  return uri;
}

/** Esporta la nota come file .txt o .md in cacheDirectory; ritorna il path. */
export async function exportNoteFile(note: Note, format: 'txt' | 'md'): Promise<string> {
  const content = format === 'md' ? noteToMarkdown(note) : noteToPlainText(note);
  const path = cachePath(`${safeFileName(note)}.${format}`);
  await FileSystem.writeAsStringAsync(path, content, {
    encoding: FileSystem.EncodingType.UTF8,
  });
  return path;
}

/**
 * Esporta il primo blocco disegno con degli stroke come immagine SVG.
 * Ritorna il path del file, oppure null se la nota non ha disegni.
 */
export async function exportImage(note: Note): Promise<string | null> {
  for (const b of note.content) {
    if (b.type !== 'drawing' || !b.payload.attachmentId) continue;
    const strokes = await loadDrawingStrokes(b.payload.attachmentId);
    if (!strokes.length) continue;
    const path = cachePath(`${safeFileName(note)}-disegno.svg`);
    await FileSystem.writeAsStringAsync(path, strokesToSvg(strokes), {
      encoding: FileSystem.EncodingType.UTF8,
    });
    return path;
  }
  return null;
}

/** Apre la share sheet nativa sul file (expo-sharing). */
export async function shareFile(
  uri: string,
  mimeType: string,
  dialogTitle?: string,
): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('La condivisione non è disponibile su questo dispositivo.');
  }
  await Sharing.shareAsync(uri, { mimeType, dialogTitle });
}
