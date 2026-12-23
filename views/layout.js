'use strict';

const { roleLabel } = require('../lib/presentation');

const ICONS = {
  'book-open': '<path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>',
  library: '<path d="m16 6 4 14"/><path d="M12 6v14"/><path d="M8 8v12"/><path d="M4 4v16"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  chart: '<path d="M3 3v18h18"/><path d="M7 16v-5"/><path d="M12 16V8"/><path d="M17 16v-8"/>',
  inbox: '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" x2="9" y1="12" y2="12"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  'arrow-right': '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  'arrow-left': '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  'check-circle': '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>',
  alert: '<circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
  edit: '<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4Z"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/>',
  shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>',
  heart: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3-.5-4.5-2-1.5 1.5-2.74 2-4.5 2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
  mail: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
  lock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  repeat: '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
  history: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>'
};

function e(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

function icon(name, size = 20) {
  const paths = ICONS[name] || ICONS.info;
  return `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths}</svg>`;
}

function csrfInput(csrfToken) {
  return `<input type="hidden" name="_csrf" value="${e(csrfToken)}">`;
}

function renderFlash(notice, error) {
  const parts = [];
  if (notice) {
    parts.push(`<div class="flash flash--success" role="status">${icon('check-circle', 21)}<span>${e(notice)}</span></div>`);
  }
  if (error) {
    parts.push(`<div class="flash flash--error" role="alert">${icon('alert', 21)}<span>${e(error)}</span></div>`);
  }
  return parts.join('');
}

function navigationFor(user, pendingExtensions) {
  const items = [{ key: 'catalogo', href: '/catalogo', label: 'Catálogo', icon: 'book-open' }];
  if (user.role === 'member') {
    items.push({ key: 'mis_prestamos', href: '/mis-prestamos', label: 'Mis préstamos', icon: 'clock' });
  }
  if (user.role === 'admin' || user.role === 'librarian') {
    items.push(
      { key: 'prestamos', href: '/admin/prestamos', label: 'Préstamos', icon: 'repeat' },
      { key: 'libros', href: '/admin/libros', label: 'Libros', icon: 'library' },
      { key: 'usuarios', href: '/admin/usuarios', label: 'Usuarios', icon: 'users' }
    );
  }
  if (user.role === 'admin') {
    items.push(
      {
        key: 'solicitudes',
        href: '/admin/solicitudes',
        label: 'Solicitudes',
        icon: 'inbox',
        count: Number(pendingExtensions) || 0
      },
      { key: 'estadisticas', href: '/admin', label: 'Estadísticas', icon: 'chart' }
    );
  }
  return items;
}

function layout(options) {
  const {
    title,
    user = null,
    active = null,
    body = '',
    notice = null,
    error = null,
    csrfToken = '',
    pendingExtensions = 0,
    mainClass = '',
    description = 'Sistema de Biblioteca Comunitaria EscenaCR. Catálogo, préstamos y gestión bibliotecaria para nuestra comunidad.'
  } = options;

  let header = '';
  if (user) {
    const items = navigationFor(user, pendingExtensions);
    const navLinks = items.map((item) => {
      const badge = item.count > 0
        ? `<span class="nav-count" aria-label="${item.count} solicitudes pendientes">${item.count}</span>`
        : '';
      return `<a class="nav-link${active === item.key ? ' is-active' : ''}" href="${item.href}"${active === item.key ? ' aria-current="page"' : ''}>${icon(item.icon, 18)}<span>${e(item.label)}</span>${badge}</a>`;
    }).join('');

    header = `
      <header class="site-header">
        <div class="shell header-bar">
          <a class="brand" href="/catalogo" aria-label="EscenaCR Biblioteca Comunitaria, ir al catálogo">
            <span class="brand-mark"><img src="/static/logo-escenacr.jpg" width="56" height="56" alt=""></span>
            <span class="brand-copy">
              <span class="brand-overline">EscenaCR</span>
              <span class="brand-title">Biblioteca comunitaria</span>
            </span>
          </a>
          <div class="account-area">
            <a class="account-chip" href="/cuenta" title="Mi cuenta y contraseña">
              <span class="avatar" aria-hidden="true">${e(Array.from(String(user.displayName || user.username).trim())[0] || 'E').toUpperCase()}</span>
              <span class="account-copy">
                <span class="account-name">${e(user.displayName)}</span>
                <span class="account-role">${e(roleLabel(user.role))}</span>
              </span>
            </a>
            <form method="post" action="/cerrar-sesion" class="logout-form">
              ${csrfInput(csrfToken)}
              <button type="submit" class="btn btn--quiet btn--small">${icon('logout', 17)}<span>Salir</span></button>
            </form>
          </div>
        </div>
        <nav class="primary-nav" aria-label="Navegación principal">
          <div class="shell nav-scroll">${navLinks}</div>
        </nav>
      </header>`;
  }

  const flash = renderFlash(notice, error);
  const flashBlock = flash ? `<div class="shell flash-shell">${flash}</div>` : '';

  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow, noarchive">
  <meta name="description" content="${e(description)}">
  <meta name="theme-color" content="#123f3a">
  <title>${e(title)} · Biblioteca EscenaCR</title>
  <link rel="icon" type="image/jpeg" href="/static/logo-escenacr.jpg">
  <link rel="stylesheet" href="/static/styles.css">
</head>
<body class="${user ? 'has-session' : 'is-public'}">
  <a class="skip-link" href="#contenido">Saltar al contenido</a>
  ${header}
  <main id="contenido" class="site-main ${mainClass}" tabindex="-1">
    ${flashBlock}
    ${body}
  </main>
  <footer class="site-footer">
    <div class="shell footer-inner">
      <div class="footer-brand">
        <span class="footer-dot" aria-hidden="true"></span>
        <span>Biblioteca Comunitaria EscenaCR</span>
        <span class="footer-separator" aria-hidden="true">·</span>
        <span>Fondo Carter Johnson Library</span>
      </div>
      <p class="footer-note">Un espacio de la comunidad para aprender y compartir. Acceso privado.</p>
    </div>
  </footer>
</body>
</html>`;
}

module.exports = { e, icon, csrfInput, layout, renderFlash, ICONS };
