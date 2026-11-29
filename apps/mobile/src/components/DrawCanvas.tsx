// Canvas di disegno full-screen basato su @shopify/react-native-skia.
// Le gesture (react-native-gesture-handler) producono "stroke" che vengono
// ridisegnati come Skia Path. La gomma usa blendMode "clear".
import { useMemo, useRef, type RefObject } from 'react';
import { View } from 'react-native';
import { Canvas, Path, Skia, type CanvasRef } from '@shopify/react-native-skia';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import type { Stroke } from '../types';
import { uid } from '../lib/utils';

interface Props {
  strokes: Stroke[];
  onChange: (strokes: Stroke[]) => void;
  color: string;
  strokeWidth: number;
  eraser: boolean;
  /** Ref al Canvas Skia: serve per makeImageSnapshot() (rasterizzazione PNG per l'HWR). */
  canvasRef?: RefObject<CanvasRef | null>;
}

export function DrawCanvas({ strokes, onChange, color, strokeWidth, eraser, canvasRef }: Props) {
  const strokesRef = useRef(strokes);
  strokesRef.current = strokes;
  const current = useRef<Stroke | null>(null);

  const pan = Gesture.Pan()
    .runOnJS(true)
    .onStart((e) => {
      current.current = {
        id: uid(),
        color,
        width: strokeWidth,
        eraser,
        points: [{ x: e.x, y: e.y }],
      };
      onChange([...strokesRef.current, current.current]);
    })
    .onUpdate((e) => {
      const s = current.current;
      if (!s) return;
      s.points.push({ x: e.x, y: e.y });
      const next = [...strokesRef.current];
      next[next.length - 1] = { ...s, points: [...s.points] };
      onChange(next);
    })
    .onEnd(() => {
      current.current = null;
    });

  const paths = useMemo(
    () =>
      strokes.map((s) => {
        const p = Skia.Path.Make();
        s.points.forEach((pt, i) => {
          if (i === 0) p.moveTo(pt.x, pt.y);
          else p.lineTo(pt.x, pt.y);
        });
        return { path: p, stroke: s };
      }),
    [strokes]
  );

  return (
    <GestureDetector gesture={pan}>
      <View style={{ flex: 1 }}>
        <Canvas ref={canvasRef} style={{ flex: 1 }}>
          {paths.map(({ path, stroke }) => (
            <Path
              key={stroke.id}
              path={path}
              style="stroke"
              strokeWidth={stroke.width}
              strokeCap="round"
              strokeJoin="round"
              color={stroke.eraser ? 'rgba(0,0,0,0)' : stroke.color}
              blendMode={stroke.eraser ? 'clear' : 'srcOver'}
            />
          ))}
        </Canvas>
      </View>
    </GestureDetector>
  );
}
