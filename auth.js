'use strict';

const crypto = require('node:crypto');
const { promisify } = require('node:util');
const { writeAudit } = require('./lib/audit');

const scryptAsync = promisify(crypto.scrypt);
const SESSION_COOKIE = 'escenacr_session';
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;
const DAY_MS = 24 * 60 * 60 * 1000;
const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{2,31}$/;

/**
 * Hash autenticable con scrypt y sal aleatoria.
 * Formato: scrypt$N$r$p$sal$hash (segmentos en base64url).
 */
async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const derived = await scryptAsync(password, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: 64 * 1024 * 1024
  });
  return [
    'scrypt',
    SCRYPT_N,
    SCRYPT_R,
    SCRYPT_P,
    salt.toString('base64url'),
    derived.toString('base64url')
  ].join('$');
}

function parsePasswordHash(encoded) {
  if (typeof encoded !== 'string') return null;
  const match = encoded.match(/^scrypt\$(\d+)\$(\d+)\$(\d+)\$([A-Za-z0-9_-]+)\$([A-Za-z0-9_-]+)$/);
  if (!match) return null;
  const N = Number(match[1]);
  const r = Number(match[2]);
  const p = Number(match[3]);
  const salt = Buffer.from(match[4], 'base64url');
  const hash = Buffer.from(match[5], 'base64url');
  const validParameters =
    Number.isInteger(N) && N >= 16384 && N <= 1048576 && (N & (N - 1)) === 0 &&
    Number.isInteger(r) && r >= 1 && r <= 32 &&
    Number.isInteger(p) && p >= 1 && p <= 16 &&
    salt.length >= 8 && hash.length >= 32 && hash.length <= 128;
  if (!validParameters) return null;
  return { N, r, p, salt, hash };
}

async function verifyPassword(password, encoded) {
  const parsed = parsePasswordHash(encoded);
  if (!parsed) return false;
  try {
    const derived = await scryptAsync(password, parsed.salt, parsed.hash.length, {
      N: parsed.N,
      r: parsed.r,
      p: parsed.p,
      maxmem: 64 * 1024 * 1024
    });
    return crypto.timingSafeEqual(derived, parsed.hash);
  } catch {
    return false;
  }
}

function parseCookies(header) {
  const cookies = {};
  if (typeof header !== 'string') return cookies;
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 1) continue;
    const name = part.slice(0, separator).trim();
    const rawValue = part.slice(separator + 1).trim();
    if (!name || Object.prototype.hasOwnProperty.call(cookies, name)) continue;
    try {
      cookies[name] = decodeURIComponent(rawValue);
    } catch {
      cookies[name] = rawValue;
    }
  }
  return cookies;
}

function shouldUseSecureCookie(req, config) {
  if (config.cookieSecure === 'true') return true;
  if (config.cookieSecure === 'false') return false;
  if (req.socket && req.socket.encrypted) return true;
  const forwarded = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return forwarded === 'https';
}

function sessionCookie(req, config, token, maxAgeSeconds) {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`
  ];
  if (shouldUseSecureCookie(req, config)) parts.push('Secure');
  return parts.join('; ');
}

function clearSessionCookie(req, config) {
  return sessionCookie(req, config, '', 0);
}

async function purgeExpiredSessions(db, now = new Date()) {
  const result = await db.run('DELETE FROM sessions WHERE expires_at <= ?', [now.toISOString()]);
  return result.changes;
}

async function createSession(db, userId, config, now = new Date()) {
  const token = crypto.randomBytes(32).toString('base64url');
  const csrfToken = crypto.randomBytes(24).toString('base64url');
  const expiresAt = new Date(now.getTime() + config.sessionDays * DAY_MS).toISOString();
  await db.run(
    `INSERT INTO sessions (user_id, token, expires_at, csrf_token, created_at)
     VALUES (?, ?, ?, ?, ?)`,
    [userId, token, expiresAt, csrfToken, now.toISOString()]
  );
  return { token, csrfToken, expiresAt };
}

/**
 * Devuelve la sesión y el usuario actual, o null. Se consulta la base en cada
 * solicitud para que una degradación de rol o una eliminación surtan efecto
 * inmediatamente, incluso con una cookie antigua.
 */
async function getSession(db, token, now = new Date()) {
  if (!token || typeof token !== 'string') return null;
  const row = await db.get(
    `SELECT s.id AS session_id, s.csrf_token, s.expires_at,
            u.id AS user_id, u.username, u.role, u.display_name, u.email, u.is_deleted
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token = ?`,
    [token]
  );
  if (!row) return null;
  if (Number(row.is_deleted) === 1 || row.expires_at <= now.toISOString()) {
    await db.run('DELETE FROM sessions WHERE id = ?', [row.session_id]);
    return null;
  }
  return {
    id: row.session_id,
    csrfToken: row.csrf_token,
    expiresAt: row.expires_at,
    user: {
      id: row.user_id,
      username: row.username,
      role: row.role,
      displayName: row.display_name,
      email: row.email
    }
  };
}

async function deleteSessionByToken(db, token) {
  if (!token) return;
  await db.run('DELETE FROM sessions WHERE token = ?', [token]);
}

async function deleteUserSessions(db, userId, exceptSessionId = null) {
  if (exceptSessionId === null) {
    await db.run('DELETE FROM sessions WHERE user_id = ?', [userId]);
  } else {
    await db.run('DELETE FROM sessions WHERE user_id = ? AND id <> ?', [userId, exceptSessionId]);
  }
}

function verifyCsrf(session, submittedToken) {
  if (!session || typeof submittedToken !== 'string') return false;
  const expected = Buffer.from(session.csrfToken, 'utf8');
  const actual = Buffer.from(submittedToken, 'utf8');
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

/**
 * Crea la cuenta administrativa inicial si no existe ningún admin activo.
 * Si el usuario `admin` quedara desactivado por una edición externa y no hay
 * ningún otro administrador, se restaura para no dejar el sistema bloqueado.
 */
async function ensureDefaultAdmin(db, config) {
  const username = config.adminUsername.toLowerCase();
  if (!USERNAME_PATTERN.test(username)) {
    throw new Error('ADMIN_USERNAME debe tener de 3 a 32 caracteres: letras minúsculas, números, punto, guion o guion bajo.');
  }

  const active = await db.get("SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND is_deleted = 0");
  if (Number(active.count) > 0) return { created: false, restored: false, username: null };

  const existing = await db.get('SELECT * FROM users WHERE username = ?', [username]);
  if (existing && !(existing.role === 'admin' && Number(existing.is_deleted) === 1)) {
    throw new Error(
      `No hay administradores activos y el usuario "${username}" ya pertenece a otra cuenta. ` +
      'Elige otro ADMIN_USERNAME o revisa la base de datos.'
    );
  }

  const passwordHash = await hashPassword(config.adminPassword);
  const now = new Date().toISOString();

  return db.transaction(async (tx) => {
    const recheck = await tx.get("SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND is_deleted = 0");
    if (Number(recheck.count) > 0) return { created: false, restored: false, username: null };

    if (existing) {
      await tx.run(
        `UPDATE users
         SET password_hash = ?, role = 'admin', display_name = COALESCE(NULLIF(display_name, ''), ?),
             is_deleted = 0, deleted_at = NULL, deleted_by = NULL
         WHERE id = ?`,
        [passwordHash, 'Administración', existing.id]
      );
      await writeAudit(tx, {
        actorUserId: null,
        action: 'user.restore_admin',
        targetType: 'user',
        targetId: existing.id,
        details: {
          summary: `Se restauró la cuenta administrativa "${username}" porque no había administradores activos.`,
          username
        },
        now
      });
      return { created: true, restored: true, username };
    }

    const inserted = await tx.get(
      `INSERT INTO users
        (username, password_hash, role, display_name, email, created_at, is_deleted)
       VALUES (?, ?, 'admin', ?, NULL, ?, 0)
       RETURNING id`,
      [username, passwordHash, 'Administración', now]
    );
    await writeAudit(tx, {
      actorUserId: null,
      action: 'user.create',
      targetType: 'user',
      targetId: inserted.id,
      details: {
        summary: 'Cuenta administrativa inicial creada automáticamente.',
        username,
        role: 'admin',
        bootstrap: true
      },
      now
    });
    return { created: true, restored: false, username };
  });
}

module.exports = {
  SESSION_COOKIE,
  SCRYPT_N,
  SCRYPT_R,
  SCRYPT_P,
  hashPassword,
  verifyPassword,
  parseCookies,
  sessionCookie,
  clearSessionCookie,
  purgeExpiredSessions,
  createSession,
  getSession,
  deleteSessionByToken,
  deleteUserSessions,
  verifyCsrf,
  ensureDefaultAdmin
};
