/**
 * cas.ts — wrapper CAS per @note-app/math-engine.
 *
 * API:
 *  - parseLatex / latexToMathExpression : sottoinsieme LaTeX (^, \frac, \sqrt, \sin..., \log/\ln,
 *    simboli greci, operatori) -> espressione mathjs
 *  - evaluateExpr / simplifyExpr / derivativeExpr : mathjs
 *  - solveEquation : nerdamer
 *  - numericIntegrate : Simpson composito
 *  - matrices : operazioni matriciali di base (mathjs)
 *  - varianti *Safe che ritornano CasResult invece di lanciare
 *
 * Gli errori sono wrappati in MathEngineError con messaggi user-friendly in italiano.
 */

import {
  compile,
  parse,
  simplify as mjSimplify,
  derivative as mjDerivative,
  matrix,
  det,
  inv,
  multiply,
  add as mjAdd,
  subtract as mjSub,
  transpose as mjTranspose,
  type Matrix,
} from 'mathjs';

// nerdamer non esporta dichiarazioni TypeScript: import silenziati con @ts-ignore.
// @ts-ignore
import nerdamer from 'nerdamer';
// @ts-ignore
import 'nerdamer/Algebra';
// @ts-ignore
import 'nerdamer/Calculus';
// @ts-ignore
import 'nerdamer/Solve';
// @ts-ignore
import 'nerdamer/Extra';

/* ------------------------------ errori ------------------------------ */

/** Errore del motore matematico, con messaggio user-friendly (italiano). */
export class MathEngineError extends Error {
  readonly code: string;
  constructor(message: string, code = 'MATH_ERROR', cause?: unknown) {
    super(message);
    this.name = 'MathEngineError';
    this.code = code;
    if (cause !== undefined) (this as { cause?: unknown }).cause = cause;
  }
}

/** Risultato "safe" delle operazioni CAS: niente eccezioni, solo { ok, value | error }. */
export type CasResult<T> = { ok: true; value: T } | { ok: false; error: string };

function friendlyMessage(e: unknown, fallback: string): string {
  if (e instanceof MathEngineError) return e.message;
  const msg = e instanceof Error ? e.message : String(e);
  if (/Undefined symbol/i.test(msg)) {
    const m = /Undefined symbol (\w+)/i.exec(msg);
    return m && m[1]
      ? `Simbolo non definito: "${m[1]}". Passalo nello scope (es. evaluateExpr(expr, { ${m[1]}: 2 })) oppure usa variabili note (x, y, t).`
      : 'Simbolo non definito: passalo nello scope.';
  }
  if (/SyntaxError|Unexpected|Invalid|Unexpected end|parse/i.test(msg))
    return 'Espressione non valida: controlla parentesi, operatori e nomi di funzione.';
  if (/Dimension mismatch|matrix|vector/i.test(msg))
    return 'Dimensioni incompatibili: controlla righe e colonne delle matrici.';
  if (/DivisionByZero|division by zero/i.test(msg)) return 'Divisione per zero.';
  if (/is not a function|is not defined/i.test(msg)) return 'Funzione o variabile non riconosciuta.';
  return fallback;
}

function wrap<T>(fn: () => T, fallback: string): T {
  try {
    return fn();
  } catch (e) {
    throw new MathEngineError(friendlyMessage(e, fallback), 'CAS_ERROR', e);
  }
}

/* --------------------- parse sottoinsieme LaTeX --------------------- */

const FUNCTIONS = [
  'sin', 'cos', 'tan', 'cot', 'sec', 'csc',
  'asin', 'acos', 'atan', 'atan2',
  'sinh', 'cosh', 'tanh',
  'exp', 'abs', 'floor', 'ceil', 'round', 'sign', 'min', 'max',
];

const GREEK = new Set([
  'alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta', 'theta', 'iota',
  'kappa', 'lambda', 'mu', 'nu', 'xi', 'pi', 'rho', 'sigma', 'tau', 'upsilon',
  'phi', 'chi', 'psi', 'omega',
  'Gamma', 'Delta', 'Theta', 'Lambda', 'Xi', 'Pi', 'Sigma', 'Upsilon', 'Phi', 'Psi', 'Omega',
]);

const UNICODE_MAP: Record<string, string> = {
  '·': '*', '×': '*', '÷': '/', '−': '-', '–': '-',
  'π': 'pi', '∞': 'Infinity',
  '≤': '<=', '≥': '>=', '≠': '!=', '≈': '~',
};

/** Legge un gruppo {...} a partire dall'indice i (s[i] === '{'). Ritorna null se malformato. */
function readGroup(s: string, i: number): { content: string; end: number } | null {
  if (s[i] !== '{') return null;
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    const c = s[j]!;
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return { content: s.slice(i + 1, j), end: j };
    }
  }
  return null;
}

/** Legge fino a `max` gruppi {...} consecutivi a partire da start. */
function expandGroups(s: string, start: number, max: number): { args: string[]; end: number } | null {
  const args: string[] = [];
  let p = start;
  while (args.length < max && p < s.length && s[p] === '{') {
    const g = readGroup(s, p);
    if (!g) return null;
    args.push(g.content);
    p = g.end + 1;
  }
  return args.length > 0 ? { args, end: p } : null;
}

/**
 * Converte un sottoinsieme LaTeX in un'espressione mathjs.
 * Supportati: ^, _{...}, \frac{a}{b} (anche \dfrac/\tfrac), \sqrt{x}, \sqrt[n]{x},
 * \sin \cos \tan ... , \ln (naturale), \log/\lg (base 10), \pi \tau \infty,
 * \cdot \times \div, simboli greci (\alpha ... \Omega -> simboli), \text{...},
 * operatori unicode (× ÷ − π ∞ ≤ ≥ ≠).
 * Le espressioni mathjs pure (es. "2x + sin(x)^2") passano invariate
 * (mathjs gestisce già moltiplicazione implicita e ^).
 */
export function parseLatex(latex: string): string {
  let s = latex.trim();
  s = s.replace(/\\left|\\right/g, '');
  s = s.replace(/\\[,;:! ]/g, '');
  s = s.replace(/\\d?frac/g, '\\frac');

  let out = '';
  let i = 0;
  while (i < s.length) {
    const c = s[i]!;

    if (c === '\\') {
      let j = i + 1;
      while (j < s.length && /[a-zA-Z]/.test(s[j]!)) j++;
      const name = s.slice(i + 1, j);
      if (name === '') {
        // \<carattere non lettera>: tieni il carattere (es. \% -> %)
        out += s[j] ?? '';
        i = j + 1;
        continue;
      }
      switch (name) {
        case 'frac': {
          const g = expandGroups(s, j, 2);
          if (g && g.args.length === 2) {
            out += '((' + parseLatex(g.args[0]!) + ')/(' + parseLatex(g.args[1]!) + '))';
            i = g.end;
          } else {
            out += '/';
            i = j;
          }
          continue;
        }
        case 'sqrt': {
          let p = j;
          let index: string | null = null;
          if (s[p] === '[') {
            const close = s.indexOf(']', p + 1);
            if (close > 0) {
              index = s.slice(p + 1, close);
              p = close + 1;
            }
          }
          const g = p < s.length && s[p] === '{' ? expandGroups(s, p, 1) : null;
          if (g && g.args.length === 1) {
            const body = parseLatex(g.args[0]!);
            out += index
              ? '((' + body + ')^(1/(' + parseLatex(index) + ')))'
              : 'sqrt(' + body + ')';
            i = g.end;
          } else {
            out += 'sqrt';
            i = p;
          }
          continue;
        }
        case 'ln':
          out += 'log'; // mathjs: log(x) è il logaritmo naturale
          i = j;
          continue;
        case 'lg':
        case 'log':
          out += 'log10'; // log base 10
          i = j;
          continue;
        case 'pi':
          out += 'pi';
          i = j;
          continue;
        case 'tau':
          out += 'tau';
          i = j;
          continue;
        case 'infty':
          out += 'Infinity';
          i = j;
          continue;
        case 'cdot':
        case 'times':
          out += '*';
          i = j;
          continue;
        case 'div':
          out += '/';
          i = j;
          continue;
        case 'e':
          out += 'e';
          i = j;
          continue;
        case 'text':
        case 'mathrm': {
          const g = expandGroups(s, j, 1);
          if (g && g.args.length === 1) {
            out += parseLatex(g.args[0]!);
            i = g.end;
          } else {
            i = j;
          }
          continue;
        }
        default:
          if ((FUNCTIONS as string[]).includes(name) || GREEK.has(name)) out += name;
          else out += name; // simbolo arbitrario (es. \Delta -> Delta, parsato da mathjs come simbolo)
          i = j;
          continue;
      }
    }

    if (c === '^' && s[i + 1] === '{') {
      const g = readGroup(s, i + 1);
      if (g) {
        out += '^(' + parseLatex(g.content) + ')';
        i = g.end + 1;
        continue;
      }
    }
    if (c === '_' && s[i + 1] === '{') {
      const g = readGroup(s, i + 1);
      if (g) {
        out += '(' + parseLatex(g.content) + ')';
        i = g.end + 1;
        continue;
      }
    }

    const mapped = UNICODE_MAP[c];
    out += mapped ?? c;
    i++;
  }
  return out;
}

/** Alias di parseLatex. */
export const latexToMathExpression = parseLatex;

/* ------------------------------ CAS API ----------------------------- */

export type Scope = Record<string, number>;

/** Compila un'espressione (LaTeX o mathjs) in una funzione valutabile. */
export function compileExpr(input: string) {
  const expr = parseLatex(input);
  return wrap(() => compile(expr), "Non riesco a compilare l'espressione.");
}

/** Valuta un'espressione numerica. Lancia MathEngineError con messaggio user-friendly. */
export function evaluateExpr(input: string, scope: Scope = {}): number {
  return wrap(() => {
    const code = compileExpr(input);
    const v = code.evaluate(scope) as unknown;
    const n = typeof v === 'number' ? v : Number(v);
    if (!Number.isFinite(n)) throw new Error('Risultato non finito');
    return n;
  }, "Non riesco a valutare l'espressione.");
}

/** Semplifica simbolicamente (mathjs). Ritorna l'espressione in forma stringa. */
export function simplifyExpr(input: string): string {
  return wrap(
    () => mjSimplify(parse(parseLatex(input))).toString(),
    "Non riesco a semplificare l'espressione."
  );
}

/** Derivata simbolica rispetto a una variabile (default 'x'). */
export function derivativeExpr(input: string, variable = 'x'): string {
  return wrap(
    () => mjDerivative(parse(parseLatex(input)), variable).toString(),
    `Non riesco a derivare rispetto a "${variable}".`
  );
}

/**
 * Risolve un'equazione rispetto a una variabile con nerdamer.
 * Accetta sia "x^2-4=0" sia "x^2-4" (inteso = 0). Ritorna l'elenco delle soluzioni in forma stringa.
 */
export function solveEquation(equation: string, variable = 'x'): string[] {
  return wrap(() => {
    let expr = parseLatex(equation).trim();
    if (!expr.includes('=')) expr += '=0';
    // solveEquations è aggiunta da 'nerdamer/Solve' e non è nei tipi di nerdamer: cast mirato
    const raw: unknown = (nerdamer as unknown as {
      solveEquations: (eq: string, v: string) => unknown;
    }).solveEquations(expr, variable);
    const arr = Array.isArray(raw) ? raw : [raw];
    return arr.map((s: unknown) =>
      typeof s === 'object' && s !== null && 'text' in s
        ? String((s as { text: () => unknown }).text())
        : String(s)
    );
  }, `Non riesco a risolvere l'equazione rispetto a "${variable}".`);
}

/**
 * Integrale numerico con la regola composita di Simpson.
 * `n` = numero di intervalli (arrotondato a pari, default 1000).
 */
export function numericIntegrate(f: (x: number) => number, a: number, b: number, n = 1000): number {
  if (!Number.isFinite(a) || !Number.isFinite(b))
    throw new MathEngineError('Intervallo di integrazione non valido (a e b devono essere finiti).', 'BAD_INTERVAL');
  if (a === b) return 0;
  if (a > b) return -numericIntegrate(f, b, a, n);
  const intervals = Math.max(2, n % 2 === 0 ? Math.floor(n) : Math.floor(n) + 1);
  const h = (b - a) / intervals;
  let sum = f(a) + f(b);
  for (let i = 1; i < intervals; i++) {
    const x = a + i * h;
    const y = f(x);
    if (!Number.isFinite(y))
      throw new MathEngineError(
        `La funzione non è finita in x = ${x.toPrecision(4)}: impossibile integrare.`,
        'NON_FINITE'
      );
    sum += y * (i % 2 === 0 ? 2 : 4);
  }
  return (sum * h) / 3;
}

/* --------------------------- matrici (base) -------------------------- */

export type MatrixData = number[][];

function checkMatrix(m: MatrixData, name: string): void {
  if (!Array.isArray(m) || m.length === 0 || !Array.isArray(m[0]) || m[0].length === 0)
    throw new MathEngineError(`${name}: matrice vuota o non valida.`, 'BAD_MATRIX');
  const cols = m[0]!.length;
  for (const row of m) {
    if (!Array.isArray(row) || row.length !== cols || row.some((v) => typeof v !== 'number' || !Number.isFinite(v)))
      throw new MathEngineError(`${name}: la matrice deve essere rettangolare con valori numerici finiti.`, 'BAD_MATRIX');
  }
}

function toMatrixData(m: Matrix): number[][] {
  return m.toArray() as number[][];
}

/** Operazioni matriciali di base (mathjs). Input/output: number[][]. */
export const matrices = {
  add(a: MatrixData, b: MatrixData): MatrixData {
    checkMatrix(a, 'A');
    checkMatrix(b, 'B');
    return wrap(() => toMatrixData(mjAdd(matrix(a), matrix(b)) as Matrix), 'Somma matriciale fallita: controlla le dimensioni.');
  },
  sub(a: MatrixData, b: MatrixData): MatrixData {
    checkMatrix(a, 'A');
    checkMatrix(b, 'B');
    return wrap(() => toMatrixData(mjSub(matrix(a), matrix(b)) as Matrix), 'Sottrazione matriciale fallita: controlla le dimensioni.');
  },
  mul(a: MatrixData, b: MatrixData): MatrixData {
    checkMatrix(a, 'A');
    checkMatrix(b, 'B');
    return wrap(() => toMatrixData(multiply(matrix(a), matrix(b)) as Matrix), 'Prodotto matriciale fallito: controlla le dimensioni.');
  },
  scale(a: MatrixData, k: number): MatrixData {
    checkMatrix(a, 'A');
    if (!Number.isFinite(k)) throw new MathEngineError('Fattore di scala non valido.', 'BAD_SCALE');
    return wrap(() => toMatrixData(multiply(matrix(a), k) as Matrix), 'Moltiplicazione per scalare fallita.');
  },
  transpose(a: MatrixData): MatrixData {
    checkMatrix(a, 'A');
    return wrap(() => toMatrixData(mjTranspose(matrix(a))), 'Trasposta fallita.');
  },
  determinant(a: MatrixData): number {
    checkMatrix(a, 'A');
    return wrap(() => Number(det(matrix(a))), 'Determinante fallito: la matrice deve essere quadrata.');
  },
  inverse(a: MatrixData): MatrixData {
    checkMatrix(a, 'A');
    return wrap(() => toMatrixData(inv(matrix(a)) as Matrix), "Inversa fallita: la matrice deve essere quadrata e invertibile.");
  },
  /** Moltiplicazione matrice-vettore: a (m x n) * v (n) -> vettore (m). */
  matVecMul(a: MatrixData, v: number[]): number[] {
    checkMatrix(a, 'A');
    if (!Array.isArray(v) || v.some((x) => typeof x !== 'number' || !Number.isFinite(x)))
      throw new MathEngineError('Vettore non valido.', 'BAD_VECTOR');
    return wrap(() => {
      const r = multiply(matrix(a), matrix(v)) as Matrix;
      const arr = r.toArray();
      return (Array.isArray(arr) ? arr : [arr]) as number[];
    }, 'Prodotto matrice-vettore fallito: controlla le dimensioni.');
  },
};

/** Alias comodi delle operazioni matriciali. */
export const matAdd = matrices.add;
export const matSub = matrices.sub;
export const matMul = matrices.mul;
export const matScale = matrices.scale;
export const matTranspose = matrices.transpose;
export const matDet = matrices.determinant;
export const matInverse = matrices.inverse;
export const matVecMul = matrices.matVecMul;

/* --------------------------- varianti *Safe -------------------------- */

function toResult<T>(fn: () => T): CasResult<T> {
  try {
    return { ok: true, value: fn() };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export function evaluateSafe(input: string, scope?: Scope): CasResult<number> {
  return toResult(() => evaluateExpr(input, scope));
}
export function simplifySafe(input: string): CasResult<string> {
  return toResult(() => simplifyExpr(input));
}
export function derivativeSafe(input: string, variable?: string): CasResult<string> {
  return toResult(() => derivativeExpr(input, variable));
}
export function solveSafe(equation: string, variable?: string): CasResult<string[]> {
  return toResult(() => solveEquation(equation, variable));
}
