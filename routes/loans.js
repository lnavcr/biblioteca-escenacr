'use strict';

const { readForm, HttpError, parsePositiveId, singleLine } = require('../lib/http');
const { requireRole, requireCsrf } = require('../lib/guards');
const { writeAudit } = require('../lib/audit');
const { DAY_MS } = require('../lib/presentation');
const { recalculateBookAvailability } = require('../db');
const { myLoansPage, staffLoansPage, extensionRequestsPage } = require('../views/loans');

const MEMBER_LOAN_SELECT = `
  SELECT l.*, b.title AS book_title, b.author AS book_author,
         b.isbn AS book_isbn, b.category AS book_category
  FROM loans l
  JOIN books b ON b.id = l.book_id`;

async function getMyLoans(ctx) {
  const user = requireRole(ctx, ['member']);
  const loans = await ctx.db.all(`${MEMBER_LOAN_SELECT} WHERE l.user_id = ?`, [user.id]);
  loans.sort((left, right) => {
    const leftOpen = !left.returned_at;
    const rightOpen = !right.returned_at;
    if (leftOpen !== rightOpen) return leftOpen ? -1 : 1;
    if (leftOpen) {
      return Date.parse(left.due_at) - Date.parse(right.due_at) || Number(left.id) - Number(right.id);
    }
    return Date.parse(right.returned_at) - Date.parse(left.returned_at) || Number(right.id) - Number(left.id);
  });
  ctx.send(myLoansPage({
    user,
    csrfToken: ctx.csrfToken,
    loans,
    loanDays: ctx.config.loanDays,
    extensionDays: ctx.config.extensionDays,
    dueSoonDays: ctx.config.dueSoonDays,
    now: ctx.now,
    notice: ctx.notice,
    error: ctx.error,
    pendingExtensions: ctx.pendingExtensions,
    timezone: ctx.config.timezone
  }));
}

async function getStaffLoans(ctx) {
  const user = requireRole(ctx, ['admin', 'librarian']);
  const loans = await ctx.db.all(
    `SELECT l.*, b.title AS book_title, b.author AS book_author,
            u.display_name AS member_display_name, u.username AS member_username,
            u.is_deleted AS member_is_deleted,
            rb.display_name AS returned_by_display_name, rb.username AS returned_by_username
     FROM loans l
     JOIN books b ON b.id = l.book_id
     JOIN users u ON u.id = l.user_id
     LEFT JOIN users rb ON rb.id = l.returned_by`
  );
  loans.sort((left, right) => {
    const leftOpen = !left.returned_at;
    const rightOpen = !right.returned_at;
    if (leftOpen !== rightOpen) return leftOpen ? -1 : 1;
    if (leftOpen) {
      return Date.parse(left.due_at) - Date.parse(right.due_at) || Number(left.id) - Number(right.id);
    }
    return Date.parse(right.returned_at) - Date.parse(left.returned_at) || Number(right.id) - Number(left.id);
  });
  ctx.send(staffLoansPage({
    user,
    csrfToken: ctx.csrfToken,
    loans,
    dueSoonDays: ctx.config.dueSoonDays,
    now: ctx.now,
    notice: ctx.notice,
    error: ctx.error,
    pendingExtensions: ctx.pendingExtensions,
    timezone: ctx.config.timezone
  }));
}

async function getExtensionRequests(ctx) {
  const user = requireRole(ctx, ['admin']);
  const [pending, resolved] = await Promise.all([
    ctx.db.all(
      `SELECT l.*, b.title AS book_title, b.author AS book_author,
              u.display_name AS member_display_name, u.username AS member_username,
              u.is_deleted AS member_is_deleted
       FROM loans l
       JOIN books b ON b.id = l.book_id
       JOIN users u ON u.id = l.user_id
       WHERE l.extension_requested = 1
         AND l.extension_approved = 0
         AND l.returned_at IS NULL
       ORDER BY l.extension_requested_at ASC, l.id ASC`
    ),
    ctx.db.all(
      `SELECT l.*, b.title AS book_title, b.author AS book_author,
              u.display_name AS member_display_name, u.username AS member_username,
              r.display_name AS reviewer_display_name, r.username AS reviewer_username
       FROM loans l
       JOIN books b ON b.id = l.book_id
       JOIN users u ON u.id = l.user_id
       LEFT JOIN users r ON r.id = l.extension_reviewed_by
       WHERE l.extension_reviewed_at IS NOT NULL
       ORDER BY l.extension_reviewed_at DESC, l.id DESC
       LIMIT 12`
    )
  ]);
  ctx.send(extensionRequestsPage({
    user,
    csrfToken: ctx.csrfToken,
    pending,
    resolved,
    now: ctx.now,
    extensionDays: ctx.config.extensionDays,
    dueSoonDays: ctx.config.dueSoonDays,
    notice: ctx.notice,
    error: ctx.error,
    pendingExtensions: ctx.pendingExtensions,
    timezone: ctx.config.timezone
  }));
}

async function createLoan(ctx) {
  const user = requireRole(ctx, ['member']);
  const form = await readForm(ctx.req);
  requireCsrf(ctx, form);
  const bookId = parsePositiveId(form.book_id);
  if (!bookId) {
    ctx.redirect('/catalogo?error=libro_invalido');
    return;
  }

  const now = ctx.now;
  const nowIso = now.toISOString();
  const dueAt = new Date(now.getTime() + ctx.config.loanDays * DAY_MS).toISOString();

  const outcome = await ctx.db.transaction(async (tx) => {
    const book = await tx.get('SELECT id, title, status FROM books WHERE id = ?', [bookId]);
    if (!book) return { error: 'libro_no_encontrado' };
    if (book.status === 'maintenance') return { error: 'libro_en_mantenimiento' };
    if (book.status === 'retired') return { error: 'libro_retirado' };

    // La resta condicional es atómica: en PostgreSQL la fila queda bloqueada y
    // el WHERE se reevalúa si otra solicitud llegó primero. En SQLite la
    // transacción BEGIN IMMEDIATE ya serializa a los escritores.
    const claimed = await tx.run(
      `UPDATE books
       SET available_copies = available_copies - 1, updated_at = ?
       WHERE id = ? AND status = 'available' AND available_copies > 0`,
      [nowIso, bookId]
    );
    if (claimed.changes !== 1) {
      const fresh = await tx.get('SELECT status FROM books WHERE id = ?', [bookId]);
      if (!fresh) return { error: 'libro_no_encontrado' };
      if (fresh.status === 'maintenance') return { error: 'libro_en_mantenimiento' };
      if (fresh.status === 'retired') return { error: 'libro_retirado' };
      return { error: 'sin_existencias' };
    }

    const inserted = await tx.get(
      `INSERT INTO loans
        (book_id, user_id, loaned_at, due_at, status, extension_requested, extension_approved)
       VALUES (?, ?, ?, ?, 'active', 0, 0)
       RETURNING id`,
      [bookId, user.id, nowIso, dueAt]
    );
    await recalculateBookAvailability(tx, bookId, now);
    await writeAudit(tx, {
      actorUserId: user.id,
      action: 'loan.create',
      targetType: 'loan',
      targetId: inserted.id,
      details: {
        summary: `Solicitó el préstamo de «${book.title}»; vence el ${dueAt.slice(0, 10)}.`,
        bookId,
        bookTitle: book.title,
        memberUserId: user.id,
        memberUsername: user.username,
        loanedAt: nowIso,
        dueAt,
        loanDays: ctx.config.loanDays
      },
      now: nowIso
    });
    return { ok: true, loanId: inserted.id };
  });

  if (outcome.error) {
    ctx.redirect(`/catalogo?error=${encodeURIComponent(outcome.error)}`);
    return;
  }
  ctx.redirect('/mis-prestamos?ok=prestamo_creado');
}

async function returnLoan(ctx) {
  const actor = ctx.user;
  if (!actor || !['member', 'admin', 'librarian'].includes(actor.role)) {
    throw new HttpError(403, 'Tu rol no puede registrar devoluciones.');
  }
  const form = await readForm(ctx.req);
  requireCsrf(ctx, form);
  const id = parsePositiveId(ctx.params.id);
  if (!id) throw new HttpError(404, 'No encontramos ese préstamo.');
  const now = ctx.now;
  const nowIso = now.toISOString();
  const isStaff = actor.role !== 'member';

  const outcome = await ctx.db.transaction(async (tx) => {
    const loan = await tx.get(
      `SELECT l.*, b.title AS book_title,
              u.username AS member_username, u.display_name AS member_display_name
       FROM loans l
       JOIN books b ON b.id = l.book_id
       JOIN users u ON u.id = l.user_id
       WHERE l.id = ?`,
      [id]
    );
    if (!loan) return { status: 404 };
    if (!isStaff && Number(loan.user_id) !== Number(actor.id)) return { status: 403 };
    if (loan.returned_at) return { error: 'ya_devuelto' };

    const pendingWasCancelled = Number(loan.extension_requested) === 1 && Number(loan.extension_approved) === 0;
    const updated = await tx.run(
      `UPDATE loans
       SET returned_at = ?, status = 'returned', returned_by = ?, extension_requested = 0
       WHERE id = ? AND returned_at IS NULL`,
      [nowIso, actor.id, id]
    );
    if (updated.changes !== 1) return { error: 'ya_devuelto' };

    await recalculateBookAvailability(tx, loan.book_id, now);
    const summary = isStaff
      ? `Registró la devolución de «${loan.book_title}» entregado por ${loan.member_display_name} (@${loan.member_username}).`
      : `Devolvió «${loan.book_title}».`;
    await writeAudit(tx, {
      actorUserId: actor.id,
      action: 'loan.return',
      targetType: 'loan',
      targetId: id,
      details: {
        summary,
        loanId: id,
        bookId: Number(loan.book_id),
        bookTitle: loan.book_title,
        memberUserId: Number(loan.user_id),
        memberUsername: loan.member_username,
        returnedAt: nowIso,
        returnedByStaff: isStaff,
        pendingExtensionCancelled: pendingWasCancelled
      },
      now: nowIso
    });
    return { ok: true };
  });

  if (outcome.status === 404) throw new HttpError(404, 'No encontramos ese préstamo.');
  if (outcome.status === 403) throw new HttpError(403, 'No puedes devolver un préstamo que no te pertenece.');
  const destination = isStaff ? '/admin/prestamos' : '/mis-prestamos';
  if (outcome.error) {
    ctx.redirect(`${destination}?error=${encodeURIComponent(outcome.error)}`);
    return;
  }
  ctx.redirect(`${destination}?ok=devolucion_registrada`);
}

async function requestExtension(ctx) {
  const user = requireRole(ctx, ['member']);
  const form = await readForm(ctx.req);
  requireCsrf(ctx, form);
  const id = parsePositiveId(ctx.params.id);
  if (!id) {
    ctx.redirect('/mis-prestamos?error=prestamo_no_encontrado');
    return;
  }
  const reason = typeof form.reason === 'string'
    ? form.reason.replace(/\r\n/g, '\n').trim()
    : '';
  if (reason.length < 5 || reason.length > 500) {
    ctx.redirect('/mis-prestamos?error=motivo_invalido');
    return;
  }

  const now = ctx.now;
  const nowIso = now.toISOString();
  const outcome = await ctx.db.transaction(async (tx) => {
    const loan = await tx.get(
      `SELECT l.*, b.title AS book_title
       FROM loans l JOIN books b ON b.id = l.book_id
       WHERE l.id = ? AND l.user_id = ?`,
      [id, user.id]
    );
    if (!loan) return { status: 404 };
    if (loan.returned_at) return { error: 'prestamo_cerrado' };
    if (Number(loan.extension_requested) === 1) return { error: 'ampliacion_pendiente' };
    if (Number(loan.extension_approved) === 1) return { error: 'ampliacion_ya_aprobada' };

    const updated = await tx.run(
      `UPDATE loans
       SET extension_requested = 1, extension_reason = ?, extension_requested_at = ?,
           extension_reviewed_at = NULL, extension_reviewed_by = NULL,
           extension_rejected_reason = NULL
       WHERE id = ? AND returned_at IS NULL AND extension_requested = 0 AND extension_approved = 0`,
      [reason, nowIso, id]
    );
    if (updated.changes !== 1) return { error: 'ampliacion_pendiente' };
    await writeAudit(tx, {
      actorUserId: user.id,
      action: 'loan.extension_request',
      targetType: 'loan',
      targetId: id,
      details: {
        summary: `Solicitó una ampliación de ${ctx.config.extensionDays} días para «${loan.book_title}».`,
        loanId: id,
        bookId: Number(loan.book_id),
        bookTitle: loan.book_title,
        memberUsername: user.username,
        reason,
        requestedAt: nowIso,
        extensionDays: ctx.config.extensionDays
      },
      now: nowIso
    });
    return { ok: true };
  });

  if (outcome.status === 404) throw new HttpError(404, 'No encontramos ese préstamo.');
  if (outcome.error) {
    ctx.redirect(`/mis-prestamos?error=${encodeURIComponent(outcome.error)}`);
    return;
  }
  ctx.redirect('/mis-prestamos?ok=ampliacion_solicitada');
}

async function approveExtension(ctx) {
  const actor = requireRole(ctx, ['admin']);
  const form = await readForm(ctx.req);
  requireCsrf(ctx, form);
  const id = parsePositiveId(ctx.params.id);
  if (!id) throw new HttpError(404, 'No encontramos esa solicitud de ampliación.');
  const now = ctx.now;
  const nowIso = now.toISOString();

  const outcome = await ctx.db.transaction(async (tx) => {
    const loan = await tx.get(
      `SELECT l.*, b.title AS book_title,
              u.username AS member_username, u.display_name AS member_display_name
       FROM loans l
       JOIN books b ON b.id = l.book_id
       JOIN users u ON u.id = l.user_id
       WHERE l.id = ?`,
      [id]
    );
    if (!loan) return { status: 404 };
    if (loan.returned_at) return { error: 'prestamo_cerrado' };
    if (Number(loan.extension_requested) !== 1 || Number(loan.extension_approved) === 1) {
      return { error: 'solicitud_no_pendiente' };
    }

    const previousDueAt = loan.due_at;
    const newDueMs = Date.parse(previousDueAt) + ctx.config.extensionDays * DAY_MS;
    const newDueAt = new Date(newDueMs).toISOString();
    const newStatus = newDueMs > now.getTime() ? 'active' : 'overdue';
    const updated = await tx.run(
      `UPDATE loans
       SET due_at = ?, status = ?, extension_requested = 0, extension_approved = 1,
           extension_reviewed_at = ?, extension_reviewed_by = ?
       WHERE id = ? AND returned_at IS NULL AND extension_requested = 1 AND extension_approved = 0`,
      [newDueAt, newStatus, nowIso, actor.id, id]
    );
    if (updated.changes !== 1) return { error: 'solicitud_no_pendiente' };

    await writeAudit(tx, {
      actorUserId: actor.id,
      action: 'loan.extension_approve',
      targetType: 'loan',
      targetId: id,
      details: {
        summary: `Aprobó la ampliación de «${loan.book_title}» para @${loan.member_username}: +${ctx.config.extensionDays} días.`,
        loanId: id,
        bookId: Number(loan.book_id),
        bookTitle: loan.book_title,
        memberUserId: Number(loan.user_id),
        memberUsername: loan.member_username,
        requestReason: loan.extension_reason,
        previousDueAt,
        newDueAt,
        extensionDays: ctx.config.extensionDays,
        reviewedAt: nowIso
      },
      now: nowIso
    });
    return { ok: true };
  });

  if (outcome.status === 404) throw new HttpError(404, 'No encontramos esa solicitud de ampliación.');
  if (outcome.error) {
    ctx.redirect(`/admin/solicitudes?error=${encodeURIComponent(outcome.error)}`);
    return;
  }
  ctx.redirect('/admin/solicitudes?ok=ampliacion_aprobada');
}

async function rejectExtension(ctx) {
  const actor = requireRole(ctx, ['admin']);
  const form = await readForm(ctx.req);
  requireCsrf(ctx, form);
  const id = parsePositiveId(ctx.params.id);
  if (!id) {
    ctx.redirect('/admin/solicitudes?error=solicitud_no_encontrada');
    return;
  }
  const rejectionReason = typeof form.review_note === 'string'
    ? form.review_note.replace(/\r\n/g, '\n').trim()
    : '';
  if (rejectionReason.length < 3 || rejectionReason.length > 500) {
    ctx.redirect('/admin/solicitudes?error=motivo_rechazo_invalido');
    return;
  }

  const now = ctx.now;
  const nowIso = now.toISOString();
  const outcome = await ctx.db.transaction(async (tx) => {
    const loan = await tx.get(
      `SELECT l.*, b.title AS book_title,
              u.username AS member_username, u.display_name AS member_display_name
       FROM loans l
       JOIN books b ON b.id = l.book_id
       JOIN users u ON u.id = l.user_id
       WHERE l.id = ?`,
      [id]
    );
    if (!loan) return { status: 404 };
    if (loan.returned_at) return { error: 'prestamo_cerrado' };
    if (Number(loan.extension_requested) !== 1 || Number(loan.extension_approved) === 1) {
      return { error: 'solicitud_no_pendiente' };
    }
    const updated = await tx.run(
      `UPDATE loans
       SET extension_requested = 0, extension_approved = 0,
           extension_reviewed_at = ?, extension_reviewed_by = ?, extension_rejected_reason = ?
       WHERE id = ? AND returned_at IS NULL AND extension_requested = 1 AND extension_approved = 0`,
      [nowIso, actor.id, rejectionReason, id]
    );
    if (updated.changes !== 1) return { error: 'solicitud_no_pendiente' };
    await writeAudit(tx, {
      actorUserId: actor.id,
      action: 'loan.extension_reject',
      targetType: 'loan',
      targetId: id,
      details: {
        summary: `Rechazó la ampliación de «${loan.book_title}» para @${loan.member_username}. Motivo: «${rejectionReason}».`,
        loanId: id,
        bookId: Number(loan.book_id),
        bookTitle: loan.book_title,
        memberUserId: Number(loan.user_id),
        memberUsername: loan.member_username,
        requestReason: loan.extension_reason,
        rejectionReason,
        reviewedAt: nowIso
      },
      now: nowIso
    });
    return { ok: true };
  });

  if (outcome.status === 404) throw new HttpError(404, 'No encontramos esa solicitud de ampliación.');
  if (outcome.error) {
    ctx.redirect(`/admin/solicitudes?error=${encodeURIComponent(outcome.error)}`);
    return;
  }
  ctx.redirect('/admin/solicitudes?ok=ampliacion_rechazada');
}

module.exports = [
  { method: 'GET', pattern: /^\/mis-prestamos$/, handler: getMyLoans },
  { method: 'POST', pattern: /^\/prestamos$/, handler: createLoan },
  { method: 'POST', pattern: /^\/prestamos\/(?<id>\d+)\/devolver$/, handler: returnLoan },
  { method: 'POST', pattern: /^\/prestamos\/(?<id>\d+)\/ampliacion$/, handler: requestExtension },
  { method: 'GET', pattern: /^\/admin\/prestamos$/, handler: getStaffLoans },
  { method: 'GET', pattern: /^\/admin\/solicitudes$/, handler: getExtensionRequests },
  { method: 'POST', pattern: /^\/admin\/solicitudes\/(?<id>\d+)\/aprobar$/, handler: approveExtension },
  { method: 'POST', pattern: /^\/admin\/solicitudes\/(?<id>\d+)\/rechazar$/, handler: rejectExtension }
];
