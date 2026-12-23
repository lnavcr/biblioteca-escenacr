'use strict';

const { readForm, HttpError, parsePositiveId, singleLine } = require('../lib/http');
const { requireRole, requireCsrf } = require('../lib/guards');
const { writeAudit } = require('../lib/audit');
const { bookStatusLabel } = require('../lib/presentation');
const { catalogPage, FILTERS } = require('../views/catalog');
const { booksAdminPage, bookFormPage } = require('../views/books');

const BOOK_STATUSES = ['available', 'maintenance', 'retired'];
const FILTER_KEYS = new Set(FILTERS.map((filter) => filter.key));

function normalizeBookRow(row) {
  const total = Number(row.total_copies);
  const loaned = Number(row.loaned_copies || 0);
  const available = Math.max(0, total - loaned);
  return {
    ...row,
    id: Number(row.id),
    total_copies: total,
    loaned_copies: loaned,
    available_copies: available,
    available
  };
}

const BOOK_SELECT = `
  SELECT b.*,
    (SELECT COUNT(*) FROM loans l
     WHERE l.book_id = b.id AND l.returned_at IS NULL) AS loaned_copies
  FROM books b`;

async function getAllBooks(db) {
  const rows = await db.all(`${BOOK_SELECT} ORDER BY LOWER(b.title) ASC, b.id ASC`);
  return rows.map(normalizeBookRow);
}

async function getBookWithCount(db, id) {
  const row = await db.get(`${BOOK_SELECT} WHERE b.id = ?`, [id]);
  return row ? normalizeBookRow(row) : null;
}

function searchKey(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

async function getCatalog(ctx) {
  const allBooks = await getAllBooks(ctx.db);
  const query = String(ctx.query.get('q') || '').trim().slice(0, 100);
  const requestedFilter = String(ctx.query.get('estado') || 'todos');
  const statusFilter = FILTER_KEYS.has(requestedFilter) ? requestedFilter : 'todos';
  const terms = searchKey(query).split(' ').filter(Boolean);

  const books = allBooks.filter((book) => {
    const matchesSearch = terms.length === 0 || (() => {
      const haystack = searchKey([book.title, book.author, book.isbn, book.category].join(' '));
      return terms.every((term) => haystack.includes(term));
    })();
    if (!matchesSearch) return false;
    if (statusFilter === 'disponibles') return book.status === 'available' && book.available > 0;
    if (statusFilter === 'sin-existencias') return book.status === 'available' && book.available === 0;
    if (statusFilter === 'mantenimiento') return book.status === 'maintenance';
    if (statusFilter === 'retirados') return book.status === 'retired';
    return true;
  });

  ctx.send(catalogPage({
    user: ctx.user,
    csrfToken: ctx.csrfToken,
    books,
    totalBooks: allBooks.length,
    query,
    statusFilter,
    notice: ctx.notice,
    error: ctx.error,
    pendingExtensions: ctx.pendingExtensions
  }));
}

async function getAdminBooks(ctx) {
  requireRole(ctx, ['admin', 'librarian']);
  const books = await getAllBooks(ctx.db);
  ctx.send(booksAdminPage({
    user: ctx.user,
    csrfToken: ctx.csrfToken,
    books,
    notice: ctx.notice,
    error: ctx.error,
    pendingExtensions: ctx.pendingExtensions,
    timezone: ctx.config.timezone
  }));
}

function renderBookForm(ctx, options, status = 200) {
  ctx.send(bookFormPage({
    user: ctx.user,
    csrfToken: ctx.csrfToken,
    mode: options.mode,
    book: options.book || null,
    values: options.values || {},
    errors: options.errors || {},
    notice: ctx.notice,
    error: null,
    pendingExtensions: ctx.pendingExtensions
  }), status);
}

function getNewBook(ctx) {
  requireRole(ctx, ['admin', 'librarian']);
  renderBookForm(ctx, {
    mode: 'create',
    values: { title: '', author: '', isbn: '', category: '', total_copies: '1', status: 'available' }
  });
}

async function getEditBook(ctx) {
  requireRole(ctx, ['admin', 'librarian']);
  const id = parsePositiveId(ctx.params.id);
  if (!id) throw new HttpError(404, 'No encontramos ese libro.');
  const book = await getBookWithCount(ctx.db, id);
  if (!book) throw new HttpError(404, 'No encontramos ese libro.');
  renderBookForm(ctx, {
    mode: 'edit',
    book,
    values: {
      title: book.title,
      author: book.author || '',
      isbn: book.isbn || '',
      category: book.category || '',
      total_copies: String(book.total_copies),
      status: book.status
    }
  });
}

function cleanText(value, maxLength) {
  return singleLine(value, maxLength).replace(/\s+/g, ' ').trim();
}

function validateBookForm(form) {
  const errors = {};
  const title = cleanText(form.title, 200);
  const author = cleanText(form.author, 160);
  const isbn = cleanText(form.isbn, 32);
  const category = cleanText(form.category, 80);
  const totalRaw = singleLine(form.total_copies, 20);
  const status = singleLine(form.status, 20) || 'available';
  const totalCopies = /^\d+$/.test(totalRaw) ? Number(totalRaw) : NaN;

  if (!title) errors.title = 'El título es obligatorio.';
  else if (title.length > 200) errors.title = 'El título admite hasta 200 caracteres.';
  if (author.length > 160) errors.author = 'La autoría admite hasta 160 caracteres.';
  if (isbn.length > 32) errors.isbn = 'El ISBN admite hasta 32 caracteres.';
  if (isbn && !/^[0-9Xx][0-9Xx -]*$/.test(isbn)) {
    errors.isbn = 'El ISBN solo puede incluir números, X, guiones o espacios.';
  }
  if (category.length > 80) errors.category = 'La categoría admite hasta 80 caracteres.';
  if (!Number.isInteger(totalCopies) || totalCopies < 1 || totalCopies > 1000) {
    errors.total_copies = 'El total de copias debe ser un número entero entre 1 y 1000.';
  }
  if (!BOOK_STATUSES.includes(status)) {
    errors.status = 'Elige un estado de circulación válido.';
  }

  return {
    errors,
    values: {
      title,
      author,
      isbn,
      category,
      total_copies: totalRaw,
      status: BOOK_STATUSES.includes(status) ? status : 'available'
    },
    parsed: {
      title,
      author: author || null,
      isbn: isbn || null,
      category: category || null,
      totalCopies,
      status
    }
  };
}

async function createBook(ctx) {
  const actor = requireRole(ctx, ['admin', 'librarian']);
  const form = await readForm(ctx.req);
  requireCsrf(ctx, form);
  const validation = validateBookForm(form);
  if (Object.keys(validation.errors).length > 0) {
    renderBookForm(ctx, { mode: 'create', values: validation.values, errors: validation.errors }, 400);
    return;
  }
  const book = validation.parsed;
  const now = new Date().toISOString();
  const createdId = await ctx.db.transaction(async (tx) => {
    const inserted = await tx.get(
      `INSERT INTO books
        (title, author, isbn, category, total_copies, available_copies, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       RETURNING id`,
      [book.title, book.author, book.isbn, book.category, book.totalCopies, book.totalCopies, book.status, now, now]
    );
    await writeAudit(tx, {
      actorUserId: actor.id,
      action: 'book.create',
      targetType: 'book',
      targetId: inserted.id,
      details: {
        summary: `Agregó «${book.title}» con ${book.totalCopies} ${book.totalCopies === 1 ? 'copia' : 'copias'} y estado ${bookStatusLabel(book.status)}.`,
        title: book.title,
        totalCopies: book.totalCopies,
        status: book.status,
        isbn: book.isbn
      },
      now
    });
    return inserted.id;
  });
  ctx.redirect(`/admin/libros?ok=libro_creado&id=${encodeURIComponent(createdId)}`);
}

async function updateBook(ctx) {
  const actor = requireRole(ctx, ['admin', 'librarian']);
  const form = await readForm(ctx.req);
  requireCsrf(ctx, form);
  const id = parsePositiveId(ctx.params.id);
  if (!id) throw new HttpError(404, 'No encontramos ese libro.');
  const validation = validateBookForm(form);
  if (Object.keys(validation.errors).length > 0) {
    const current = await getBookWithCount(ctx.db, id);
    if (!current) throw new HttpError(404, 'No encontramos ese libro.');
    renderBookForm(ctx, { mode: 'edit', book: current, values: validation.values, errors: validation.errors }, 400);
    return;
  }

  const book = validation.parsed;
  const now = new Date().toISOString();
  const outcome = await ctx.db.transaction(async (tx) => {
    const currentRow = await tx.get('SELECT * FROM books WHERE id = ?', [id]);
    if (!currentRow) return { notFound: true };
    const activeRow = await tx.get(
      'SELECT COUNT(*) AS count FROM loans WHERE book_id = ? AND returned_at IS NULL',
      [id]
    );
    const activeLoans = Number(activeRow.count);
    if (book.totalCopies < activeLoans) return { conflict: true, activeLoans };

    const before = {
      title: currentRow.title,
      author: currentRow.author || null,
      isbn: currentRow.isbn || null,
      category: currentRow.category || null,
      total_copies: Number(currentRow.total_copies),
      status: currentRow.status
    };
    const after = {
      title: book.title,
      author: book.author,
      isbn: book.isbn,
      category: book.category,
      total_copies: book.totalCopies,
      status: book.status
    };
    const fieldLabels = {
      title: 'título',
      author: 'autoría',
      isbn: 'ISBN',
      category: 'categoría',
      total_copies: 'total de copias',
      status: 'estado'
    };
    const changedFields = [];
    const changes = {};
    for (const field of Object.keys(fieldLabels)) {
      if (before[field] !== after[field]) {
        changedFields.push(field);
        changes[field] = { from: before[field], to: after[field] };
      }
    }
    if (changedFields.length === 0) return { unchanged: true };

    const available = book.totalCopies - activeLoans;
    await tx.run(
      `UPDATE books
       SET title = ?, author = ?, isbn = ?, category = ?, total_copies = ?,
           available_copies = ?, status = ?, updated_at = ?
       WHERE id = ?`,
      [book.title, book.author, book.isbn, book.category, book.totalCopies, available, book.status, now, id]
    );
    await writeAudit(tx, {
      actorUserId: actor.id,
      action: 'book.update',
      targetType: 'book',
      targetId: id,
      details: {
        summary: `Modificó «${before.title}»: ${changedFields.map((field) => fieldLabels[field]).join(', ')}.`,
        title: book.title,
        fields: changedFields,
        changes
      },
      now
    });
    return { updated: true };
  });

  if (outcome.notFound) throw new HttpError(404, 'No encontramos ese libro.');
  if (outcome.conflict) {
    const current = await getBookWithCount(ctx.db, id);
    renderBookForm(ctx, {
      mode: 'edit',
      book: current,
      values: validation.values,
      errors: {
        total_copies: `No puedes reducir el total a ${book.totalCopies}: hay ${outcome.activeLoans} ${outcome.activeLoans === 1 ? 'copia prestada' : 'copias prestadas'}. El total debe ser al menos ${outcome.activeLoans}.`
      }
    }, 409);
    return;
  }
  if (outcome.unchanged) {
    ctx.redirect('/admin/libros?ok=sin_cambios');
    return;
  }
  ctx.redirect('/admin/libros?ok=libro_actualizado');
}

module.exports = [
  { method: 'GET', pattern: /^\/catalogo$/, handler: getCatalog },
  { method: 'GET', pattern: /^\/admin\/libros$/, handler: getAdminBooks },
  { method: 'GET', pattern: /^\/admin\/libros\/nuevo$/, handler: getNewBook },
  { method: 'POST', pattern: /^\/admin\/libros$/, handler: createBook },
  { method: 'GET', pattern: /^\/admin\/libros\/(?<id>\d+)\/editar$/, handler: getEditBook },
  { method: 'POST', pattern: /^\/admin\/libros\/(?<id>\d+)\/editar$/, handler: updateBook }
];
