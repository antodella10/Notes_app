/**
 * Latex.tsx — componente <Latex>: renderizza un sottoinsieme LaTeX
 * (apici, indici, frazioni, radici, simboli greci, operatori) come elementi React Native.
 *
 * Uso:  <Latex latex="x = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}" fontSize={20} />
 */

import React, { useMemo } from 'react';
import { View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import { parseLatexAst, renderLatexNodes } from '../latex';

export interface LatexProps {
  /** Stringa LaTeX (sottoinsieme supportato, vedi src/latex.ts). */
  latex: string;
  /** Dimensione base del font (default 18). */
  fontSize?: number;
  /** Colore del testo (default '#111111'). */
  color?: string;
  style?: StyleProp<ViewStyle>;
}

export function Latex({ latex, fontSize = 18, color = '#111111', style }: LatexProps) {
  const nodes = useMemo(() => parseLatexAst(latex), [latex]);
  return (
    <View style={[{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline' }, style]}>
      {renderLatexNodes(nodes, { fontSize, color })}
    </View>
  );
}

export default Latex;
