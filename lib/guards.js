'use strict';

const { HttpError } = require('./http');
const { verifyCsrf } = require('../auth');

function requireRole(ctx, roles) {
  if (!ctx.user) throw new HttpError(401, 'Tu sesión terminó. Inicia sesión nuevamente.');
  if (!roles.includes(ctx.user.role)) {
    throw new HttpError(403, 'Tu rol no tiene permiso para acceder a esta sección.');
  }
  return ctx.user;
}

function requireCsrf(ctx, form) {
  if (!verifyCsrf(ctx.session, form && form._csrf)) {
    throw new HttpError(403, 'El formulario expiró o la sesión no es válida. Recarga la página e inténtalo de nuevo.');
  }
}

module.exports = { requireRole, requireCsrf };
