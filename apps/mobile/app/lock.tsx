// Schermata di lock full-screen (PARITY-BACKLOG #17): PIN pad 4-6 cifre +
// bottone biometrico, mostrata all'apertura di una nota bloccata.
// Doppio uso:
// - come route expo-router `/lock` (parametri: noteId, title): onSuccess fa router.back()
// - come componente overlay: gli passi onSuccess/onCancel come prop
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, Text, Vibration, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../src/theme';
import {
  PIN_MAX_LENGTH,
  PIN_MIN_LENGTH,
  biometricUnlockAsync,
  getLockoutRemainingMs,
  hasBiometricHardwareAsync,
  isLockEnabled,
  isLockedOut,
  verifyPin,
} from '../src/lib/lock';

export interface LockScreenProps {
  /** Id della nota bloccata (informativo in questa schermata). */
  noteId?: string;
  /** Titolo mostrato sotto l'header (opzionale). */
  noteTitle?: string;
  /** Chiamato dopo lo sblocco riuscito (PIN o biometria). */
  onSuccess?: () => void;
  /** Chiamato su Annulla; di default router.back(). */
  onCancel?: () => void;
  /** Nasconde Annulla quando false (default true). */
  cancellable?: boolean;
  /** Lancia il prompt biometrico appena aperta la schermata (default true). */
  autoBiometric?: boolean;
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

export default function LockScreen({
  noteId,
  noteTitle,
  onSuccess,
  onCancel,
  cancellable = true,
  autoBiometric = true,
}: LockScreenProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{ noteId?: string; title?: string }>();

  const effectiveNoteId = noteId ?? params.noteId;
  const effectiveTitle = noteTitle ?? params.title;

  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [lockedOutRemaining, setLockedOutRemaining] = useState(() =>
    isLockedOut() ? Math.ceil(getLockoutRemainingMs() / 1000) : 0,
  );
  const succeededRef = useRef(false);

  const succeed = useCallback(() => {
    if (succeededRef.current) return;
    succeededRef.current = true;
    Vibration.cancel();
    if (onSuccess) onSuccess();
    else router.back();
  }, [onSuccess, router]);

  const cancel = useCallback(() => {
    if (onCancel) onCancel();
    else router.back();
  }, [onCancel, router]);

  // Rileva hardware biometrico (una volta sola)
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const available = await hasBiometricHardwareAsync();
      if (!cancelled) setBiometricAvailable(available);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Prompt biometrico automatico all'apertura (se richiesto e disponibile)
  useEffect(() => {
    if (!autoBiometric) return;
    let cancelled = false;
    void (async () => {
      const available = await hasBiometricHardwareAsync();
      if (cancelled || !available) return;
      const ok = await biometricUnlockAsync();
      if (!cancelled && ok) succeed();
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Countdown del cooldown anti brute-force
  useEffect(() => {
    if (lockedOutRemaining <= 0) return;
    const timer = setInterval(() => {
      const remainingMs = getLockoutRemainingMs();
      setLockedOutRemaining(remainingMs > 0 ? Math.ceil(remainingMs / 1000) : 0);
    }, 500);
    return () => clearInterval(timer);
  }, [lockedOutRemaining > 0]);

  const handleDigit = (digit: string) => {
    if (busy || lockedOutRemaining > 0) return;
    const next = (pin + digit).slice(0, PIN_MAX_LENGTH);
    setPin(next);
    setError(null);
    // Verifica appena la lunghezza entra nel range valido: se l'hash combacia,
    // sblocca subito (il PIN vero puo' essere anche piu' corto di quello digitato).
    if (next.length >= PIN_MIN_LENGTH && verifyPin(next)) {
      succeed();
      return;
    }
    if (next.length >= PIN_MAX_LENGTH) {
      // PIN completo (6 cifre) ma errato: feedback + reset
      Vibration.vibrate(80);
      setBusy(true);
      const remaining = getLockoutRemainingMs();
      if (remaining > 0) setLockedOutRemaining(Math.ceil(remaining / 1000));
      setTimeout(() => {
        setPin('');
        setError(
          remaining > 0
            ? `Troppi tentativi errati. Riprova tra ${Math.ceil(remaining / 1000)} s`
            : 'PIN errato',
        );
        setBusy(false);
      }, 150);
    }
  };

  const handleBackspace = () => {
    if (busy) return;
    setPin((p) => p.slice(0, -1));
    setError(null);
  };

  const handleBiometric = useCallback(async () => {
    if (busy || lockedOutRemaining > 0) return;
    setBusy(true);
    try {
      const ok = await biometricUnlockAsync();
      if (ok) succeed();
    } finally {
      setBusy(false);
    }
  }, [busy, lockedOutRemaining, succeed]);

  const dotSize = 14;
  const keyButton = { width: 74, height: 74, borderRadius: 37 } as const;

  const renderKey = (label: string, onPress: () => void) => (
    <Pressable
      key={label}
      onPress={onPress}
      disabled={busy || lockedOutRemaining > 0}
      style={({ pressed }) => [
        {
          ...keyButton,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: pressed ? theme.colors.chip : theme.colors.card,
          borderWidth: 1,
          borderColor: theme.colors.border,
        },
      ]}
    >
      <Text style={{ fontSize: 26, fontWeight: '500', color: theme.colors.text }}>{label}</Text>
    </Pressable>
  );

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: theme.colors.background,
        paddingTop: insets.top + 24,
        paddingBottom: insets.bottom + 16,
        paddingHorizontal: 24,
        alignItems: 'center',
      }}
    >
      {cancellable && (
        <Pressable
          onPress={cancel}
          hitSlop={12}
          style={{ position: 'absolute', top: insets.top + 12, left: 16, padding: 8 }}
        >
          <Ionicons name="close" size={24} color={theme.colors.textSecondary} />
        </Pressable>
      )}

      <View style={{ alignItems: 'center', marginTop: 24, flex: 1 }}>
        <View
          style={{
            width: 64,
            height: 64,
            borderRadius: 32,
            backgroundColor: theme.colors.chip,
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: 16,
          }}
        >
          <Ionicons name="lock-closed" size={30} color={theme.colors.accent} />
        </View>
        <Text style={{ fontSize: 20, fontWeight: '700', color: theme.colors.text }}>
          Nota bloccata
        </Text>
        {typeof effectiveTitle === 'string' && effectiveTitle.length > 0 ? (
          <Text
            numberOfLines={1}
            style={{ marginTop: 4, fontSize: 14, color: theme.colors.textSecondary, maxWidth: 260 }}
          >
            {effectiveTitle}
          </Text>
        ) : null}

        {/* Punta del PIN inserito */}
        <View
          style={{
            flexDirection: 'row',
            gap: 14,
            marginTop: 32,
            minHeight: dotSize,
            alignItems: 'center',
          }}
        >
          {Array.from({ length: PIN_MAX_LENGTH }, (_, i) => (
            <View
              key={i}
              style={{
                width: dotSize,
                height: dotSize,
                borderRadius: dotSize / 2,
                backgroundColor: i < pin.length ? theme.colors.accent : 'transparent',
                borderWidth: 1.5,
                borderColor: i < pin.length ? theme.colors.accent : theme.colors.border,
              }}
            />
          ))}
        </View>

        <View style={{ minHeight: 40, marginTop: 12, justifyContent: 'center' }}>
          {lockedOutRemaining > 0 ? (
            <Text style={{ fontSize: 13, color: theme.colors.danger, textAlign: 'center' }}>
              Troppi tentativi errati. Riprova tra {lockedOutRemaining} s
            </Text>
          ) : error ? (
            <Text style={{ fontSize: 13, color: theme.colors.danger, textAlign: 'center' }}>
              {error}
            </Text>
          ) : (
            !isLockEnabled() && (
              <Text style={{ fontSize: 13, color: theme.colors.textSecondary, textAlign: 'center' }}>
                Nessun PIN configurato
              </Text>
            )
          )}
        </View>
      </View>

      {/* PIN pad */}
      <View style={{ gap: 18 }}>
        {[
          KEYS.slice(0, 3),
          KEYS.slice(3, 6),
          KEYS.slice(6, 9),
          ['', '0', 'del'],
        ].map((row, rowIndex) => (
          <View key={rowIndex} style={{ flexDirection: 'row', gap: 24 }}>
            {row.map((k) => {
              if (k === 'del') {
                return (
                  <Pressable
                    key="del"
                    onPress={handleBackspace}
                    disabled={busy || pin.length === 0}
                    style={({ pressed }) => [keyButton, { opacity: pressed ? 0.6 : 1 }]}
                  >
                    <Ionicons name="backspace-outline" size={26} color={theme.colors.text} />
                  </Pressable>
                );
              }
              if (k === '') return <View key={`empty-${rowIndex}`} style={keyButton} />;
              return renderKey(k, () => handleDigit(k));
            })}
          </View>
        ))}
      </View>

      {/* Biometria */}
      {biometricAvailable ? (
        <Pressable
          onPress={() => void handleBiometric()}
          disabled={busy || lockedOutRemaining > 0}
          style={({ pressed }) => ({
            marginTop: 28,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            paddingVertical: 10,
            paddingHorizontal: 18,
            borderRadius: theme.radius.button,
            backgroundColor: pressed ? theme.colors.chip : theme.colors.card,
            borderWidth: 1,
            borderColor: theme.colors.border,
            opacity: busy ? 0.6 : 1,
          })}
        >
          <Ionicons name="finger-print" size={20} color={theme.colors.accent} />
          <Text style={{ fontSize: 15, fontWeight: '600', color: theme.colors.accent }}>
            Sblocca con impronta o viso
          </Text>
        </Pressable>
      ) : (
        <View style={{ height: 38 }} />
      )}
    </View>
  );
}
