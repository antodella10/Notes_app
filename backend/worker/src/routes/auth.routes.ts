// Route auth: register / login / me.
import { hashPassword, newId, newSalt, nowIso, signJwt, TOKEN_TTL_SECONDS, verifyPassword } from '../auth';
import { err, HttpError, json, pick, readJson } from '../index';
import type { Router } from '../index';
import type { DeviceRow, Env, UserRow } from '../types';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function makeToken(env: Env, user: { id: string; email: string }): Promise<string> {
  const iat = Math.floor(Date.now() / 1000);
  return signJwt({ sub: user.id, email: user.email, iat, exp: iat + TOKEN_TTL_SECONDS }, env.JWT_SECRET);
}

export function registerAuthRoutes(router: Router): void {
  // POST /api/auth/register { email, password, deviceName? } → 201 { token, user, deviceId }
  router.post(
    '/api/auth/register',
    async ({ req, env }) => {
      const body = await readJson(req);
      const email = String(pick<string>(body, 'email') ?? '').trim().toLowerCase();
      const password = String(pick<string>(body, 'password') ?? '');
      const deviceName = String(pick<string>(body, 'deviceName', 'device_name') ?? 'dispositivo');
      if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Email non valida', 'invalid_email');
      if (password.length < 8) throw new HttpError(400, 'La password deve avere almeno 8 caratteri', 'weak_password');

      const existing = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first<{ id: string }>();
      if (existing) throw new HttpError(409, 'Email già registrata', 'email_taken');

      const id = newId();
      const salt = newSalt();
      const passHash = await hashPassword(password, salt);
      const now = nowIso();
      await env.DB
        .prepare('INSERT INTO users (id, email, pass_hash, salt, created_at) VALUES (?, ?, ?, ?, ?)')
        .bind(id, email, passHash, salt, now)
        .run();

      const deviceId = newId();
      await env.DB
        .prepare('INSERT INTO devices (id, user_id, name, last_seen) VALUES (?, ?, ?, ?)')
        .bind(deviceId, id, deviceName, now)
        .run();

      const token = await makeToken(env, { id, email });
      return json({ token, user: { id, email, created_at: now }, deviceId }, { status: 201 });
    },
    { auth: false },
  );

  // POST /api/auth/login { email, password, deviceName? } → 200 { token, user, deviceId }
  router.post(
    '/api/auth/login',
    async ({ req, env }) => {
      const body = await readJson(req);
      const email = String(pick<string>(body, 'email') ?? '').trim().toLowerCase();
      const password = String(pick<string>(body, 'password') ?? '');
      const deviceName = String(pick<string>(body, 'deviceName', 'device_name') ?? 'dispositivo');
      if (!email || !password) throw new HttpError(400, 'Email e password sono obbligatorie', 'missing_credentials');

      const user = await env.DB
        .prepare('SELECT id, email, pass_hash, salt FROM users WHERE email = ?')
        .bind(email)
        .first<UserRow>();
      // hash fittizio per non rivelare via timing se l'utente esiste
      const dummySalt = '00'.repeat(16);
      const checkHash = user ? user.pass_hash : await hashPassword(password, dummySalt);
      const ok = await verifyPassword(password, user?.salt ?? dummySalt, checkHash);
      if (!user || !ok) throw new HttpError(401, 'Credenziali non valide', 'invalid_credentials');

      const deviceId = newId();
      const now = nowIso();
      await env.DB
        .prepare('INSERT INTO devices (id, user_id, name, last_seen) VALUES (?, ?, ?, ?)')
        .bind(deviceId, user.id, deviceName, now)
        .run();

      const token = await makeToken(env, { id: user.id, email: user.email });
      return json({ token, user: { id: user.id, email: user.email }, deviceId });
    },
    { auth: false },
  );

  // GET /api/me → { user, devices }
  router.get('/api/me', async ({ env, user }) => {
    const uid = user!.id;
    const me = await env.DB.prepare('SELECT id, email, created_at FROM users WHERE id = ?').bind(uid).first<UserRow>();
    if (!me) return err(401, 'Utente non trovato', 'unauthorized');
    const devices = await env.DB
      .prepare('SELECT id, name, last_seen FROM devices WHERE user_id = ? ORDER BY last_seen DESC')
      .bind(uid)
      .all<DeviceRow>();
    return json({ user: me, devices: devices.results });
  });
}
