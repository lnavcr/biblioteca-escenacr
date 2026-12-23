'use strict';

const path = require('node:path');

function readInteger(env, name, fallback, { min, max }) {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  if (!/^\d+$/.test(String(raw).trim())) {
    throw new Error(`${name} debe ser un número entero.`);
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${name} debe estar entre ${min} y ${max}.`);
  }
  return value;
}

function loadConfig(env = process.env) {
  const root = __dirname;
  const databasePath = path.resolve(root, env.DATABASE_PATH || path.join('data', 'library.db'));
  const timezone = env.APP_TIMEZONE || 'America/Costa_Rica';

  try {
    new Intl.DateTimeFormat('es-CR', { timeZone: timezone }).format(0);
  } catch {
    throw new Error(`APP_TIMEZONE no es una zona horaria válida: ${timezone}`);
  }

  const adminPassword = env.ADMIN_PASSWORD || 'admin123';
  if (adminPassword.length < 8) {
    throw new Error('ADMIN_PASSWORD debe tener al menos 8 caracteres.');
  }

  const cookieSecure = (env.COOKIE_SECURE || 'auto').toLowerCase();
  if (!['auto', 'true', 'false'].includes(cookieSecure)) {
    throw new Error('COOKIE_SECURE debe ser auto, true o false.');
  }

  return {
    root,
    port: readInteger(env, 'PORT', 3000, { min: 0, max: 65535 }),
    host: env.HOST || '0.0.0.0',
    databaseUrl: (env.DATABASE_URL || '').trim() || null,
    databasePath,
    loanDays: readInteger(env, 'LOAN_DAYS', 14, { min: 1, max: 365 }),
    extensionDays: readInteger(env, 'EXTENSION_DAYS', 7, { min: 1, max: 365 }),
    dueSoonDays: readInteger(env, 'DUE_SOON_DAYS', 3, { min: 0, max: 365 }),
    sessionDays: readInteger(env, 'SESSION_DAYS', 7, { min: 1, max: 365 }),
    timezone,
    adminUsername: (env.ADMIN_USERNAME || 'admin').trim().toLowerCase(),
    adminPassword,
    adminUsesDefaultPassword: !env.ADMIN_PASSWORD && adminPassword === 'admin123',
    cookieSecure,
    isProduction: env.NODE_ENV === 'production',
    pgSslMode: env.PGSSLMODE || null,
    pgSslRootCert: env.PGSSLROOTCERT || null
  };
}

module.exports = { loadConfig };
