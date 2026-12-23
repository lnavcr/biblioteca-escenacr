'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { loadConfig } = require('./config');
const { createDatabase, markOverdueLoans } = require('./db');
const { ensureDefaultAdmin, getSession: loadSession, parseCookies, SESSION_COOKIE, clearSessionCookie } = require('./auth');
const {
  HttpError,
  applySecurityHeaders,
  sendHtml,
  redirect
} = require('./lib/http');
const { flashFromQuery } = require('./lib/flash');
const { errorPage } = require('./views/error');

const authRoutes = require('./routes/auth');
const adminRoutes = require('./routes/admin');
const userRoutes = require('./routes/users');
const bookRoutes = require('./routes/books');
const loanRoutes = require('./routes/loans');

const ROUTES = [...authRoutes, ...adminRoutes, ...userRoutes, ...bookRoutes, ...loanRoutes];
const PUBLIC_DIR = path.join(__dirname, 'public');

function loadStaticAssets() {
  const assets = new Map();
  const files = [
    {
      pathname: '/static/styles.css',
      file: path.join(PUBLIC_DIR, 'styles.css'),
      contentType: 'text/css; charset=utf-8',
      cacheControl: 'public, max-age=300'
    },
    {
      pathname: '/static/logo-escenacr.jpg',
      file: path.join(PUBLIC_DIR, 'logo-escenacr.jpg'),
      contentType: 'image/jpeg',
      cacheControl: 'public, max-age=86400'
    },
    {
      pathname: '/robots.txt',
      body: 'User-agent: *\nDisallow: /\n',
      contentType: 'text/plain; charset=utf-8',
      cacheControl: 'no-store'
    }
  ];
  for (const asset of files) {
    assets.set(asset.pathname, {
      body: asset.body !== undefined ? Buffer.from(asset.body, 'utf8') : fs.readFileSync(asset.file),
      contentType: asset.contentType,
      cacheControl: asset.cacheControl
    });
  }
  return assets;
}

function findRoute(method, pathname) {
  for (const route of ROUTES) {
    if (route.method === method && route.pattern.test(pathname)) return route;
  }
  return null;
}

function methodsForPath(pathname) {
  return [...new Set(ROUTES.filter((route) => route.pattern.test(pathname)).map((route) => route.method))];
}

function buildContext({ req, res, db, config, url, pathname, now, session }) {
  const flash = flashFromQuery(url.searchParams);
  const context = {
    req,
    res,
    db,
    config,
    url,
    pathname,
    query: url.searchParams,
    params: {},
    session: session || null,
    user: session ? session.user : null,
    csrfToken: session ? session.csrfToken : '',
    now,
    notice: flash.notice,
    error: flash.error,
    pendingExtensions: 0,
    redirect(location, status = 303) {
      redirect(res, location, status);
    },
    send(html, status = 200, headers = {}) {
      sendHtml(res, status, html, headers);
    }
  };
  return context;
}

function serveStatic(req, res, pathname, assets, config) {
  if (pathname === '/favicon.ico') {
    redirect(res, '/static/logo-escenacr.jpg', 302);
    return true;
  }
  const asset = assets.get(pathname);
  if (!asset) return false;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.statusCode = 405;
    res.setHeader('Allow', 'GET, HEAD');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('Método no permitido.');
    return true;
  }
  applySecurityHeaders(res);
  res.statusCode = 200;
  res.setHeader('Content-Type', asset.contentType);
  res.setHeader('Content-Length', asset.body.length);
  res.setHeader('Cache-Control', asset.cacheControl);
  res.end(req.method === 'HEAD' ? undefined : asset.body);
  return true;
}

async function handleRequest(req, res, { db, config, assets }) {
  applySecurityHeaders(res);
  let ctx = null;
  try {
    let url;
    try {
      url = new URL(req.url, 'http://localhost');
    } catch {
      throw new HttpError(400, 'La dirección de la solicitud no es válida.');
    }
    let pathname = url.pathname;
    if (pathname.length > 1) pathname = pathname.replace(/\/+$/, '') || '/';

    if (serveStatic(req, res, pathname, assets, config)) return;

    const now = new Date();
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[SESSION_COOKIE] || '';
    const session = await loadSession(db, token, now);
    if (token && !session) {
      res.setHeader('Set-Cookie', clearSessionCookie(req, config));
    }
    ctx = buildContext({ req, res, db, config, url, pathname, now, session });

    if (req.method !== 'GET' && req.method !== 'POST') {
      const allowed = methodsForPath(pathname);
      if (allowed.length === 0) throw new HttpError(404, 'La página que buscas no existe o cambió de dirección.');
      throw new HttpError(405, 'Este método HTTP no está permitido para esta dirección.', {
        headers: { Allow: [...new Set([...allowed, 'GET', 'HEAD'])].join(', ') }
      });
    }

    const route = findRoute(req.method, pathname);
    if (!route) {
      const allowed = methodsForPath(pathname);
      if (allowed.length > 0) {
        throw new HttpError(405, 'Este método HTTP no está permitido para esta dirección.', {
          headers: { Allow: [...new Set([...allowed, 'GET', 'HEAD'])].join(', ') }
        });
      }
      throw new HttpError(404, 'La página que buscas no existe o cambió de dirección.');
    }

    if (route.auth !== false && !ctx.user) {
      const requested = req.method === 'GET' ? `${pathname}${url.search}` : '';
      ctx.redirect(requested ? `/login?next=${encodeURIComponent(requested)}` : '/login');
      return;
    }

    // Mantiene status='overdue' al día aun si nadie ha abierto aún la app hoy.
    await markOverdueLoans(db, now);
    if (ctx.user && ctx.user.role === 'admin') {
      const pending = await db.get(
        `SELECT COUNT(*) AS count FROM loans
         WHERE extension_requested = 1 AND extension_approved = 0 AND returned_at IS NULL`
      );
      ctx.pendingExtensions = Number(pending.count);
    }

    const match = route.pattern.exec(pathname);
    ctx.params = match && match.groups ? match.groups : {};
    await route.handler(ctx);
  } catch (error) {
    await sendErrorResponse({ req, res, config, ctx, error });
  }
}

async function sendErrorResponse({ req, res, config, ctx, error }) {
  if (res.writableEnded) return;
  if (res.headersSent) {
    res.destroy();
    return;
  }
  const isHttpError = error instanceof HttpError;
  let status = isHttpError ? error.status : 500;
  if (!Number.isInteger(status) || status < 400 || status > 599) status = 500;
  if (status >= 500) {
    console.error(`[ERROR] ${req.method} ${req.url || ''}:`, error && error.stack ? error.stack : error);
  }
  const headers = isHttpError ? error.headers || {} : {};
  let html;
  try {
    html = errorPage({
      status,
      title: null,
      message: isHttpError && status < 500 ? error.message : null,
      user: ctx ? ctx.user : null,
      csrfToken: ctx ? ctx.csrfToken : '',
      pendingExtensions: ctx ? ctx.pendingExtensions : 0
    });
  } catch (renderError) {
    console.error('[ERROR] No se pudo renderizar la página de error:', renderError);
    res.statusCode = status;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('Ocurrió un problema al procesar la solicitud.');
    return;
  }
  try {
    sendHtml(res, status, html, headers);
  } catch (sendError) {
    console.error('[ERROR] No se pudo enviar la respuesta de error:', sendError);
    if (!res.writableEnded) res.destroy();
  }
}

function createHttpServer({ db, config }) {
  const assets = loadStaticAssets();
  const server = http.createServer((req, res) => {
    handleRequest(req, res, { db, config, assets }).catch((error) => {
      console.error('[ERROR] Fallo no controlado en la solicitud:', error);
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end('Ocurrió un problema interno.');
      } else if (!res.writableEnded) {
        res.destroy();
      }
    });
  });
  server.requestTimeout = 30_000;
  server.headersTimeout = 15_000;
  server.keepAliveTimeout = 5_000;
  return server;
}

async function start() {
  const config = loadConfig();
  let db = null;
  let server = null;
  try {
    db = await createDatabase(config);
    const seed = await ensureDefaultAdmin(db, config);
    server = createHttpServer({ db, config });
    await new Promise((resolve, reject) => {
      const onError = (error) => {
        server.removeListener('listening', onListening);
        reject(error);
      };
      const onListening = () => {
        server.removeListener('error', onError);
        resolve();
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(config.port, config.host);
    });

    const address = server.address();
    const port = address && typeof address === 'object' ? address.port : config.port;
    const shownHost = ['0.0.0.0', '::'].includes(config.host) ? 'localhost' : config.host;

    console.log(`[OK] Base de datos: ${db.engine === 'sqlite' ? `SQLite local (${config.databasePath})` : 'PostgreSQL (DATABASE_URL)'}.`);
    if (seed.created) {
      if (seed.restored) {
        console.warn(`[AVISO] No había administradores activos. Se restauró la cuenta «${seed.username}» con la contraseña configurada.`);
      } else if (config.adminUsesDefaultPassword) {
        console.warn(`[AVISO] Se creó la cuenta inicial «${config.adminUsername}» con la contraseña predeterminada «admin123». Inicia sesión y cámbiala en «Mi cuenta» antes de publicar la biblioteca.`);
      } else {
        console.log(`[OK] Cuenta administrativa inicial «${seed.username}» creada con la contraseña de ADMIN_PASSWORD.`);
      }
    }
    console.log(`[OK] SBCECR escuchando en http://${shownHost}:${port} (interfaz ${config.host}:${port}).`);

    let shuttingDown = false;
    const shutdown = (signal) => {
      if (shuttingDown) return;
      shuttingDown = true;
      console.log(`\n[${signal}] Cerrando la biblioteca…`);
      const force = setTimeout(() => {
        if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      }, 2500);
      force.unref();
      server.close(() => {
        clearTimeout(force);
        db.close().then(() => process.exit(0), () => process.exit(1));
      });
    };
    process.once('SIGINT', () => shutdown('SIGINT'));
    process.once('SIGTERM', () => shutdown('SIGTERM'));
    return { server, db, config, port };
  } catch (error) {
    if (server) {
      try { server.close(); } catch { /* sin efecto */ }
    }
    if (db) await db.close().catch(() => {});
    throw error;
  }
}

if (require.main === module) {
  start().catch((error) => {
    console.error(`[ERROR] No se pudo iniciar SBCECR: ${error.message}`);
    if (process.env.DEBUG === '1' && error.stack) console.error(error.stack);
    process.exitCode = 1;
  });
}

module.exports = { start, createHttpServer, ROUTES };
