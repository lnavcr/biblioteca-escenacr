'use strict';

const { e, icon, csrfInput, layout } = require('./layout');
const { formatDate, roleLabel } = require('../lib/presentation');
const { canEditUser, canDeleteUser } = require('../lib/permissions');

function roleBadge(role) {
  return `<span class="badge badge--role badge--role-${e(role)}">${e(roleLabel(role))}</span>`;
}

function userTabs(active, activeCount, deletedCount) {
  return `
    <nav class="segmented-tabs" aria-label="Listas de usuarios">
      <a class="segment${active === 'active' ? ' is-active' : ''}" href="/admin/usuarios"${active === 'active' ? ' aria-current="page"' : ''}>Usuarios activos <span class="segment-count">${e(activeCount)}</span></a>
      <a class="segment${active === 'deleted' ? ' is-active' : ''}" href="/admin/usuarios/eliminados"${active === 'deleted' ? ' aria-current="page"' : ''}>Usuarios eliminados <span class="segment-count">${e(deletedCount)}</span></a>
    </nav>`;
}

function usersListPage(options) {
  const {
    actor,
    csrfToken,
    users,
    activeCount,
    deletedCount,
    notice = null,
    error = null,
    pendingExtensions = 0,
    timezone
  } = options;

  const rows = users.map((account) => {
    const isSelf = Number(account.id) === Number(actor.id);
    const edit = canEditUser(actor, account);
    const remove = canDeleteUser(actor, account);
    const actions = [
      edit ? `<a class="btn btn--ghost btn--small" href="/admin/usuarios/${e(account.id)}/editar">${icon('edit', 16)}Editar</a>` : '',
      remove ? `<a class="btn btn--danger-ghost btn--small" href="/admin/usuarios/${e(account.id)}/eliminar">${icon('trash', 16)}Eliminar</a>` : ''
    ].filter(Boolean).join('');
    const initial = Array.from(String(account.display_name || account.username).trim())[0] || 'U';

    return `
      <tr>
        <td data-label="Usuario">
          <div class="user-cell">
            <span class="avatar avatar--small" aria-hidden="true">${e(String(initial).toUpperCase())}</span>
            <span class="user-cell-copy">
              <strong>${e(account.display_name)}${isSelf ? ' <span class="self-tag">Tú</span>' : ''}</strong>
              <span class="muted">@${e(account.username)}</span>
            </span>
          </div>
        </td>
        <td data-label="Correo">${account.email ? e(account.email) : '<span class="muted">Sin correo</span>'}</td>
        <td data-label="Rol">${roleBadge(account.role)}</td>
        <td data-label="Alta">${e(formatDate(account.created_at, timezone))}</td>
        <td data-label="Acciones" class="cell-actions">${actions || '<span class="muted">Solo lectura</span>'}</td>
      </tr>`;
  }).join('');

  const scopeNote = actor.role === 'librarian'
    ? 'Como bibliotecario puedes crear y gestionar únicamente cuentas de miembro. Las cuentas administrativas y de biblioteca son solo de lectura para tu rol.'
    : 'Como administrador puedes crear cuentas de bibliotecario o miembro, editar sus datos y eliminarlas lógicamente. Las cuentas de administración no se degradan desde esta pantalla.';

  const body = `
    <div class="shell page-enter">
      <div class="page-heading">
        <div>
          <p class="eyebrow">Administración · Personas</p>
          <h1>Usuarios</h1>
          <p class="page-lead">Gestiona quién puede entrar a la biblioteca y qué puede hacer. Las cuentas eliminadas conservan su historial.</p>
        </div>
        <div class="page-actions">
          <a class="btn btn--primary" href="/admin/usuarios/nuevo">${icon('plus', 18)}Nuevo usuario</a>
        </div>
      </div>
      ${userTabs('active', activeCount, deletedCount)}
      <p class="scope-note">${icon('shield', 17)}<span>${e(scopeNote)}</span></p>
      ${users.length === 0 ? `
        <div class="empty-state">
          <div class="empty-icon">${icon('users', 34)}</div>
          <p class="eyebrow">Sin cuentas</p>
          <h2>Aún no hay usuarios activos</h2>
          <p>Crea la primera cuenta para empezar a dar acceso a la biblioteca.</p>
          <a class="btn btn--primary" href="/admin/usuarios/nuevo">${icon('plus', 18)}Crear usuario</a>
        </div>` : `
        <div class="table-card">
          <div class="table-scroll">
            <table class="data-table responsive-table">
              <thead>
                <tr><th scope="col">Usuario</th><th scope="col">Correo</th><th scope="col">Rol</th><th scope="col">Alta</th><th scope="col">Acciones</th></tr>
              </thead>
              <tbody>${rows}</tbody>
            </table>
          </div>
        </div>`}
    </div>`;

  return layout({
    title: 'Usuarios',
    user: actor,
    active: 'usuarios',
    body,
    csrfToken,
    notice,
    error,
    pendingExtensions
  });
}

function deletedUsersPage(options) {
  const { actor, csrfToken, users, activeCount, deletedCount, notice = null, error = null, pendingExtensions = 0, timezone } = options;
  const rows = users.map((account) => {
    const by = account.deleted_by_name
      ? `<strong>${e(account.deleted_by_name)}</strong>${account.deleted_by_username ? ` <span class="muted">@${e(account.deleted_by_username)}</span>` : ''}`
      : '<span class="muted">No registrado</span>';
    return `
      <tr>
        <td data-label="Usuario">
          <strong>${e(account.display_name)}</strong>
          <div class="muted">@${e(account.username)}</div>
        </td>
        <td data-label="Rol">${roleBadge(account.role)}</td>
        <td data-label="Eliminado">${e(formatDate(account.deleted_at, timezone))}</td>
        <td data-label="Eliminado por">${by}</td>
      </tr>`;
  }).join('');

  const body = `
    <div class="shell page-enter">
      <div class="page-heading">
        <div>
          <p class="eyebrow">Administración · Personas</p>
          <h1>Usuarios eliminados</h1>
          <p class="page-lead">Historial de cuentas dadas de baja. Ningún registro se borra: los préstamos y la auditoría se conservan.</p>
        </div>
        <div class="page-actions">
          <a class="btn btn--ghost" href="/admin/usuarios">${icon('arrow-left', 18)}Volver a usuarios</a>
        </div>
      </div>
      ${userTabs('deleted', activeCount, deletedCount)}
      <div class="info-strip">${icon('info', 18)}<p>Una cuenta eliminada no puede iniciar sesión y sus sesiones abiertas se cierran de inmediato. Su nombre de usuario queda reservado para no mezclar su historial.</p></div>
      ${users.length === 0 ? `
        <div class="empty-state">
          <div class="empty-icon">${icon('history', 34)}</div>
          <p class="eyebrow">Sin registros</p>
          <h2>No hay usuarios eliminados</h2>
          <p>Cuando se elimine una cuenta, aparecerá aquí con la fecha y la persona que realizó la baja.</p>
        </div>` : `
        <div class="table-card">
          <div class="table-scroll">
            <table class="data-table responsive-table">
              <thead>
                <tr><th scope="col">Usuario</th><th scope="col">Rol</th><th scope="col">Fecha de eliminación</th><th scope="col">Eliminado por</th></tr>
              </thead>
              <tbody>${rows}</tbody>
            </table>
          </div>
        </div>`}
    </div>`;

  return layout({
    title: 'Usuarios eliminados',
    user: actor,
    active: 'usuarios',
    body,
    csrfToken,
    notice,
    error,
    pendingExtensions
  });
}

function userFormPage(options) {
  const {
    actor,
    csrfToken,
    mode,
    target = null,
    values = {},
    errors = {},
    roleOptions = [],
    notice = null,
    error = null,
    pendingExtensions = 0
  } = options;
  const isEdit = mode === 'edit';
  const title = isEdit ? 'Editar usuario' : 'Nuevo usuario';
  const action = isEdit ? `/admin/usuarios/${e(target.id)}/editar` : '/admin/usuarios';
  const roleField = roleOptions.length === 1
    ? `
      <span class="field-label">Rol</span>
      <div class="readonly-role">${roleBadge(roleOptions[0])}<span class="muted">${roleOptions[0] === 'admin' ? 'Las cuentas de administración conservan su rol.' : roleOptions[0] === 'member' && actor.role === 'librarian' ? 'Tu rol solo puede crear y gestionar cuentas de miembro.' : 'El rol se asigna automáticamente.'}</span></div>
      <input type="hidden" name="role" value="${e(roleOptions[0])}">`
    : `
      <label for="role">Rol</label>
      <select id="role" name="role" required>
        ${roleOptions.map((role) => `<option value="${e(role)}"${values.role === role ? ' selected' : ''}>${e(roleLabel(role))}${role === 'librarian' ? ' — gestiona libros, préstamos y usuarios miembro' : ' — consulta el catálogo, pide préstamos y ampliaciones'}</option>`).join('')}
      </select>
      ${errors.role ? `<p class="field-error">${e(errors.role)}</p>` : ''}`;

  const body = `
    <div class="shell shell--narrow page-enter">
      <a class="back-link" href="/admin/usuarios">${icon('arrow-left', 17)}Volver a usuarios</a>
      <div class="page-heading page-heading--compact">
        <div>
          <p class="eyebrow">Administración · Personas</p>
          <h1 id="form-title">${title}</h1>
          <p class="page-lead">${isEdit ? `Actualiza los datos de ${e(target.display_name)}. El nombre de usuario no cambia.` : 'Crea una cuenta con una contraseña temporal y compártela por un canal privado.'}</p>
        </div>
      </div>
      <section class="panel form-panel" aria-labelledby="form-title">
        ${errors._form ? `<div class="form-alert" role="alert">${icon('alert', 20)}<span>${e(errors._form)}</span></div>` : ''}
        <form method="post" action="${action}" class="form-stack" novalidate>
          ${csrfInput(csrfToken)}
          <div class="form-grid">
            <div class="field${errors.username ? ' field--error' : ''}">
              <label for="username">Nombre de usuario</label>
              ${isEdit
                ? `<input id="username" class="input--readonly" type="text" value="@${e(target.username)}" readonly aria-describedby="username-help"><p class="field-help" id="username-help">El nombre de usuario no se puede modificar.</p>`
                : `<input id="username" name="username" type="text" value="${e(values.username || '')}" autocomplete="off" autocapitalize="none" spellcheck="false" pattern="[a-z0-9][a-z0-9._-]{2,31}" maxlength="32" required aria-describedby="username-help"><p class="field-help" id="username-help">De 3 a 32 caracteres: minúsculas, números, punto, guion o guion bajo. Se guardará en minúsculas.</p>`}
              ${errors.username ? `<p class="field-error">${e(errors.username)}</p>` : ''}
            </div>
            <div class="field${errors.display_name ? ' field--error' : ''}">
              <label for="display_name">Nombre para mostrar</label>
              <input id="display_name" name="display_name" type="text" value="${e(values.display_name || '')}" autocomplete="name" maxlength="80" required>
              ${errors.display_name ? `<p class="field-error">${e(errors.display_name)}</p>` : ''}
            </div>
            <div class="field${errors.email ? ' field--error' : ''}">
              <label for="email">Correo electrónico <span class="field-optional">(opcional)</span></label>
              <input id="email" name="email" type="email" value="${e(values.email || '')}" autocomplete="email" maxlength="254" placeholder="nombre@ejemplo.com">
              ${errors.email ? `<p class="field-error">${e(errors.email)}</p>` : ''}
            </div>
            <div class="field${errors.role ? ' field--error' : ''}">${roleField}</div>
          </div>
          ${isEdit ? '' : `
            <fieldset class="fieldset">
              <legend>Contraseña temporal</legend>
              <div class="form-grid">
                <div class="field${errors.password ? ' field--error' : ''}">
                  <label for="password">Contraseña</label>
                  <input id="password" name="password" type="password" autocomplete="new-password" minlength="8" maxlength="128" required aria-describedby="password-help">
                  ${errors.password ? `<p class="field-error">${e(errors.password)}</p>` : ''}
                </div>
                <div class="field${errors.confirm_password ? ' field--error' : ''}">
                  <label for="confirm_password">Repite la contraseña</label>
                  <input id="confirm_password" name="confirm_password" type="password" autocomplete="new-password" maxlength="128" required>
                  ${errors.confirm_password ? `<p class="field-error">${e(errors.confirm_password)}</p>` : ''}
                </div>
              </div>
              <p class="field-help" id="password-help">Mínimo 8 caracteres. La persona podrá cambiarla desde «Mi cuenta» al iniciar sesión.</p>
            </fieldset>`}
          <div class="form-actions">
            <button type="submit" class="btn btn--primary">${isEdit ? 'Guardar cambios' : `${icon('plus', 18)}Crear usuario`}</button>
            <a class="btn btn--quiet" href="/admin/usuarios">Cancelar</a>
          </div>
        </form>
      </section>
    </div>`;

  return layout({
    title,
    user: actor,
    active: 'usuarios',
    body,
    csrfToken,
    notice,
    error,
    pendingExtensions
  });
}

function deleteUserPage(options) {
  const { actor, csrfToken, target, activeLoans = 0, notice = null, error = null, pendingExtensions = 0, timezone } = options;
  const body = `
    <div class="shell shell--narrow page-enter">
      <a class="back-link" href="/admin/usuarios">${icon('arrow-left', 17)}Volver a usuarios</a>
      <section class="panel danger-panel" aria-labelledby="delete-title">
        <div class="danger-icon">${icon('trash', 26)}</div>
        <p class="eyebrow">Eliminación lógica</p>
        <h1 id="delete-title">¿Eliminar a ${e(target.display_name)}?</h1>
        <p class="danger-lead">La cuenta <strong>@${e(target.username)}</strong> dejará de poder iniciar sesión de inmediato y se cerrarán todas sus sesiones abiertas.</p>
        <div class="preserve-box">
          ${icon('shield', 21)}
          <div>
            <strong>Su historial se conserva.</strong>
            <p>El registro, los préstamos y la auditoría permanecen intactos. La cuenta aparecerá en «Usuarios eliminados» con la fecha y tu nombre como responsable.</p>
          </div>
        </div>
        ${Number(activeLoans) > 0 ? `<div class="warning-box">${icon('clock', 19)}<p>Esta cuenta tiene ${e(activeLoans)} ${Number(activeLoans) === 1 ? 'préstamo activo' : 'préstamos activos'}. El personal de biblioteca podrá registrar las devoluciones desde «Préstamos».</p></div>` : ''}
        <dl class="detail-list detail-list--bordered">
          <div><dt>Usuario</dt><dd>@${e(target.username)}</dd></div>
          <div><dt>Rol</dt><dd>${roleBadge(target.role)}</dd></div>
          <div><dt>Alta</dt><dd>${e(formatDate(target.created_at, timezone))}</dd></div>
          <div><dt>Préstamos sin devolver</dt><dd>${e(activeLoans)}</dd></div>
        </dl>
        <form method="post" action="/admin/usuarios/${e(target.id)}/eliminar" class="form-actions form-actions--bordered">
          ${csrfInput(csrfToken)}
          <button type="submit" class="btn btn--danger">${icon('trash', 17)}Sí, eliminar usuario</button>
          <a class="btn btn--quiet" href="/admin/usuarios">Cancelar</a>
        </form>
      </section>
    </div>`;

  return layout({
    title: `Eliminar a ${target.display_name}`,
    user: actor,
    active: 'usuarios',
    body,
    csrfToken,
    notice,
    error,
    pendingExtensions
  });
}

module.exports = { usersListPage, deletedUsersPage, userFormPage, deleteUserPage, roleBadge };
