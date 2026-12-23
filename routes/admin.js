'use strict';

const { requireRole } = require('../lib/guards');
const { adminDashboardPage, auditPage } = require('../views/admin');

function parseDetails(text) {
  if (!text) return {};
  try {
    const details = JSON.parse(text);
    return details && typeof details === 'object' ? details : {};
  } catch {
    return {};
  }
}

async function getDashboard(ctx) {
  const user = requireRole(ctx, ['admin']);
  const nowIso = ctx.now.toISOString();

  const [bookRow, loanRow, userRow, extensionRow, recentRows] = await Promise.all([
    ctx.db.get(
      `SELECT COUNT(*) AS titles,
              COALESCE(SUM(total_copies), 0) AS total_copies,
              COALESCE(SUM(available_copies), 0) AS available_copies
       FROM books`
    ),
    ctx.db.get(
      `SELECT COUNT(*) AS active_loans,
              COALESCE(SUM(CASE WHEN due_at <= ? THEN 1 ELSE 0 END), 0) AS overdue_loans
       FROM loans WHERE returned_at IS NULL`,
      [nowIso]
    ),
    ctx.db.get(
      `SELECT COUNT(*) AS active_users,
              COALESCE(SUM(CASE WHEN role IN ('admin', 'librarian') THEN 1 ELSE 0 END), 0) AS staff_users,
              (SELECT COUNT(*) FROM users WHERE is_deleted = 1) AS deleted_users
       FROM users WHERE is_deleted = 0`
    ),
    ctx.db.get(
      `SELECT COUNT(*) AS count FROM loans
       WHERE extension_requested = 1 AND extension_approved = 0 AND returned_at IS NULL`
    ),
    ctx.db.all(
      `SELECT a.*, u.display_name AS actor_display_name, u.username AS actor_username
       FROM audit_log a
       LEFT JOIN users u ON u.id = a.actor_user_id
       ORDER BY a.created_at DESC, a.id DESC
       LIMIT 7`
    )
  ]);

  const stats = {
    titles: Number(bookRow.titles),
    total_copies: Number(bookRow.total_copies),
    available_copies: Number(bookRow.available_copies),
    active_loans: Number(loanRow.active_loans),
    overdue_loans: Number(loanRow.overdue_loans),
    active_users: Number(userRow.active_users),
    staff_users: Number(userRow.staff_users),
    deleted_users: Number(userRow.deleted_users),
    pending_extensions: Number(extensionRow.count)
  };
  const recentActivity = recentRows.map((row) => ({
    ...row,
    summary: parseDetails(row.details).summary || ''
  }));

  ctx.send(adminDashboardPage({
    user,
    csrfToken: ctx.csrfToken,
    stats,
    recentActivity,
    notice: ctx.notice,
    error: ctx.error,
    pendingExtensions: ctx.pendingExtensions,
    timezone: ctx.config.timezone
  }));
}

async function getAudit(ctx) {
  const user = requireRole(ctx, ['admin']);
  const totalRow = await ctx.db.get('SELECT COUNT(*) AS count FROM audit_log');
  const rows = await ctx.db.all(
    `SELECT a.*, u.display_name AS actor_display_name, u.username AS actor_username,
            u.is_deleted AS actor_is_deleted
     FROM audit_log a
     LEFT JOIN users u ON u.id = a.actor_user_id
     ORDER BY a.created_at DESC, a.id DESC
     LIMIT 200`
  );
  const entries = rows.map((row) => ({
    ...row,
    summary: parseDetails(row.details).summary || ''
  }));
  ctx.send(auditPage({
    user,
    csrfToken: ctx.csrfToken,
    entries,
    totalCount: Number(totalRow.count),
    shownCount: entries.length,
    notice: ctx.notice,
    error: ctx.error,
    pendingExtensions: ctx.pendingExtensions,
    timezone: ctx.config.timezone
  }));
}

module.exports = [
  { method: 'GET', pattern: /^\/admin$/, handler: getDashboard },
  { method: 'GET', pattern: /^\/admin\/auditoria$/, handler: getAudit }
];
