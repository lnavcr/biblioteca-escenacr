'use strict';

const { readForm, HttpError, parsePositiveId, singleLine } = require('../lib/http');
const { requireRole, requireCsrf } = require('../lib/guards');
const { writeAudit } = require('../lib/audit');
const { roleLabel } = require('../lib/presentation');
const { canDeleteUser, canEditUser, roleOptionsFor } = require('../lib/permissions');
const { isUniqueViolation } = require('../db');
const { hashPassword } = require('../auth');
const {
  usersListPage,
  deletedUsersPage,
  userFormPage,
  deleteUserPage
} = require('../views/users');

const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{2,31}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function getUserCounts(ctx) {
  const row = await ctx.db.get(
    `SELECT COALESCE(SUM(CASE WHEN is_deleted = 0 THEN 1 ELSE 0 END), 0) AS active_count,
            COALESCE(SUM(CASE WHEN is_deleted = 1 THEN 1 ELSE 0 END), 0) AS deleted_count
     FROM users`
  );
  return {
    activeCount: Number(row.active_count),
    deletedCount: Number(row.deleted_count)
  };
}

async function renderUsersList(ctx, status = 200) {
  const [users, counts] = await Promise.all([
    ctx.db.all(
      `SELECT id, username, role, display_name, email, created_at, is_deleted
       FROM users WHERE is_deleted = 0
       ORDER BY CASE role WHEN 'admin' THEN 0 WHEN 'librarian' THEN 1 ELSE 2 END,
                LOWER(display_name), id`
    ),
    getUserCounts(ctx)
  ]);
  ctx.send(usersListPage({
    actor: ctx.user,
    csrfToken: ctx.csrfToken,
    users,
    activeCount: counts.activeCount,
    deletedCount: counts.deletedCount,
    notice: ctx.notice,
    error: ctx.error,
    pendingExtensions: ctx.pendingExtensions,
    timezone: ctx.config.timezone
  }), status);
}

async function getUsers(ctx) {
  requireRole(ctx, ['admin', 'librarian']);
  await renderUsersList(ctx);
}

async function getDeletedUsers(ctx) {
  requireRole(ctx, ['admin', 'librarian']);
  const [users, counts] = await Promise.all([
    ctx.db.all(
      `SELECT u.id, u.username, u.role, u.display_name, u.email, u.created_at,
              u.is_deleted, u.deleted_at, u.deleted_by,
              d.display_name AS deleted_by_name, d.username AS deleted_by_username
       FROM users u
       LEFT JOIN users d ON d.id = u.deleted_by
       WHERE u.is_deleted = 1
       ORDER BY u.deleted_at DESC, u.id DESC`
    ),
    getUserCounts(ctx)
  ]);
  ctx.send(deletedUsersPage({
    actor: ctx.user,
    csrfToken: ctx.csrfToken,
    users,
    activeCount: counts.activeCount,
    deletedCount: counts.deletedCount,
    notice: ctx.notice,
    error: ctx.error,
    pendingExtensions: ctx.pendingExtensions,
    timezone: ctx.config.timezone
  }));
}

function renderUserForm(ctx, options, status = 200) {
  ctx.send(userFormPage({
    actor: ctx.user,
    csrfToken: ctx.csrfToken,
    mode: options.mode,
    target: options.target || null,
    values: options.values || {},
    errors: options.errors || {},
    roleOptions: options.roleOptions || roleOptionsFor(ctx.user, options.target || null),
    notice: ctx.notice,
    error: null,
    pendingExtensions: ctx.pendingExtensions
  }), status);
}

function getNewUser(ctx) {
  requireRole(ctx, ['admin', 'librarian']);
  const roleOptions = roleOptionsFor(ctx.user);
  renderUserForm(ctx, {
    mode: 'create',
    values: { role: roleOptions[0] },
    roleOptions
  });
}

function validateCommonUserFields(form) {
  const errors = {};
  const displayName = singleLine(form.display_name, 80);
  const email = singleLine(form.email, 254);
  if (!displayName) errors.display_name = 'Escribe un nombre para mostrar.';
  else if (displayName.length > 80) errors.display_name = 'El nombre para mostrar admite hasta 80 caracteres.';
  if (email && (email.length > 254 || !EMAIL_PATTERN.test(email))) {
    errors.email = 'Escribe un correo válido o deja el campo vacío.';
  }
  return { displayName, email: email || null, errors };
}

async function createUser(ctx) {
  const actor = requireRole(ctx, ['admin', 'librarian']);
  const form = await readForm(ctx.req);
  requireCsrf(ctx, form);
  const roleOptions = roleOptionsFor(actor);
  const errors = {};

  const username = singleLine(form.username, 60).toLowerCase();
  const submittedRole = singleLine(form.role, 20) || roleOptions[0];
  const password = typeof form.password === 'string' ? form.password : '';
  const confirmPassword = typeof form.confirm_password === 'string' ? form.confirm_password : '';
  const common = validateCommonUserFields(form);
  Object.assign(errors, common.errors);

  if (!USERNAME_PATTERN.test(username)) {
    errors.username = 'Usa de 3 a 32 caracteres: minúsculas, números, punto, guion o guion bajo; debe empezar por letra o número.';
  }
  if (!roleOptions.includes(submittedRole)) {
    errors.role = actor.role === 'librarian'
      ? 'Como bibliotecario solo puedes crear cuentas de miembro.'
      : 'Solo puedes crear cuentas de bibliotecario o miembro.';
  }
  if (password.length < 8 || password.length > 128) {
    errors.password = 'La contraseña debe tener entre 8 y 128 caracteres.';
  }
  if (password !== confirmPassword) {
    errors.confirm_password = 'Las dos contraseñas no coinciden.';
  }

  if (!errors.username) {
    const existing = await ctx.db.get('SELECT id FROM users WHERE username = ?', [username]);
    if (existing) errors.username = 'Ese nombre de usuario ya está en uso, incluso si la cuenta fue eliminada.';
  }

  const values = {
    username,
    display_name: common.displayName,
    email: common.email || '',
    role: submittedRole
  };

  if (Object.keys(errors).length > 0) {
    renderUserForm(ctx, { mode: 'create', values, errors, roleOptions }, errors.role ? 403 : 400);
    return;
  }

  const passwordHash = await hashPassword(password);
  const now = new Date().toISOString();
  let createdId;
  try {
    createdId = await ctx.db.transaction(async (tx) => {
      const inserted = await tx.get(
        `INSERT INTO users
          (username, password_hash, role, display_name, email, created_at, is_deleted)
         VALUES (?, ?, ?, ?, ?, ?, 0)
         RETURNING id`,
        [username, passwordHash, submittedRole, common.displayName, common.email, now]
      );
      await writeAudit(tx, {
        actorUserId: actor.id,
        action: 'user.create',
        targetType: 'user',
        targetId: inserted.id,
        details: {
          summary: `Creó la cuenta @${username} (${common.displayName}) con rol ${roleLabel(submittedRole)}.`,
          username,
          role: submittedRole,
          displayName: common.displayName,
          email: common.email
        },
        now
      });
      return inserted.id;
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      errors.username = 'Ese nombre de usuario ya está en uso, incluso si la cuenta fue eliminada.';
      renderUserForm(ctx, { mode: 'create', values, errors, roleOptions }, 400);
      return;
    }
    throw error;
  }

  ctx.redirect(`/admin/usuarios?ok=usuario_creado&id=${encodeURIComponent(createdId)}`);
}

async function loadActiveUser(ctx, rawId) {
  const id = parsePositiveId(rawId);
  if (!id) throw new HttpError(404, 'No encontramos ese usuario activo.');
  const target = await ctx.db.get(
    'SELECT id, username, role, display_name, email, created_at, is_deleted FROM users WHERE id = ? AND is_deleted = 0',
    [id]
  );
  if (!target) throw new HttpError(404, 'No encontramos ese usuario activo.');
  return target;
}

async function getEditUser(ctx) {
  const actor = requireRole(ctx, ['admin', 'librarian']);
  const target = await loadActiveUser(ctx, ctx.params.id);
  if (!canEditUser(actor, target)) {
    throw new HttpError(403, 'Tu rol no puede modificar esa cuenta.');
  }
  const roleOptions = roleOptionsFor(actor, target);
  renderUserForm(ctx, {
    mode: 'edit',
    target,
    values: {
      display_name: target.display_name,
      email: target.email || '',
      role: target.role
    },
    roleOptions
  });
}

async function updateUser(ctx) {
  const actor = requireRole(ctx, ['admin', 'librarian']);
  const form = await readForm(ctx.req);
  requireCsrf(ctx, form);
  const target = await loadActiveUser(ctx, ctx.params.id);
  if (!canEditUser(actor, target)) {
    throw new HttpError(403, 'Tu rol no puede modificar esa cuenta.');
  }
  const roleOptions = roleOptionsFor(actor, target);
  const common = validateCommonUserFields(form);
  const errors = { ...common.errors };
  const submittedRole = singleLine(form.role, 20) || target.role;
  if (!roleOptions.includes(submittedRole)) {
    errors.role = target.role === 'admin'
      ? 'El rol de administrador no se puede cambiar desde esta pantalla.'
      : 'No puedes asignar ese rol a esta cuenta.';
  }
  const values = {
    display_name: common.displayName,
    email: common.email || '',
    role: submittedRole
  };
  if (Object.keys(errors).length > 0) {
    renderUserForm(ctx, { mode: 'edit', target, values, errors, roleOptions }, errors.role ? 403 : 400);
    return;
  }

  const changedFields = [];
  const changes = {};
  if (common.displayName !== target.display_name) {
    changedFields.push('display_name');
    changes.display_name = { from: target.display_name, to: common.displayName };
  }
  if (common.email !== (target.email || null)) {
    changedFields.push('email');
    changes.email = { from: target.email || null, to: common.email };
  }
  if (submittedRole !== target.role) {
    changedFields.push('role');
    changes.role = { from: target.role, to: submittedRole };
  }
  if (changedFields.length === 0) {
    ctx.redirect('/admin/usuarios?ok=sin_cambios');
    return;
  }

  const fieldLabels = { display_name: 'nombre para mostrar', email: 'correo', role: 'rol' };
  const now = new Date().toISOString();
  await ctx.db.transaction(async (tx) => {
    const current = await tx.get(
      'SELECT id, username, role, display_name, email, created_at, is_deleted FROM users WHERE id = ? AND is_deleted = 0',
      [target.id]
    );
    if (!current) throw new HttpError(404, 'No encontramos ese usuario activo.');
    if (!canEditUser(actor, current) || !roleOptionsFor(actor, current).includes(submittedRole)) {
      throw new HttpError(403, 'Tu rol no puede aplicar ese cambio a la cuenta.');
    }
    await tx.run(
      'UPDATE users SET display_name = ?, email = ?, role = ? WHERE id = ? AND is_deleted = 0',
      [common.displayName, common.email, submittedRole, target.id]
    );
    await writeAudit(tx, {
      actorUserId: actor.id,
      action: 'user.update',
      targetType: 'user',
      targetId: target.id,
      details: {
        summary: `Modificó la cuenta @${target.username}: ${changedFields.map((field) => fieldLabels[field]).join(', ')}.`,
        username: target.username,
        fields: changedFields,
        changes
      },
      now
    });
  });
  ctx.redirect('/admin/usuarios?ok=usuario_actualizado');
}

async function getDeleteUser(ctx) {
  const actor = requireRole(ctx, ['admin', 'librarian']);
  const target = await loadActiveUser(ctx, ctx.params.id);
  if (!canDeleteUser(actor, target)) {
    const message = actor.role === 'admin' && target.id === actor.id
      ? 'No puedes eliminar tu propia cuenta de administración.'
      : 'Tu rol no puede eliminar esa cuenta.';
    throw new HttpError(403, message);
  }
  const active = await ctx.db.get(
    'SELECT COUNT(*) AS count FROM loans WHERE user_id = ? AND returned_at IS NULL',
    [target.id]
  );
  ctx.send(deleteUserPage({
    actor,
    csrfToken: ctx.csrfToken,
    target,
    activeLoans: Number(active.count),
    notice: ctx.notice,
    error: ctx.error,
    pendingExtensions: ctx.pendingExtensions,
    timezone: ctx.config.timezone
  }));
}

async function deleteUser(ctx) {
  const actor = requireRole(ctx, ['admin', 'librarian']);
  const form = await readForm(ctx.req);
  requireCsrf(ctx, form);
  const id = parsePositiveId(ctx.params.id);
  if (!id) throw new HttpError(404, 'No encontramos ese usuario activo.');
  const now = new Date().toISOString();
  const outcome = await ctx.db.transaction(async (tx) => {
    const target = await tx.get('SELECT * FROM users WHERE id = ?', [id]);
    if (!target || Number(target.is_deleted) === 1) return { status: 404 };
    if (!canDeleteUser(actor, target)) {
      if (actor.role === 'admin' && target.id === actor.id) return { status: 403, self: true };
      return { status: 403 };
    }
    if (target.role === 'admin') {
      const admins = await tx.get("SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND is_deleted = 0");
      if (Number(admins.count) <= 1) return { status: 409 };
    }
    const pending = await tx.run(
      `UPDATE loans SET extension_requested = 0
       WHERE user_id = ? AND returned_at IS NULL AND extension_requested = 1`,
      [target.id]
    );
    await tx.run(
      'UPDATE users SET is_deleted = 1, deleted_at = ?, deleted_by = ? WHERE id = ? AND is_deleted = 0',
      [now, actor.id, target.id]
    );
    await tx.run('DELETE FROM sessions WHERE user_id = ?', [target.id]);
    await writeAudit(tx, {
      actorUserId: actor.id,
      action: 'user.delete',
      targetType: 'user',
      targetId: target.id,
      details: {
        summary: `Eliminó lógicamente la cuenta @${target.username} (${target.display_name}, ${roleLabel(target.role)}).`,
        username: target.username,
        role: target.role,
        deletedAt: now,
        pendingExtensionsCancelled: pending.changes
      },
      now
    });
    return { status: 200 };
  });

  if (outcome.status === 404) throw new HttpError(404, 'No encontramos ese usuario activo.');
  if (outcome.status === 403) {
    throw new HttpError(403, outcome.self
      ? 'No puedes eliminar tu propia cuenta de administración.'
      : 'Tu rol no puede eliminar esa cuenta.');
  }
  if (outcome.status === 409) {
    throw new HttpError(409, 'No puedes eliminar a la última persona administradora activa.');
  }
  ctx.redirect('/admin/usuarios/eliminados?ok=usuario_eliminado');
}

module.exports = [
  { method: 'GET', pattern: /^\/admin\/usuarios$/, handler: getUsers },
  { method: 'GET', pattern: /^\/admin\/usuarios\/eliminados$/, handler: getDeletedUsers },
  { method: 'GET', pattern: /^\/admin\/usuarios\/nuevo$/, handler: getNewUser },
  { method: 'POST', pattern: /^\/admin\/usuarios$/, handler: createUser },
  { method: 'GET', pattern: /^\/admin\/usuarios\/(?<id>\d+)\/editar$/, handler: getEditUser },
  { method: 'POST', pattern: /^\/admin\/usuarios\/(?<id>\d+)\/editar$/, handler: updateUser },
  { method: 'GET', pattern: /^\/admin\/usuarios\/(?<id>\d+)\/eliminar$/, handler: getDeleteUser },
  { method: 'POST', pattern: /^\/admin\/usuarios\/(?<id>\d+)\/eliminar$/, handler: deleteUser }
];
