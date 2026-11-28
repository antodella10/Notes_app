/**
 * Plot3D.tsx — grafici 3D in React Native (react-native-svg).
 *
 * - superficie z = f(x, y): mesh di celle quadrilatere con depth sort (painter's algorithm:
 *   le celle sono disegnate dalla più lontana alla più vicina, con shade proporzionale
 *   alla profondità). Input: `expression` oppure celle precalcolate (`cells`).
 * - curva parametrica 3D: `curveExprs = [x(t), y(t), z(t)]` oppure punti già proiettati (`curve`).
 * - proiezione: rotazione theta/phi (vedi project3D in src/plot.ts), scala automatica.
 */

import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import type { LayoutChangeEvent, StyleProp, ViewStyle } from 'react-native';
import Svg, { ClipPath, G, Path, Polygon, Rect } from 'react-native-svg';
import { sampleCurve3D, sampleSurface3D } from '../plot';
import type { ProjectedPoint, SurfaceCell } from '../plot';

export interface Plot3DProps {
  /** Superficie z = f(x, y) (LaTeX o mathjs). */
  expression?: string;
  xRange?: [number, number];
  yRange?: [number, number];
  /** Risoluzione della griglia (default 24 x 24). */
  resolution?: number;
  /** Angolo di rotazione attorno a z (default PI/4). */
  theta?: number;
  /** Angolo di elevazione (default PI/6). */
  phi?: number;
  /** Curva parametrica 3D: [x(t), y(t), z(t)]. */
  curveExprs?: [string, string, string];
  tRange?: [number, number];
  samples?: number;
  /** Celle di superficie precalcolate (alternativa a `expression`). */
  cells?: SurfaceCell[];
  /** Punti di curva 3D già proiettati (alternativa a `curveExprs`). */
  curve?: ProjectedPoint[];
  width?: number;
  height?: number;
  style?: StyleProp<ViewStyle>;
  faceColor?: string;
  edgeColor?: string;
  curveColor?: string;
  /** Disegna il wireframe delle celle (default true). */
  showMesh?: boolean;
}

/** Schiarisce un colore esadecimale verso il bianco in proporzione a t (0..1). */
export function shadeColor(hex: string, t: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m || !m[1]) return hex;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const k = Math.max(0, Math.min(1, t)) * 0.55;
  const mix = (c: number): number => Math.round(c + (255 - c) * k);
  return `rgb(${mix(r)},${mix(g)},${mix(b)})`;
}

export function Plot3D(props: Plot3DProps) {
  const {
    expression,
    xRange = [-5, 5],
    yRange = [-5, 5],
    resolution = 24,
    theta = Math.PI / 4,
    phi = Math.PI / 6,
    curveExprs,
    tRange = [-5, 5],
    samples = 300,
    cells: cellsProp,
    curve: curveProp,
    width,
    height,
    style,
    faceColor = '#3b82f6',
    edgeColor = 'rgba(0,0,0,0.25)',
    curveColor = '#dc2626',
    showMesh = true,
  } = props;

  const cells = useMemo<SurfaceCell[]>(
    () =>
      cellsProp ??
      (expression ? sampleSurface3D(expression, xRange, yRange, resolution, resolution, theta, phi) : []),
    [cellsProp, expression, xRange, yRange, resolution, theta, phi]
  );

  const curve = useMemo<ProjectedPoint[]>(
    () =>
      curveProp ??
      (curveExprs ? sampleCurve3D(curveExprs[0], curveExprs[1], curveExprs[2], tRange, samples, theta, phi) : []),
    [curveProp, curveExprs, tRange, samples, theta, phi]
  );

  const [size, setSize] = useState({ w: width ?? 0, h: height ?? 0 });
  const onLayout = (e: LayoutChangeEvent): void => {
    if (width === undefined || height === undefined) {
      const l = e.nativeEvent.layout;
      setSize({ w: width ?? l.width, h: height ?? l.height });
    }
  };
  const W = width ?? size.w;
  const H = height ?? size.h;

  // fit 2D di tutte le proiezioni + range di profondità per lo shading
  const fit = useMemo(() => {
    const all: ProjectedPoint[] = [...cells.flatMap((c) => c.points), ...curve];
    if (!all.length || W <= 0 || H <= 0) return null;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let minD = Infinity;
    let maxD = -Infinity;
    for (const p of all) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
      if (p.depth < minD) minD = p.depth;
      if (p.depth > maxD) maxD = p.depth;
    }
    const pad = 24;
    const s = Math.min(
      (W - 2 * pad) / Math.max(1e-9, maxX - minX),
      (H - 2 * pad) / Math.max(1e-9, maxY - minY)
    );
    const ox = pad + (W - 2 * pad - (maxX - minX) * s) / 2;
    const oy = pad + (H - 2 * pad - (maxY - minY) * s) / 2;
    return { s, ox, oy, minX, minY, minD, maxD };
  }, [cells, curve, W, H]);

  if (W <= 0 || H <= 0 || !fit) {
    return <View style={style} onLayout={onLayout} />;
  }

  const X = (p: ProjectedPoint): number => (p.x - fit.minX) * fit.s + fit.ox;
  const Y = (p: ProjectedPoint): number => (p.y - fit.minY) * fit.s + fit.oy;
  const dRange = fit.maxD - fit.minD;

  // painter's algorithm: prima le celle lontane (depth minore), poi le vicine in cima
  const sorted = useMemo(() => [...cells].sort((a, b) => a.depth - b.depth), [cells]);

  let curvePath = '';
  let pen = false;
  for (const p of curve) {
    curvePath += pen ? ` L ${X(p).toFixed(2)} ${Y(p).toFixed(2)}` : `M ${X(p).toFixed(2)} ${Y(p).toFixed(2)}`;
    pen = true;
  }

  return (
    <View style={[{ overflow: 'hidden' }, style]} onLayout={onLayout}>
      <Svg width={W} height={H}>
        <ClipPath id="plot3d-clip">
          <Rect x={0} y={0} width={W} height={H} />
        </ClipPath>
        <G clipPath="url(#plot3d-clip)">
          {sorted.map((c, idx) => {
            const pts = c.points.map((p) => `${X(p).toFixed(2)},${Y(p).toFixed(2)}`).join(' ');
            const t = dRange > 0 ? (c.depth - fit.minD) / dRange : 0.5;
            return (
              <Polygon
                key={`cell-${idx}`}
                points={pts}
                fill={shadeColor(faceColor, t)}
                stroke={showMesh ? edgeColor : 'none'}
                strokeWidth={0.5}
              />
            );
          })}
          {curvePath ? <Path d={curvePath} stroke={curveColor} strokeWidth={2} fill="none" /> : null}
        </G>
      </Svg>
    </View>
  );
}

export default Plot3D;
