import { Text } from 'react-native';

import { useTheme } from '../theme';
import { parseInline } from '../lib/utils';

interface Props {
  text: string;
  style?: object | object[];
  numberOfLines?: number;
}

/** Renderizza testo con markdown-lite inline (**grassetto**, *corsivo*). */
export function RichText({ text, style, numberOfLines }: Props) {
  const theme = useTheme();
  const segs = parseInline(text);
  return (
    <Text
      numberOfLines={numberOfLines}
      style={[{ fontSize: 14, color: theme.colors.text }, ...(Array.isArray(style) ? style : [style])]}
    >
      {segs.map((s, i) => (
        <Text
          key={i}
          style={{
            fontWeight: s.bold ? '700' : undefined,
            fontStyle: s.italic ? 'italic' : undefined,
          }}
        >
          {s.text}
        </Text>
      ))}
    </Text>
  );
}
