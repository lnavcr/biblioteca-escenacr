'use strict';

const { e, icon, csrfInput, layout } = require('./layout');
const { bookBadge, pluralize } = require('../lib/presentation');

const FILTERS = [
  { key: 'todos', label: 'Todos' },
  { key: 'disponibles', label: 'Disponibles' },
  { key: 'sin-existencias', label: 'Sin existencias' },
  { key: 'mantenimiento', label: 'En mantenimiento' },
  { key: 'retirados', label: 'Retirados' }
];

function catalogHref(filter, query) {
  const params = new URLSearchParams();
  if (query) params.set('q', query);
  if (filter !== 'todos') params.set('estado', filter);
  const search = params.toString();
  return `/catalogo${search ? `?${search}` : ''}`;
}

function catalogPage(options) {
  const {
    user,
    csrfToken,
    books,
    totalBooks,
    query = '',
    statusFilter = 'todos',
    notice = null,
    error = null,
    pendingExtensions = 0
  } = options;
  const isStaff = user.role === 'admin' || user.role === 'librarian';
  const hasFilters = Boolean(query) || statusFilter !== 'todos';

  const filterLinks = FILTERS.map((filter) => {
    const active = filter.key === statusFilter;
    return `<a class="filter-chip${active ? ' is-active' : ''}" href="${e(catalogHref(filter.key, query))}"${active ? ' aria-current="true"' : ''}>${e(filter.label)}</a>`;
  }).join('');

  const cards = books.map((book) => {
    const badge = bookBadge(book);
    const canBorrow = user.role === 'member' && book.status === 'available' && Number(book.available) > 0;
    let action = '';
    if (user.role === 'member') {
      if (canBorrow) {
        action = `
          <form method="post" action="/prestamos" class="book-action-form">
            ${csrfInput(csrfToken)}
            <input type="hidden" name="book_id" value="${e(book.id)}">
            <button type="submit" class="btn btn--primary btn--wide">Solicitar préstamo ${icon('arrow-right', 18)}</button>
          </form>`;
      } else {
        const label = badge.code === 'out'
          ? 'Sin existencias'
          : badge.code === 'maintenance'
            ? 'En mantenimiento'
            : badge.code === 'retired'
              ? 'Título retirado'
              : 'No disponible';
        action = `<button type="button" class="btn btn--disabled btn--wide" disabled>${e(label)}</button>`;
      }
    } else {
      action = `<a class="btn btn--ghost btn--wide" href="/admin/libros/${e(book.id)}/editar">${icon('edit', 17)}Editar libro</a>`;
    }

    return `
      <article class="book-card book-card--${badge.code}" aria-labelledby="book-title-${e(book.id)}">
        <div class="book-card-top">
          <span class="category-tag">${icon('library', 15)}<span>${e(book.category || 'Sin categoría')}</span></span>
          <span class="badge badge--${badge.tone}"><span class="badge-dot" aria-hidden="true"></span>${e(badge.label)}</span>
        </div>
        <div class="book-main">
          <h2 class="book-title" id="book-title-${e(book.id)}">${e(book.title)}</h2>
          <p class="book-author">${book.author ? e(book.author) : '<span class="muted">Autoría no registrada</span>'}</p>
        </div>
        <dl class="book-details">
          <div><dt>ISBN</dt><dd>${book.isbn ? e(book.isbn) : '<span class="muted">No registrado</span>'}</dd></div>
          <div><dt>Categoría</dt><dd>${e(book.category || 'Sin categoría')}</dd></div>
        </dl>
        <div class="copy-panel" aria-label="Disponibilidad de copias">
          <div class="copy-stat"><span class="copy-number">${e(book.total_copies)}</span><span class="copy-label">Total</span></div>
          <div class="copy-stat"><span class="copy-number">${e(book.loaned_copies)}</span><span class="copy-label">Prestados</span></div>
          <div class="copy-stat copy-stat--available"><span class="copy-number">${e(book.available)}</span><span class="copy-label">Disponibles</span></div>
        </div>
        <p class="book-message">${e(badge.message)}</p>
        <div class="book-action">${action}</div>
      </article>`;
  }).join('');

  let content = '';
  if (totalBooks === 0) {
    content = `
      <div class="empty-state">
        <div class="empty-icon">${icon('library', 34)}</div>
        <p class="eyebrow">Primer estante</p>
        <h2>El catálogo está tomando forma</h2>
        <p>${isStaff
          ? 'Agrega el primer libro para que la comunidad pueda descubrirlo y solicitar un préstamo.'
          : 'Muy pronto encontrarás aquí los títulos disponibles de nuestra biblioteca.'}</p>
        ${isStaff ? `<a class="btn btn--primary" href="/admin/libros/nuevo">${icon('plus', 18)}Agregar el primer libro</a>` : ''}
      </div>`;
  } else if (books.length === 0) {
    content = `
      <div class="empty-state">
        <div class="empty-icon">${icon('search', 34)}</div>
        <p class="eyebrow">Sin resultados</p>
        <h2>No encontramos títulos con esos filtros</h2>
        <p>Prueba con otras palabras o vuelve a ver el catálogo completo.</p>
        <a class="btn btn--primary" href="/catalogo">${icon('arrow-left', 18)}Ver todo el catálogo</a>
      </div>`;
  } else {
    content = `<div class="book-grid">${cards}</div>`;
  }

  const summary = query
    ? `${pluralize(books.length, 'resultado')} para «${query}»`
    : hasFilters
      ? `${pluralize(books.length, 'título')} con este filtro`
      : `${pluralize(books.length, 'título')} en el catálogo`;

  const body = `
    <div class="shell page-enter">
      <section class="catalog-hero" aria-labelledby="catalog-heading">
        <div class="catalog-hero-copy">
          <p class="eyebrow eyebrow--light"><span class="eyebrow-line" aria-hidden="true"></span>Catálogo comunitario</p>
          <h1 id="catalog-heading">Un libro puede abrir <em>una puerta.</em></h1>
          <p class="catalog-hero-lead">Explora los títulos del Fondo Carter Johnson Library y consulta al instante cuántas copias están disponibles.</p>
          ${isStaff ? `<div class="button-row"><a class="btn btn--lime" href="/admin/libros/nuevo">${icon('plus', 18)}Agregar libro</a><a class="btn btn--on-dark" href="/admin/libros">Administrar catálogo ${icon('arrow-right', 17)}</a></div>` : ''}
        </div>
        <div class="catalog-hero-art" aria-hidden="true">
          <div class="hero-orbit hero-orbit--one"></div>
          <div class="hero-orbit hero-orbit--two"></div>
          <div class="hero-book-stack">
            <div class="hero-book hero-book--back"></div>
            <div class="hero-book hero-book--middle"></div>
            <div class="hero-book hero-book--front">
              <span class="hero-book-kicker">Colección</span>
              <span class="hero-book-title">Carter<br>Johnson<br>Library</span>
              <span class="hero-book-rule"></span>
            </div>
          </div>
          <div class="hero-count">
            <span class="hero-count-number">${e(totalBooks)}</span>
            <span class="hero-count-label">${totalBooks === 1 ? 'título para descubrir' : 'títulos para descubrir'}</span>
          </div>
        </div>
      </section>

      <section class="catalog-tools" aria-label="Buscar y filtrar el catálogo">
        <form method="get" action="/catalogo" class="search-form" role="search">
          ${statusFilter !== 'todos' ? `<input type="hidden" name="estado" value="${e(statusFilter)}">` : ''}
          <label class="sr-only" for="catalog-search">Buscar en el catálogo</label>
          <div class="search-box">
            ${icon('search', 20)}
            <input id="catalog-search" type="search" name="q" value="${e(query)}" placeholder="Busca por título, autor, ISBN o categoría" maxlength="100" autocomplete="off">
          </div>
          <button type="submit" class="btn btn--secondary">Buscar</button>
          ${hasFilters ? '<a class="btn btn--quiet" href="/catalogo">Limpiar</a>' : ''}
        </form>
        <div class="filter-row">
          <span class="filter-label">Mostrar</span>
          <div class="filter-chips">${filterLinks}</div>
        </div>
      </section>

      <div class="results-bar">
        <p class="results-summary">${e(summary)}</p>
        <p class="results-hint">${icon('info', 16)}<span>La disponibilidad se actualiza con cada préstamo y devolución.</span></p>
      </div>

      ${content}
    </div>`;

  return layout({
    title: 'Catálogo',
    user,
    active: 'catalogo',
    body,
    csrfToken,
    notice,
    error,
    pendingExtensions
  });
}

module.exports = { catalogPage, FILTERS, catalogHref };
