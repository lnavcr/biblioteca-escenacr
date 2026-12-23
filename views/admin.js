'use strict';

const { e, icon, layout } = require('./layout');
const { auditActionLabel, formatDateTime, pluralize } = require('../lib/presentation');

function adminDashboardPage(options) {
  const {
    user,
    csrfToken,
    stats,
    recentActivity,
    notice = null,
    error = null,
    pendingExtensions = 0,
    timezone
  } = options;

  const recentItems = recentActivity.map((entry) => `
    <li class="activity-item">
      <span class="activity-dot" aria-hidden="true"></span>
      <div class="activity-copy">
        <p><strong>${e(entry.actor_display_name || 'Sistema')}</strong> <span class="activity-action">${e(auditActionLabel(entry.action))}</span></p>
        <p class="activity-summary">${e(entry.summary || 'Sin detalle adicional.')}</p>
        <time class="activity-time" datetime="${e(entry.created_at)}">${e(formatDateTime(entry.created_at, timezone))}</time>
      </div>
    </li>`).join('');

  const body = `
    <div class="shell page-enter">
      <div class="page-heading page-heading--dashboard">
        <div>
          <p class="eyebrow">Administración · Estadísticas</p>
          <h1>La biblioteca, en un vistazo.</h1>
          <p class="page-lead">Datos actuales para acompañar las decisiones del día a día: colección, circulación, personas y solicitudes pendientes.</p>
        </div>
      </div>

      <div class="stats-grid" aria-label="Estadísticas principales">
        <article class="stat-card stat-card--teal">
          <div class="stat-top"><span class="stat-label">Títulos en catálogo</span><span class="stat-icon">${icon('library', 23)}</span></div>
          <strong class="stat-number">${e(stats.titles)}</strong>
          <p class="stat-detail">${e(pluralize(stats.total_copies, 'copia registrada', 'copias registradas'))} · ${e(stats.available_copies)} disponibles ahora</p>
        </article>
        <article class="stat-card stat-card--lime">
          <div class="stat-top"><span class="stat-label">Préstamos activos</span><span class="stat-icon">${icon('repeat', 23)}</span></div>
          <strong class="stat-number">${e(stats.active_loans)}</strong>
          <p class="stat-detail${Number(stats.overdue_loans) > 0 ? ' stat-detail--alert' : ''}">${Number(stats.overdue_loans) > 0 ? `${e(stats.overdue_loans)} ${Number(stats.overdue_loans) === 1 ? 'vencido' : 'vencidos'} por atender` : 'Ninguno vencido por ahora'}</p>
        </article>
        <article class="stat-card stat-card--gold">
          <div class="stat-top"><span class="stat-label">Usuarios activos</span><span class="stat-icon">${icon('users', 23)}</span></div>
          <strong class="stat-number">${e(stats.active_users)}</strong>
          <p class="stat-detail">${e(stats.staff_users)} en administración o biblioteca · ${e(stats.deleted_users)} ${Number(stats.deleted_users) === 1 ? 'cuenta eliminada' : 'cuentas eliminadas'}</p>
        </article>
        <article class="stat-card stat-card--coral">
          <div class="stat-top"><span class="stat-label">Ampliaciones pendientes</span><span class="stat-icon">${icon('inbox', 23)}</span></div>
          <strong class="stat-number">${e(stats.pending_extensions)}</strong>
          <p class="stat-detail"><a class="stat-link" href="/admin/solicitudes">${Number(stats.pending_extensions) > 0 ? 'Revisar solicitudes' : 'Ver solicitudes'} ${icon('arrow-right', 15)}</a></p>
        </article>
      </div>

      <div class="dashboard-grid">
        <section class="panel activity-panel" aria-labelledby="recent-activity-title">
          <div class="panel-heading">
            <div>
              <p class="eyebrow">Auditoría</p>
              <h2 id="recent-activity-title">Movimiento reciente</h2>
            </div>
            <a class="text-link" href="/admin/auditoria">Ver todo ${icon('arrow-right', 15)}</a>
          </div>
          ${recentActivity.length === 0
            ? '<p class="muted-block">Todavía no hay movimientos registrados.</p>'
            : `<ol class="activity-list">${recentItems}</ol>`}
        </section>

        <aside class="panel quick-panel" aria-labelledby="quick-actions-title">
          <div class="panel-heading">
            <div>
              <p class="eyebrow">Atajos</p>
              <h2 id="quick-actions-title">Gestionar la biblioteca</h2>
            </div>
          </div>
          <div class="quick-links">
            <a class="quick-link" href="/admin/libros/nuevo">
              <span class="quick-icon">${icon('plus', 21)}</span>
              <span><strong>Agregar un libro</strong><small>Registrar un título y sus copias</small></span>
              ${icon('arrow-right', 17)}
            </a>
            <a class="quick-link" href="/admin/prestamos">
              <span class="quick-icon">${icon('repeat', 21)}</span>
              <span><strong>Gestionar préstamos</strong><small>Ver vencimientos y registrar devoluciones</small></span>
              ${icon('arrow-right', 17)}
            </a>
            <a class="quick-link" href="/admin/usuarios/nuevo">
              <span class="quick-icon">${icon('user', 21)}</span>
              <span><strong>Crear una cuenta</strong><small>Dar acceso a biblioteca o miembros</small></span>
              ${icon('arrow-right', 17)}
            </a>
            <a class="quick-link" href="/admin/usuarios/eliminados">
              <span class="quick-icon">${icon('history', 21)}</span>
              <span><strong>Usuarios eliminados</strong><small>Consultar bajas y quién las realizó</small></span>
              ${icon('arrow-right', 17)}
            </a>
            <a class="quick-link" href="/admin/auditoria">
              <span class="quick-icon">${icon('shield', 21)}</span>
              <span><strong>Registro de auditoría</strong><small>Quién hizo qué y cuándo</small></span>
              ${icon('arrow-right', 17)}
            </a>
          </div>
          <div class="quick-foot">${icon('heart', 18)}<p>Los datos de esta página se calculan en tiempo real desde la base de datos.</p></div>
        </aside>
      </div>
    </div>`;

  return layout({
    title: 'Estadísticas',
    user,
    active: 'estadisticas',
    body,
    csrfToken,
    notice,
    error,
    pendingExtensions
  });
}

const TARGET_LABELS = {
  user: 'Usuario',
  book: 'Libro',
  loan: 'Préstamo',
  session: 'Sesión'
};

function auditPage(options) {
  const {
    user,
    csrfToken,
    entries,
    totalCount,
    shownCount,
    notice = null,
    error = null,
    pendingExtensions = 0,
    timezone
  } = options;

  const rows = entries.map((entry) => {
    const actor = entry.actor_user_id === null || entry.actor_user_id === undefined
      ? '<span class="actor-system">Sistema</span>'
      : `<strong>${e(entry.actor_display_name || entry.actor_username || `Usuario #${entry.actor_user_id}`)}</strong>${entry.actor_username ? `<div class="muted">@${e(entry.actor_username)}${Number(entry.actor_is_deleted) === 1 ? ' · eliminado' : ''}</div>` : ''}`;
    const target = `${e(TARGET_LABELS[entry.target_type] || entry.target_type)}${entry.target_id !== null && entry.target_id !== undefined ? ` <span class="muted">#${e(entry.target_id)}</span>` : ''}`;
    return `
      <tr>
        <td data-label="Fecha"><time datetime="${e(entry.created_at)}">${e(formatDateTime(entry.created_at, timezone))}</time></td>
        <td data-label="Actor">${actor}</td>
        <td data-label="Acción"><strong>${e(auditActionLabel(entry.action))}</strong><div class="muted small-text">${e(entry.action)}</div></td>
        <td data-label="Objetivo">${target}</td>
        <td data-label="Detalle">${e(entry.summary || 'Sin detalle adicional.')}</td>
      </tr>`;
  }).join('');

  const body = `
    <div class="shell page-enter">
      <a class="back-link" href="/admin">${icon('arrow-left', 17)}Volver a estadísticas</a>
      <div class="page-heading">
        <div>
          <p class="eyebrow">Administración · Transparencia</p>
          <h1>Registro de auditoría</h1>
          <p class="page-lead">Quién hizo cada cambio, sobre qué elemento y cuándo. Se registran las altas, modificaciones, eliminaciones, préstamos, devoluciones y decisiones de ampliación.</p>
        </div>
      </div>
      <div class="info-strip">${icon('shield', 18)}<p>Este registro es de solo lectura desde la aplicación. Se muestran ${e(shownCount)} de ${e(totalCount)} ${Number(totalCount) === 1 ? 'entrada' : 'entradas'}, de la más reciente a la más antigua.</p></div>
      ${entries.length === 0 ? `
        <div class="empty-state">
          <div class="empty-icon">${icon('history', 34)}</div>
          <h2>Todavía no hay actividad registrada</h2>
          <p>Las operaciones de creación, modificación y eliminación aparecerán aquí automáticamente.</p>
        </div>` : `
        <div class="table-card">
          <div class="table-scroll">
            <table class="data-table responsive-table audit-table">
              <thead><tr><th scope="col">Fecha</th><th scope="col">Actor</th><th scope="col">Acción</th><th scope="col">Objetivo</th><th scope="col">Detalle</th></tr></thead>
              <tbody>${rows}</tbody>
            </table>
          </div>
        </div>`}
    </div>`;

  return layout({
    title: 'Registro de auditoría',
    user,
    active: 'auditoria',
    body,
    csrfToken,
    notice,
    error,
    pendingExtensions
  });
}

module.exports = { adminDashboardPage, auditPage };
