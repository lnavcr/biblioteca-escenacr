'use strict';

function isDeleted(user) {
  return Number(user && user.is_deleted) === 1;
}

/** ¿Puede `actor` abrir y guardar la edición de `target`? */
function canEditUser(actor, target) {
  if (!actor || !target || isDeleted(target)) return false;
  if (actor.role === 'admin') return true;
  if (actor.role === 'librarian') return target.role === 'member';
  return false;
}

/** ¿Puede `actor` eliminar lógicamente a `target`? */
function canDeleteUser(actor, target) {
  if (!actor || !target || isDeleted(target)) return false;
  if (actor.role === 'admin') return actor.id !== target.id;
  if (actor.role === 'librarian') return target.role === 'member';
  return false;
}

/**
 * Roles que `actor` puede asignar. Sin `target` es una creación; con `target`
 * es una edición. Un administrador existente nunca se degrada desde la UI.
 */
function roleOptionsFor(actor, target = null) {
  if (!actor) return [];
  if (target) {
    if (!canEditUser(actor, target)) return [];
    if (target.role === 'admin') return ['admin'];
    if (actor.role === 'admin') return ['librarian', 'member'];
    if (actor.role === 'librarian' && target.role === 'member') return ['member'];
    return [];
  }
  if (actor.role === 'admin') return ['librarian', 'member'];
  if (actor.role === 'librarian') return ['member'];
  return [];
}

module.exports = { isDeleted, canEditUser, canDeleteUser, roleOptionsFor };
