// AI endpoints (protetti da requireAuth):
//   POST /api/stt        { audio: dataURI audio oppure chiave allegato R2 } → { text }
//   POST /api/ocr        { image: dataURI immagine }                        → { text }
//   POST /api/ai/assist  { text, op: summarize|format|translate, targetLang? } → { result }
//
// Tutti usano il binding Workers AI (env.AI). Come per /api/hwr, al primo uso
// alcuni modelli richiedono l'accettazione dei termini con un prompt "agree":
// se la richiesta fallisce (o risponde) con un messaggio di consenso/licenza,
// viene inviato "agree" e poi la richiesta viene rifatta.
import { HttpError, json, pick, readJson } from '../index';

import type { Router } from '../index';

import type { Env } from '../types';

// ---------- modelli ----------

/** Modello speech-to-text (Whisper). */
export const STT_MODEL = '@cf/openai/whisper' as const;
/** Modello vision per l'OCR (stesso di /api/hwr). */
export const OCR_MODEL = '@cf/meta/llama-3.2-11b-vision-instruct' as const;
/** Modello LLM per summarize/format/translate. */
export const ASSIST_MODEL = '@cf/meta/llama-3.1-8b-instruct' as const;

// ---------- prompt e limiti ----------

/** Prompt inviato al modello vision per l'OCR: solo il testo leggibile, niente altro. */
export const OCR_PROMPT =
  'Extract all readable text from this image and output ONLY the extracted text, preserving the original language and line breaks. If there is no readable text, output an empty string.';

/** Operazioni ammesse da /api/ai/assist. */
export type AssistOp = 'summarize' | 'format' | 'translate';

const ASSIST_OPS: AssistOp[] = ['summarize', 'format', 'translate'];

/** System prompt per /api/ai/assist in base all'operazione richiesta. */
export function assistSystemPrompt(op: AssistOp, targetLang?: string): string {
  switch (op) {
    case 'summarize':
      return 'You are a helpful assistant. Summarize the user text concisely, in the same language as the text. Output ONLY the summary, with no preamble.';
    case 'format':
      return 'You are a helpful assistant. Clean up and format the user text: fix typos, punctuation, spacing and paragraph structure, keeping the original language and meaning. Output ONLY the formatted text.';
    case 'translate':
      return `You are a translator. Translate the user text into ${targetLang ?? 'English'}. Output ONLY the translation, with no explanations.`;
  }
}

/** Limite di dimensione per l'immagine OCR (~8 MB decodificati, come /api/hwr). */
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
/** Limite di dimensione per l'audio STT (~25 MB decodificati). */
const MAX_AUDIO_BYTES = 25 * 1024 * 1024;
/** Limite di lunghezza del testo per /api/ai/assist. */
const MAX_ASSIST_CHARS = 50_000;

// ---------- output dei modelli ----------

interface VisionOutput {
  response?: string;
}

interface ChatOutput {
  response?: string;
}

interface WhisperOutput {
  text?: string;
}

// ---------- helper ----------

/** Decodifica base64 in byte (atob, come attachments.routes.ts). */
function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/** Errore uniforme 502 per fallimenti Workers AI. */
function aiError(e: unknown): HttpError {
  return new HttpError(
    502,
    `Errore Workers AI: ${e instanceof Error ? e.message : String(e)}`,
    'ai_error',
  );
}

/** True se l'errore/testo sembra un errore di consenso/licenza del modello (primo uso → "agree"). */
function isConsentError(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e);
  return /agree|consent|licen[cs]e|terms of use|terms of service/i.test(msg);
}

/** Se il testo di risposta è un messaggio di consenso (non il risultato), va ritentato dopo "agree". */
function looksLikeConsentText(text: string): boolean {
  return text.length < 300 && /agree|consent|licen[cs]e|terms of use|terms of service/i.test(text);
}

/** Esegue il modello vision con un prompt arbitrario (usato anche per "agree"). */
async function runVision(env: Env, imageDataUri: string, prompt: string): Promise<VisionOutput> {
  const out = await env.AI.run(OCR_MODEL, {
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: prompt },
          { type: 'image_url', image_url: { url: imageDataUri } },
        ],
      },
    ],
  });
  return (out ?? {}) as VisionOutput;
}

/** Vision con gestione del consenso al primo uso: retry dopo "agree" (come hwr.routes.ts). */
async function visionWithConsent(env: Env, imageDataUri: string, prompt: string): Promise<VisionOutput> {
  let out: VisionOutput;
  try {
    out = await runVision(env, imageDataUri, prompt);
  } catch (e) {
    if (!isConsentError(e)) throw aiError(e);
    try {
      await runVision(env, imageDataUri, 'agree');
    } catch {
      // best effort: riprova comunque la richiesta vera qui sotto
    }
    try {
      out = await runVision(env, imageDataUri, prompt);
    } catch (e2) {
      throw aiError(e2);
    }
  }
  if (looksLikeConsentText(out.response ?? '')) {
    try {
      await runVision(env, imageDataUri, 'agree');
      out = await runVision(env, imageDataUri, prompt);
    } catch {
      // restituisce comunque il testo (probabilmente vuoto)
    }
  }
  return out;
}

/** Ripulisce l'output OCR: trim, rimuove un eventuale code fence che racchiude tutto il testo. */
function cleanOcrOutput(raw: string): string {
  let t = String(raw ?? '').trim();
  const fenced = /^```[a-zA-Z]*\s*([\s\S]*?)```$/.exec(t);
  if (fenced && fenced[1] !== undefined) t = fenced[1].trim();
  return t;
}

/** Esegue il LLM con una lista di messaggi chat. */
async function runChat(env: Env, messages: { role: string; content: string }[]): Promise<ChatOutput> {
  const out = await env.AI.run(ASSIST_MODEL, { messages });
  return (out ?? {}) as ChatOutput;
}

/** LLM con gestione del consenso al primo uso: retry dopo "agree". */
async function chatWithConsent(
  env: Env,
  messages: { role: string; content: string }[],
): Promise<ChatOutput> {
  let out: ChatOutput;
  try {
    out = await runChat(env, messages);
  } catch (e) {
    if (!isConsentError(e)) throw aiError(e);
    try {
      await runChat(env, [{ role: 'user', content: 'agree' }]);
    } catch {
      // best effort: riprova comunque la richiesta vera qui sotto
    }
    try {
      out = await runChat(env, messages);
    } catch (e2) {
      throw aiError(e2);
    }
  }
  if (looksLikeConsentText(out.response ?? '')) {
    try {
      await runChat(env, [{ role: 'user', content: 'agree' }]);
      out = await runChat(env, messages);
    } catch {
      // restituisce comunque il testo (probabilmente vuoto)
    }
  }
  return out;
}

/** Estrae e valida un'immagine in data URI dal body; ritorna la dimensione stimata in byte. */
function validateImageDataUri(image: string | undefined): { dataUri: string; byteLength: number } {
  if (
    !image ||
    !/^data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/\s=]+$/.test(image)
  ) {
    throw new HttpError(
      400,
      'Campo "image" mancante o non valido: atteso data URI "data:image/png;base64,...."',
      'bad_request',
    );
  }
  const base64 = image.slice(image.indexOf(',') + 1);
  const byteLength = Math.floor((base64.length * 3) / 4);
  if (byteLength > MAX_IMAGE_BYTES) {
    throw new HttpError(413, 'Immagine troppo grande (max ~8 MB)', 'payload_too_large');
  }
  return { dataUri: image, byteLength };
}

export function registerAiRoutes(router: Router): void {
  // POST /api/stt { audio: "data:audio/...;base64,...." oppure "<userId>/<uuid>.ext" (chiave R2) } → { text }
  router.post('/api/stt', async ({ req, env, user }) => {
    const body = await readJson(req);
    const audio = pick<string>(body, 'audio');
    if (!audio || typeof audio !== 'string') {
      throw new HttpError(
        400,
        'Campo "audio" mancante: atteso data URI "data:audio/mpeg;base64,...." oppure chiave allegato "<userId>/<id>.<ext>"',
        'bad_request',
      );
    }

    let audioBytes: Uint8Array;
    if (audio.startsWith('data:')) {
      if (!/^data:audio\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/\s=]+$/.test(audio)) {
        throw new HttpError(
          400,
          'Campo "audio" non valido: atteso data URI "data:audio/mpeg;base64,...."',
          'bad_request',
        );
      }
      audioBytes = base64ToBytes(audio.slice(audio.indexOf(',') + 1));
    } else {
      // chiave allegato R2: ownership come GET /api/attachments/*key
      const key = audio;
      if (!key.startsWith(`${user!.id}/`)) {
        throw new HttpError(403, 'Non hai accesso a questo allegato', 'forbidden');
      }
      const obj = await env.ATTACHMENTS.get(key);
      if (!obj) throw new HttpError(404, 'Allegato non trovato', 'not_found');
      audioBytes = new Uint8Array(await obj.arrayBuffer());
    }

    if (audioBytes.byteLength === 0) {
      throw new HttpError(400, 'Audio vuoto', 'bad_request');
    }
    if (audioBytes.byteLength > MAX_AUDIO_BYTES) {
      throw new HttpError(413, 'Audio troppo grande (max ~25 MB)', 'payload_too_large');
    }

    let out: WhisperOutput;
    try {
      // Workers AI (whisper) accetta l'audio come array di byte (number[])
      out = (await env.AI.run(STT_MODEL, { audio: Array.from(audioBytes) })) as WhisperOutput;
    } catch (e) {
      throw aiError(e);
    }
    return json({ text: String(out.text ?? '') });
  });

  // POST /api/ocr { image: "data:image/...;base64,...." } → { text }
  router.post('/api/ocr', async ({ req, env }) => {
    const body = await readJson(req);
    const image = pick<string>(body, 'image');
    const { dataUri } = validateImageDataUri(image);
    const out = await visionWithConsent(env, dataUri, OCR_PROMPT);
    return json({ text: cleanOcrOutput(out.response ?? '') });
  });

  // POST /api/ai/assist { text, op: "summarize"|"format"|"translate", targetLang? } → { result }
  router.post('/api/ai/assist', async ({ req, env }) => {
    const body = await readJson(req);
    const text = pick<string>(body, 'text');
    const op = pick<string>(body, 'op');
    const targetLang = pick<string>(body, 'targetLang', 'target_lang', 'lang');

    if (!text || typeof text !== 'string' || !text.trim()) {
      throw new HttpError(400, 'Campo "text" mancante o vuoto', 'bad_request');
    }
    if (text.length > MAX_ASSIST_CHARS) {
      throw new HttpError(413, `Testo troppo lungo (max ${MAX_ASSIST_CHARS} caratteri)`, 'payload_too_large');
    }
    if (!op || !ASSIST_OPS.includes(op as AssistOp)) {
      throw new HttpError(
        400,
        'Campo "op" mancante o non valido: atteso "summarize" | "format" | "translate"',
        'bad_request',
      );
    }

    const messages = [
      { role: 'system', content: assistSystemPrompt(op as AssistOp, targetLang) },
      { role: 'user', content: text },
    ];
    const out = await chatWithConsent(env, messages);
    return json({ result: String(out.response ?? '').trim() });
  });
}
