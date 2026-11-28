# @note-app/math-engine

Motore matematico per l'app di note (React Native):

- **CAS** (mathjs + nerdamer): evaluate, simplify, derivative, solveEquation, numericIntegrate, matrici
- **Plot 2D/3D** (react-native-svg): assi, griglia, scala auto, pan/zoom; superfici 3D con depth sort
- **LaTeX**: rendering di un sottoinsieme LaTeX come elementi React Native (`<Latex>`)
- **HWR**: riconoscimento della scrittura matematica a mano via modello ONNX (react-native-fast-tflite)

## Dipendenze

`mathjs` e `nerdamer` sono `dependencies` del pacchetto. `react`, `react-native`,
`react-native-svg` e `react-native-fast-tflite` sono `peerDependencies` (già presenti nell'app).

```bash
npm run typecheck   # tsc --noEmit
```

## Esempi d'uso in una nota

### 1. CAS

```tsx
import {
  evaluateExpr, simplifyExpr, derivativeExpr, solveEquation,
  numericIntegrate, matrices, evaluateSafe, MathEngineError,
} from '@note-app/math-engine';

evaluateExpr('\\frac{1}{2} + \\sqrt{4}');              // 2.5
evaluateExpr('sin(x)^2 + cos(x)^2', { x: 0.7 });        // ~1 (scope con variabili)
simplifyExpr('(x+1)^2 - x^2');                          // '2*x + 1'
derivativeExpr('x^3 + 2*x', 'x');                       // '3*x^2 + 2'
solveEquation('x^2 - 5*x + 6 = 0', 'x');                // soluzioni (nerdamer)
numericIntegrate((x) => Math.exp(-x * x), -3, 3);       // ≈ 1.7724538509 (Simpson)

matrices.matMul([[1, 2], [3, 4]], [[5, 6], [7, 8]]);     // [[19,22],[43,50]]
matrices.determinant([[1, 2], [3, 4]]);                 // -2
matrices.inverse([[1, 2], [3, 4]]);                     // [[-2,1],[1.5,-0.5]]

// gestione errori user-friendly (niente eccezioni):
const r = evaluateSafe('sqrt(x)', {});                  // { ok: false, error: 'Simbolo non definiert: "x"...' }
```

### 2. Plot 2D (pan/zoom con le dita)

```tsx
import { Plot2D, implicitContour, detectType } from '@note-app/math-engine';

<Plot2D expression="sin(x)/x" xRange={[-10, 10]} style={{ height: 240 }} />

// curva implicita F(x,y)=0 (marching squares):
const segs = implicitContour('x^2 + y^2 - 25', [-6, 6], [-6, 6]);
<Plot2D segments={segs} xRange={[-6, 6]} yRange={[-6, 6]} style={{ height: 240 }} />
```

### 3. Plot 3D

```tsx
import { Plot3D } from '@note-app/math-engine';

// superficie z = f(x,y), proiezione con rotazione theta/phi + depth sort
<Plot3D
  expression="sin(sqrt(x^2+y^2)) / sqrt(x^2+y^2)"
  xRange={[-8, 8]} yRange={[-8, 8]} resolution={40}
  theta={Math.PI / 4} phi={Math.PI / 6}
  style={{ height: 300 }}
/>

// curva parametrica 3D (elica)
<Plot3D curveExprs={['cos(t)', 'sin(t)', 't/5']} tRange={[-10, 10]} style={{ height: 300 }} />
```

### 4. LaTeX in linea

```tsx
import { Latex } from '@note-app/math-engine';

<Latex latex="x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}" fontSize={22} />
<Latex latex="e^{i\\pi} + 1 = 0" />
<Latex latex="\\sum_{k=1}^{n} k = \\frac{n(n+1)}{2}" />
```

### 5. HWR — riconoscimento scrittura a mano

```tsx
import { recognize, type StrokePoint } from '@note-app/math-engine';

// nello screen di disegno raccogli i punti della penna:
const strokes: StrokePoint[] = [{ x: 10, y: 20, t: 1000 }, /* ... */];

const res = await recognize(strokes);
console.log(res.latex, res.confidence);   // es. "x^2+2*x-3=0", 0.87
```

## HWR — sostituire il modello ONNX

`src/assets/math_ocr.onnx` è un **placeholder**: va sostituito con un modello addestrato.

Contratto previsto da `src/hwr.ts`:

- **input**: `Float32Array` 64×64, grayscale 0..1 (1 = inchiostro), riga 0 = alto
- **output**: logits `[T, |HWR_VOCAB|]` (o `[1, T, |HWR_VOCAB|]`), decodificati con greedy CTC
  (collapse dei ripetuti, blank = indice 0)

Passi (es. con **CoMER** — https://github.com/ViViDboarder/CoMER — o **TrOCR math**):

1. Addestra il modello sul dataset **CROHME** (o simile) usando `HWR_VOCAB` come vocabolario.
2. Esporta in ONNX, ad esempio:

   ```python
   import torch
   torch.onnx.export(model, dummy, 'math_ocr.onnx',
                     input_names=['image'], output_names=['logits'],
                     dynamic_axes={'image': {1: 'H', 2: 'W}, 'logits': {1: 'T'}},
                     opset_version=17)
   ```

   Per architetture encoder-decoder esporta il decoder (con la token cache) oppure l'intero
   modello e adegua `recognizeWithModel` agli input/output del grafo.
3. (Opzionale) Quantizza in int8 per ridurre dimensione/latenza su mobile.
4. Copia il file in `src/assets/math_ocr.onnx` e includilo nel bundle (assets di Metro o
   `android/app/src/main/assets`).
5. Tieni `HWR_VOCAB` allineato all'ordine dei token del modello.

Finché il modello non è presente, `recognize()` usa automaticamente il **fallback euristico**
(`recognizeHeuristic`), utile solo come demo.

## Gestione errori

Le funzioni CAS lanciano `MathEngineError` (sottoclasse di `Error`, con `code`) con messaggi
user-friendly in italiano; le varianti `evaluateSafe` / `simplifySafe` / `derivativeSafe` /
`solveSafe` ritornano invece `{ ok: true, value } | { ok: false, error }`.

## API pubblica (riepilogo)

| Modulo | Esportazioni principali |
| --- | --- |
| `cas.ts` | `parseLatex` / `latexToMathExpression`, `compileExpr`, `evaluateExpr`, `simplifyExpr`, `derivativeExpr`, `solveEquation`, `numericIntegrate`, `matrices` (+ `matAdd`, `matSub`, `matMul`, `matScale`, `matTranspose`, `matDet`, `matInverse`, `matVecMul`), `evaluateSafe`, `simplifySafe`, `derivativeSafe`, `solveSafe`, `MathEngineError`, `CasResult`, `MatrixData`, `Scope` |
| `plot.ts` | `sampleFunction`, `sampleParametric`, `detectType`, `implicitContour`, `project3D`, `sampleCurve3D`, `sampleSurface3D`, `niceStep`, `formatNumber`, `bounds2D`; tipi `Point2D`, `Segment2D`, `ProjectedPoint`, `SurfaceCell`, `PlotKind` |
| `latex.ts` | `parseLatexAst`, `renderLatexNodes`, `renderLatex`, tipo `LatexNode` |
| `components/Latex.tsx` | `<Latex latex fontSize color style />` |
| `components/Plot2D.tsx` | `<Plot2D expression\|data\|segments ... />`, tipo `PlotView` |
| `components/Plot3D.tsx` | `<Plot3D expression\|cells\|curveExprs\|curve ... />`, `shadeColor` |
| `hwr.ts` | `recognize`, `recognizeHeuristic`, `segmentStrokes`, `segmentSymbols`, `normalizeSymbol`, `rasterizeSymbol`, `decodeCtc`, `heuristicRecognize`, `assembleLatex`, `loadModel`, `unloadModel`, `MODEL_PATH`, `IMAGE_SIZE`, `DEFAULT_GAP_MS`, `HWR_VOCAB`; tipi `StrokePoint`, `RecognizedSymbol`, `RecognitionResult`, `RecognizeOptions` |
