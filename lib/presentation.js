'use strict';

const DAY_MS = 24 * 60 * 60 * 1000;

const ROLE_LABELS = {
  admin: 'Administrador',
  librarian: 'Bibliotecario',
  member: 'Miembro'
};

const BOOK_STATUS_LABELS = {
  available: 'Disponible',
  maintenance: 'En mantenimiento',
  retired: 'Retirado'
};

const LOAN_STATUS_LABELS = {
  active: 'Activo',
  overdue: 'Vencido',
  returned: 'Devuelto'
};

const AUDIT_ACTION_LABELS = {
  'user.create': 'Creó un usuario',
  'user.update': 'Modificó un usuario',
  'user.delete': 'Eliminó un usuario',
  'user.password_change': 'Cambió su contraseña',
  'user.restore_admin': 'Restauró la administración',
  'book.create': 'Agregó un libro',
  'book.update': 'Modificó un libro',
  'loan.create': 'Registró un préstamo',
  'loan.return': 'Registró una devolución',
  'loan.extension_request': 'Solicitó una ampliación',
  'loan.extension_approve': 'Aprobó una ampliación',
  'loan.extension_reject': 'Rechazó una ampliación'
};

const DATE_FORMATTERS = new Map();

function getFormatter(timeZone, options) {
  const key = `${timeZone}|${JSON.stringify(options)}`;
  if (!DATE_FORMATTERS.has(key)) {
    DATE_FORMATTERS.set(key, new Intl.DateTimeFormat('es-CR', { timeZone, ...options }));
  }
  return DATE_FORMATTERS.get(key);
}

function formatDate(value, timeZone) {
  if (!value) return '—';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return getFormatter(timeZone, { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
}

function formatDateTime(value, timeZone) {
  if (!value) return '—';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return getFormatter(timeZone, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).format(date).replace(',', ' ·');
}

function roleLabel(role) {
  return ROLE_LABELS[role] || role;
}

function bookStatusLabel(status) {
  return BOOK_STATUS_LABELS[status] || status;
}

function loanStatusLabel(status) {
  return LOAN_STATUS_LABELS[status] || status;
}

function auditActionLabel(action) {
  return AUDIT_ACTION_LABELS[action] || action;
}

function pluralize(count, singular, plural = `${singular}s`) {
  return `${count} ${Number(count) === 1 ? singular : plural}`;
}

/**
 * Estado visible de un libro. `book.available` es el valor calculado
 * (total_copies - préstamos sin devolver), no una suposición del cliente.
 */
function bookBadge(book) {
  if (book.status === 'maintenance') {
    return {
      code: 'maintenance',
      label: 'En mantenimiento',
      tone: 'muted',
      message: 'No disponible temporalmente. Vuelve a consultarlo pronto.'
    };
  }
  if (book.status === 'retired') {
    return {
      code: 'retired',
      label: 'Retirado',
      tone: 'muted',
      message: 'Este título ya no forma parte de la circulación.'
    };
  }
  if (Number(book.available) <= 0) {
    return {
      code: 'out',
      label: 'Sin existencias',
      tone: 'warning',
      message: 'Todas las copias están prestadas en este momento.'
    };
  }
  return {
    code: 'available',
    label: 'Disponible',
    tone: 'success',
    message: Number(book.available) === 1
      ? 'Hay 1 copia lista para préstamo.'
      : `Hay ${book.available} copias listas para préstamo.`
  };
}

/**
 * Estado de un préstamo aún no devuelto, con la regla de aviso configurable.
 * El tramo "por vencer" se muestra en rojo igual que el vencimiento.
 */
function loanDisplayState(loan, now = new Date(), dueSoonDays = 3) {
  const dueMs = Date.parse(loan.due_at);
  const difference = dueMs - now.getTime();
  if (!Number.isFinite(dueMs)) {
    return { code: 'active', label: 'Activo', detail: '', tone: 'success' };
  }
  if (difference <= 0) {
    const overdueDays = Math.floor(Math.abs(difference) / DAY_MS);
    return {
      code: 'overdue',
      label: 'Vencido',
      detail: overdueDays < 1
        ? 'Venció en las últimas 24 horas.'
        : `Venció hace ${pluralize(overdueDays, 'día')}.`,
      tone: 'danger'
    };
  }
  if (dueSoonDays > 0 && difference < dueSoonDays * DAY_MS) {
    const days = Math.ceil(difference / DAY_MS);
    return {
      code: 'due-soon',
      label: 'Por vencer',
      detail: days < 1 ? 'Vence en menos de 24 horas.' : `Vence en ${pluralize(days, 'día')}.`,
      tone: 'danger'
    };
  }
  return { code: 'active', label: 'Activo', detail: '', tone: 'success' };
}

module.exports = {
  DAY_MS,
  ROLE_LABELS,
  BOOK_STATUS_LABELS,
  LOAN_STATUS_LABELS,
  AUDIT_ACTION_LABELS,
  formatDate,
  formatDateTime,
  roleLabel,
  bookStatusLabel,
  loanStatusLabel,
  auditActionLabel,
  pluralize,
  bookBadge,
  loanDisplayState
};
