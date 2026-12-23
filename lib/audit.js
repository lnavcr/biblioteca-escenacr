'use strict';

/**
 * Inserta una entrada de auditoría usando la conexión o transacción activa.
 * `details` se guarda como JSON; se recomienda incluir un campo `summary`
 * legible para mostrarlo en la interfaz.
 */
async function writeAudit(executor, { actorUserId, action, targetType, targetId, details, now }) {
  await executor.run(
    `INSERT INTO audit_log
      (actor_user_id, action, target_type, target_id, details, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      actorUserId ?? null,
      action,
      targetType,
      targetId ?? null,
      JSON.stringify(details || {}),
      now || new Date().toISOString()
    ]
  );
}

module.exports = { writeAudit };
