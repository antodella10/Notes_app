/**
 * Plot2D.tsx — grafico 2D in React Native (react-native-svg).
 *
 * - assi, griglia con tacche "belle" (niceStep), scala automatica (fit sul range)
 * - curva da `expression` (campionata con sampleFunction) oppure `data` diretto,
 *   oppure segmenti da curva implicita (`segments`, vedi implicitContour)
 * - pan (1 dito) e zoom pinch (2 dita) con PanResponder; onViewChange notifica la vista
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, View } from 'react-native';
import type {
  GestureResponderEvent,
  LayoutChangeEvent,
  StyleProp,
  ViewStyle,
} from 'react-native';
import Svg, { ClipPath, G, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { formatNumber, niceStep, sampleFunction } from '../plot';
import type { Point2D, Segment2D } from '../plot';

/** Vista del grafico: centro nel mondo (cx, cy) e pixel per unità (scale). */
export interface PlotView {
  cx: number;
  cy: number;
  scale: number;
}

export interface Plot2DProps {
  /** Espressione y = f(x) (LaTeX o mathjs), campionata con sampleFunction. */
  expression?: string;
  /** In alternativa: punti già campionati (x, y; y = NaN spezza la curva). */
  data?: Point2D[];
  /** Segmenti di curva implicita (da implicitContour). */
  segments?: Segment2D[];
  /** Range x per il campionamento e la vista iniziale (default [-10, 10]). */
  xRange?: [number, number];
  /** Range y per la vista iniziale (default: auto dai dati). */
  yRange?: [number, number];
  /** Numero di campioni per `expression` (default 400). */
  samples?: number;
  width?: number;
  height?: number;
  style?: StyleProp<ViewStyle>;
  strokeColor?: string;
  strokeWidth?: number;
  gridColor?: string;
  axisColor?: string;
  labelColor?: string;
  showGrid?: boolean;
  showAxes?: boolean;
  /** Chiamata a fine gesture con la vista corrente. */
  onViewChange?: (view: PlotView) => void;
}

const MIN_SCALE = 2;
const MAX_SCALE = 5000;

interface TouchState {
  count: number;
  x: number;
  y: number;
  dist: number;
  midX: number;
  midY: number;
}

export function Plot2D(props: Plot2DProps) {
  const {
    expression,
    data,
    segments,
    samples = 400,
    xRange = [-10, 10],
    yRange,
    width,
    height,
    style,
    strokeColor = '#2563eb',
    strokeWidth = 2,
    gridColor = '#e5e7eb',
    axisColor = '#6b7280',
    labelColor = '#6b7280',
    showGrid = true,
    showAxes = true,
    onViewChange,
  } = props;

  /* ---- dati ---- */
  const points = useMemo<Point2D[]>(() => {
    if (data) return data;
    if (expression) return sampleFunction(expression, xRange, samples);
    return [];
  }, [data, expression, xRange, samples]);

  const segs = useMemo<Segment2D[]>(() => segments ?? [], [segments]);

  const xBounds = useMemo<[number, number]>(() => {
    if (expression) return xRange;
    const xs = points.map((p) => p.x).filter(Number.isFinite);
    if (!xs.length) return xRange;
    let mn = Math.min(...xs);
    let mx = Math.max(...xs);
    if (mn === mx) {
      mn -= 1;
      mx += 1;
    }
    return [mn, mx];
  }, [expression, xRange, points]);

  const yBounds = useMemo<[number, number]>(() => {
    if (yRange) return yRange;
    const ys = points.map((p) => p.y).filter(Number.isFinite);
    if (!ys.length) return [-10, 10];
    let mn = Math.min(...ys);
    let mx = Math.max(...ys);
    if (mn === mx) {
      mn -= 1;
      mx += 1;
    }
    const pad = (mx - mn) * 0.1;
    return [mn - pad, mx + pad];
  }, [yRange, points]);

  /* ---- dimensioni ---- */
  const [size, setSize] = useState({ w: width ?? 0, h: height ?? 0 });
  const onLayout = (e: LayoutChangeEvent): void => {
    if (width === undefined || height === undefined) {
      const l = e.nativeEvent.layout;
      setSize({ w: width ?? l.width, h: height ?? l.height });
    }
  };
  const W = width ?? size.w;
  const H = height ?? size.h;

  /* ---- vista (pan/zoom) ---- */
  const [view, setView] = useState<PlotView>({ cx: 0, cy: 0, scale: 40 });
  const viewRef = useRef(view);
  viewRef.current = view;

  // scala automatica iniziale quando la dimensione è nota
  useEffect(() => {
    if (W > 0 && H > 0) {
      setView({
        cx: (xBounds[0] + xBounds[1]) / 2,
        cy: (yBounds[0] + yBounds[1]) / 2,
        scale: Math.min(W / (xBounds[1] - xBounds[0]), H / (yBounds[1] - yBounds[0])) * 0.9,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [W, H]);

  const lastTouch = useRef<TouchState | null>(null);

  const panHandlers = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => true,
        onPanResponderMove: (e: GestureResponderEvent): void => {
          const t = e.nativeEvent.touches;
          const last = lastTouch.current;
          if (t.length >= 2 && t[0] && t[1]) {
            // pinch: zoom attorno al punto medio
            const d = Math.hypot(t[0].locationX - t[1].locationX, t[0].locationY - t[1].locationY);
            const midX = (t[0].locationX + t[1].locationX) / 2;
            const midY = (t[0].locationY + t[1].locationY) / 2;
            if (last && last.count >= 2 && last.dist > 0) {
              const ratio = d / last.dist;
              setView((v) => {
                const s = Math.min(MAX_SCALE, Math.max(MIN_SCALE, v.scale * ratio));
                // tieni fermo il punto del mondo che era sotto il mid precedente
                const wx = (last.midX - W / 2) / v.scale + v.cx;
                const wy = v.cy - (last.midY - H / 2) / v.scale;
                return { scale: s, cx: wx - (midX - W / 2) / s, cy: wy + (midY - H / 2) / s };
              });
            }
            lastTouch.current = { count: 2, x: t[0].locationX, y: t[0].locationY, dist: d, midX, midY };
          } else if (t.length === 1 && t[0]) {
            // pan: trasla il centro del mondo
            const x = t[0].locationX;
            const y = t[0].locationY;
            if (last && last.count === 1) {
              const dx = x - last.x;
              const dy = y - last.y;
              setView((v) => ({ ...v, cx: v.cx - dx / v.scale, cy: v.cy + dy / v.scale }));
            }
            lastTouch.current = { count: 1, x, y, dist: 0, midX: x, midY: y };
          }
        },
        onPanResponderRelease: (): void => {
          lastTouch.current = null;
          onViewChange?.(viewRef.current);
        },
        onPanResponderTerminate: (): void => {
          lastTouch.current = null;
          onViewChange?.(viewRef.current);
        },
      }).panHandlers,
    [W, H, onViewChange]
  );

  /* ---- trasformazioni mondo -> schermo ---- */
  const sx = (wx: number): number => (wx - view.cx) * view.scale + W / 2;
  const sy = (wy: number): number => H / 2 - (wy - view.cy) * view.scale;

  if (W <= 0 || H <= 0) {
    return <View style={style} onLayout={onLayout} />;
  }

  const xMin = view.cx - W / 2 / view.scale;
  const xMax = view.cx + W / 2 / view.scale;
  const yMin = view.cy - H / 2 / view.scale;
  const yMax = view.cy + H / 2 / view.scale;

  /* ---- griglia e assi ---- */
  const grid: React.ReactNode[] = [];
  if (showGrid) {
    const stepX = niceStep((xMax - xMin) / 6);
    for (let x = Math.ceil(xMin / stepX) * stepX; x <= xMax + 1e-12; x += stepX) {
      grid.push(
        <Line key={`gx-${x}`} x1={sx(x)} y1={0} x2={sx(x)} y2={H} stroke={gridColor} strokeWidth={1} />
      );
      grid.push(
        <SvgText key={`tx-${x}`} x={sx(x) + 2} y={H - 4} fontSize={10} fill={labelColor}>
          {formatNumber(x)}
        </SvgText>
      );
    }
    const stepY = niceStep((yMax - yMin) / 6);
    for (let y = Math.ceil(yMin / stepY) * stepY; y <= yMax + 1e-12; y += stepY) {
      grid.push(
        <Line key={`gy-${y}`} x1={0} y1={sy(y)} x2={W} y2={sy(y)} stroke={gridColor} strokeWidth={1} />
      );
      grid.push(
        <SvgText key={`ty-${y}`} x={4} y={sy(y) - 2} fontSize={10} fill={labelColor}>
          {formatNumber(y)}
        </SvgText>
      );
    }
  }

  const axes: React.ReactNode[] = [];
  if (showAxes) {
    if (xMin <= 0 && xMax >= 0)
      axes.push(<Line key="axis-x" x1={sx(0)} y1={0} x2={sx(0)} y2={H} stroke={axisColor} strokeWidth={1.5} />);
    if (yMin <= 0 && yMax >= 0)
      axes.push(<Line key="axis-y" x1={0} y1={sy(0)} x2={W} y2={sy(0)} stroke={axisColor} strokeWidth={1.5} />);
  }

  /* ---- path della curva ---- */
  let curvePath = '';
  let pen = false;
  for (const p of points) {
    if (!Number.isFinite(p.y) || !Number.isFinite(p.x)) {
      pen = false;
      continue;
    }
    const X = sx(p.x).toFixed(2);
    const Y = sy(p.y).toFixed(2);
    curvePath += pen ? ` L ${X} ${Y}` : `M ${X} ${Y}`;
    pen = true;
  }

  const segPath = segs
    .map((s) => `M ${sx(s.x1).toFixed(2)} ${sy(s.y1).toFixed(2)} L ${sx(s.x2).toFixed(2)} ${sy(s.y2).toFixed(2)}`)
    .join(' ');

  return (
    <View style={[{ overflow: 'hidden' }, style]} onLayout={onLayout} {...panHandlers}>
      <Svg width={W} height={H}>
        <ClipPath id="plot2d-clip">
          <Rect x={0} y={0} width={W} height={H} />
        </ClipPath>
        <G clipPath="url(#plot2d-clip)">
          {grid}
          {axes}
          {curvePath ? <Path d={curvePath} stroke={strokeColor} strokeWidth={strokeWidth} fill="none" /> : null}
          {segPath ? <Path d={segPath} stroke={strokeColor} strokeWidth={strokeWidth} fill="none" /> : null}
        </G>
      </Svg>
    </View>
  );
}

export default Plot2D;
