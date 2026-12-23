'use strict';

const {
  createSession,
  deleteSessionByToken,
  getSession,
  hashPassword,
  parseCookies,
  purgeExpiredSessions,
  SESSION_COOKIE,
  sessionCookie,
  clearSessionCookie,
  verifyPassword
} = require('../auth');
const { requireCsrf } = require('../lib/guards');
const { readForm, redirect, safeNextPath, singleLine } = require('../lib/http');
const { writeAudit } = require('../lib/audit');
const { loginPage, accountPage } = require('../views/auth');

const GENERIC_LOGIN_ERROR = 'Usuario o contraseña incorrectos.';

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function loginView(ctx, extra = {}) {
  return loginPage({
    username: extra.username || '',
    next: extra.next || '',
    formError: extra.formError || null,
    notice: extra.notice ?? ctx.notice,
    csrfToken: extra.csrfToken || '',
    pendingExtensions: 0
  });
}

function getLogin(ctx) {
  if (ctx.user) {
    ctx.redirect(safeNextPath(ctx.query.get('next'), '/catalogo'));
    return;
  }
  ctx.send(loginView(ctx, { next: safeNextPath(ctx.query.get('next'), '') }));
}

async function postLogin(ctx) {
  const form = await readForm(ctx.req);
  const next = safeNextPath(form.next, '/catalogo');
  const username = singleLine(form.username, 64).toLowerCase();
  const password = typeof form.password === 'string' ? form.password : '';

  let account = null;
  let valid = false;
  if (username) {
    account = await ctx.db.get('SELECT * FROM users WHERE username = ?', [username]);
  }

  if (account && password.length > 0 && password.length <= 128) {
    valid = await verifyPassword(password, account.password_hash);
  } else {
    // Mismo costo aproximado para usuarios inexistentes, vacíos o entradas raras.
    await hashPassword(password.slice(0, 128) || 'entrada-vacia');
  }

  const allowed = valid && account && Number(account.is_deleted) === 0;
  if (!allowed) {
    await delay(250);
    ctx.send(loginView(ctx, { username, next, formError: GENERIC_LOGIN_ERROR }), 401);
    return;
  }

  const now = new Date();
  await purgeExpiredSessions(ctx.db, now);
  const session = await createSession(ctx.db, account.id, ctx.config, now);
  ctx.res.setHeader(
    'Set-Cookie',
    sessionCookie(ctx.req, ctx.config, session.token, ctx.config.sessionDays * 24 * 60 * 60)
  );
  ctx.redirect(next);
}

async function postLogout(ctx) {
  const form = await readForm(ctx.req);
  requireCsrf(ctx, form);
  const token = parseCookies(ctx.req.headers.cookie)[SESSION_COOKIE];
  await deleteSessionByToken(ctx.db, token);
  ctx.res.setHeader('Set-Cookie', clearSessionCookie(ctx.req, ctx.config));
  ctx.redirect('/login?ok=sesion_cerrada');
}

async function renderAccount(ctx, { errors = {}, generalError = null, status = 200 } = {}) {
  const profile = await ctx.db.get('SELECT id, username, created_at FROM users WHERE id = ?', [ctx.user.id]);
  ctx.send(accountPage({
    user: ctx.user,
    profile: profile || { created_at: null },
    csrfToken: ctx.csrfToken,
    errors,
    generalError,
    timezone: ctx.config.timezone
  }), status);
}

async function getAccount(ctx) {
  await renderAccount(ctx);
}

async function postPassword(ctx) {
  const form = await readForm(ctx.req);
  requireCsrf(ctx, form);
  const currentPassword = typeof form.current_password === 'string' ? form.current_password : '';
  const newPassword = typeof form.new_password === 'string' ? form.new_password : '';
  const confirmPassword = typeof form.confirm_password === 'string' ? form.confirm_password : '';
  const errors = {};

  if (!currentPassword) errors.current_password = 'Escribe tu contraseña actual.';
  if (newPassword.length < 8 || newPassword.length > 128) {
    errors.new_password = 'La contraseña nueva debe tener entre 8 y 128 caracteres.';
  } else if (newPassword === currentPassword) {
    errors.new_password = 'La contraseña nueva debe ser diferente de la actual.';
  }
  if (newPassword !== confirmPassword) {
    errors.confirm_password = 'Las dos contraseñas nuevas no coinciden.';
  }
  if (Object.keys(errors).length > 0) {
    await renderAccount(ctx, { errors, status: 400 });
    return;
  }

  const account = await ctx.db.get('SELECT id, password_hash FROM users WHERE id = ? AND is_deleted = 0', [ctx.user.id]);
  if (!account || !(await verifyPassword(currentPassword, account.password_hash))) {
    await renderAccount(ctx, {
      errors: { current_password: 'La contraseña actual no es correcta.' },
      status: 401
    });
    return;
  }

  const newHash = await hashPassword(newPassword);
  const now = new Date().toISOString();
  await ctx.db.transaction(async (tx) => {
    await tx.run('UPDATE users SET password_hash = ? WHERE id = ?', [newHash, ctx.user.id]);
    await tx.run('DELETE FROM sessions WHERE user_id = ? AND id <> ?', [ctx.user.id, ctx.session.id]);
    await writeAudit(tx, {
      actorUserId: ctx.user.id,
      action: 'user.password_change',
      targetType: 'user',
      targetId: ctx.user.id,
      details: {
        summary: `Cambió su propia contraseña y cerró sus otras sesiones.`,
        username: ctx.user.username
      },
      now
    });
  });
  ctx.redirect('/cuenta?ok=contrasena_actualizada');
}

module.exports = [
  {
    method: 'GET',
    pattern: /^\/$/,
    auth: false,
    handler: async (ctx) => ctx.redirect(ctx.user ? '/catalogo' : '/login', 302)
  },
  { method: 'GET', pattern: /^\/login$/, auth: false, handler: getLogin },
  { method: 'POST', pattern: /^\/login$/, auth: false, handler: postLogin },
  { method: 'POST', pattern: /^\/cerrar-sesion$/, handler: postLogout },
  { method: 'GET', pattern: /^\/cuenta$/, handler: getAccount },
  { method: 'POST', pattern: /^\/cuenta\/contrasena$/, handler: postPassword }
];
