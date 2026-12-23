'use strict';

const { e, icon, layout } = require('./layout');

const ERROR_CONTENT = {
  400: {
    eyebrow: 'Solicitud no válida',
    title: 'No pudimos entender la solicitud',
    message: 'Revisa la dirección o vuelve a intentarlo desde la aplicación.'
  },
  403: {
    eyebrow: 'Acceso restringido',
    title: 'Esta puerta no es para tu rol',
    message: 'No tienes permiso para realizar esta acción. Si crees que es un error, consulta con la administración de la biblioteca.'
  },
  404: {
    eyebrow: 'Página no encontrada',
    title: 'Parece que este estante está vacío',
    message: 'La dirección no existe o el contenido que buscas ya no está disponible.'
  },
  405: {
    eyebrow: 'Método no permitido',
    title: 'Así no se puede abrir esta página',
    message: 'Vuelve a la aplicación y utiliza los botones y formularios disponibles.'
  },
  409: {
    eyebrow: 'Conflicto con el estado actual',
    title: 'Algo cambió mientras trabajabas',
    message: 'La operación no se puede completar con los datos actuales. Recarga la página y vuelve a intentarlo.'
  },
  413: {
    eyebrow: 'Contenido demasiado grande',
    title: 'El formulario no cabe por aquí',
    message: 'Reduce la cantidad de texto e inténtalo de nuevo.'
  },
  415: {
    eyebrow: 'Formato no admitido',
    title: 'No pudimos leer el formulario',
    message: 'Regresa a la página anterior y envíalo con el botón del formulario.'
  },
  500: {
    eyebrow: 'Algo salió mal',
    title: 'Se nos cayó un libro del estante',
    message: 'Tuvimos un problema interno. Inténtalo de nuevo en unos momentos; si continúa, avisa a la administración.'
  }
};

function errorPage({ status = 500, title = null, message = null, user = null, csrfToken = '', notice = null, error = null, pendingExtensions = 0 }) {
  const fallback = ERROR_CONTENT[status] || ERROR_CONTENT[500];
  const content = {
    eyebrow: fallback.eyebrow,
    title: title || fallback.title,
    message: message || fallback.message
  };
  const primaryHref = user ? '/catalogo' : '/login';
  const primaryLabel = user ? 'Volver al catálogo' : 'Ir al inicio de sesión';
  const body = `
    <div class="shell error-shell">
      <section class="error-panel" aria-labelledby="error-title">
        <div class="error-code" aria-hidden="true">${e(status)}</div>
        <div class="error-art" aria-hidden="true">${icon(status === 403 ? 'shield' : status === 404 ? 'book-open' : 'alert', 44)}</div>
        <p class="eyebrow">${e(content.eyebrow)}</p>
        <h1 id="error-title">${e(content.title)}</h1>
        <p class="error-message">${e(content.message)}</p>
        <div class="button-row button-row--center">
          <a class="btn btn--primary" href="${primaryHref}">${icon('arrow-left', 18)}${primaryLabel}</a>
          ${user ? '<a class="btn btn--ghost" href="/cuenta">Mi cuenta</a>' : ''}
        </div>
      </section>
    </div>`;

  return layout({
    title: `${e(content.eyebrow)}`,
    user,
    active: null,
    body,
    csrfToken,
    notice,
    error,
    pendingExtensions,
    mainClass: 'main--error'
  });
}

module.exports = { errorPage, ERROR_CONTENT };
