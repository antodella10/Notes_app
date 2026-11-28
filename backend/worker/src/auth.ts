// Auth: password con PBKDF2 (WebCrypto SHA-256, 100k iterazioni, salt hex)
// e token JWT HMAC-SHA256 firmati con env.JWT_SECRET.
import type { AuthUser, Env } from './types';

const PBKDF2_ITERATIONS = 100_000;
const KEY_LEN_BYTES = 32; // 256 bit
const SALT_LEN_BYTES = 16;
export const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 giorni

// ---------- util hex / base64url ----------
function bufToHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBuf(hex: string): ArrayBuffer {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out.buffer;
}

function b64urlEncode(data: string | ArrayBuffer): string {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlDecodeBytes(str: string): Uint8Array {
  let s = str.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4 !== 0) s += '=';
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// ---------- password hashing (PBKDF2-SHA256) ----------
export function newSalt(): string {
  return bufToHex(crypto.getRandomValues(new Uint8Array(SALT_LEN_BYTES)).buffer);
}

export async function hashPassword(password: string, saltHex: string): Promise<string> {
  const material = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: hexToBuf(saltHex), iterations: PBKDF2_ITERATIONS },
    material,
    KEY_LEN_BYTES * 8,
  );
  return bufToHex(bits);
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function verifyPassword(password: string, saltHex: string, expectedHash: string): Promise<boolean> {
  return timingSafeEqual(await hashPassword(password, saltHex), expectedHash);
}

// ---------- JWT (HMAC-SHA256) ----------
export interface JwtPayload {
  sub: string; // user id
  email: string;
  iat: number;
  exp: number;
}

export async function signJwt(payload: JwtPayload, secret: string): Promise<string> {
  const header = b64urlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64urlEncode(JSON.stringify(payload));
  const data = `${header}.${body}`;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data));
  return `${data}.${b64urlEncode(sig)}`;
}

export async function verifyJwt(token: string, secret: string): Promise<JwtPayload | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [h, b, s] = parts as [string, string, string];
  try {
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    const ok = await crypto.subtle.verify('HMAC', key, b64urlDecodeBytes(s), new TextEncoder().encode(`${h}.${b}`));
    if (!ok) return null;
    const payload = JSON.parse(new TextDecoder().decode(b64urlDecodeBytes(b))) as JwtPayload;
    if (typeof payload.sub !== 'string' || typeof payload.exp !== 'number') return null;
    if (payload.exp * 1000 <= Date.now()) return null; // scaduto
    return payload;
  } catch {
    return null;
  }
}

/** Middleware: legge `Authorization: Bearer <jwt>` e ritorna l'utente (o null). */
export async function requireAuth(req: Request, env: Env): Promise<AuthUser | null> {
  const header = req.headers.get('Authorization') ?? '';
  const m = /^Bearer\s+(\S+)$/i.exec(header);
  if (!m) return null;
  const payload = await verifyJwt(m[1]!, env.JWT_SECRET);
  if (!payload) return null;
  return { id: payload.sub, email: payload.email };
}

// ---------- id / timestamp ----------
export function newId(): string {
  return crypto.randomUUID();
}

export function nowIso(): string {
  return new Date().toISOString();
}
