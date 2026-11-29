/**
 * hwr.ts — Handwritten Math Recognition (HWR) per @note-app/math-engine.
 *
 * API:  recognize(strokes: { x, y, t }[]) -> Promise<{ latex, confidence, symbols }>
 *
 * Pipeline:
 *   1. segmentazione per gap temporali: un salto di tempo > gapMs tra due punti = penna alzata
 *   2. raggruppamento degli stroke in simboli (gap temporale piccolo + gap spaziale piccolo)
 *   3. normalizzazione (bbox -> quadrato unitario, aspect ratio preservato) e rasterizzazione
 *      di ogni simbolo su bitmap 64x64 (float32, 0..1)
 *   4. modello ONNX caricato con react-native-fast-tflite (loadModel) ed eseguito per simbolo;
 *      output = logits [T, |vocab|] decodificati con greedy CTC (collapse ripetuti, blank = indice 0)
 *   5. se il modello manca o fallisce: fallback euristico (feature geometriche della bitmap)
 *
 * ## Modello ONNX — IMPORTANTE
 * `src/assets/math_ocr.onnx` è un PLACEHOLDER: va sostituito con un modello addestrato.
 * Contratto del modello previsto da questo file:
 *   - input  : Float32Array 64*64, grayscale 0..1 (1 = inchiostro), riga 0 = alto
 *   - output : logits [T, |HWR_VOCAB|] (oppure [1, T, |HWR_VOCAB|]); decodifica greedy CTC
 * Come produrlo (es. CoMER — https://github.com/ViViDboarder/CoMER, oppure TrOCR math):
 *   1. Addestra il modello sul dataset CROHME (o simile) con il vocabolario di HWR_VOCAB.
 *   2. Esporta in ONNX, es.:
 *        torch.onnx.export(model, dummy_input, 'math_ocr.onnx',
 *          input_names=['image'], output_names=['logits'],
 *          dynamic_axes={'image': {1: 'H', 2: 'W}, 'logits': {1: 'T'}}, opset_version=17)
 *      (per architetture encoder-decoder come CoMER esporta il decoder con la cache dei token
 *       oppure l'intero modello e adegua `recognizeWithModel` a input/output del grafo).
 *   3. Opzionale: quantizza (int8) per ridurre dimensione e latenza su device mobili.
 *   4. Copia il file in `src/assets/math_ocr.onnx` e includilo nel bundle dell'app
 *      (es. estensione assets in metro.config.js o copia in android/app/src/main/assets).
 *   5. Mantieni HWR_VOCAB allineato all'ordine dei token del modello.
 * Finché il modello non è presente, recognize() usa automaticamente il fallback euristico.
 */

/* ------------------------------- tipi -------------------------------- */

export interface StrokePoint {
  x: number;
  y: number;
  /** timestamp in ms (es. Date.now() alla cattura del punto) */
  t: number;
}

export interface RecognizedSymbol {
  latex: string;
  /** 0..1 */
  confidence: number;
}

export interface RecognitionResult {
  latex: string;
  /** 0..1, media delle confidenze dei simboli */
  confidence: number;
  symbols: RecognizedSymbol[];
}

export interface RecognizeOptions {
  /** Soglia di gap temporale (ms) per "penna alzata"/nuovo simbolo (default 300). */
  gapMs?: number;
  /** Path del modello ONNX (default MODEL_PATH). */
  modelPath?: string;
  /** Se false, salta il modello e usa solo l'euristica (default true). */
  useModel?: boolean;
}

/* ----------------------------- costanti ------------------------------ */

/** Path del modello ONNX (placeholder in src/assets/math_ocr.onnx — vedi doc in testa al file). */
export const MODEL_PATH = 'math_ocr.onnx';

/** Dimensione della bitmap di input del modello. */
export const IMAGE_SIZE = 64;

/** Gap temporale di default (ms). */
export const DEFAULT_GAP_MS = 300;

/**
 * Vocabolario del decoder. L'indice 0 è il blank CTC.
 * Deve corrispondere all'ordine dei token del modello ONNX addestrato.
 */
export const HWR_VOCAB: string[] = [
  '<blank>',
  '0', '1', '2', '3', '4', '5', '6', '7', '8', '9',
  '+', '-', '*', '/', '=', '(', ')', '[', ']', '{', '}',
  '.', ',', '^',
  'x', 'y', 'z', 't', 'a', 'b', 'c', 'n',
  '\\pi', '\\alpha', '\\beta', '\\theta', '\\Delta',
  '\\frac', '\\sqrt',
  '<sos>', '<eos>', '<unk>',
];

/* --------------------------- segmentazione --------------------------- */

function bbox(pts: StrokePoint[]): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

/** Spezza i punti in stroke: un salto di tempo > gapMs tra due punti consecutivi = penna alzata. */
export function segmentStrokes(points: StrokePoint[], gapMs = DEFAULT_GAP_MS): StrokePoint[][] {
  const strokes: StrokePoint[][] = [];
  let cur: StrokePoint[] = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    const prev = i > 0 ? points[i - 1]! : null;
    if (prev && p.t - prev.t > gapMs && cur.length > 0) {
      strokes.push(cur);
      cur = [];
    }
    cur.push(p);
  }
  if (cur.length > 0) strokes.push(cur);
  return strokes;
}

/** Normalizza gli stroke di un simbolo nel quadrato unitario [0,1]^2 (aspect ratio preservato, centrato). */
export function normalizeSymbol(strokes: StrokePoint[][]): StrokePoint[][] {
  const all = strokes.flat();
  if (!all.length) return strokes;
  const b = bbox(all);
  const w = Math.max(1e-6, b.maxX - b.minX);
  const h = Math.max(1e-6, b.maxY - b.minY);
  const s = 1 / Math.max(w, h);
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;
  return strokes.map((st) =>
    st.map((p) => ({ x: (p.x - cx) * s + 0.5, y: (p.y - cy) * s + 0.5, t: p.t }))
  );
}

/**
 * Segmenta i punti in simboli: prima per gap temporali (penna alzata), poi raggruppa
 * stroke vicini nel tempo e nello spazio nello stesso simbolo.
 */
export function segmentSymbols(points: StrokePoint[], gapMs = DEFAULT_GAP_MS): StrokePoint[][][] {
  const strokes = segmentStrokes(points, gapMs);
  const symbols: StrokePoint[][][] = [];
  for (const st of strokes) {
    const last = symbols.length > 0 ? symbols[symbols.length - 1]! : null;
    if (last) {
      const lastStroke = last[last.length - 1]!;
      const end = lastStroke[lastStroke.length - 1]!;
      const start = st[0]!;
      const timeGap = start.t - end.t;
      const b = bbox(last.flat());
      const height = Math.max(1e-6, b.maxY - b.minY);
      const spaceGap = start.x - b.maxX;
      if (timeGap < gapMs * 2 && spaceGap < height * 0.9 && spaceGap > -height) {
        last.push(st);
        continue;
      }
    }
    symbols.push([st]);
  }
  return symbols.map(normalizeSymbol);
}

/* --------------------------- rasterizzazione -------------------------- */

/**
 * Rasterizza gli stroke di un simbolo su una bitmap size x size (float32, 0..1; 1 = inchiostro).
 * L'asse y è invertito (riga 0 = alto, come un'immagine).
 */
export function rasterizeSymbol(strokes: StrokePoint[][], size = IMAGE_SIZE): Float32Array {
  const img = new Float32Array(size * size);
  for (const st of strokes) {
    for (let i = 1; i < st.length; i++) {
      const a = st[i - 1]!;
      const b = st[i]!;
      const steps = Math.max(1, Math.ceil(Math.hypot((b.x - a.x) * size, (b.y - a.y) * size) * 2));
      for (let k = 0; k <= steps; k++) {
        const x = a.x + (b.x - a.x) * (k / steps);
        const y = a.y + (b.y - a.y) * (k / steps);
        const px = Math.min(size - 1, Math.max(0, Math.round(x * size)));
        const py = Math.min(size - 1, Math.max(0, Math.round((1 - y) * size)));
        img[py * size + px] = 1;
        // ispessimento leggero per robustezza
        if (px + 1 < size) img[py * size + px + 1] = Math.max(img[py * size + px + 1]!, 0.6);
        if (py + 1 < size) img[(py + 1) * size + px] = Math.max(img[(py + 1) * size + px]!, 0.6);
      }
    }
  }
  return img;
}

/* ----------------------------- modello ONNX -------------------------- */

type TFLiteLike = { run: (inputs: unknown[]) => unknown };

let modelPromise: Promise<TFLiteLike> | null = null;

/**
 * Carica il modello ONNX con react-native-fast-tflite (una sola volta, poi cachato).
 * Lancia se il modello non è caricabile: il chiamante deve cadere sul fallback euristico.
 */
export async function loadModel(path: string = MODEL_PATH): Promise<TFLiteLike> {
  if (modelPromise) return modelPromise;
  modelPromise = (async () => {
    try {
      // peer dependency opzionale: require dinamico (any) per non rompere chi non usa l'HWR
      // (niente import statico/dinamico: il modulo potrebbe non essere installato)
      const req = (0, eval)('require') as (id: string) => unknown;
      const mod = req('react-native-fast-tflite') as Record<string, unknown> & {
        default?: Record<string, unknown>;
      };
      const load =
        (mod.loadModel as unknown) ??
        (mod.default?.loadModel as unknown) ??
        (mod.loadModelSync as unknown) ??
        (mod.default?.loadModelSync as unknown);
      if (typeof load !== 'function')
        throw new Error('loadModel non trovato in react-native-fast-tflite');
      const model = await (load as (o: { path: string; threads?: number }) => unknown)({
        path,
        threads: 2,
      });
      return model as TFLiteLike;
    } catch (e) {
      modelPromise = null;
      throw new Error(
        `Modello ONNX non caricabile (${path}). Sostituisci src/assets/${MODEL_PATH} con un modello ` +
          `addestrato (CoMER/TrOCR esportato in ONNX — vedi README.md e doc in src/hwr.ts). ` +
          `Causa: ${e instanceof Error ? e.message : String(e)}`
      );
    }
  })();
  return modelPromise;
}

/** Dimentica il modello caricato (verrà ricaricato alla prossima recognize). */
export function unloadModel(): void {
  modelPromise = null;
}

function asArrayLike(x: unknown): ArrayLike<number> {
  if (x instanceof Float32Array) return x;
  if (Array.isArray(x)) {
    if (x.length > 0 && typeof x[0] === 'number') return x as number[];
    if (x.length > 0) return asArrayLike(x[0]);
    return [];
  }
  if (x && typeof x === 'object' && 'data' in x) return (x as { data: ArrayLike<number> }).data;
  throw new Error('Formato output del modello non riconosciuto');
}

/* ------------------------------ decodifica ---------------------------- */

function softmaxMax(logits: number[]): { index: number; prob: number } {
  let max = -Infinity;
  for (const v of logits) if (v > max) max = v;
  let sum = 0;
  for (const v of logits) sum += Math.exp(v - max);
  let best = 0;
  let bestP = -Infinity;
  for (let i = 0; i < logits.length; i++) {
    const p = Math.exp(logits[i]! - max) / sum;
    if (p > bestP) {
      bestP = p;
      best = i;
    }
  }
  return { index: best, prob: bestP };
}

/**
 * Decodifica greedy CTC: per ogni passo argmax sui logits, collassa i ripetuti,
 * scarta il blank (indice 0) e <sos>/<eos>. Ritorna token e confidenza media (softmax).
 */
export function decodeCtc(
  output: ArrayLike<number>,
  vocab: string[] = HWR_VOCAB
): { latex: string; confidence: number } {
  const V = vocab.length;
  const T = Math.floor(output.length / V);
  const tokens: string[] = [];
  let prev = -1;
  let confSum = 0;
  for (let t = 0; t < T; t++) {
    const slice: number[] = [];
    for (let v = 0; v < V; v++) slice.push(output[t * V + v]!);
    const { index, prob } = softmaxMax(slice);
    confSum += prob;
    if (index !== 0 && index !== prev) {
      const tok = vocab[index] ?? '<unk>';
      if (tok !== '<sos>' && tok !== '<eos>' && tok !== '<unk>') tokens.push(tok);
      else if (tok === '<unk>') tokens.push('?');
    }
    prev = index;
  }
  return { latex: tokens.join(' '), confidence: T > 0 ? confSum / T : 0 };
}

/* --------------------------- fallback euristico ----------------------- */

/** Conta i "buchi" chiusi della bitmap (componenti di sfondo che non toccano il bordo). */
function countHoles(bm: Float32Array, size: number): number {
  const visited = new Uint8Array(size * size);
  let holes = 0;
  for (let i = 0; i < size * size; i++) {
    if (bm[i]! > 0.5 || visited[i]) continue;
    const stack = [i];
    visited[i] = 1;
    let touchesBorder = false;
    let cells = 0;
    while (stack.length) {
      const c = stack.pop()!;
      cells++;
      const cx = c % size;
      const cy = Math.floor(c / size);
      if (cx === 0 || cy === 0 || cx === size - 1 || cy === size - 1) touchesBorder = true;
      const nb = [c - 1, c + 1, c - size, c + size];
      for (const n of nb) {
        if (n < 0 || n >= size * size) continue;
        if (Math.abs(n - c) === 1 && Math.floor(n / size) !== cy) continue; // no wrap orizzontale
        if (bm[n]! <= 0.5 && !visited[n]) {
          visited[n] = 1;
          stack.push(n);
        }
      }
    }
    if (!touchesBorder && cells > 4 && cells < size * size * 0.5) holes++;
  }
  return holes;
}

/**
 * Fallback euristico (usato quando il modello ONNX manca): classifica ogni simbolo
 * con feature geometriche semplici (aspect ratio, densità, numero di stroke, buchi).
 * È un placeholder didattico: sostituiscilo con il modello ONNX per risultati seri.
 */
export function heuristicRecognize(strokes: StrokePoint[][], bitmap?: Float32Array): RecognizedSymbol {
  const bm = bitmap ?? rasterizeSymbol(strokes);
  const all = strokes.flat();
  const b = bbox(all);
  const w = Math.max(1e-6, b.maxX - b.minX);
  const h = Math.max(1e-6, b.maxY - b.minY);
  const aspect = w / h;
  let density = 0;
  for (let i = 0; i < bm.length; i++) density += bm[i]!;
  density /= bm.length;
  const holes = countHoles(bm, IMAGE_SIZE);
  const strokesN = strokes.length;

  let latex: string;
  let confidence: number;
  if (strokesN >= 2 && aspect > 1.4 && density < 0.03) {
    latex = '=';
    confidence = 0.5;
  } else if (strokesN === 1 && aspect < 0.45 && density < 0.06) {
    latex = '1';
    confidence = 0.45;
  } else if (holes >= 1) {
    latex = '0';
    confidence = 0.45;
  } else if (strokesN >= 2 && aspect < 0.9 && holes === 0) {
    latex = 'x'; // due tratti che si incrociano
    confidence = 0.35;
  } else if (strokesN === 1 && aspect > 1.4) {
    latex = '-';
    confidence = 0.5;
  } else if (aspect > 1.1 && density < 0.04) {
    latex = '-';
    confidence = 0.4;
  } else if (strokesN >= 2 && aspect > 1.2) {
    latex = '+';
    confidence = 0.35;
  } else {
    latex = '?';
    confidence = 0.2;
  }
  return { latex, confidence };
}

/* --------------------------- assemblaggio LaTeX ----------------------- */

/** Unisce i token dei simboli in una stringa LaTeX con moltiplicazione implicita dove serve. */
export function assembleLatex(symbols: RecognizedSymbol[]): string {
  let out = '';
  let prev = '';
  for (const s of symbols) {
    const tok = s.latex.trim();
    if (!tok) continue;
    const first = tok[0]!;
    if (
      out &&
      prev &&
      ((/[0-9]/.test(prev) && /^[a-zA-Z(]/.test(first)) ||
        (prev === ')' && /^[0-9a-zA-Z(]/.test(first)))
    ) {
      out += '*';
    }
    out += tok;
    prev = tok;
  }
  return out;
}

/* ------------------------------- recognize ---------------------------- */

async function recognizeWithModel(model: TFLiteLike, bitmap: Float32Array): Promise<RecognizedSymbol> {
  const out = asArrayLike(model.run([bitmap]));
  const dec = decodeCtc(out);
  return { latex: dec.latex.replace(/\s+/g, ''), confidence: dec.confidence };
}

/**
 * Riconosce una espressione matematica scritta a mano.
 * @param strokes punti { x, y, t } raccolti durante il disegno (t in ms)
 * @returns latex riconosciuto, confidenza 0..1 e simboli singoli
 *
 * Se il modello ONNX non è disponibile usa automaticamente l'euristica di fallback.
 */
export async function recognize(
  strokes: StrokePoint[],
  opts: RecognizeOptions = {}
): Promise<RecognitionResult> {
  const symbols = segmentSymbols(strokes, opts.gapMs ?? DEFAULT_GAP_MS);
  if (symbols.length === 0) return { latex: '', confidence: 0, symbols: [] };

  let model: TFLiteLike | null = null;
  if (opts.useModel !== false) {
    try {
      model = await loadModel(opts.modelPath ?? MODEL_PATH);
    } catch {
      model = null; // fallback euristico
    }
  }

  const recognized: RecognizedSymbol[] = [];
  for (const sym of symbols) {
    const bmp = rasterizeSymbol(sym);
    if (model) {
      try {
        recognized.push(await recognizeWithModel(model, bmp));
        continue;
      } catch {
        // cade nel fallback per questo simbolo
      }
    }
    recognized.push(heuristicRecognize(sym, bmp));
  }

  const confidence = recognized.reduce((a, r) => a + r.confidence, 0) / recognized.length;
  return { latex: assembleLatex(recognized), confidence, symbols: recognized };
}

/** Versione sincrona puramente euristica (senza modello ONNX). */
export function recognizeHeuristic(strokes: StrokePoint[], gapMs = DEFAULT_GAP_MS): RecognitionResult {
  const symbols = segmentSymbols(strokes, gapMs);
  const recognized = symbols.map((s) => heuristicRecognize(s, rasterizeSymbol(s)));
  const confidence = recognized.length
    ? recognized.reduce((a, r) => a + r.confidence, 0) / recognized.length
    : 0;
  return { latex: assembleLatex(recognized), confidence, symbols: recognized };
}

/* ------------------ HWR remoto (server) e pipeline ibrida -------------- */

/** Origine del riconoscimento HWR. */
export type HwrSource = 'server' | 'device' | 'heuristic';

/** Contratto minimo del client API per chiamare l'endpoint HWR del server (es. ApiClient di @note-app/shared). */
export interface HwrApiLike {
  hwr(image: string): Promise<{ latex: string }>;
}

/** Risultato del riconoscimento remoto (server-side via Workers AI). */
export interface RemoteRecognitionResult {
  latex: string;
  confidence: 1;
  source: 'server';
}

/** Risultato del riconoscimento ibrido (server → on-device ONNX → euristica). */
export interface HybridRecognitionResult {
  latex: string;
  /** 0..1 (1 = server, che non dà una confidenza numerica) */
  confidence: number;
  source: HwrSource;
}

export interface RecognizeHybridOptions {
  /** Client API con metodo hwr(): se presente e imagePngBase64 è fornito, prova prima il server. */
  api?: HwrApiLike;
  /** Immagine PNG del disegno in data URI ("data:image/png;base64,..."). */
  imagePngBase64?: string;
  /** Soglia di gap temporale per la segmentazione (default DEFAULT_GAP_MS). */
  gapMs?: number;
}

/** Pulisce l'output del modello remoto: rimuove code fence ```latex ... ``` e testo extra. */
export function cleanRemoteLatex(raw: string): string {
  let t = String(raw ?? '').trim();
  const fence = /```[a-zA-Z]*\s*([\s\S]*?)```/.exec(t);
  if (fence && fence[1] !== undefined) t = fence[1].trim();
  t = t.replace(/^\$+/, '').replace(/\$+$/, '').trim();
  return t;
}

/**
 * Riconoscimento remoto: invia l'immagine PNG (data URI) al server (POST /api/hwr,
 * Workers AI Llama 3.2 11B Vision) e ritorna il LaTeX ripulito con confidence 1.
 */
export async function recognizeRemote(
  api: HwrApiLike,
  imageBase64DataUri: string,
): Promise<RemoteRecognitionResult> {
  const res = await api.hwr(imageBase64DataUri);
  return { latex: cleanRemoteLatex(res?.latex ?? ''), confidence: 1, source: 'server' };
}

/**
 * Pipeline ibrida: prova prima il server (se `api` e `imagePngBase64` sono presenti),
 * poi il modello ONNX on-device (se un modello reale è presente in src/assets),
 * infine il fallback euristico locale (sempre disponibile, anche offline).
 */
export async function recognizeHybrid(
  strokes: StrokePoint[],
  opts: RecognizeHybridOptions = {},
): Promise<HybridRecognitionResult> {
  const gapMs = opts.gapMs ?? DEFAULT_GAP_MS;

  // 1) server (Workers AI) — relique solo se abbiamo sia il client API sia l'immagine rasterizzata
  if (opts.api && opts.imagePngBase64) {
    try {
      const remote = await recognizeRemote(opts.api, opts.imagePngBase64);
      if (remote.latex.trim()) return remote;
    } catch {
      // offline / errore server / 401 → passa al riconoscimento on-device
    }
  }

  // 2) on-device: modello ONNX solo se caricabile (math_ocr.onnx reale, non placeholder)
  try {
    await loadModel();
    const local = await recognize(strokes, { useModel: true, gapMs });
    if (local.latex.trim()) {
      return { latex: local.latex, confidence: local.confidence, source: 'device' };
    }
  } catch {
    // modello assente o non caricabile → fallback euristico
  }

  // 3) fallback euristico locale (funziona sempre, anche offline)
  const fallback = recognizeHeuristic(strokes, gapMs);
  return { latex: fallback.latex, confidence: fallback.confidence, source: 'heuristic' };
}
