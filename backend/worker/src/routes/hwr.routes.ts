// HWR (Handwritten Math Recognition) server-side: POST /api/hwr (protetto da requireAuth).
//
// Body: { image: "data:image/png;base64,...." }
// Chiama Workers AI (Llama 3.2 11B Vision, binding env.AI) con l'immagine in data URI
// e ritorna { latex } con il LaTeX ripulito (rimossi code fence ```latex ... ``` e testo extra).
//
// Primo uso del modello: alcuni modelli su Workers AI richiedono di accettare i termini
// con un prompt "agree" prima di poter essere usati. Se la risposta (eccezione o testo)
// contiene un errore di licenza/consenso, viene inviata una richiesta con prompt "agree"
// e poi viene rifatta la richiesta vera.
import { HttpError, json, pick, readJson } from '../index';

import type { Router } from '../index';

import type { Env } from '../types';

/** Modello vision usato per l'HWR. */
export const HWR_MODEL = '@cf/meta/llama-3.2-11b-vision-instruct' as const;

/** Prompt inviato al modello: solo LaTeX, niente altro. */
export const HWR_PROMPT =
  'Read the handwritten mathematical formula in this image and output ONLY the LaTeX code of the formula, nothing else. If there is no formula, output an empty string.';

/** Limite di dimensione per l'immagine in data URI (~8 MB decodificati). */
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

/** Output del modello vision (post-processed). */
interface VisionOutput {
  response?: string;
}

/** Ripulisce l'output del modello: rimuove code fence ```latex ... ``` e delimitatori $$. */
export function cleanLatexOutput(raw: string): string {
  let t = String(raw ?? '').trim();
  // code fence markdown: ```latex ... ``` (eventualmente con testo prima/dopo)
  const fence = /```[a-zA-Z]*\s*([\s\S]*?)```/.exec(t);
  if (fence && fence[1] !== undefined) t = fence[1].trim();
  // delimitatori math di contorno $...$ / $$...$$ / \(...\) / \[...\]
  t = t.replace(/^\$+/, '').replace(/\$+$/, '').trim();
  t = t.replace(/^\\\(/, '').replace(/\\\)$/, '').trim();
  t = t.replace(/^\\\[/, '').replace(/\\\]$/, '').trim();
  return t;
}

/** Esegue il modello vision con un prompt arbitrario (usato anche per "agree"). */
async function runVision(env: Env, imageDataUri: string, prompt: string): Promise<VisionOutput> {
  const out = await env.AI.run(HWR_MODEL, {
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

/** True se l'errore/testo sembra un errore di consenso/licenza del modello (primo uso → "agree"). */
function isConsentError(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e);
  return /agree|consent|licen[cs]e|terms of use|terms of service/i.test(msg);
}

/** Se il testo di risposta è un messaggio di consenso (non una formula), va ritentato dopo "agree". */
function looksLikeConsentText(text: string): boolean {
  return text.length < 300 && /agree|consent|licen[cs]e|terms of use|terms of service/i.test(text);
}

export function registerHwrRoutes(router: Router): void {
  // POST /api/hwr { image: "data:image/...;base64,..." } → { latex }
  router.post('/api/hwr', async ({ req, env }) => {
    const body = await readJson(req);
    const image = pick<string>(body, 'image');
    if (!image || !/^data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=\s]+$/.test(image)) {
      throw new HttpError(
        400,
        'Campo "image" mancante o non valido: atteso data URI "data:image/png;base64,...."',
        'bad_request',
      );
    }
    // stima dimensione decodificata (base64 → 3/4) e blocca immagini enormi
    const base64 = image.slice(image.indexOf(',') + 1);
    if (Math.floor((base64.length * 3) / 4) > MAX_IMAGE_BYTES) {
      throw new HttpError(413, 'Immagine troppo grande (max ~8 MB)', 'payload_too_large');
    }

    let out: VisionOutput;
    try {
      out = await runVision(env, image, HWR_PROMPT);
    } catch (e) {
      if (!isConsentError(e)) {
        throw new HttpError(
          502,
          `Errore Workers AI: ${e instanceof Error ? e.message : String(e)}`,
          'ai_error',
        );
      }
      // primo uso del modello: accetta i termini con prompt "agree", poi riprova la richiesta vera
      try {
        await runVision(env, image, 'agree');
      } catch {
        // best effort: riprova comunque la richiesta vera qui sotto
      }
      try {
        out = await runVision(env, image, HWR_PROMPT);
      } catch (e2) {
        throw new HttpError(
          502,
          `Errore Workers AI: ${e2 instanceof Error ? e2.message : String(e2)}`,
          'ai_error',
        );
      }
    }

    // a volte il messaggio di consenso arriva dentro la risposta (non come eccezione)
    const firstText = out.response ?? '';
    if (looksLikeConsentText(firstText)) {
      try {
        await runVision(env, image, 'agree');
        out = await runVision(env, image, HWR_PROMPT);
      } catch {
        // restituisce comunque il testo ripulito (probabilmente vuoto)
      }
    }

    const latex = cleanLatexOutput(out.response ?? '');
    return json({ latex });
  });
}
