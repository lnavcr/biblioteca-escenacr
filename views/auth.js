'use strict';

const { e, icon, csrfInput, layout } = require('./layout');
const { formatDate, roleLabel } = require('../lib/presentation');

function loginPage({ username = '', next = '', formError = null, notice = null, csrfToken = '', pendingExtensions = 0 } = {}) {
  const body = `
    <div class="auth-page">
      <div class="shell auth-shell">
        <section class="auth-card" aria-labelledby="login-title">
          <div class="auth-story">
            <div class="auth-rings" aria-hidden="true"></div>
            <a class="auth-logo" href="/login" aria-label="EscenaCR, inicio">
              <img src="/static/logo-escenacr.jpg" width="1080" height="1080" alt="Logotipo de EscenaCR: una rana sosteniendo un cuchillo sobre filigranas de colores">
            </a>
            <p class="eyebrow eyebrow--light"><span class="eyebrow-line" aria-hidden="true"></span>Biblioteca comunitaria</p>
            <h1 class="auth-headline">Historias que nos <em>conectan.</em></h1>
            <p class="auth-lead">Un espacio cuidado para leer, aprender y compartir. La biblioteca de nuestra comunidad, ahora en un solo lugar.</p>
            <ul class="auth-benefits" aria-label="Qué puedes hacer en la biblioteca">
              <li>${icon('book-open', 19)}<span>Explora el catálogo y consulta la disponibilidad real.</span></li>
              <li>${icon('clock', 19)}<span>Solicita préstamos y revisa tus fechas de devolución.</span></li>
              <li>${icon('heart', 19)}<span>Cuida los libros: son un regalo para toda la comunidad.</span></li>
            </ul>
            <div class="auth-collection">
              <span class="auth-collection-label">Nuestra colección</span>
              <span class="auth-collection-name">Fondo Carter Johnson Library</span>
            </div>
          </div>
          <div class="auth-panel">
            <div class="auth-panel-inner">
              <p class="eyebrow">Acceso privado</p>
              <h2 id="login-title">Bienvenido de nuevo</h2>
              <p class="auth-panel-lead">Ingresa con la cuenta que te entregó el equipo de biblioteca.</p>
              ${formError ? `<div class="form-alert" role="alert">${icon('alert', 20)}<span>${e(formError)}</span></div>` : ''}
              <form method="post" action="/login" class="form-stack" novalidate>
                ${csrfToken ? csrfInput(csrfToken) : ''}
                <input type="hidden" name="next" value="${e(next)}">
                <div class="field">
                  <label for="username">Usuario</label>
                  <div class="input-wrap">
                    <span class="input-icon">${icon('user', 18)}</span>
                    <input id="username" name="username" type="text" value="${e(username)}" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="32" required autofocus>
                  </div>
                </div>
                <div class="field">
                  <label for="password">Contraseña</label>
                  <div class="input-wrap">
                    <span class="input-icon">${icon('lock', 18)}</span>
                    <input id="password" name="password" type="password" autocomplete="current-password" maxlength="128" required>
                  </div>
                </div>
                <button type="submit" class="btn btn--primary btn--wide btn--large">Entrar a la biblioteca ${icon('arrow-right', 19)}</button>
              </form>
              <p class="auth-help">¿Aún no tienes cuenta? Pide a una persona administradora o bibliotecaria que te cree una.</p>
            </div>
            <p class="auth-panel-foot">EscenaCR <span aria-hidden="true">·</span> Sistema de Biblioteca Comunitaria</p>
          </div>
        </section>
      </div>
    </div>`;

  return layout({
    title: 'Iniciar sesión',
    user: null,
    active: null,
    notice,
    body,
    mainClass: 'main--auth',
    pendingExtensions,
    description: 'Acceso a la Biblioteca Comunitaria EscenaCR: catálogo de libros, préstamos y gestión bibliotecaria.'
  });
}

function accountPage({ user, profile, csrfToken, errors = {}, generalError = null, timezone }) {
  const initial = Array.from(String(user.displayName || user.username).trim())[0] || 'E';
  const body = `
    <div class="shell page-enter">
      <div class="page-heading page-heading--compact">
        <div>
          <p class="eyebrow">Tu espacio</p>
          <h1>Mi cuenta</h1>
          <p class="page-lead">Revisa tus datos y mantén segura tu forma de entrar a la biblioteca.</p>
        </div>
      </div>
      <div class="account-grid">
        <section class="panel profile-panel" aria-labelledby="profile-title">
          <div class="profile-top">
            <div class="avatar avatar--xlarge" aria-hidden="true">${e(String(initial).toUpperCase())}</div>
            <div>
              <p class="eyebrow">Perfil</p>
              <h2 id="profile-title">${e(user.displayName)}</h2>
              <p class="profile-username">@${e(user.username)}</p>
            </div>
          </div>
          <dl class="detail-list">
            <div><dt>Rol</dt><dd><span class="badge badge--role">${e(roleLabel(user.role))}</span></dd></div>
            <div><dt>Correo electrónico</dt><dd>${user.email ? e(user.email) : '<span class="muted">Sin correo registrado</span>'}</dd></div>
            <div><dt>Miembro desde</dt><dd>${e(formatDate(profile.created_at, timezone))}</dd></div>
          </dl>
          <p class="panel-note">${icon('info', 17)}<span>El nombre de usuario no se puede cambiar. Si necesitas corregir tu nombre o correo, pide ayuda a la administración.</span></p>
        </section>
        <section class="panel" aria-labelledby="password-title">
          <p class="eyebrow">Seguridad</p>
          <h2 id="password-title">Cambiar contraseña</h2>
          <p class="panel-lead">Usa al menos 8 caracteres. Si todavía tienes la contraseña inicial, este es el mejor momento para cambiarla.</p>
          ${generalError ? `<div class="form-alert" role="alert">${icon('alert', 20)}<span>${e(generalError)}</span></div>` : ''}
          <form method="post" action="/cuenta/contrasena" class="form-stack" novalidate>
            ${csrfInput(csrfToken)}
            <div class="field${errors.current_password ? ' field--error' : ''}">
              <label for="current_password">Contraseña actual</label>
              <input id="current_password" name="current_password" type="password" autocomplete="current-password" maxlength="128" required>
              ${errors.current_password ? `<p class="field-error">${e(errors.current_password)}</p>` : ''}
            </div>
            <div class="field${errors.new_password ? ' field--error' : ''}">
              <label for="new_password">Contraseña nueva</label>
              <input id="new_password" name="new_password" type="password" autocomplete="new-password" minlength="8" maxlength="128" required aria-describedby="new-password-help">
              <p class="field-help" id="new-password-help">Entre 8 y 128 caracteres.Se recomienda una frase larga y única.</p>
              ${errors.new_password ? `<p class="field-error">${e(errors.new_password)}</p>` : ''}
            </div>
            <div class="field${errors.confirm_password ? ' field--error' : ''}">
              <label for="confirm_password">Repite la contraseña nueva</label>
              <input id="confirm_password" name="confirm_password" type="password" autocomplete="new-password" maxlength="128" required>
              ${errors.confirm_password ? `<p class="field-error">${e(errors.confirm_password)}</p>` : ''}
            </div>
            <button type="submit" class="btn btn--primary">${icon('lock', 18)}Actualizar contraseña</button>
          </form>
          <p class="panel-note">${icon('shield', 17)}<span>Al cambiarla, se cerrarán las demás sesiones abiertas con tu cuenta. Esta sesión actual se mantiene.</span></p>
        </section>
      </div>
    </div>`;

  return layout({
    title: 'Mi cuenta',
    user,
    active: 'cuenta',
    body,
    csrfToken,
    mainClass: 'main--account'
  });
}

module.exports = { loginPage, accountPage };
