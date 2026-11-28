/**
 * latex.ts — rendering di un sottoinsieme LaTeX come elementi React Native.
 *
 * - parseLatexAst(latex) -> LatexNode[]   (AST: char, group, sup/sub/subsup, frac, sqrt, text)
 * - renderLatexNodes(nodes, style) -> ReactNode  (usa React.createElement: niente JSX, file .ts)
 * - renderLatex(latex, opts) -> ReactElement      (wrapper in riga)
 *
 * Il componente <Latex> vive in src/components/Latex.tsx e usa queste funzioni.
 *
 * Sottoinsieme supportato: apici (^), indici (_), frazioni \frac{}{}, radici \sqrt e \sqrt[n]{},
 * simboli greci (\alpha ... \Omega -> unicode), operatori (\cdot \times \div \pm \infty ...),
 * \text{...}, gruppi {...}.
 */

import React from 'react';
import { Text, View } from 'react-native';

/* ------------------------------- AST -------------------------------- */

export type LatexNode =
  | { type: 'char'; value: string }
  | { type: 'group'; children: LatexNode[] }
  | { type: 'sup'; base: LatexNode[]; exponent: LatexNode[] }
  | { type: 'sub'; base: LatexNode[]; subscript: LatexNode[] }
  | { type: 'subsup'; base: LatexNode[]; sub: LatexNode[]; sup: LatexNode[] }
  | { type: 'frac'; num: LatexNode[]; den: LatexNode[] }
  | { type: 'sqrt'; index: LatexNode[] | null; body: LatexNode[] }
  | { type: 'text'; children: LatexNode[] };

const GREEK_UNICODE: Record<string, string> = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', zeta: 'ζ', eta: 'η',
  theta: 'θ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π',
  rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ', phi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ',
  Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
};

const OP_UNICODE: Record<string, string> = {
  cdot: '·', times: '×', div: '÷', pm: '±', mp: '∓',
  infty: '∞', partial: '∂', nabla: '∇', in: '∈',
  approx: '≈', neq: '≠', leq: '≤', geq: '≥',
  propto: '∝', angle: '∠', circ: '∘', sim: '∼', equiv: '≡',
  to: '→', rightarrow: '→', leftarrow: '←', mapsto: '↦',
  ldots: '…', cdots: '⋯', vdots: '⋮', ddots: '⋱',
};

/** Parsa una stringa LaTeX (sottoinsieme) in un AST di LatexNode. */
export function parseLatexAst(latex: string): LatexNode[] {
  const s = latex;
  let i = 0;

  function readName(): string {
    let j = i;
    while (j < s.length && /[a-zA-Z]/.test(s[j]!)) j++;
    const name = s.slice(i, j);
    i = j;
    return name;
  }

  /** Legge un gruppo {...}, oppure un singolo token (carattere o comando). */
  function readGroupOrToken(): LatexNode[] {
    if (i >= s.length) return [];
    if (s[i] === '{') {
      i++;
      const children = parseSeq();
      if (s[i] === '}') i++;
      return children;
    }
    if (s[i] === '\\') {
      i++;
      return [commandNode()];
    }
    const c = s[i]!;
    i++;
    return [{ type: 'char', value: c }];
  }

  function commandNode(): LatexNode {
    const name = readName();
    switch (name) {
      case 'frac':
      case 'dfrac':
      case 'tfrac': {
        const num = readGroupOrToken();
        const den = readGroupOrToken();
        return { type: 'frac', num, den };
      }
      case 'sqrt': {
        let index: LatexNode[] | null = null;
        if (s[i] === '[') {
          i++;
          const start = i;
          while (i < s.length && s[i] !== ']') i++;
          index = parseLatexAst(s.slice(start, i));
          if (s[i] === ']') i++;
        }
        const body = readGroupOrToken();
        return { type: 'sqrt', index, body };
      }
      case 'text':
      case 'mathrm':
      case 'textbf':
      case 'textit': {
        const children = readGroupOrToken();
        return { type: 'text', children };
      }
      default: {
        const g = GREEK_UNICODE[name];
        if (g) return { type: 'char', value: g };
        const o = OP_UNICODE[name];
        if (o) return { type: 'char', value: o };
        if (name) return { type: 'char', value: name };
        // \<non lettera> (es. \% \_ \{): tieni il carattere
        const c = s[i]!;
        i++;
        return { type: 'char', value: c };
      }
    }
  }

  function parseSeq(): LatexNode[] {
    const nodes: LatexNode[] = [];
    while (i < s.length && s[i] !== '}') {
      const c = s[i]!;
      if (c === '^' || c === '_') {
        const kind = c;
        i++;
        const arg = readGroupOrToken();
        const last = nodes[nodes.length - 1];
        if (last) {
          if (kind === '^') nodes[nodes.length - 1] = { type: 'sup', base: [last], exponent: arg };
          else nodes[nodes.length - 1] = { type: 'sub', base: [last], subscript: arg };
        } else {
          nodes.push({ type: 'group', children: arg });
        }
        // gestione ^..._... / _...^... sullo stesso elemento -> subsup
        if (i < s.length && (s[i] === '^' || s[i] === '_') && s[i] !== kind) {
          const kind2 = s[i]!;
          i++;
          const arg2 = readGroupOrToken();
          const cur = nodes[nodes.length - 1]!;
          if (cur.type === 'sup' && kind2 === '_')
            nodes[nodes.length - 1] = { type: 'subsup', base: cur.base, sub: arg2, sup: cur.exponent };
          else if (cur.type === 'sub' && kind2 === '^')
            nodes[nodes.length - 1] = { type: 'subsup', base: cur.base, sub: cur.subscript, sup: arg2 };
        }
        continue;
      }
      if (c === '{') {
        i++;
        const children = parseSeq();
        if (s[i] === '}') i++;
        nodes.push({ type: 'group', children });
        continue;
      }
      if (c === '\\') {
        i++;
        nodes.push(commandNode());
        continue;
      }
      i++;
      nodes.push({ type: 'char', value: c });
    }
    return nodes;
  }

  return parseSeq();
}

/* --------------------------- render -> RN ---------------------------- */

export interface LatexRenderStyle {
  fontSize: number;
  color: string;
}

export interface LatexRenderOptions {
  fontSize?: number;
  color?: string;
}

const textStyle = (st: LatexRenderStyle) => ({ fontSize: st.fontSize, color: st.color });

function renderNode(node: LatexNode, st: LatexRenderStyle, key: string): React.ReactNode {
  switch (node.type) {
    case 'char':
      return React.createElement(Text, { key, style: textStyle(st) }, node.value);
    case 'text':
      return React.createElement(
        Text,
        { key, style: { ...textStyle(st), fontStyle: 'italic' } },
        renderLatexNodes(node.children, st, key + '-t') as React.ReactNode
      );
    case 'group':
      return React.createElement(React.Fragment, { key }, renderLatexNodes(node.children, st, key + '-g'));
    case 'sup':
      return React.createElement(
        View,
        { key, style: { flexDirection: 'row', alignItems: 'flex-start' } },
        renderLatexNodes(node.base, st, key + '-b'),
        React.createElement(
          View,
          { style: { marginTop: st.fontSize * 0.1, marginLeft: 1 } },
          renderLatexNodes(node.exponent, { fontSize: st.fontSize * 0.65, color: st.color }, key + '-e')
        )
      );
    case 'sub':
      return React.createElement(
        View,
        { key, style: { flexDirection: 'row', alignItems: 'flex-end' } },
        renderLatexNodes(node.base, st, key + '-b'),
        React.createElement(
          View,
          { style: { marginBottom: st.fontSize * 0.05, marginLeft: 1 } },
          renderLatexNodes(node.subscript, { fontSize: st.fontSize * 0.65, color: st.color }, key + '-s')
        )
      );
    case 'subsup':
      return React.createElement(
        View,
        { key, style: { flexDirection: 'row', alignItems: 'center' } },
        renderLatexNodes(node.base, st, key + '-b'),
        React.createElement(
          View,
          { style: { marginLeft: 1 } },
          React.createElement(
            View,
            { style: { marginTop: st.fontSize * 0.05 } },
            renderLatexNodes(node.sup, { fontSize: st.fontSize * 0.65, color: st.color }, key + '-u')
          ),
          React.createElement(
            View,
            { style: { marginBottom: st.fontSize * 0.05 } },
            renderLatexNodes(node.sub, { fontSize: st.fontSize * 0.65, color: st.color }, key + '-d')
          )
        )
      );
    case 'frac':
      return React.createElement(
        View,
        { key, style: { alignItems: 'center', marginHorizontal: 3 } },
        React.createElement(
          View,
          { style: { alignItems: 'center' } },
          renderLatexNodes(node.num, { fontSize: st.fontSize * 0.9, color: st.color }, key + '-n')
        ),
        React.createElement(View, {
          style: { height: 1, alignSelf: 'stretch', backgroundColor: st.color, marginVertical: 1.5 },
        }),
        React.createElement(
          View,
          { style: { alignItems: 'center' } },
          renderLatexNodes(node.den, { fontSize: st.fontSize * 0.9, color: st.color }, key + '-d')
        )
      );
    case 'sqrt':
      return React.createElement(
        View,
        { key, style: { flexDirection: 'row', alignItems: 'center' } },
        node.index
          ? React.createElement(
              View,
              { style: { marginTop: st.fontSize * 0.15, marginRight: -2 } },
              renderLatexNodes(node.index, { fontSize: st.fontSize * 0.55, color: st.color }, key + '-i')
            )
          : null,
        React.createElement(Text, { style: { fontSize: st.fontSize * 1.15, color: st.color } }, '√'),
        React.createElement(
          View,
          { style: { borderTopWidth: 1, borderColor: st.color, paddingHorizontal: 3, paddingTop: 1 } },
          renderLatexNodes(node.body, st, key + '-s')
        )
      );
  }
}

/** Renderizza una lista di nodi LaTeX in elementi React Native. */
export function renderLatexNodes(
  nodes: LatexNode[],
  style: LatexRenderStyle,
  keyPrefix = 'lx'
): React.ReactNode {
  return nodes.map((n, idx) => renderNode(n, style, `${keyPrefix}-${idx}`));
}

/** Renderizza una stringa LaTeX in un singolo elemento <View> in riga. */
export function renderLatex(latex: string, opts: LatexRenderOptions = {}): React.ReactElement {
  const fontSize = opts.fontSize ?? 18;
  const color = opts.color ?? '#111111';
  const nodes = parseLatexAst(latex);
  return React.createElement(
    View,
    { style: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline' } },
    renderLatexNodes(nodes, { fontSize, color })
  );
}
