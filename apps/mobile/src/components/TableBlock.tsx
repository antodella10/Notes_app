// Blocco tabella (PARITY-BACKLOG #25): griglia editabile semplice.
// payload.rows è string[][] (prima riga = intestazione); la UI permette di
// modificare le celle e aggiungere/rimuovere righe e colonne.
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '../theme';

interface TableBlockProps {
  rows: string[][];
  onChange: (rows: string[][]) => void;
}

/** Normalizza il payload: sempre almeno 1 riga × 1 colonna, righe rettangolari. */
function normalize(rows: string[][]): string[][] {
  const safe = rows.filter((r) => Array.isArray(r));
  if (!safe.length) return [['']];
  const cols = Math.max(1, Math.max(...safe.map((r) => r.length)));
  return safe.map((r) => {
    const filled = r.slice(0, cols);
    while (filled.length < cols) filled.push('');
    return filled.map((c) => (typeof c === 'string' ? c : ''));
  });
}

export function TableBlock({ rows, onChange }: TableBlockProps) {
  const theme = useTheme();
  const grid = normalize(rows);
  const nRows = grid.length;
  const nCols = grid[0]?.length ?? 1;

  const setCell = (r: number, c: number, v: string) => {
    onChange(grid.map((row, ri) => (ri === r ? row.map((cell, ci) => (ci === c ? v : cell)) : row)));
  };

  const addRow = () => onChange([...grid, new Array(nCols).fill('')]);
  const removeRow = () => {
    if (nRows > 1) onChange(grid.slice(0, -1));
  };
  const addCol = () => onChange(grid.map((r) => [...r, '']));
  const removeCol = () => {
    if (nCols > 1) onChange(grid.map((r) => r.slice(0, -1)));
  };

  const cellStyle = (header: boolean) => ({
    flex: 1,
    minWidth: 90,
    paddingHorizontal: 8,
    paddingVertical: 6,
    fontSize: 14,
    color: theme.colors.text,
    backgroundColor: header ? theme.colors.chip : 'transparent',
    fontWeight: header ? ('700' as const) : ('400' as const),
    borderRightWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderRightColor: theme.colors.border,
    borderBottomColor: theme.colors.border,
  });

  return (
    <View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View
          style={{
            borderWidth: 1,
            borderColor: theme.colors.border,
            borderRadius: theme.radius.button,
            overflow: 'hidden',
          }}
        >
          {grid.map((row, r) => (
            <View key={r} style={{ flexDirection: 'row' }}>
              {row.map((cell, c) => (
                <TextInput
                  key={c}
                  value={cell}
                  onChangeText={(v) => setCell(r, c, v)}
                  placeholder={r === 0 ? 'Intestazione' : ' '}
                  placeholderTextColor={theme.colors.textSecondary}
                  style={cellStyle(r === 0)}
                  multiline={false}
                />
              ))}
            </View>
          ))}
        </View>
      </ScrollView>

      {/* controlli righe/colonne */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14, marginTop: 8 }}>
        <TableCtl icon="add" label="Riga" theme={theme} onPress={addRow} />
        <TableCtl icon="remove" label="Riga" theme={theme} onPress={removeRow} disabled={nRows <= 1} />
        <TableCtl icon="add" label="Colonna" theme={theme} onPress={addCol} />
        <TableCtl icon="remove" label="Colonna" theme={theme} onPress={removeCol} disabled={nCols <= 1} />
      </View>
    </View>
  );
}

function TableCtl({
  icon,
  label,
  theme,
  onPress,
  disabled,
}: {
  icon: 'add' | 'remove';
  label: string;
  theme: ReturnType<typeof useTheme>;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={6}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        opacity: disabled ? 0.35 : pressed ? 0.6 : 1,
      })}
    >
      <Ionicons name={icon} size={16} color={theme.colors.accent} />
      <Text style={{ color: theme.colors.accent, fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
}
