'use strict';

const { e, icon, csrfInput, layout } = require('./layout');
const { DAY_MS, formatDate, formatDateTime, loanDisplayState, pluralize } = require('../lib/presentation');

function isApproved(loan) {
  return Number(loan.extension_approved) === 1;
}

function isRequested(loan) {
  return Number(loan.extension_requested) === 1;
}

function stateBadge(state) {
  return `<span class="badge badge--${state.tone}"><span class="badge-dot" aria-hidden="true"></span>${e(state.label)}</span>`;
}

function extensionDisclosure(loan, csrfToken, extensionDays) {
  return `
    <details class="disclosure">
      <summary class="btn btn--outline">${icon('clock', 18)}<span>Solicitar ampliación</span></summary>
      <div class="disclosure-body">
        <form method="post" action="/prestamos/${e(loan.id)}/ampliacion" class="form-stack">
          ${csrfInput(csrfToken)}
          <div class="field">
            <label for="extension-reason-${e(loan.id)}">¿Por qué necesitas más tiempo?</label>
            <textarea id="extension-reason-${e(loan.id)}" name="reason" rows="3" minlength="5" maxlength="500" required placeholder="Cuéntanos brevemente tu situación…"></textarea>
            <p class="field-help">Entre 5 y 500 caracteres. La administración revisará tu solicitud; si la aprueba, la fecha de devolución se extiende ${e(extensionDays)} días.</p>
          </div>
          <button type="submit" class="btn btn--primary btn--small">Enviar solicitud ${icon('arrow-right', 17)}</button>
        </form>
      </div>
    </details>`;
}

function myLoansPage(options) {
  const {
    user,
    csrfToken,
    loans,
    loanDays,
    extensionDays,
    dueSoonDays,
    now,
    notice = null,
    error = null,
    pendingExtensions = 0,
    timezone
  } = options;

  const activeLoans = loans.filter((loan) => !loan.returned_at);
  const history = loans.filter((loan) => Boolean(loan.returned_at));
  const activeStates = new Map(activeLoans.map((loan) => [loan.id, loanDisplayState(loan, now, dueSoonDays)]));
  const urgentCount = activeLoans.filter((loan) => {
    const code = activeStates.get(loan.id).code;
    return code === 'overdue' || code === 'due-soon';
  }).length;
  const pendingCount = activeLoans.filter(isRequested).length;

  const activeCards = activeLoans.map((loan) => {
    const state = activeStates.get(loan.id);
    const urgent = state.code === 'overdue' || state.code === 'due-soon';
    let extensionBlock = '';
    let canRequest = false;

    if (isRequested(loan)) {
      extensionBlock = `
        <div class="extension-note extension-note--pending">
          ${icon('clock', 20)}
          <div>
            <strong>Ampliación pendiente de revisión</strong>
            <p>Tu motivo: «${e(loan.extension_reason || 'Sin motivo registrado')}». La administración te avisará cuando la revise.</p>
          </div>
        </div>`;
    } else if (isApproved(loan)) {
      extensionBlock = `
        <div class="extension-note extension-note--approved">
          ${icon('check-circle', 20)}
          <div>
            <strong>Ampliación aprobada</strong>
            <p>La fecha de devolución ya incluye los ${e(extensionDays)} días adicionales.</p>
          </div>
        </div>`;
    } else {
      if (loan.extension_rejected_reason) {
        extensionBlock = `
          <div class="extension-note extension-note--rejected">
            ${icon('alert', 20)}
            <div>
              <strong>Tu solicitud anterior fue rechazada</strong>
              <p>Motivo: «${e(loan.extension_rejected_reason)}». Puedes enviar una solicitud nueva si lo necesitas.</p>
            </div>
          </div>`;
      }
      canRequest = true;
    }

    return `
      <article class="loan-card${urgent ? ' loan-card--urgent' : ''}${state.code === 'overdue' ? ' loan-card--overdue' : ''}" aria-labelledby="loan-title-${e(loan.id)}">
        <div class="loan-card-head">
          <div class="loan-book">
            <span class="loan-kicker">Préstamo #${e(loan.id)}</span>
            <h2 id="loan-title-${e(loan.id)}">${e(loan.book_title)}</h2>
            <p>${loan.book_author ? e(loan.book_author) : 'Autoría no registrada'}</p>
          </div>
          ${stateBadge(state)}
        </div>
        <div class="loan-dates">
          <div class="loan-date">
            <span class="loan-date-label">Fecha del préstamo</span>
            <strong>${e(formatDate(loan.loaned_at, timezone))}</strong>
          </div>
          <div class="loan-date${urgent ? ' loan-date--urgent' : ''}">
            <span class="loan-date-label">Devolver antes de</span>
            <strong>${e(formatDateTime(loan.due_at, timezone))}</strong>
            ${state.detail ? `<span class="loan-date-detail">${e(state.detail)}</span>` : ''}
          </div>
        </div>
        ${extensionBlock}
        <div class="loan-actions">
          ${canRequest ? extensionDisclosure(loan, csrfToken, extensionDays) : ''}
          <form method="post" action="/prestamos/${e(loan.id)}/devolver" class="inline-form">
            ${csrfInput(csrfToken)}
            <button type="submit" class="btn btn--secondary">${icon('check', 18)}<span>Devolver libro</span></button>
          </form>
        </div>
      </article>`;
  }).join('');

  const historyCards = history.map((loan) => {
    let extensionTag = '';
    if (isApproved(loan)) {
      extensionTag = '<span class="meta-chip">Ampliación aprobada</span>';
    } else if (loan.extension_reviewed_at && loan.extension_rejected_reason) {
      extensionTag = '<span class="meta-chip">Ampliación rechazada</span>';
    }
    return `
      <article class="history-card">
        <div class="history-main">
          <div>
            <h3>${e(loan.book_title)}</h3>
            <p>${loan.book_author ? e(loan.book_author) : 'Autoría no registrada'}</p>
          </div>
          <span class="badge badge--neutral"><span class="badge-dot" aria-hidden="true"></span>Devuelto</span>
        </div>
        <dl class="history-dates">
          <div><dt>Prestado</dt><dd>${e(formatDate(loan.loaned_at, timezone))}</dd></div>
          <div><dt>Devuelto</dt><dd>${e(formatDateTime(loan.returned_at, timezone))}</dd></div>
          <div><dt>Vencimiento</dt><dd>${e(formatDate(loan.due_at, timezone))}</dd></div>
        </dl>
        ${extensionTag ? `<div class="history-extra">${extensionTag}</div>` : ''}
      </article>`;
  }).join('');

  const body = `
    <div class="shell page-enter">
      <div class="page-heading">
        <div>
          <p class="eyebrow">Tu lectura</p>
          <h1>Mis préstamos</h1>
          <p class="page-lead">Consulta tus fechas de devolución, pide una ampliación con tu motivo o registra la devolución de un libro.</p>
        </div>
        <div class="page-actions">
          <a class="btn btn--ghost" href="/catalogo">${icon('book-open', 18)}Explorar el catálogo</a>
        </div>
      </div>

      <div class="mini-stats" aria-label="Resumen de tus préstamos">
        <div class="mini-stat"><span class="mini-stat-label">Préstamos vigentes</span><strong>${e(activeLoans.length)}</strong></div>
        <div class="mini-stat${urgentCount > 0 ? ' mini-stat--urgent' : ''}"><span class="mini-stat-label">Por vencer o vencidos</span><strong>${e(urgentCount)}</strong></div>
        <div class="mini-stat"><span class="mini-stat-label">Ampliaciones pendientes</span><strong>${e(pendingCount)}</strong></div>
        <div class="mini-stat mini-stat--accent"><span class="mini-stat-label">En tu historial</span><strong>${e(history.length)}</strong></div>
      </div>

      <div class="info-strip">${icon('clock', 18)}<p>Los préstamos duran <strong>${e(loanDays)} días</strong>. Una ampliación aprobada suma <strong>${e(extensionDays)} días</strong>. Los préstamos que vencen en menos de ${e(dueSoonDays)} días se resaltan en rojo, igual que los vencidos.</p></div>

      <section class="section-block" aria-labelledby="active-loans-title">
        <div class="section-heading">
          <h2 id="active-loans-title">Préstamos vigentes <span class="count-pill">${e(activeLoans.length)}</span></h2>
          <p>Devolver un libro libera la copia para otra persona de la comunidad.</p>
        </div>
        ${activeLoans.length === 0 ? `
          <div class="empty-state empty-state--compact">
            <div class="empty-icon">${icon('book-open', 32)}</div>
            <h2>No tienes préstamos vigentes</h2>
            <p>Cuando solicites un libro del catálogo, aparecerá aquí con su fecha de devolución.</p>
            <a class="btn btn--primary" href="/catalogo">${icon('library', 18)}Ver el catálogo</a>
          </div>` : `<div class="loan-list">${activeCards}</div>`}
      </section>

      <section class="section-block section-block--history" aria-labelledby="loan-history-title">
        <div class="section-heading">
          <h2 id="loan-history-title">Historial de devoluciones <span class="count-pill">${e(history.length)}</span></h2>
          <p>Tu recorrido por la biblioteca queda registrado.</p>
        </div>
        ${history.length === 0
          ? '<p class="muted-block">Todavía no tienes devoluciones registradas.</p>'
          : `<div class="history-list">${historyCards}</div>`}
      </section>
    </div>`;

  return layout({
    title: 'Mis préstamos',
    user,
    active: 'mis_prestamos',
    body,
    csrfToken,
    notice,
    error,
    pendingExtensions
  });
}

function staffLoansPage(options) {
  const {
    user,
    csrfToken,
    loans,
    dueSoonDays,
    now,
    notice = null,
    error = null,
    pendingExtensions = 0,
    timezone
  } = options;
  const activeLoans = loans.filter((loan) => !loan.returned_at);
  const history = loans.filter((loan) => Boolean(loan.returned_at));
  const activeStates = new Map(activeLoans.map((loan) => [loan.id, loanDisplayState(loan, now, dueSoonDays)]));
  const overdueCount = activeLoans.filter((loan) => activeStates.get(loan.id).code === 'overdue').length;
  const dueSoonCount = activeLoans.filter((loan) => activeStates.get(loan.id).code === 'due-soon').length;
  const pendingLoanCount = activeLoans.filter(isRequested).length;

  const activeRows = activeLoans.map((loan) => {
    const state = activeStates.get(loan.id);
    const urgent = state.code === 'overdue' || state.code === 'due-soon';
    let extension = '<span class="muted">Sin solicitudes</span>';
    if (isRequested(loan)) {
      extension = `<span class="badge badge--warning"><span class="badge-dot" aria-hidden="true"></span>Ampliación pendiente</span>${user.role === 'admin' ? '<a class="text-link small-text" href="/admin/solicitudes">Revisar solicitud</a>' : ''}`;
    } else if (isApproved(loan)) {
      extension = '<span class="badge badge--success"><span class="badge-dot" aria-hidden="true"></span>Ampliación aprobada</span>';
    } else if (loan.extension_reviewed_at && loan.extension_rejected_reason) {
      extension = `<span class="badge badge--neutral"><span class="badge-dot" aria-hidden="true"></span>Ampliación rechazada</span><span class="muted small-text">${e(loan.extension_rejected_reason)}</span>`;
    }
    return `
      <tr${urgent ? ' class="row-urgent"' : ''}>
        <td data-label="Libro">
          <div class="book-cell"><strong>${e(loan.book_title)}</strong><span class="muted">${loan.book_author ? e(loan.book_author) : 'Autoría no registrada'}</span></div>
        </td>
        <td data-label="Miembro">
          <strong>${e(loan.member_display_name)}</strong>
          <div class="muted">@${e(loan.member_username)}</div>
          ${Number(loan.member_is_deleted) === 1 ? '<span class="meta-chip meta-chip--warning">Cuenta eliminada</span>' : ''}
        </td>
        <td data-label="Prestado">${e(formatDate(loan.loaned_at, timezone))}</td>
        <td data-label="Vencimiento">
          <strong>${e(formatDateTime(loan.due_at, timezone))}</strong>
          <div class="cell-badges">${stateBadge(state)}</div>
          ${state.detail ? `<span class="muted small-text">${e(state.detail)}</span>` : ''}
        </td>
        <td data-label="Ampliación">${extension}</td>
        <td data-label="Acciones" class="cell-actions">
          <form method="post" action="/prestamos/${e(loan.id)}/devolver" class="inline-form">
            ${csrfInput(csrfToken)}
            <button type="submit" class="btn btn--secondary btn--small">${icon('check', 16)}Registrar devolución</button>
          </form>
        </td>
      </tr>`;
  }).join('');

  const historyRows = history.map((loan) => `
    <tr>
      <td data-label="Libro"><strong>${e(loan.book_title)}</strong></td>
      <td data-label="Miembro"><strong>${e(loan.member_display_name)}</strong> <span class="muted">@${e(loan.member_username)}</span></td>
      <td data-label="Prestado">${e(formatDate(loan.loaned_at, timezone))}</td>
      <td data-label="Devuelto">${e(formatDateTime(loan.returned_at, timezone))}</td>
      <td data-label="Registró">${loan.returned_by_display_name ? `${e(loan.returned_by_display_name)} <span class="muted">@${e(loan.returned_by_username)}</span>` : '<span class="muted">Registro anterior</span>'}</td>
    </tr>`).join('');

  const body = `
    <div class="shell page-enter">
      <div class="page-heading">
        <div>
          <p class="eyebrow">Administración · Circulación</p>
          <h1>Préstamos</h1>
          <p class="page-lead">Sigue los préstamos vigentes, detecta vencimientos y registra devoluciones en nombre de la persona que entrega el libro.</p>
        </div>
        ${user.role === 'admin' ? `<div class="page-actions"><a class="btn btn--primary" href="/admin/solicitudes">${icon('inbox', 18)}Solicitudes de ampliación${pendingExtensions > 0 ? ` <span class="button-count">${e(pendingExtensions)}</span>` : ''}</a></div>` : ''}
      </div>

      <div class="mini-stats" aria-label="Resumen de préstamos">
        <div class="mini-stat"><span class="mini-stat-label">Préstamos vigentes</span><strong>${e(activeLoans.length)}</strong></div>
        <div class="mini-stat${dueSoonCount > 0 ? ' mini-stat--urgent' : ''}"><span class="mini-stat-label">Por vencer</span><strong>${e(dueSoonCount)}</strong></div>
        <div class="mini-stat${overdueCount > 0 ? ' mini-stat--urgent' : ''}"><span class="mini-stat-label">Vencidos</span><strong>${e(overdueCount)}</strong></div>
        <div class="mini-stat mini-stat--accent"><span class="mini-stat-label">Devoluciones registradas</span><strong>${e(history.length)}</strong></div>
      </div>

      ${user.role === 'admin' && pendingLoanCount > 0 ? `<div class="info-strip info-strip--accent">${icon('inbox', 18)}<p>Hay <strong>${e(pendingLoanCount)} ${Number(pendingLoanCount) === 1 ? 'solicitud pendiente' : 'solicitudes pendientes'}</strong> de ampliación. <a class="text-link" href="/admin/solicitudes">Revisarlas ahora</a>.</p></div>` : ''}
      ${user.role === 'librarian' ? `<div class="info-strip">${icon('info', 18)}<p>Las solicitudes de ampliación las revisa una persona administradora. Tú puedes consultar su estado y registrar devoluciones.</p></div>` : ''}

      <section class="section-block" aria-labelledby="staff-active-title">
        <div class="section-heading">
          <h2 id="staff-active-title">Préstamos vigentes <span class="count-pill">${e(activeLoans.length)}</span></h2>
          <p>Una devolución queda registrada a tu nombre en la auditoría.</p>
        </div>
        ${activeLoans.length === 0 ? `
          <div class="empty-state empty-state--compact">
            <div class="empty-icon">${icon('repeat', 32)}</div>
            <h2>No hay préstamos activos</h2>
            <p>Cuando una persona miembro solicite un libro desde el catálogo, el préstamo aparecerá aquí.</p>
          </div>` : `
          <div class="table-card">
            <div class="table-scroll">
              <table class="data-table responsive-table">
                <thead>
                  <tr><th scope="col">Libro</th><th scope="col">Miembro</th><th scope="col">Prestado</th><th scope="col">Vencimiento</th><th scope="col">Ampliación</th><th scope="col">Acciones</th></tr>
                </thead>
                <tbody>${activeRows}</tbody>
              </table>
            </div>
          </div>`}
      </section>

      <section class="section-block section-block--history" aria-labelledby="staff-history-title">
        <details class="history-panel"${history.length > 0 && activeLoans.length === 0 ? ' open' : ''}>
          <summary><span>${icon('history', 19)}Historial de devoluciones</span><span class="count-pill">${e(history.length)}</span></summary>
          ${history.length === 0
            ? '<p class="muted-block">Todavía no hay devoluciones registradas.</p>'
            : `<div class="table-scroll history-table"><table class="data-table responsive-table"><thead><tr><th scope="col">Libro</th><th scope="col">Miembro</th><th scope="col">Prestado</th><th scope="col">Devuelto</th><th scope="col">Registró</th></tr></thead><tbody>${historyRows}</tbody></table></div>`}
        </details>
      </section>
    </div>`;

  return layout({
    title: 'Préstamos',
    user,
    active: 'prestamos',
    body,
    csrfToken,
    notice,
    error,
    pendingExtensions
  });
}

function extensionRequestsPage(options) {
  const {
    user,
    csrfToken,
    pending,
    resolved,
    now,
    extensionDays,
    dueSoonDays,
    notice = null,
    error = null,
    pendingExtensions = 0,
    timezone
  } = options;

  const pendingCards = pending.map((loan) => {
    const state = loanDisplayState(loan, now, dueSoonDays);
    const proposedDue = new Date(Date.parse(loan.due_at) + extensionDays * DAY_MS).toISOString();
    return `
      <article class="request-card" aria-labelledby="request-title-${e(loan.id)}">
        <div class="request-head">
          <div>
            <span class="loan-kicker">Solicitud del préstamo #${e(loan.id)}</span>
            <h2 id="request-title-${e(loan.id)}">${e(loan.book_title)}</h2>
            <p class="request-member">${e(loan.member_display_name)} <span class="muted">@${e(loan.member_username)}</span>${Number(loan.member_is_deleted) === 1 ? ' <span class="meta-chip meta-chip--warning">Cuenta eliminada</span>' : ''}</p>
          </div>
          ${stateBadge(state)}
        </div>
        <div class="request-dates">
          <div><span class="loan-date-label">Vencimiento actual</span><strong>${e(formatDateTime(loan.due_at, timezone))}</strong>${state.detail ? `<span class="loan-date-detail">${e(state.detail)}</span>` : ''}</div>
          <div><span class="loan-date-label">Solicitud recibida</span><strong>${e(formatDateTime(loan.extension_requested_at || loan.loaned_at, timezone))}</strong></div>
          <div class="request-proposed"><span class="loan-date-label">Si apruebas, vence</span><strong>${e(formatDateTime(proposedDue, timezone))}</strong><span class="loan-date-detail">+${e(extensionDays)} días</span></div>
        </div>
        <blockquote class="reason-box">
          <span class="reason-label">Motivo de la persona</span>
          <p>«${e(loan.extension_reason || 'Sin motivo registrado')}»</p>
        </blockquote>
        <div class="request-actions">
          <form method="post" action="/admin/solicitudes/${e(loan.id)}/aprobar" class="inline-form">
            ${csrfInput(csrfToken)}
            <button type="submit" class="btn btn--primary">${icon('check-circle', 18)}Aprobar y sumar ${e(extensionDays)} días</button>
          </form>
          <form method="post" action="/admin/solicitudes/${e(loan.id)}/rechazar" class="reject-form">
            ${csrfInput(csrfToken)}
            <div class="field">
              <label for="review-note-${e(loan.id)}">Motivo del rechazo <span class="field-required">obligatorio</span></label>
              <textarea id="review-note-${e(loan.id)}" name="review_note" rows="2" minlength="3" maxlength="500" required placeholder="Explica brevemente por qué no se puede ampliar…"></textarea>
            </div>
            <button type="submit" class="btn btn--danger-ghost">${icon('alert', 18)}Rechazar solicitud</button>
          </form>
        </div>
      </article>`;
  }).join('');

  const resolvedRows = resolved.map((loan) => {
    const approved = isApproved(loan);
    const decision = approved
      ? '<span class="badge badge--success"><span class="badge-dot" aria-hidden="true"></span>Aprobada</span>'
      : '<span class="badge badge--neutral"><span class="badge-dot" aria-hidden="true"></span>Rechazada</span>';
    const decisionReason = approved
      ? `<span class="muted">Vencimiento actual: ${e(formatDateTime(loan.due_at, timezone))}</span>`
      : `<span>${e(loan.extension_rejected_reason || 'Sin motivo registrado')}</span>`;
    return `
      <article class="resolved-card">
        <div class="resolved-top">
          <div>
            <h3>${e(loan.book_title)}</h3>
            <p>${e(loan.member_display_name)} <span class="muted">@${e(loan.member_username)}</span> · Préstamo #${e(loan.id)}</p>
          </div>
          ${decision}
        </div>
        <dl class="resolved-details">
          <div><dt>Motivo de la persona</dt><dd>«${e(loan.extension_reason || 'Sin motivo registrado')}»</dd></div>
          <div><dt>${approved ? 'Decisión' : 'Motivo del rechazo'}</dt><dd>${decisionReason}</dd></div>
          <div><dt>Revisó</dt><dd>${e(loan.reviewer_display_name || loan.reviewer_username || 'Administración')} · ${e(formatDateTime(loan.extension_reviewed_at, timezone))}</dd></div>
        </dl>
      </article>`;
  }).join('');

  const body = `
    <div class="shell page-enter">
      <div class="page-heading">
        <div>
          <p class="eyebrow">Administración · Préstamos</p>
          <h1>Solicitudes de ampliación</h1>
          <p class="page-lead">Revisa cada motivo con calma. Al aprobar, la fecha de devolución se extiende ${e(extensionDays)} días; al rechazar, se guarda tu motivo para la persona.</p>
        </div>
        <div class="page-actions">
          <a class="btn btn--ghost" href="/admin/prestamos">${icon('repeat', 18)}Ver todos los préstamos</a>
        </div>
      </div>

      <section class="section-block" aria-labelledby="pending-requests-title">
        <div class="section-heading">
          <h2 id="pending-requests-title">Pendientes de revisión <span class="count-pill">${e(pending.length)}</span></h2>
          <p>Solo una persona administradora puede aprobar o rechazar estas solicitudes.</p>
        </div>
        ${pending.length === 0 ? `
          <div class="empty-state empty-state--compact">
            <div class="empty-icon">${icon('inbox', 32)}</div>
            <p class="eyebrow">Todo al día</p>
            <h2>No hay solicitudes pendientes</h2>
            <p>Cuando una persona miembro pida más tiempo para un préstamo, aparecerá aquí con su motivo.</p>
          </div>` : `<div class="request-list">${pendingCards}</div>`}
      </section>

      ${resolved.length > 0 ? `
        <section class="section-block section-block--history" aria-labelledby="resolved-requests-title">
          <div class="section-heading">
            <h2 id="resolved-requests-title">Decisiones recientes <span class="count-pill">${e(resolved.length)}</span></h2>
            <p>Las últimas solicitudes que ya recibieron una decisión.</p>
          </div>
          <div class="resolved-list">${resolvedRows}</div>
        </section>` : ''}
    </div>`;

  return layout({
    title: 'Solicitudes de ampliación',
    user,
    active: 'solicitudes',
    body,
    csrfToken,
    notice,
    error,
    pendingExtensions
  });
}

module.exports = { myLoansPage, staffLoansPage, extensionRequestsPage };
