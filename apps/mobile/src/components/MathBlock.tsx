// Blocco matematico: input LaTeX, anteprima renderizzata con <Latex> di
// @note-app/math-engine, bottoni valuta / semplifica / derivata / risolvi
// (evaluateSafe / simplifySafe / derivativeSafe / solveSafe del CAS) e grafico
// <Plot2D> quando detectType() riconosce una funzione y = f(x).
import { useEffect, useMemo, useState } from 'react';

import { Platform, Pressable, Text, TextInput, View } from 'react-native';

import { Ionicons } from '@expo/vector-icons';

import {
  compileExpr,
  detectType,
  derivativeSafe,
  evaluateSafe,
  formatNumber,
  Latex,
  Plot2D,
  simplifySafe,
  solveSafe,
} from '@note-app/math-engine';

import { useTheme } from '../theme';

import type { MathPayload } from '../types';

interface Props {
  /** payload del blocco math di @note-app/shared: { latex, result? } */
  value: MathPayload;
  onChange: (v: MathPayload) => void;
}

type Action = 'eval' | 'simplify' | 'deriv' | 'solve';

interface Outcome {
  ok: boolean;
  /** testo da mostrare (per eval) */
  text: string;
  /** risultato LaTeX da renderizzare con <Latex> (simplify/deriv/solve) */
  latex?: string;
}

const ACTIONS: { kind: Action; label: string }[] = [
  { kind: 'eval', label: 'Valuta' },
  { kind: 'simplify', label: 'Semplifica' },
  { kind: 'deriv', label: 'Derivata' },
  { kind: 'solve', label: 'Risolvi' },
];

export function MathBlock({ value, onChange }: Props) {
  const theme = useTheme();
  const [latex, setLatex] = useState(value.latex ?? '');
  const [outcome, setOutcome] = useState<Outcome | null>(
    value.result ? { ok: true, text: value.result } : null,
  );

  // debounce input -> aggiorna il payload del blocco nel documento
  useEffect(() => {
    const t = setTimeout(() => {
      onChange({ latex, result: outcome?.ok ? outcome.text : undefined });
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latex, outcome]);

  // tipo di grafico riconosciuto dall'input
  const kind = useMemo(() => {
    if (!latex.trim()) return null;
    try {
      return detectType(latex);
    } catch {
      return null;
    }
  }, [latex]);

  // espressione plottabile (y = f(x) → f(x)) solo se detectType === 'function' e compila
  const plotExpr = useMemo(() => {
    if (kind !== 'function' || !latex.trim()) return null;
    const m = /^\s*y\s*=\s*([\s\S]+)$/.exec(latex.trim());
    const expr = m && m[1] ? m[1] : latex;
    try {
      compileExpr(expr); // parseLatex + compile mathjs: lancia se non valida
      return expr;
    } catch {
      return null;
    }
  }, [kind, latex]);

  const run = (action: Action) => {
    if (!latex.trim()) return;
    switch (action) {
      case 'eval': {
        const r = evaluateSafe(latex);
        setOutcome(r.ok ? { ok: true, text: `≈ ${formatNumber(r.value)}` } : { ok: false, text: r.error });
        break;
      }
      case 'simplify': {
        const r = simplifySafe(latex);
        setOutcome(r.ok ? { ok: true, text: r.value, latex: r.value } : { ok: false, text: r.error });
        break;
      }
      case 'deriv': {
        const r = derivativeSafe(latex, 'x');
        setOutcome(
          r.ok ? { ok: true, text: `d/dx = ${r.value}`, latex: `\\frac{d}{dx}\\left(${latex}\\right) = ${r.value}` } : { ok: false, text: r.error },
        );
        break;
      }
      case 'solve': {
        const r = solveSafe(latex, 'x');
        setOutcome(
          r.ok
            ? { ok: true, text: r.value.length ? `x = ${r.value.join(', ')}` : 'Nessuna soluzione', latex: r.value.length ? `x = ${r.value.join(', \\quad ')}` : undefined }
            : { ok: false, text: r.error },
        );
        break;
      }
    }
  };

  const mono = Platform.OS === 'ios' ? 'Menlo' : 'monospace';

  return (
    <View
      style={{
        borderWidth: 1,
        borderColor: theme.colors.border,
        borderRadius: theme.radius.card,
        padding: 10,
        backgroundColor: theme.colors.card,
      }}
    >
      <TextInput
        value={latex}
        onChangeText={setLatex}
        placeholder="Formula LaTeX: es. \\frac{x^2-1}{x+1}  oppure  y = 2x + 1"
        placeholderTextColor={theme.colors.textSecondary}
        autoCapitalize="none"
        autoCorrect={false}
        multiline
        style={{
          fontFamily: mono,
          fontSize: 15,
          color: theme.colors.text,
          borderBottomWidth: 1,
          borderBottomColor: theme.colors.border,
          paddingVertical: 6,
        }}
      />

      {/* bottoni CAS */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
        {ACTIONS.map((a) => (
          <Pressable
            key={a.kind}
            onPress={() => run(a.kind)}
            style={{
              backgroundColor: theme.colors.chip,
              borderRadius: theme.radius.button,
              paddingHorizontal: 10,
              paddingVertical: 6,
            }}
          >
            <Text style={{ color: theme.colors.accent, fontSize: 13, fontWeight: '600' }}>{a.label}</Text>
          </Pressable>
        ))}
      </View>

      {/* badge HWR: il latex è stato riconosciuto dalla scrittura a mano (server / on-device / euristica) */}
      {value.hwrSource ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 }}>
          <Ionicons name="flash" size={13} color={theme.colors.textSecondary} />
          <Text style={{ color: theme.colors.textSecondary, fontSize: 12 }}>
            Riconosciuta da HWR ·{' '}
            {value.hwrSource === 'server' ? 'Workers AI' : value.hwrSource === 'device' ? 'on-device' : 'euristica'}
          </Text>
        </View>
      ) : null}

      {/* anteprima LaTeX (mostra anche il latex riconosciuto da HWR) */}
      {latex.trim() ? (
        <View
          style={{
            alignItems: 'center',
            paddingVertical: 10,
            borderBottomWidth: latex.trim() ? 1 : 0,
            borderBottomColor: theme.colors.border,
          }}
        >
          <Text style={{ color: theme.colors.textSecondary, fontSize: 11, marginBottom: 2 }}>Anteprima</Text>
          <Latex latex={latex} fontSize={20} color={theme.colors.text} />
        </View>
      ) : null}

      {/* risultato */}
      {outcome ? (
        <View style={{ marginTop: 8 }}>
          {outcome.ok ? (
            outcome.latex ? (
              <Latex latex={outcome.latex} fontSize={17} color={theme.colors.accent} />
            ) : (
              <Text style={{ color: theme.colors.accent, fontSize: 14 }}>{outcome.text}</Text>
            )
          ) : (
            <Text style={{ color: theme.colors.danger, fontSize: 12 }}>{outcome.text}</Text>
          )}
        </View>
      ) : null}

      {/* plot 2D se l'input è una funzione y = f(x) */}
      {plotExpr ? (
        <Plot2D
          expression={plotExpr}
          xRange={[-10, 10]}
          height={170}
          style={{ marginTop: 8 }}
          strokeColor={theme.colors.accent}
          gridColor={theme.colors.border}
          axisColor={theme.colors.textSecondary}
          labelColor={theme.colors.textSecondary}
        />
      ) : null}
    </View>
  );
}
