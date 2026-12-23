'use strict';

const { e, icon, csrfInput, layout } = require('./layout');
const { bookBadge, formatDate, pluralize } = require('../lib/presentation');

function booksAdminPage(options) {
  const {
    user,
    csrfToken,
    books,
    notice = null,
    error = null,
    pendingExtensions = 0,
    timezone
  } = options;

  const totalCopies = books.reduce((sum, book) => sum + Number(book.total_copies), 0);
  const totalLoaned = books.reduce((sum, book) => sum + Number(book.loaned_copies), 0);
  const totalAvailable = books.reduce((sum, book) => sum + Number(book.available), 0);

  const rows = books.map((book) => {
    const badge = bookBadge(book);
    return `
      <tr>
        <td data-label="Libro">
          <div class="book-cell">
            <strong>${e(book.title)}</strong>
            <span class="muted">${book.author ? e(book.author) : 'Autoría no registrada'}</span>
          </div>
        </td>
        <td data-label="Categoría / ISBN">
          <span>${e(book.category || 'Sin categoría')}</span>
          <div class="muted small-text">${book.isbn ? `ISBN ${e(book.isbn)}` : 'Sin ISBN'}</div>
        </td>
        <td data-label="Copias">
          <div class="copy-inline" aria-label="${e(book.total_copies)} totales, ${e(book.loaned_copies)} prestadas, ${e(book.available)} disponibles">
            <span><strong>${e(book.total_copies)}</strong> total</span>
            <span><strong>${e(book.loaned_copies)}</strong> prestadas</span>
            <span class="copy-inline-available"><strong>${e(book.available)}</strong> disponibles</span>
          </div>
        </td>
        <td data-label="Estado"><span class="badge badge--${badge.tone}"><span class="badge-dot" aria-hidden="true"></span>${e(badge.label)}</span></td>
        <td data-label="Actualizado">${e(formatDate(book.updated_at, timezone))}</td>
        <td data-label="Acciones" class="cell-actions"><a class="btn btn--ghost btn--small" href="/admin/libros/${e(book.id)}/editar">${icon('edit', 16)}Editar</a></td>
      </tr>`;
  }).join('');

  const body = `
    <div class="shell page-enter">
      <div class="page-heading">
        <div>
          <p class="eyebrow">Administración · Colección</p>
          <h1>Libros</h1>
          <p class="page-lead">Administra los títulos, sus copias y su estado de circulación. Las devoluciones siguen funcionando aunque un título esté en mantenimiento o retirado.</p>
        </div>
        <div class="page-actions">
          <a class="btn btn--primary" href="/admin/libros/nuevo">${icon('plus', 18)}Agregar libro</a>
        </div>
      </div>

      <div class="mini-stats" aria-label="Resumen de la colección">
        <div class="mini-stat"><span class="mini-stat-label">Títulos</span><strong>${e(books.length)}</strong></div>
        <div class="mini-stat"><span class="mini-stat-label">Copias totales</span><strong>${e(totalCopies)}</strong></div>
        <div class="mini-stat"><span class="mini-stat-label">Copias prestadas</span><strong>${e(totalLoaned)}</strong></div>
        <div class="mini-stat mini-stat--accent"><span class="mini-stat-label">Copias disponibles</span><strong>${e(totalAvailable)}</strong></div>
      </div>

      ${books.length === 0 ? `
        <div class="empty-state">
          <div class="empty-icon">${icon('library', 34)}</div>
          <p class="eyebrow">Primer estante</p>
          <h2>Tu catálogo está listo para recibir su primer libro</h2>
          <p>Registra el título, sus datos y cuántas copias forman parte de la biblioteca.</p>
          <a class="btn btn--primary" href="/admin/libros/nuevo">${icon('plus', 18)}Agregar libro</a>
        </div>` : `
        <div class="table-card">
          <div class="table-scroll">
            <table class="data-table responsive-table">
              <thead>
                <tr><th scope="col">Libro</th><th scope="col">Categoría / ISBN</th><th scope="col">Copias</th><th scope="col">Estado</th><th scope="col">Actualizado</th><th scope="col">Acciones</th></tr>
              </thead>
              <tbody>${rows}</tbody>
            </table>
          </div>
        </div>`}
      <p class="page-footnote">${icon('info', 17)}<span>Los títulos no se borran para no perder el historial de préstamos. Para sacar un libro de circulación, edítalo y elige «Retirado».</span></p>
    </div>`;

  return layout({
    title: 'Libros',
    user,
    active: 'libros',
    body,
    csrfToken,
    notice,
    error,
    pendingExtensions
  });
}

function bookFormPage(options) {
  const {
    user,
    csrfToken,
    mode,
    book = null,
    values = {},
    errors = {},
    notice = null,
    error = null,
    pendingExtensions = 0
  } = options;
  const isEdit = mode === 'edit';
  const title = isEdit ? 'Editar libro' : 'Agregar libro';
  const action = isEdit ? `/admin/libros/${e(book.id)}/editar` : '/admin/libros';
  const status = values.status || 'available';

  const body = `
    <div class="shell shell--narrow page-enter">
      <a class="back-link" href="/admin/libros">${icon('arrow-left', 17)}Volver a libros</a>
      <div class="page-heading page-heading--compact">
        <div>
          <p class="eyebrow">Administración · Colección</p>
          <h1 id="book-form-title">${title}</h1>
          <p class="page-lead">${isEdit ? 'Actualiza los datos bibliográficos, las copias o el estado de circulación.' : 'Registra un título del Fondo Carter Johnson Library y sus copias disponibles.'}</p>
        </div>
      </div>
      <section class="panel form-panel" aria-labelledby="book-form-title">
        ${errors._form ? `<div class="form-alert" role="alert">${icon('alert', 20)}<span>${e(errors._form)}</span></div>` : ''}
        <form method="post" action="${action}" class="form-stack" novalidate>
          ${csrfInput(csrfToken)}
          <div class="field${errors.title ? ' field--error' : ''}">
            <label for="title">Título <span class="field-required">obligatorio</span></label>
            <input id="title" name="title" type="text" value="${e(values.title || '')}" maxlength="200" required autocomplete="off" autofocus>
            ${errors.title ? `<p class="field-error">${e(errors.title)}</p>` : ''}
          </div>
          <div class="form-grid">
            <div class="field${errors.author ? ' field--error' : ''}">
              <label for="author">Autoría <span class="field-optional">(opcional)</span></label>
              <input id="author" name="author" type="text" value="${e(values.author || '')}" maxlength="160" autocomplete="off">
              ${errors.author ? `<p class="field-error">${e(errors.author)}</p>` : ''}
            </div>
            <div class="field${errors.category ? ' field--error' : ''}">
              <label for="category">Categoría <span class="field-optional">(opcional)</span></label>
              <input id="category" name="category" type="text" value="${e(values.category || '')}" maxlength="80" autocomplete="off" placeholder="Por ejemplo: Cuidados, Historia, Ensayo">
              ${errors.category ? `<p class="field-error">${e(errors.category)}</p>` : ''}
            </div>
            <div class="field${errors.isbn ? ' field--error' : ''}">
              <label for="isbn">ISBN <span class="field-optional">(opcional)</span></label>
              <input id="isbn" name="isbn" type="text" value="${e(values.isbn || '')}" maxlength="32" autocomplete="off" inputmode="numeric" placeholder="978…">
              ${errors.isbn ? `<p class="field-error">${e(errors.isbn)}</p>` : ''}
            </div>
            <div class="field${errors.total_copies ? ' field--error' : ''}">
              <label for="total_copies">Número total de copias</label>
              <input id="total_copies" name="total_copies" type="number" value="${e(values.total_copies ?? '1')}" min="1" max="1000" step="1" inputmode="numeric" required>
              ${errors.total_copies ? `<p class="field-error">${e(errors.total_copies)}</p>` : `<p class="field-help">${isEdit ? `Actualmente hay ${e(book.loaned_copies)} ${Number(book.loaned_copies) === 1 ? 'copia prestada' : 'copias prestadas'}; el total no puede ser menor.` : 'Entre 1 y 1000 copias.'}</p>`}
            </div>
          </div>
          <div class="field${errors.status ? ' field--error' : ''}">
            <label for="status">Estado de circulación</label>
            <select id="status" name="status" required>
              <option value="available"${status === 'available' ? ' selected' : ''}>Disponible — se puede prestar</option>
              <option value="maintenance"${status === 'maintenance' ? ' selected' : ''}>En mantenimiento — no se puede prestar</option>
              <option value="retired"${status === 'retired' ? ' selected' : ''}>Retirado — fuera de circulación</option>
            </select>
            <p class="field-help">En mantenimiento o retirado no se permiten préstamos nuevos. Las devoluciones de préstamos existentes siempre se pueden registrar.</p>
            ${errors.status ? `<p class="field-error">${e(errors.status)}</p>` : ''}
          </div>
          <div class="form-actions">
            <button type="submit" class="btn btn--primary">${isEdit ? 'Guardar cambios' : `${icon('plus', 18)}Agregar al catálogo`}</button>
            <a class="btn btn--quiet" href="/admin/libros">Cancelar</a>
          </div>
        </form>
      </section>
      ${isEdit ? `<p class="page-footnote">${icon('info', 17)}<span>Las copias disponibles se recalculan como <strong>total − copias prestadas</strong>. El sistema no permite que el total quede por debajo de los préstamos activos.</span></p>` : ''}
    </div>`;

  return layout({
    title,
    user,
    active: 'libros',
    body,
    csrfToken,
    notice,
    error,
    pendingExtensions
  });
}

module.exports = { booksAdminPage, bookFormPage };
