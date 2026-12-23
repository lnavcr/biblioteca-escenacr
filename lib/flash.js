'use strict';

const NOTICES = {
  sesion_cerrada: 'Tu sesión se cerró correctamente.',
  usuario_creado: 'El usuario se creó correctamente.',
  usuario_actualizado: 'Los datos del usuario se actualizaron.',
  usuario_eliminado: 'El usuario se eliminó y su historial de préstamos se conservó.',
  contrasena_actualizada: 'Tu contraseña se actualizó. Las demás sesiones se cerraron.',
  libro_creado: 'El libro se agregó al catálogo.',
  libro_actualizado: 'Los datos del libro se actualizaron.',
  prestamo_creado: 'Préstamo registrado. Ya puedes consultar su fecha de devolución en «Mis préstamos».',
  devolucion_registrada: 'Devolución registrada. La copia vuelve a estar disponible.',
  ampliacion_solicitada: 'Tu solicitud de ampliación fue enviada a la administración.',
  ampliacion_aprobada: 'Ampliación aprobada. La fecha de devolución se extendió 7 días.',
  ampliacion_rechazada: 'La solicitud de ampliación fue rechazada y se registró el motivo.',
  sin_cambios: 'No había cambios que guardar.'
};

const ERRORS = {
  sin_existencias: 'No hay copias disponibles de ese libro en este momento.',
  libro_en_mantenimiento: 'Ese libro está en mantenimiento y no se puede prestar.',
  libro_retirado: 'Ese libro está retirado y no se puede prestar.',
  libro_no_disponible: 'Ese libro no está disponible para préstamo.',
  libro_no_encontrado: 'No encontramos el libro solicitado.',
  libro_invalido: 'La solicitud de préstamo no es válida.',
  prestamo_no_encontrado: 'No encontramos ese préstamo.',
  ya_devuelto: 'Ese préstamo ya fue devuelto.',
  prestamo_cerrado: 'Ese préstamo ya fue devuelto; no se puede modificar.',
  ampliacion_pendiente: 'Ya tienes una solicitud de ampliación pendiente para ese préstamo.',
  ampliacion_ya_aprobada: 'Ese préstamo ya recibió su ampliación.',
  ampliacion_no_permitida: 'No puedes solicitar una ampliación para ese préstamo.',
  motivo_invalido: 'El motivo debe tener entre 5 y 500 caracteres.',
  solicitud_no_pendiente: 'Esa solicitud ya fue revisada o ya no está pendiente.',
  motivo_rechazo_invalido: 'El motivo del rechazo debe tener entre 3 y 500 caracteres.',
  solicitud_no_encontrada: 'No encontramos esa solicitud de ampliación.',
  no_permitido: 'No tienes permiso para realizar esa acción.',
  usuario_no_encontrado: 'No encontramos ese usuario.'
};

function flashFromQuery(query) {
  const noticeCode = query.get('ok');
  const errorCode = query.get('error');
  return {
    notice: noticeCode && Object.prototype.hasOwnProperty.call(NOTICES, noticeCode) ? NOTICES[noticeCode] : null,
    error: errorCode && Object.prototype.hasOwnProperty.call(ERRORS, errorCode) ? ERRORS[errorCode] : null
  };
}

module.exports = { NOTICES, ERRORS, flashFromQuery };
