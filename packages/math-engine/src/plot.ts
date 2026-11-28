/**
 * plot.ts — campionamento e proiezione per i grafici di @note-app/math-engine.
 *
 * - sampleFunction(expr, xRange, n) -> { x, y }[]  (y = NaN dove non definita: la curva si "spezza")
 * - sampleParametric(xExpr, yExpr, tRange, n)
 * - detectType(input) -> 'function' | 'parametric' | 'implicit'
 * - implicitContour(expr, xRange, yRange, nx, ny, level) -> segmenti (marching squares semplificato)
 * - proiezioni 3D: project3D (rotazione theta/phi), sampleCurve3D, sampleSurface3D
 *   (superficie z = f(x,y) -> mesh di celle ordinate per depth, painter's algorithm)
 * - utility: niceStep, formatNumber, bounds2D
 */

import { compile } from 'mathjs';
import { parseLatex } from './cas';

/* ------------------------------- tipi -------------------------------- */

export interface Point2D {
  x: number;
  y: number;
}

export interface Segment2D {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface ProjectedPoint {
  /** coordinata 2D (pronta per SVG, asse y già invertita) */
  x: number;
  y: number;
  /** profondità dopo la rotazione (più grande = più vicino all'osservatore) */
  depth: number;
}

export interface SurfaceCell {
  points: [ProjectedPoint, ProjectedPoint, ProjectedPoint, ProjectedPoint];
  /** profondità media della cella */
  depth: number;
  i: number;
  j: number;
}

export type PlotKind = 'function' | 'parametric' | 'implicit';

/* --------------------------- campionamento 2D ------------------------ */

function num(v: unknown): number {
  return typeof v === 'number' ? v : Number(v);
}

/**
 * Campiona y = f(x). Ritorna n punti; dove f non è finita/restituisce NaN, y resta NaN
 * (il renderer spezza la polilinea in quel punto).
 */
export function sampleFunction(expr: string, xRange: [number, number] = [-10, 10], n = 400): Point2D[] {
  const code = compile(parseLatex(expr));
  const [a, b] = xRange;
  const count = Math.max(2, Math.floor(n));
  const step = (b - a) / (count - 1);
  const out: Point2D[] = [];
  for (let i = 0; i < count; i++) {
    const x = a + step * i;
    let y = NaN;
    try {
      const v = num(code.evaluate({ x }));
      if (Number.isFinite(v)) y = v;
    } catch {
      y = NaN;
    }
    out.push({ x, y });
  }
  return out;
}

/** Campiona una curva parametrica 2D: x = xExpr(t), y = yExpr(t). */
export function sampleParametric(
  xExpr: string,
  yExpr: string,
  tRange: [number, number] = [-10, 10],
  n = 400
): Point2D[] {
  const fx = compile(parseLatex(xExpr));
  const fy = compile(parseLatex(yExpr));
  const [a, b] = tRange;
  const count = Math.max(2, Math.floor(n));
  const step = (b - a) / (count - 1);
  const out: Point2D[] = [];
  for (let i = 0; i < count; i++) {
    const t = a + step * i;
    let x = NaN;
    let y = NaN;
    try {
      const vx = num(fx.evaluate({ t }));
      const vy = num(fy.evaluate({ t }));
      if (Number.isFinite(vx) && Number.isFinite(vy)) {
        x = vx;
        y = vy;
      }
    } catch {
      x = NaN;
      y = NaN;
    }
    out.push({ x, y });
  }
  return out;
}

/**
 * Euristica sul tipo di grafico:
 *  - contiene '=' e sia x sia y  -> 'implicit'   (F(x,y) = 0)
 *  - contiene '=' con una sola variabile -> 'function'
 *  - contiene ';' (es. "t^2; sin(t)") -> 'parametric'
 *  - contiene x e y senza '=' -> 'implicit'
 *  - altrimenti -> 'function' (y = f(x))
 */
export function detectType(input: string): PlotKind {
  const s = input.replace(/\s+/g, '');
  const hasX = s.includes('x');
  const hasY = s.includes('y');
  if (s.includes('=')) {
    const [lhs = '', rhs = ''] = s.split('=');
    // "y = f(x)" (o "f(x) = y") è una funzione y=f(x), non una curva implicita
    if (lhs === 'y' || rhs === 'y') return 'function';
    if (hasX && hasY) return 'implicit';
    return 'function';
  }
  if (s.includes(';')) return 'parametric';
  if (hasX && hasY) return 'implicit';
  return 'function';
}

/* ------------------- curve implicite: marching squares --------------- */

/**
 * Contorno di F(x, y) = level con marching squares semplificato (interpolazione lineare
 * sui bordi delle celle). Ritorna i segmenti 2D.
 */
export function implicitContour(
  expr: string,
  xRange: [number, number],
  yRange: [number, number],
  nx = 80,
  ny = 80,
  level = 0
): Segment2D[] {
  const code = compile(parseLatex(expr));
  const [xa, xb] = xRange;
  const [ya, yb] = yRange;
  const dx = (xb - xa) / nx;
  const dy = (yb - ya) / ny;

  const grid: number[][] = [];
  for (let j = 0; j <= ny; j++) {
    const row: number[] = [];
    for (let i = 0; i <= nx; i++) {
      let v = NaN;
      try {
        v = num(code.evaluate({ x: xa + i * dx, y: ya + j * dy })) - level;
      } catch {
        v = NaN;
      }
      row.push(v);
    }
    grid.push(row);
  }
  const at = (i: number, j: number): number => grid[j]![i]!;
  const lerp = (v0: number, v1: number): number => v0 / (v0 - v1);

  const segs: Segment2D[] = [];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const v00 = at(i, j);
      const v10 = at(i + 1, j);
      const v11 = at(i + 1, j + 1);
      const v01 = at(i, j + 1);
      if (![v00, v10, v11, v01].every(Number.isFinite)) continue;

      let idx = 0;
      if (v00 >= 0) idx |= 1; // bottom-left
      if (v10 >= 0) idx |= 2; // bottom-right
      if (v11 >= 0) idx |= 4; // top-right
      if (v01 >= 0) idx |= 8; // top-left
      if (idx === 0 || idx === 15) continue;

      const X = xa + i * dx;
      const Y = ya + j * dy;
      const bottom = { x: X + dx * lerp(v00, v10), y: Y };
      const right = { x: X + dx, y: Y + dy * lerp(v10, v11) };
      const top = { x: X + dx * lerp(v01, v11), y: Y + dy };
      const left = { x: X, y: Y + dy * lerp(v00, v01) };
      const add = (p: Point2D, q: Point2D): void => {
        segs.push({ x1: p.x, y1: p.y, x2: q.x, y2: q.y });
      };

      switch (idx) {
        case 1:
        case 14:
          add(left, bottom);
          break;
        case 2:
        case 13:
          add(bottom, right);
          break;
        case 3:
        case 12:
          add(left, right);
          break;
        case 4:
        case 11:
          add(right, top);
          break;
        case 6:
        case 9:
          add(bottom, top);
          break;
        case 7:
        case 8:
          add(left, top);
          break;
        case 5: {
          // sella: decidi con il valore centrale
          const c = (v00 + v10 + v11 + v01) / 4;
          if (c >= 0) {
            add(left, bottom);
            add(right, top);
          } else {
            add(bottom, right);
            add(left, top);
          }
          break;
        }
        case 10: {
          const c = (v00 + v10 + v11 + v01) / 4;
          if (c >= 0) {
            add(bottom, right);
            add(left, top);
          } else {
            add(left, bottom);
            add(right, top);
          }
          break;
        }
      }
    }
  }
  return segs;
}

/* --------------------------- proiezioni 3D --------------------------- */

/**
 * Proietta un punto 3D su 2D con rotazione di angoli theta (attorno a z) e phi (attorno a x).
 * L'asse y del risultato è già invertita (pronta per SVG, dove y cresce verso il basso).
 * `depth` = coordinata verso l'osservatore (più grande = più vicino).
 */
export function project3D(
  p: { x: number; y: number; z: number },
  theta = Math.PI / 4,
  phi = Math.PI / 6
): ProjectedPoint {
  const ct = Math.cos(theta);
  const st = Math.sin(theta);
  const cp = Math.cos(phi);
  const sp = Math.sin(phi);
  const x1 = p.x * ct - p.y * st;
  const y1 = p.x * st + p.y * ct;
  const y2 = y1 * cp - p.z * sp;
  const z2 = y1 * sp + p.z * cp;
  return { x: x1, y: -y2, depth: z2 };
}

/** Campiona una curva parametrica 3D (x(t), y(t), z(t)) e proietta i punti. */
export function sampleCurve3D(
  xExpr: string,
  yExpr: string,
  zExpr: string,
  tRange: [number, number] = [-5, 5],
  n = 300,
  theta = Math.PI / 4,
  phi = Math.PI / 6
): ProjectedPoint[] {
  const fx = compile(parseLatex(xExpr));
  const fy = compile(parseLatex(yExpr));
  const fz = compile(parseLatex(zExpr));
  const [a, b] = tRange;
  const count = Math.max(2, Math.floor(n));
  const step = (b - a) / (count - 1);
  const out: ProjectedPoint[] = [];
  for (let i = 0; i < count; i++) {
    const t = a + step * i;
    try {
      const x = num(fx.evaluate({ t }));
      const y = num(fy.evaluate({ t }));
      const z = num(fz.evaluate({ t }));
      if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
        out.push(project3D({ x, y, z }, theta, phi));
      }
    } catch {
      // punto saltato
    }
  }
  return out;
}

/**
 * Campiona la superficie z = f(x, y) su una griglia nx x ny, proietta ogni vertice e
 * costruisce le celle quadrilatere. Le celle sono ordinate per profondità crescente
 * (dalla più lontana alla più vicina): basta disegnarle in ordine (painter's algorithm).
 * Le celle con qualche vertice non finito sono scartate.
 */
export function sampleSurface3D(
  expr: string,
  xRange: [number, number],
  yRange: [number, number],
  nx = 24,
  ny = 24,
  theta = Math.PI / 4,
  phi = Math.PI / 6
): SurfaceCell[] {
  const f = compile(parseLatex(expr));
  const [xa, xb] = xRange;
  const [ya, yb] = yRange;
  const dx = (xb - xa) / nx;
  const dy = (yb - ya) / ny;

  const P: ProjectedPoint[][] = [];
  const valid: boolean[][] = [];
  for (let j = 0; j <= ny; j++) {
    const row: ProjectedPoint[] = [];
    const vrow: boolean[] = [];
    for (let i = 0; i <= nx; i++) {
      const x = xa + i * dx;
      const y = ya + j * dy;
      let z = NaN;
      try {
        z = num(f.evaluate({ x, y }));
      } catch {
        z = NaN;
      }
      const ok = Number.isFinite(z);
      row.push(project3D({ x, y, z: ok ? z : 0 }, theta, phi));
      vrow.push(ok);
    }
    P.push(row);
    valid.push(vrow);
  }

  const cells: SurfaceCell[] = [];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      if (!(valid[j]![i] && valid[j]![i + 1] && valid[j + 1]![i] && valid[j + 1]![i + 1])) continue;
      const p00 = P[j]![i]!;
      const p10 = P[j]![i + 1]!;
      const p11 = P[j + 1]![i + 1]!;
      const p01 = P[j + 1]![i]!;
      const depth = (p00.depth + p10.depth + p11.depth + p01.depth) / 4;
      cells.push({ points: [p00, p10, p11, p01], depth, i, j });
    }
  }
  cells.sort((a, b) => a.depth - b.depth); // prima la più lontana (painter)
  return cells;
}

/* ------------------------------ utility ------------------------------ */

/** Passo "bello" (1/2/5 × 10^k) per le tacche della griglia. */
export function niceStep(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return 1;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const m = raw / pow;
  let nice: number;
  if (m <= 1) nice = 1;
  else if (m <= 2) nice = 2;
  else if (m <= 5) nice = 5;
  else nice = 10;
  return nice * pow;
}

/** Formatta un numero per le etichette (niente zeri spuri; notazione scientifica compatta per |v| grandi/piccoli). */
export function formatNumber(v: number): string {
  if (!Number.isFinite(v)) return '';
  if (Math.abs(v) < 1e-12) return '0';
  if (Math.abs(v) >= 1e6 || Math.abs(v) < 1e-4) {
    // es. 2000000 -> "2e+6", 0.00000015 -> "1.5e-7"
    return v.toExponential(2).replace(/(\.\d*?)0+e/, '$1e').replace(/\.e/, 'e');
  }
  return String(parseFloat(v.toPrecision(6)));
}

/** Bounds 2D di un insieme di punti. */
export function bounds2D(points: ReadonlyArray<{ x: number; y: number }>): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
} {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  if (!Number.isFinite(minX)) {
    minX = 0;
    maxX = 1;
    minY = 0;
    maxY = 1;
  }
  return { minX, maxX, minY, maxY };
}
