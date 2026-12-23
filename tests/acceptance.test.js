'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { once } = require('node:events');
const { builtinModules } = require('node:module');
const { DatabaseSync } = require('node:sqlite');
const { PgConnection, toPgPlaceholders } = require('../lib/pg-client');
const { PostgresDatabase } = require('../db');

const ROOT = path.resolve(__dirname, '..');
const DAY_MS = 24 * 60 * 60 * 1000;
const TEST_DIR = path.join(ROOT, '.test-data', `acceptance-${process.pid}-${Date.now()}`);
const DB_PATH = path.join(TEST_DIR, 'library.test.db');
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL || '';
const USE_POSTGRES = TEST_DATABASE_URL.length > 0;
const BASE_ENV = { ...process.env };

delete BASE_ENV.DATABASE_URL;
delete BASE_ENV.TEST_DATABASE_URL;
delete BASE_ENV.DATABASE_PATH;
delete BASE_ENV.ADMIN_PASSWORD;
delete BASE_ENV.ADMIN_USERNAME;
delete BASE_ENV.PORT;
delete BASE_ENV.NODE_ENV;
delete BASE_ENV.COOKIE_SECURE;

const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function withDb(callback) {
  const db = new DatabaseSync(DB_PATH);
  try {
    db.exec('PRAGMA busy_timeout = 5000;');
    return callback(db);
  } finally {
    db.close();
  }
}

let pgDb = null;

async function getPgDb() {
  if (!pgDb) pgDb = new PostgresDatabase(TEST_DATABASE_URL, process.env);
  return pgDb;
}

async function sqlGet(sql, ...params) {
  if (USE_POSTGRES) {
    const rows = (await (await getPgDb()).all(toPgPlaceholders(sql), params));
    return rows[0] ?? null;
  }
  return withDb((db) => db.prepare(sql).get(...params));
}

async function sqlAll(sql, ...params) {
  if (USE_POSTGRES) {
    return (await getPgDb()).all(toPgPlaceholders(sql), params);
  }
  return withDb((db) => db.prepare(sql).all(...params));
}

async function sqlRun(sql, ...params) {
  if (USE_POSTGRES) {
    const result = await (await getPgDb()).run(toPgPlaceholders(sql), params);
    return { changes: result.changes };
  }
  return withDb((db) => db.prepare(sql).run(...params));
}

async function resetPostgresSchema() {
  // Solo debe apuntarse a una base de datos desechable de pruebas.
  const connection = new PgConnection(TEST_DATABASE_URL, { env: process.env });
  await connection.connect();
  try {
    await connection.exec('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
  } finally {
    connection.close();
  }
}

function startServer(port) {
  const env = {
    ...BASE_ENV,
    PORT: String(port),
    HOST: '127.0.0.1',
    DATABASE_PATH: DB_PATH,
    DATABASE_URL: TEST_DATABASE_URL,
    NODE_ENV: 'test',
    COOKIE_SECURE: 'false',
    APP_TIMEZONE: 'America/Costa_Rica',
    LOAN_DAYS: '14',
    EXTENSION_DAYS: '7',
    DUE_SOON_DAYS: '3',
    SESSION_DAYS: '7'
  };
  const child = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  });
  let stdout = '';
  let stderr = '';
  let exited = false;
  child.stdout.on('data', (chunk) => { stdout += chunk.toString('utf8'); });
  child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });
  child.once('exit', () => { exited = true; });
  const exitPromise = once(child, 'exit');
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`El servidor no inició en 12 s.\nSTDOUT:\n${stdout}\nSTDERR:\n${stderr}`));
    }, 12_000);
    const check = () => {
      if (stdout.includes('SBCECR escuchando en http://')) {
        clearTimeout(timer);
        child.stdout.removeListener('data', check);
        resolve();
      }
    };
    child.stdout.on('data', check);
    child.once('exit', (code) => {
      if (!stdout.includes('SBCECR escuchando en http://')) {
        clearTimeout(timer);
        reject(new Error(`El servidor terminó antes de iniciar (código ${code}).\nSTDOUT:\n${stdout}\nSTDERR:\n${stderr}`));
      }
    });
  });
  return {
    child,
    ready,
    exitPromise,
    getLogs: () => ({ stdout, stderr }),
    isExited: () => exited
  };
}

async function stopServer(instance) {
  if (!instance || instance.isExited()) return;
  instance.child.kill();
  const killed = await Promise.race([
    instance.exitPromise.then(() => true),
    sleep(5_000).then(() => false)
  ]);
  if (!killed && !instance.isExited()) {
    instance.child.kill('SIGKILL');
    await Promise.race([instance.exitPromise, sleep(2_000)]);
  }
}

class Browser {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
    this.cookie = null;
    this.csrf = null;
  }

  async request(method, target, { form, headers = {} } = {}) {
    const requestHeaders = { ...headers };
    if (this.cookie) requestHeaders.Cookie = this.cookie;
    const options = {
      method,
      headers: requestHeaders,
      redirect: 'manual',
      signal: AbortSignal.timeout(12_000)
    };
    if (form !== undefined) {
      requestHeaders['Content-Type'] = 'application/x-www-form-urlencoded';
      options.body = form instanceof URLSearchParams ? form.toString() : new URLSearchParams(form).toString();
    }
    const response = await fetch(`${this.baseUrl}${target}`, options);
    const setCookies = typeof response.headers.getSetCookie === 'function'
      ? response.headers.getSetCookie()
      : [response.headers.get('set-cookie')].filter(Boolean);
    for (const cookieHeader of setCookies) {
      const pair = cookieHeader.split(';')[0];
      if (pair.startsWith('escenacr_session=')) {
        const value = pair.slice('escenacr_session='.length);
        this.cookie = value ? pair : null;
      }
    }
    const text = await response.text();
    return {
      status: response.status,
      headers: response.headers,
      location: response.headers.get('location'),
      text
    };
  }

  get(target) {
    return this.request('GET', target);
  }

  post(target, form = {}) {
    return this.request('POST', target, { form });
  }

  postWithCsrf(target, form = {}) {
    return this.request('POST', target, { form: { ...form, _csrf: this.csrf } });
  }
}

function extractCsrf(html) {
  const match = html.match(/name="_csrf" value="([^"]+)"/);
  assert.ok(match, 'La página debe incluir un token CSRF.');
  return match[1];
}

async function loginClient(baseUrl, username, password) {
  const client = new Browser(baseUrl);
  const login = await client.post('/login', { username, password });
  assert.equal(login.status, 303, `Inicio de sesión falló para ${username}: ${login.text.slice(0, 400)}`);
  assert.equal(login.location, '/catalogo');
  assert.ok(client.cookie, 'El inicio de sesión debe entregar una cookie de sesión.');
  const catalog = await client.get('/catalogo');
  assert.equal(catalog.status, 200);
  client.csrf = extractCsrf(catalog.text);
  return client;
}

function getBookCard(html, id) {
  const pattern = new RegExp(`<article class="book-card[^"]*" aria-labelledby="book-title-${id}">[\\s\\S]*?<\\/article>`);
  const match = html.match(pattern);
  assert.ok(match, `No se encontró la tarjeta del libro ${id}.`);
  return match[0];
}

function getCopyCounts(card) {
  const counts = {};
  for (const match of card.matchAll(/<span class="copy-number">(\d+)<\/span><span class="copy-label">(Total|Prestados|Disponibles)<\/span>/g)) {
    counts[match[2]] = Number(match[1]);
  }
  assert.deepEqual(Object.keys(counts).sort(), ['Disponibles', 'Prestados', 'Total']);
  return counts;
}

function dashboardNumbers(html) {
  const read = (variant) => {
    const pattern = new RegExp(`<article class="stat-card stat-card--${variant}">[\\s\\S]*?<strong class="stat-number">(\\d+)</strong>`);
    const match = html.match(pattern);
    assert.ok(match, `No se encontró la tarjeta de estadísticas ${variant}.`);
    return Number(match[1]);
  };
  return {
    titles: read('teal'),
    activeLoans: read('lime'),
    activeUsers: read('gold'),
    pendingExtensions: read('coral')
  };
}

function parseDetails(row) {
  try {
    return JSON.parse(row.details || '{}');
  } catch {
    return {};
  }
}

test('SBCECR · aceptación integral', async (t) => {
  fs.mkdirSync(TEST_DIR, { recursive: true });
  const port = await freePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  let instance = null;
  let admin;
  let librarian;
  let member;
  let librarianId;
  let memberId;
  let book1Id;
  let book2Id;
  let loan1Id;
  let loan2Id;
  let loan3Id;
  let loan4Id;
  let loan5Id;
  const memberUsername = 'miembro.uno';
  const memberPassword = 'MiembroClave123!';
  const librarianUsername = 'biblioteca.uno';
  const librarianPassword = 'BiblioClave123!';
  const newAdminPassword = 'ClaveNueva!2026';
  const memberDisplay = 'Miembro Ejemplo Actualizado';

  t.after(async () => {
    await stopServer(instance);
    if (pgDb) {
      await pgDb.close();
      pgDb = null;
    }
  });

  try {
    if (USE_POSTGRES) await resetPostgresSchema();
    instance = startServer(port);
    await instance.ready;

    await t.test('1. Arranque, esquema, cero dependencias y login accesible', async () => {
      await sleep(80); // deja que el flujo separado de stderr entregue el aviso inicial
      const logs = instance.getLogs();
      const combinedLogs = `${logs.stdout}\n${logs.stderr}`;
      assert.match(combinedLogs, /Se creó la cuenta inicial «admin» con la contraseña predeterminada «admin123»/);
      assert.match(logs.stdout, /SBCECR escuchando en http:\/\/(localhost|127\.0\.0\.1):/);
      assert.match(logs.stderr, /AVISO/);

      const schema = {
        users: ['id', 'username', 'password_hash', 'role', 'display_name', 'email', 'created_at', 'is_deleted', 'deleted_at'],
        books: ['id', 'title', 'author', 'isbn', 'category', 'total_copies', 'available_copies', 'status', 'created_at', 'updated_at'],
        loans: ['id', 'book_id', 'user_id', 'loaned_at', 'due_at', 'returned_at', 'status', 'extension_requested', 'extension_approved', 'extension_reason'],
        sessions: ['id', 'user_id', 'token', 'expires_at'],
        audit_log: ['id', 'actor_user_id', 'action', 'target_type', 'target_id', 'details', 'created_at']
      };
      for (const [table, required] of Object.entries(schema)) {
        const columns = USE_POSTGRES
          ? (await sqlAll(
            "SELECT column_name AS name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ?",
            table
          )).map((column) => column.name)
          : (await sqlAll(`PRAGMA table_info(${table})`)).map((column) => column.name);
        for (const name of required) assert.ok(columns.includes(name), `Falta ${table}.${name}`);
      }
      assert.equal((await sqlGet("SELECT COUNT(*) AS count FROM users WHERE username = 'admin' AND role = 'admin' AND is_deleted = 0")).count, 1);
      const adminRow = (await sqlGet("SELECT password_hash FROM users WHERE username = 'admin'"));
      assert.match(adminRow.password_hash, /^scrypt\$/);
      assert.ok(!adminRow.password_hash.includes('admin123'));

      const packageJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
      assert.equal(packageJson.dependencies, undefined);
      assert.equal(packageJson.devDependencies, undefined);
      const builtins = new Set(builtinModules.map((name) => name.replace(/^node:/, '')));
      const jsFiles = [];
      const walk = (directory) => {
        for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
          if (['.test-data', 'node_modules', '.git'].includes(entry.name)) continue;
          const full = path.join(directory, entry.name);
          if (entry.isDirectory()) walk(full);
          else if (entry.isFile() && entry.name.endsWith('.js')) jsFiles.push(full);
        }
      };
      walk(ROOT);
      for (const file of jsFiles) {
        const content = fs.readFileSync(file, 'utf8');
        for (const match of content.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)) {
          const specifier = match[1];
          const allowed = specifier.startsWith('.') || specifier.startsWith('/') || specifier.startsWith('node:') || builtins.has(specifier);
          assert.ok(allowed, `Dependencia externa inesperada "${specifier}" en ${path.relative(ROOT, file)}`);
        }
      }

      const anonymous = new Browser(baseUrl);
      const loginPage = await anonymous.get('/login');
      assert.equal(loginPage.status, 200);
      assert.match(loginPage.text, /<form method="post" action="\/login"/);
      assert.match(loginPage.text, /Bienvenido de nuevo/);
      assert.match(loginPage.text, /\/static\/logo-escenacr\.jpg/);
      assert.match(loginPage.headers.get('content-security-policy'), /script-src 'none'/);
      assert.equal(loginPage.headers.get('x-frame-options'), 'DENY');
      assert.equal(loginPage.headers.get('x-robots-tag'), 'noindex, nofollow, noarchive');

      const css = await anonymous.get('/static/styles.css');
      assert.equal(css.status, 200);
      assert.match(css.headers.get('content-type'), /text\/css/);
      assert.ok(css.text.length > 10_000);
      const logo = await anonymous.get('/static/logo-escenacr.jpg');
      assert.equal(logo.status, 200);
      assert.equal(logo.headers.get('content-type'), 'image/jpeg');

      const root = await anonymous.get('/');
      assert.equal(root.status, 302);
      assert.equal(root.location, '/login');
      const protectedPage = await anonymous.get('/catalogo');
      assert.equal(protectedPage.status, 303);
      assert.equal(protectedPage.location, '/login?next=%2Fcatalogo');
      const missing = await anonymous.get('/esta-pagina-no-existe');
      assert.equal(missing.status, 404);
      assert.match(missing.text, /No pudimos|estante|Página no encontrada|Esta página|no existe/i);
      assert.ok(!missing.text.includes('at Object.'), 'No debe filtrar trazas de pila.');

      const badUser = await anonymous.post('/login', { username: 'no.existe', password: 'IntentoSeguro123' });
      const badPassword = await anonymous.post('/login', { username: 'admin', password: 'contrasena-mala' });
      assert.equal(badUser.status, 401);
      assert.equal(badPassword.status, 401);
      assert.match(badUser.text, /Usuario o contraseña incorrectos\./);
      assert.match(badPassword.text, /Usuario o contraseña incorrectos\./);
      assert.ok(!badUser.text.includes('IntentoSeguro123'), 'El formulario no debe reenviar la contraseña.');

      admin = await loginClient(baseUrl, 'admin', 'admin123');
      const sessionRow = (await sqlGet('SELECT user_id, token, csrf_token, expires_at FROM sessions ORDER BY id DESC LIMIT 1'));
      assert.equal(sessionRow.csrf_token, admin.csrf);
      assert.ok(sessionRow.expires_at > new Date().toISOString());
      const unsafeNext = await admin.get('/login?next=//evil.example/phishing');
      assert.equal(unsafeNext.status, 303);
      assert.equal(unsafeNext.location, '/catalogo');
    });

    await t.test('2. El admin crea un bibliotecario; el bibliotecario crea un miembro; permisos por rol', async () => {
      const newUserPage = await admin.get('/admin/usuarios/nuevo');
      assert.equal(newUserPage.status, 200);
      assert.match(newUserPage.text, /<option value="librarian"/);
      assert.match(newUserPage.text, /<option value="member"/);
      const adminCreate = await admin.postWithCsrf('/admin/usuarios', {
        username: librarianUsername,
        display_name: 'Biblioteca Uno',
        email: 'biblioteca@example.com',
        role: 'librarian',
        password: librarianPassword,
        confirm_password: librarianPassword
      });
      assert.equal(adminCreate.status, 303);
      assert.match(adminCreate.location, /^\/admin\/usuarios\?ok=usuario_creado/);
      const librarianRow = (await sqlGet('SELECT * FROM users WHERE username = ?', librarianUsername));
      librarianId = librarianRow.id;
      assert.equal(librarianRow.role, 'librarian');
      assert.match(librarianRow.password_hash, /^scrypt\$/);

      const escalation = await admin.postWithCsrf('/admin/usuarios', {
        username: 'admin.dos',
        display_name: 'Admin Dos',
        email: '',
        role: 'admin',
        password: 'OtraClave123!',
        confirm_password: 'OtraClave123!'
      });
      assert.equal(escalation.status, 403);
      assert.equal((await sqlGet("SELECT COUNT(*) AS count FROM users WHERE username = 'admin.dos'")).count, 0);

      librarian = await loginClient(baseUrl, librarianUsername, librarianPassword);
      const librarianNav = await librarian.get('/catalogo');
      assert.match(librarianNav.text, /href="\/admin\/libros"/);
      assert.match(librarianNav.text, /href="\/admin\/prestamos"/);
      assert.ok(!librarianNav.text.includes('href="/admin/solicitudes"'));
      assert.equal((await librarian.get('/admin/solicitudes')).status, 403);
      assert.equal((await librarian.get('/admin')).status, 403);
      assert.equal((await librarian.get('/admin/auditoria')).status, 403);
      assert.equal((await librarian.get('/admin/libros')).status, 200);
      assert.equal((await librarian.get('/admin/prestamos')).status, 200);

      const libNewPage = await librarian.get('/admin/usuarios/nuevo');
      assert.equal(libNewPage.status, 200);
      assert.match(libNewPage.text, /<input type="hidden" name="role" value="member">/);
      assert.ok(!libNewPage.text.includes('<option value="librarian"'));
      const forcedRole = await librarian.postWithCsrf('/admin/usuarios', {
        username: 'intento.librarian',
        display_name: 'Intento',
        email: '',
        role: 'librarian',
        password: 'IntentoClave123!',
        confirm_password: 'IntentoClave123!'
      });
      assert.equal(forcedRole.status, 403);
      assert.equal((await sqlGet("SELECT COUNT(*) AS count FROM users WHERE username = 'intento.librarian'")).count, 0);

      const createMember = await librarian.postWithCsrf('/admin/usuarios', {
        username: memberUsername,
        display_name: 'Miembro Ejemplo',
        email: 'miembro@example.com',
        role: 'member',
        password: memberPassword,
        confirm_password: memberPassword
      });
      assert.equal(createMember.status, 303);
      const memberRow = (await sqlGet('SELECT * FROM users WHERE username = ?', memberUsername));
      memberId = memberRow.id;
      assert.equal(memberRow.role, 'member');

      member = await loginClient(baseUrl, memberUsername, memberPassword);
      const memberCatalog = await member.get('/catalogo');
      assert.equal(memberCatalog.status, 200);
      assert.match(memberCatalog.text, /Mis préstamos/);
      for (const target of ['/admin', '/admin/usuarios', '/admin/libros', '/admin/prestamos', '/admin/solicitudes', '/admin/auditoria']) {
        assert.equal((await member.get(target)).status, 403, `${target} debe estar vedado para member`);
      }
      assert.equal((await member.get('/cuenta')).status, 200);

      assert.equal((await librarian.get(`/admin/usuarios/${memberRow.id}/editar`)).status, 200);
      assert.equal((await librarian.get(`/admin/usuarios/${(await adminRowId())}/editar`)).status, 403);
      assert.equal((await librarian.get(`/admin/usuarios/${(await adminRowId())}/eliminar`)).status, 403);
      assert.equal((await librarian.postWithCsrf(`/admin/usuarios/${(await adminRowId())}/eliminar`, {})).status, 403);
      assert.equal((await sqlGet('SELECT is_deleted FROM users WHERE id = ?', (await adminRowId()))).is_deleted, 0);

      // El administrador edita el miembro (sin tocar su nombre de usuario).
      const editPage = await admin.get(`/admin/usuarios/${memberId}/editar`);
      assert.equal(editPage.status, 200);
      const editMember = await admin.postWithCsrf(`/admin/usuarios/${memberId}/editar`, {
        username: 'no.se.debe.cambiar',
        display_name: memberDisplay,
        email: 'miembro.nuevo@example.com',
        role: 'member'
      });
      assert.equal(editMember.status, 303);
      const updatedMember = (await sqlGet('SELECT username, display_name, email, role FROM users WHERE id = ?', memberId));
      assert.deepEqual({ ...updatedMember }, {
        username: memberUsername,
        display_name: memberDisplay,
        email: 'miembro.nuevo@example.com',
        role: 'member'
      });
      assert.match((await member.get('/catalogo')).text, new RegExp(memberDisplay.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));

      const demoteAdmin = await admin.postWithCsrf(`/admin/usuarios/${(await adminRowId())}/editar`, {
        display_name: 'Administración',
        email: '',
        role: 'member'
      });
      assert.equal(demoteAdmin.status, 403);
      assert.equal((await sqlGet('SELECT role FROM users WHERE id = ?', (await adminRowId()))).role, 'admin');
      const deleteSelf = await admin.get(`/admin/usuarios/${(await adminRowId())}/eliminar`);
      assert.equal(deleteSelf.status, 403);
    });

    async function adminRowId() {
      return (await sqlGet("SELECT id FROM users WHERE username = 'admin'")).id;
    }

    await t.test('3. Libros, catálogo, búsqueda y conteos de copias', async () => {
      const emptyCatalog = await member.get('/catalogo');
      assert.match(emptyCatalog.text, /El catálogo está tomando forma/);
      const newBook = await admin.get('/admin/libros/nuevo');
      assert.equal(newBook.status, 200);

      const invalidBook = await admin.postWithCsrf('/admin/libros', {
        title: '',
        author: '',
        isbn: '',
        category: '',
        total_copies: '0',
        status: 'available'
      });
      assert.equal(invalidBook.status, 400);
      assert.equal((await sqlGet('SELECT COUNT(*) AS count FROM books')).count, 0);

      const create1 = await admin.postWithCsrf('/admin/libros', {
        title: 'Cuidados y comunidad',
        author: 'Carter Johnson',
        isbn: '978-0-306-40615-7',
        category: 'Cuidados',
        total_copies: '2',
        status: 'available'
      });
      assert.equal(create1.status, 303);
      book1Id = (await sqlGet("SELECT id FROM books WHERE title = 'Cuidados y comunidad'")).id;
      const create2 = await admin.postWithCsrf('/admin/libros', {
        title: 'Manual de primeros auxilios',
        author: 'Equipo EscenaCR',
        isbn: '',
        category: 'Salud',
        total_copies: '1',
        status: 'available'
      });
      assert.equal(create2.status, 303);
      book2Id = (await sqlGet("SELECT id FROM books WHERE title = 'Manual de primeros auxilios'")).id;

      const catalog = await member.get('/catalogo');
      assert.equal(catalog.status, 200);
      assert.match(catalog.text, /2 títulos en el catálogo/);
      const card1 = getBookCard(catalog.text, book1Id);
      const card2 = getBookCard(catalog.text, book2Id);
      assert.match(card1, /Cuidados y comunidad/);
      assert.match(card1, /Carter Johnson/);
      assert.match(card1, /978-0-306-40615-7/);
      assert.match(card1, />Cuidados</);
      assert.deepEqual(getCopyCounts(card1), { Total: 2, Prestados: 0, Disponibles: 2 });
      assert.match(card1, /badge--success/);
      assert.match(card1, /Solicitar préstamo/);
      assert.deepEqual(getCopyCounts(card2), { Total: 1, Prestados: 0, Disponibles: 1 });
      assert.ok(!getBookCard((await admin.get('/catalogo')).text, book1Id).includes('Solicitar préstamo'));

      for (const query of ['comunidad', 'carter', '978-0-306', 'cuidados']) {
        const search = await member.get(`/catalogo?q=${encodeURIComponent(query)}`);
        assert.equal(search.status, 200);
        assert.match(search.text, new RegExp(`aria-labelledby="book-title-${book1Id}"`), `Búsqueda sin resultado para ${query}`);
        assert.ok(!search.text.includes(`aria-labelledby="book-title-${book2Id}"`), `La búsqueda ${query} no debe mostrar el otro libro`);
      }
      const searchOther = await member.get('/catalogo?q=salud');
      assert.match(searchOther.text, new RegExp(`aria-labelledby="book-title-${book2Id}"`));
      assert.ok(!searchOther.text.includes(`aria-labelledby="book-title-${book1Id}"`));
      const emptySearch = await member.get('/catalogo?q=palabra-inexistente');
      assert.match(emptySearch.text, /No encontramos títulos con esos filtros/);

      const adminBooks = await admin.get('/admin/libros');
      assert.equal(adminBooks.status, 200);
      assert.match(adminBooks.text, /Cuidados y comunidad/);
      assert.match(adminBooks.text, /Copia[s]? totales/);
      const bookRow = (await sqlGet('SELECT total_copies, available_copies, status FROM books WHERE id = ?', book1Id));
      assert.equal(bookRow.total_copies, 2);
      assert.equal(bookRow.available_copies, 2);
      assert.equal(bookRow.status, 'available');
    });

    await t.test('4. Préstamo del miembro, CSRF, catálogo y panel de préstamos', async () => {
      const before = (await sqlGet('SELECT COUNT(*) AS count FROM loans')).count;
      const noCsrf = await member.post('/prestamos', { book_id: String(book1Id) });
      assert.equal(noCsrf.status, 403);
      const badCsrf = await member.post('/prestamos', { book_id: String(book1Id), _csrf: 'invalido' });
      assert.equal(badCsrf.status, 403);
      assert.equal((await sqlGet('SELECT COUNT(*) AS count FROM loans')).count, before);

      const borrow = await member.postWithCsrf('/prestamos', { book_id: String(book1Id) });
      assert.equal(borrow.status, 303);
      assert.equal(borrow.location, '/mis-prestamos?ok=prestamo_creado');
      const loan = (await sqlGet('SELECT * FROM loans ORDER BY id DESC LIMIT 1'));
      loan1Id = loan.id;
      assert.equal(loan.book_id, book1Id);
      assert.equal(loan.user_id, memberId);
      assert.equal(loan.status, 'active');
      assert.equal(loan.extension_requested, 0);
      assert.equal(loan.extension_approved, 0);
      assert.equal(Date.parse(loan.due_at) - Date.parse(loan.loaned_at), 14 * DAY_MS);
      assert.equal((await sqlGet('SELECT available_copies FROM books WHERE id = ?', book1Id)).available_copies, 1);

      const myLoans = await member.get('/mis-prestamos?ok=prestamo_creado');
      assert.equal(myLoans.status, 200);
      assert.match(myLoans.text, /Cuidados y comunidad/);
      assert.match(myLoans.text, new RegExp(`Préstamo #${loan1Id}`));
      assert.match(myLoans.text, /Solicitar ampliación/);
      assert.match(myLoans.text, /Devolver libro/);
      assert.match(myLoans.text, /Préstamo registrado/);
      const catalog = await member.get('/catalogo');
      const card = getBookCard(catalog.text, book1Id);
      assert.deepEqual(getCopyCounts(card), { Total: 2, Prestados: 1, Disponibles: 1 });
      assert.match(card, /Solicitar préstamo/);
      assert.doesNotMatch(card, /Sin existencias/);

      for (const staffClient of [admin, librarian]) {
        const panel = await staffClient.get('/admin/prestamos');
        assert.equal(panel.status, 200);
        assert.match(panel.text, /Cuidados y comunidad/);
        assert.match(panel.text, new RegExp(memberDisplay.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
        assert.match(panel.text, /Registrar devolución/);
      }
      const staffBorrow = await librarian.postWithCsrf('/prestamos', { book_id: String(book2Id) });
      assert.equal(staffBorrow.status, 403);
      assert.equal((await sqlGet('SELECT COUNT(*) AS count FROM loans WHERE book_id = ?', book2Id)).count, 0);
    });

    await t.test('5. Ampliación: solicitud, rechazo con motivo, nueva solicitud y aprobación +7 días', async () => {
      const tooShort = await member.postWithCsrf(`/prestamos/${loan1Id}/ampliacion`, { reason: 'no' });
      assert.equal(tooShort.status, 303);
      assert.equal(tooShort.location, '/mis-prestamos?error=motivo_invalido');
      assert.equal((await sqlGet('SELECT extension_requested FROM loans WHERE id = ?', loan1Id)).extension_requested, 0);

      const reasonOne = 'Necesito unos días más para terminar de leerlo y compartirlo.';
      const request = await member.postWithCsrf(`/prestamos/${loan1Id}/ampliacion`, { reason: reasonOne });
      assert.equal(request.status, 303);
      assert.equal(request.location, '/mis-prestamos?ok=ampliacion_solicitada');
      let loan = (await sqlGet('SELECT * FROM loans WHERE id = ?', loan1Id));
      assert.equal(loan.extension_requested, 1);
      assert.equal(loan.extension_approved, 0);
      assert.equal(loan.extension_reason, reasonOne);
      assert.ok(loan.extension_requested_at);
      const dueBeforeReview = loan.due_at;

      const pendingMemberPage = await member.get('/mis-prestamos');
      assert.match(pendingMemberPage.text, /Ampliación pendiente de revisión/);
      assert.match(pendingMemberPage.text, new RegExp(reasonOne.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
      assert.ok(!getLoanCard(pendingMemberPage.text, loan1Id).includes('<summary class="btn btn--outline"'));

      const pendingAdminPage = await admin.get('/admin/solicitudes');
      assert.equal(pendingAdminPage.status, 200);
      assert.match(pendingAdminPage.text, new RegExp(reasonOne.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
      assert.match(pendingAdminPage.text, new RegExp(memberDisplay.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
      assert.match(pendingAdminPage.text, /Aprobar y sumar 7 días/);
      assert.match(pendingAdminPage.text, /Rechazar solicitud/);
      const pendingAdminLoans = await admin.get('/admin/prestamos');
      assert.match(pendingAdminLoans.text, /Ampliación pendiente/);
      assert.match(pendingAdminLoans.text, /Revisar solicitud/);
      assert.match((await admin.get('/catalogo')).text, /aria-label="1 solicitudes pendientes"/);

      assert.equal((await librarian.postWithCsrf(`/admin/solicitudes/${loan1Id}/aprobar`, {})).status, 403);
      assert.equal((await member.postWithCsrf(`/admin/solicitudes/${loan1Id}/aprobar`, {})).status, 403);

      const rejectWithoutReason = await admin.postWithCsrf(`/admin/solicitudes/${loan1Id}/rechazar`, { review_note: '' });
      assert.equal(rejectWithoutReason.status, 303);
      assert.equal(rejectWithoutReason.location, '/admin/solicitudes?error=motivo_rechazo_invalido');
      assert.equal((await sqlGet('SELECT extension_requested FROM loans WHERE id = ?', loan1Id)).extension_requested, 1);

      const rejectionReason = 'Hay personas esperando este título.';
      const reject = await admin.postWithCsrf(`/admin/solicitudes/${loan1Id}/rechazar`, { review_note: rejectionReason });
      assert.equal(reject.status, 303);
      assert.equal(reject.location, '/admin/solicitudes?ok=ampliacion_rechazada');
      loan = (await sqlGet('SELECT * FROM loans WHERE id = ?', loan1Id));
      assert.equal(loan.extension_requested, 0);
      assert.equal(loan.extension_approved, 0);
      assert.equal(loan.extension_rejected_reason, rejectionReason);
      assert.equal(loan.due_at, dueBeforeReview);
      assert.equal(loan.extension_reviewed_by, (await adminRowId()));
      assert.ok(loan.extension_reviewed_at);

      const afterReject = await member.get('/mis-prestamos');
      assert.match(afterReject.text, /Tu solicitud anterior fue rechazada/);
      assert.match(afterReject.text, new RegExp(rejectionReason.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
      assert.match(getLoanCard(afterReject.text, loan1Id), /Solicitar ampliación/);
      const resolved = await admin.get('/admin/solicitudes');
      assert.match(resolved.text, /Decisiones recientes/);
      assert.match(resolved.text, new RegExp(rejectionReason.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));

      const reasonTwo = 'Ya casi termino; agradecería una semana adicional.';
      const secondRequest = await member.postWithCsrf(`/prestamos/${loan1Id}/ampliacion`, { reason: reasonTwo });
      assert.equal(secondRequest.status, 303);
      assert.equal(secondRequest.location, '/mis-prestamos?ok=ampliacion_solicitada');
      loan = (await sqlGet('SELECT * FROM loans WHERE id = ?', loan1Id));
      assert.equal(loan.extension_requested, 1);
      assert.equal(loan.extension_approved, 0);
      assert.equal(loan.extension_reason, reasonTwo);
      assert.equal(loan.extension_rejected_reason, null);
      assert.equal(loan.extension_reviewed_at, null);

      const approve = await admin.postWithCsrf(`/admin/solicitudes/${loan1Id}/aprobar`, {});
      assert.equal(approve.status, 303);
      assert.equal(approve.location, '/admin/solicitudes?ok=ampliacion_aprobada');
      loan = (await sqlGet('SELECT * FROM loans WHERE id = ?', loan1Id));
      assert.equal(Date.parse(loan.due_at) - Date.parse(dueBeforeReview), 7 * DAY_MS);
      assert.equal(loan.extension_requested, 0);
      assert.equal(loan.extension_approved, 1);
      assert.equal(loan.extension_reviewed_by, (await adminRowId()));
      assert.ok(loan.extension_reviewed_at);
      assert.equal(loan.status, 'active');

      const afterApprove = await member.get('/mis-prestamos');
      assert.match(afterApprove.text, /Ampliación aprobada/);
      assert.match(afterApprove.text, new RegExp(`Préstamo #${loan1Id}`));
      assert.ok(!getLoanCard(afterApprove.text, loan1Id).includes('<summary class="btn btn--outline"'));
      assert.match((await admin.get('/admin/solicitudes')).text, /No hay solicitudes pendientes/);
      assert.match((await admin.get('/admin/solicitudes')).text, /Decisiones recientes/);

      const approveAgain = await admin.postWithCsrf(`/admin/solicitudes/${loan1Id}/aprobar`, {});
      assert.equal(approveAgain.status, 303);
      assert.equal(approveAgain.location, '/admin/solicitudes?error=solicitud_no_pendiente');
      assert.equal((await sqlGet('SELECT due_at FROM loans WHERE id = ?', loan1Id)).due_at, loan.due_at);
      const repeated = await member.postWithCsrf(`/prestamos/${loan1Id}/ampliacion`, { reason: 'Otra solicitud que no corresponde.' });
      assert.equal(repeated.status, 303);
      assert.equal(repeated.location, '/mis-prestamos?error=ampliacion_ya_aprobada');

      const audit = (await sqlAll("SELECT * FROM audit_log WHERE target_type = 'loan' AND target_id = ? ORDER BY id", loan1Id));
      const actions = audit.map((row) => row.action);
      assert.ok(actions.includes('loan.create'));
      assert.ok(actions.includes('loan.extension_request'));
      assert.ok(actions.includes('loan.extension_reject'));
      assert.ok(actions.includes('loan.extension_approve'));
      const rejectionAudit = audit.find((row) => row.action === 'loan.extension_reject');
      assert.equal(parseDetails(rejectionAudit).rejectionReason, rejectionReason);
      assert.equal(rejectionAudit.actor_user_id, (await adminRowId()));
    });

    function getLoanCard(html, id) {
      const start = html.indexOf(`id="loan-title-${id}"`);
      assert.notEqual(start, -1, `No se encontró el préstamo ${id}.`);
      const articleStart = html.lastIndexOf('<article class="loan-card', start);
      const articleEnd = html.indexOf('</article>', start);
      return html.slice(articleStart, articleEnd + '</article>'.length);
    }

    await t.test('6. Segunda copia, sin existencias, devoluciones y reposición', async () => {
      const secondBorrow = await member.postWithCsrf('/prestamos', { book_id: String(book1Id) });
      assert.equal(secondBorrow.status, 303);
      assert.equal(secondBorrow.location, '/mis-prestamos?ok=prestamo_creado');
      const secondLoan = (await sqlGet('SELECT * FROM loans ORDER BY id DESC LIMIT 1'));
      loan2Id = secondLoan.id;
      assert.equal((await sqlGet('SELECT available_copies FROM books WHERE id = ?', book1Id)).available_copies, 0);

      const outCatalog = await member.get('/catalogo');
      const outCard = getBookCard(outCatalog.text, book1Id);
      assert.deepEqual(getCopyCounts(outCard), { Total: 2, Prestados: 2, Disponibles: 0 });
      assert.match(outCard, /Sin existencias/);
      assert.match(outCard, /disabled/);
      assert.match(outCard, /badge--warning/);
      assert.ok(!outCard.includes('<form method="post" action="/prestamos"'));
      const before = (await sqlGet('SELECT COUNT(*) AS count FROM loans')).count;
      const thirdBorrow = await member.postWithCsrf('/prestamos', { book_id: String(book1Id) });
      assert.equal(thirdBorrow.status, 303);
      assert.equal(thirdBorrow.location, '/catalogo?error=sin_existencias');
      assert.equal((await sqlGet('SELECT COUNT(*) AS count FROM loans')).count, before);
      assert.equal((await sqlGet('SELECT available_copies FROM books WHERE id = ?', book1Id)).available_copies, 0);

      const returnFirst = await member.postWithCsrf(`/prestamos/${loan1Id}/devolver`, {});
      assert.equal(returnFirst.status, 303);
      assert.equal(returnFirst.location, '/mis-prestamos?ok=devolucion_registrada');
      const returned1 = (await sqlGet('SELECT * FROM loans WHERE id = ?', loan1Id));
      assert.equal(returned1.status, 'returned');
      assert.equal(returned1.returned_by, memberId);
      assert.ok(returned1.returned_at);
      assert.equal((await sqlGet('SELECT available_copies FROM books WHERE id = ?', book1Id)).available_copies, 1);
      const afterFirstReturn = await member.get('/mis-prestamos');
      assert.match(afterFirstReturn.text, /Historial de devoluciones/);
      assert.equal((afterFirstReturn.text.match(/Devolver libro/g) || []).length, 1);
      assert.match(afterFirstReturn.text, /Ampliación aprobada/);
      const halfCatalog = await member.get('/catalogo');
      assert.deepEqual(getCopyCounts(getBookCard(halfCatalog.text, book1Id)), { Total: 2, Prestados: 1, Disponibles: 1 });
      assert.match(getBookCard(halfCatalog.text, book1Id), /badge--success/);

      const returnByLibrarian = await librarian.postWithCsrf(`/prestamos/${loan2Id}/devolver`, {});
      assert.equal(returnByLibrarian.status, 303);
      assert.equal(returnByLibrarian.location, '/admin/prestamos?ok=devolucion_registrada');
      const returned2 = (await sqlGet('SELECT * FROM loans WHERE id = ?', loan2Id));
      assert.equal(returned2.status, 'returned');
      assert.equal(returned2.returned_by, librarianId);
      assert.ok(returned2.returned_at);
      assert.equal((await sqlGet('SELECT available_copies FROM books WHERE id = ?', book1Id)).available_copies, 2);
      const twice = await librarian.postWithCsrf(`/prestamos/${loan2Id}/devolver`, {});
      assert.equal(twice.status, 303);
      assert.equal(twice.location, '/admin/prestamos?error=ya_devuelto');
      assert.equal((await sqlGet('SELECT available_copies FROM books WHERE id = ?', book1Id)).available_copies, 2);
      const returnAudits = (await sqlAll("SELECT * FROM audit_log WHERE action = 'loan.return' AND target_id = ?", loan2Id));
      assert.equal(returnAudits.length, 1);
      assert.equal(returnAudits[0].actor_user_id, librarianId);
      assert.equal(parseDetails(returnAudits[0]).returnedByStaff, true);

      const staffHistory = await librarian.get('/admin/prestamos');
      assert.match(staffHistory.text, /Historial de devoluciones/);
      assert.match(staffHistory.text, /Biblioteca Uno/);
      assert.ok(!(await admin.get('/catalogo')).text.includes('class="nav-count"'));
    });

    await t.test('7. Aviso rojo por vencer, vencimiento, mantenimiento, retiro y aforo', async () => {
      const borrow = await member.postWithCsrf('/prestamos', { book_id: String(book1Id) });
      assert.equal(borrow.status, 303);
      loan3Id = (await sqlGet('SELECT id FROM loans ORDER BY id DESC LIMIT 1')).id;

      (await sqlRun('UPDATE loans SET due_at = ? WHERE id = ?', new Date(Date.now() + 2 * DAY_MS).toISOString(), loan3Id));
      const soonPage = await member.get('/mis-prestamos');
      const soonCard = getLoanCard(soonPage.text, loan3Id);
      assert.match(soonCard, /Por vencer/);
      assert.match(soonCard, /Vence en 2 días\./);
      assert.match(soonCard, /loan-card--urgent/);
      assert.match(soonCard, /loan-date--urgent/);
      assert.equal((await sqlGet('SELECT status FROM loans WHERE id = ?', loan3Id)).status, 'active');

      (await sqlRun('UPDATE loans SET due_at = ? WHERE id = ?', new Date(Date.now() - 2 * DAY_MS).toISOString(), loan3Id));
      const overduePage = await member.get('/mis-prestamos');
      const overdueCard = getLoanCard(overduePage.text, loan3Id);
      assert.match(overdueCard, /Vencido/);
      assert.match(overdueCard, /Venció hace 2 días\./);
      assert.match(overdueCard, /loan-card--urgent/);
      assert.match(overdueCard, /loan-card--overdue/);
      assert.equal((await sqlGet('SELECT status FROM loans WHERE id = ?', loan3Id)).status, 'overdue');
      const overdueStaff = await admin.get('/admin/prestamos');
      assert.match(overdueStaff.text, /Vencido/);
      assert.match(overdueStaff.text, /row-urgent/);

      const returnOverdue = await member.postWithCsrf(`/prestamos/${loan3Id}/devolver`, {});
      assert.equal(returnOverdue.status, 303);
      assert.equal(returnOverdue.location, '/mis-prestamos?ok=devolucion_registrada');
      assert.equal((await sqlGet('SELECT status FROM loans WHERE id = ?', loan3Id)).status, 'returned');
      assert.equal((await sqlGet('SELECT available_copies FROM books WHERE id = ?', book1Id)).available_copies, 2);

      const book2Before = (await sqlGet('SELECT * FROM books WHERE id = ?', book2Id));
      const editBook2 = async (status) => admin.postWithCsrf(`/admin/libros/${book2Id}/editar`, {
        title: book2Before.title,
        author: book2Before.author,
        isbn: book2Before.isbn || '',
        category: book2Before.category,
        total_copies: String(book2Before.total_copies),
        status
      });
      assert.equal((await editBook2('maintenance')).status, 303);
      assert.equal((await sqlGet('SELECT status FROM books WHERE id = ?', book2Id)).status, 'maintenance');
      const maintenanceCatalog = await member.get('/catalogo');
      const maintenanceCard = getBookCard(maintenanceCatalog.text, book2Id);
      assert.match(maintenanceCard, /En mantenimiento/);
      assert.match(maintenanceCard, /badge--muted/);
      assert.match(maintenanceCard, /disabled/);
      assert.ok(!maintenanceCard.includes('<form method="post" action="/prestamos"'));
      assert.match(getBookCard((await member.get('/catalogo?estado=mantenimiento')).text, book2Id), /En mantenimiento/);
      const loansBeforeMaintenance = (await sqlGet('SELECT COUNT(*) AS count FROM loans')).count;
      const borrowMaintenance = await member.postWithCsrf('/prestamos', { book_id: String(book2Id) });
      assert.equal(borrowMaintenance.status, 303);
      assert.equal(borrowMaintenance.location, '/catalogo?error=libro_en_mantenimiento');
      assert.equal((await sqlGet('SELECT COUNT(*) AS count FROM loans')).count, loansBeforeMaintenance);

      assert.equal((await editBook2('retired')).status, 303);
      const retiredCatalog = await member.get('/catalogo');
      const retiredCard = getBookCard(retiredCatalog.text, book2Id);
      assert.match(retiredCard, /Retirado/);
      assert.match(retiredCard, /badge--muted/);
      const borrowRetired = await member.postWithCsrf('/prestamos', { book_id: String(book2Id) });
      assert.equal(borrowRetired.status, 303);
      assert.equal(borrowRetired.location, '/catalogo?error=libro_retirado');
      assert.equal((await sqlGet('SELECT COUNT(*) AS count FROM loans WHERE book_id = ?', book2Id)).count, 0);
      const retiredFilter = await member.get('/catalogo?estado=retirados');
      assert.match(getBookCard(retiredFilter.text, book2Id), /Retirado/);
      assert.match((await member.get('/catalogo?estado=mantenimiento')).text, /No encontramos títulos con esos filtros/);
      assert.equal((await editBook2('available')).status, 303);
      assert.equal((await sqlGet('SELECT status FROM books WHERE id = ?', book2Id)).status, 'available');

      const borrow4 = await member.postWithCsrf('/prestamos', { book_id: String(book1Id) });
      assert.equal(borrow4.status, 303);
      loan4Id = (await sqlGet('SELECT id FROM loans ORDER BY id DESC LIMIT 1')).id;
      const borrow5 = await member.postWithCsrf('/prestamos', { book_id: String(book1Id) });
      assert.equal(borrow5.status, 303);
      loan5Id = (await sqlGet('SELECT id FROM loans ORDER BY id DESC LIMIT 1')).id;
      assert.equal((await sqlGet('SELECT available_copies FROM books WHERE id = ?', book1Id)).available_copies, 0);
      const tooFew = await admin.postWithCsrf(`/admin/libros/${book1Id}/editar`, {
        title: 'Cuidados y comunidad',
        author: 'Carter Johnson',
        isbn: '978-0-306-40615-7',
        category: 'Cuidados',
        total_copies: '1',
        status: 'available'
      });
      assert.equal(tooFew.status, 409);
      assert.match(tooFew.text, /No puedes reducir el total a 1/);
      assert.equal((await sqlGet('SELECT total_copies FROM books WHERE id = ?', book1Id)).total_copies, 2);
      assert.equal((await sqlGet('SELECT available_copies FROM books WHERE id = ?', book1Id)).available_copies, 0);

      const return5 = await member.postWithCsrf(`/prestamos/${loan5Id}/devolver`, {});
      assert.equal(return5.status, 303);
      assert.equal((await sqlGet('SELECT available_copies FROM books WHERE id = ?', book1Id)).available_copies, 1);
      assert.equal((await sqlGet('SELECT status FROM loans WHERE id = ?', loan4Id)).status, 'active');
    });

    await t.test('8. Eliminación lógica: listado de eliminados, bloqueo de acceso e historial conservado', async () => {
      assert.equal((await admin.get(`/admin/usuarios/${memberId}/eliminar`)).status, 200);
      const noCsrf = await admin.post(`/admin/usuarios/${memberId}/eliminar`, {});
      assert.equal(noCsrf.status, 403);
      assert.equal((await sqlGet('SELECT is_deleted FROM users WHERE id = ?', memberId)).is_deleted, 0);

      const deletion = await admin.postWithCsrf(`/admin/usuarios/${memberId}/eliminar`, {});
      assert.equal(deletion.status, 303);
      assert.equal(deletion.location, '/admin/usuarios/eliminados?ok=usuario_eliminado');
      const deletedUser = (await sqlGet('SELECT * FROM users WHERE id = ?', memberId));
      assert.equal(deletedUser.is_deleted, 1);
      assert.equal(deletedUser.deleted_by, (await adminRowId()));
      assert.ok(deletedUser.deleted_at);
      assert.equal((await sqlGet('SELECT COUNT(*) AS count FROM sessions WHERE user_id = ?', memberId)).count, 0);
      assert.ok((await sqlGet('SELECT COUNT(*) AS count FROM loans WHERE user_id = ?', memberId)).count >= 5);
      assert.equal((await sqlGet('SELECT user_id FROM loans WHERE id = ?', loan4Id)).user_id, memberId);

      const deletedList = await admin.get('/admin/usuarios/eliminados');
      assert.equal(deletedList.status, 200);
      assert.match(deletedList.text, /Usuarios eliminados/);
      assert.match(deletedList.text, new RegExp(memberUsername.replace('.', '\\.')));
      assert.match(deletedList.text, new RegExp(memberDisplay.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
      assert.match(deletedList.text, /Miembro/);
      assert.match(deletedList.text, /Administración/);
      const deletedDateCell = deletedList.text.match(/data-label="Eliminado">([^<]+)</);
      assert.ok(deletedDateCell && deletedDateCell[1].trim() && deletedDateCell[1].trim() !== '—');
      const deletedByBlock = deletedList.text.slice(deletedList.text.indexOf('data-label="Eliminado por"'));
      assert.match(deletedByBlock, /Administración/);
      assert.match(deletedByBlock, /@admin/);
      const activeList = await admin.get('/admin/usuarios');
      assert.ok(!activeList.text.includes(`@${memberUsername}`));

      const deletedLogin = await new Browser(baseUrl).post('/login', { username: memberUsername, password: memberPassword });
      assert.equal(deletedLogin.status, 401);
      assert.match(deletedLogin.text, /Usuario o contraseña incorrectos\./);
      const staleSession = await member.get('/catalogo');
      assert.equal(staleSession.status, 303);
      assert.equal(staleSession.location, '/login?next=%2Fcatalogo');
      assert.equal((await member.postWithCsrf('/prestamos', { book_id: String(book1Id) })).status, 303);
      assert.equal((await sqlGet("SELECT COUNT(*) AS count FROM loans WHERE user_id = ? AND returned_at IS NULL", memberId)).count, 1);

      const deletedLoanPanel = await librarian.get('/admin/prestamos');
      assert.match(deletedLoanPanel.text, /Cuenta eliminada/);
      assert.match(deletedLoanPanel.text, new RegExp(memberUsername.replace('.', '\\.')));
      const returnForDeleted = await librarian.postWithCsrf(`/prestamos/${loan4Id}/devolver`, {});
      assert.equal(returnForDeleted.status, 303);
      assert.equal(returnForDeleted.location, '/admin/prestamos?ok=devolucion_registrada');
      const preservedLoan = (await sqlGet('SELECT * FROM loans WHERE id = ?', loan4Id));
      assert.equal(preservedLoan.user_id, memberId);
      assert.equal(preservedLoan.status, 'returned');
      assert.equal(preservedLoan.returned_by, librarianId);
      assert.equal((await sqlGet('SELECT available_copies FROM books WHERE id = ?', book1Id)).available_copies, 2);
      assert.equal((await sqlGet('SELECT is_deleted FROM users WHERE id = ?', memberId)).is_deleted, 1);
      assert.equal((await admin.postWithCsrf('/admin/usuarios/1/eliminar', {})).status, 403);
    });

    await t.test('9. Cuenta, cambio de contraseña, estadísticas, auditoría y sesión', async () => {
      const accountPage = await admin.get('/cuenta');
      assert.equal(accountPage.status, 200);
      assert.match(accountPage.text, /Cambiar contraseña/);
      const hashBefore = (await sqlGet("SELECT password_hash FROM users WHERE username = 'admin'")).password_hash;
      const wrongCurrent = await admin.postWithCsrf('/cuenta/contrasena', {
        current_password: 'no-es-la-actual',
        new_password: newAdminPassword,
        confirm_password: newAdminPassword
      });
      assert.equal(wrongCurrent.status, 401);
      assert.match(wrongCurrent.text, /La contraseña actual no es correcta\./);
      assert.equal((await sqlGet("SELECT password_hash FROM users WHERE username = 'admin'")).password_hash, hashBefore);
      const mismatch = await admin.postWithCsrf('/cuenta/contrasena', {
        current_password: 'admin123',
        new_password: newAdminPassword,
        confirm_password: 'otra-cosa-distinta'
      });
      assert.equal(mismatch.status, 400);
      assert.match(mismatch.text, /Las dos contraseñas nuevas no coinciden\./);
      const changed = await admin.postWithCsrf('/cuenta/contrasena', {
        current_password: 'admin123',
        new_password: newAdminPassword,
        confirm_password: newAdminPassword
      });
      assert.equal(changed.status, 303);
      assert.equal(changed.location, '/cuenta?ok=contrasena_actualizada');
      assert.notEqual((await sqlGet("SELECT password_hash FROM users WHERE username = 'admin'")).password_hash, hashBefore);
      assert.equal((await new Browser(baseUrl).post('/login', { username: 'admin', password: 'admin123' })).status, 401);
      const freshAdmin = await loginClient(baseUrl, 'admin', newAdminPassword);
      assert.equal((await freshAdmin.get('/cuenta')).status, 200);

      const logout = await freshAdmin.postWithCsrf('/cerrar-sesion', {});
      assert.equal(logout.status, 303);
      assert.equal(logout.location, '/login?ok=sesion_cerrada');
      assert.equal(freshAdmin.cookie, null);
      const afterLogout = await freshAdmin.get('/catalogo');
      assert.equal(afterLogout.status, 303);
      assert.equal(afterLogout.location, '/login?next=%2Fcatalogo');
      assert.match((await freshAdmin.get(logout.location)).text, /Tu sesión se cerró correctamente\./);

      const statsPage = await admin.get('/admin');
      assert.equal(statsPage.status, 200);
      const stats = dashboardNumbers(statsPage.text);
      const expected = {
        titles: (await sqlGet('SELECT COUNT(*) AS count FROM books')).count,
        activeLoans: (await sqlGet('SELECT COUNT(*) AS count FROM loans WHERE returned_at IS NULL')).count,
        activeUsers: (await sqlGet('SELECT COUNT(*) AS count FROM users WHERE is_deleted = 0')).count,
        pendingExtensions: (await sqlGet('SELECT COUNT(*) AS count FROM loans WHERE extension_requested = 1 AND extension_approved = 0 AND returned_at IS NULL')).count
      };
      assert.deepEqual(stats, expected);
      assert.deepEqual(stats, { titles: 2, activeLoans: 0, activeUsers: 2, pendingExtensions: 0 });
      assert.match(statsPage.text, /3 copias registradas · 3 disponibles ahora/);
      assert.match(statsPage.text, /1 cuenta eliminada/);
      assert.match(statsPage.text, /Movimiento reciente/);

      const auditPage = await admin.get('/admin/auditoria');
      assert.equal(auditPage.status, 200);
      assert.match(auditPage.text, /Registro de auditoría/);
      assert.match(auditPage.text, /Eliminó un usuario/);
      assert.match(auditPage.text, /Aprobó una ampliación/);
      assert.match(auditPage.text, /Rechazó una ampliación/);
      assert.match(auditPage.text, /Cambió su contraseña/);
      assert.match(auditPage.text, /Agregó un libro/);
      assert.match(auditPage.text, /Modificó un libro/);

      const actions = Object.fromEntries(
        (await sqlAll('SELECT action, COUNT(*) AS count FROM audit_log GROUP BY action')).map((row) => [row.action, row.count])
      );
      for (const action of [
        'user.create', 'user.update', 'user.delete', 'user.password_change',
        'book.create', 'book.update', 'loan.create', 'loan.return', 'loan.extension_request',
        'loan.extension_approve', 'loan.extension_reject'
      ]) {
        assert.ok(actions[action] > 0, `Falta auditoría para ${action}`);
      }
      const auditRows = (await sqlAll('SELECT * FROM audit_log'));
      for (const row of auditRows) {
        assert.ok(row.action && row.target_type && row.created_at);
        assert.doesNotThrow(() => JSON.parse(row.details));
      }
      const deleteAudit = (await sqlAll("SELECT * FROM audit_log WHERE action = 'user.delete'"));
      assert.equal(deleteAudit.length, 1);
      assert.equal(deleteAudit[0].actor_user_id, (await adminRowId()));
      assert.equal(parseDetails(deleteAudit[0]).username, memberUsername);
      assert.equal(parseDetails(deleteAudit[0]).role, 'member');
      const createWithActor = (await sqlAll("SELECT * FROM audit_log WHERE action = 'user.create' AND actor_user_id IS NOT NULL ORDER BY id"));
      assert.ok(createWithActor.length >= 2);
      assert.equal(createWithActor[0].actor_user_id, (await adminRowId()));
      assert.equal(createWithActor[1].actor_user_id, librarianId);
      assert.ok(!JSON.stringify(auditRows).includes(memberPassword), 'La auditoría nunca debe guardar contraseñas.');
      assert.ok(!JSON.stringify(auditRows).includes(newAdminPassword));
    });

    await t.test('10. Persistencia tras reiniciar, sin volver a sembrar el administrador', async () => {
      await stopServer(instance);
      instance = startServer(port);
      await instance.ready;
      const logs = instance.getLogs();
      assert.ok(!logs.stdout.includes('Se creó la cuenta inicial'), 'No debe recrear la cuenta admin al reiniciar.');
      assert.equal((await sqlGet("SELECT COUNT(*) AS count FROM users WHERE role = 'admin'")).count, 1);

      const oldLogin = await new Browser(baseUrl).post('/login', { username: 'admin', password: 'admin123' });
      assert.equal(oldLogin.status, 401);
      const currentAdmin = await loginClient(baseUrl, 'admin', newAdminPassword);
      assert.equal((await currentAdmin.get('/admin')).status, 200);
      assert.equal((await currentAdmin.get('/catalogo')).status, 200);
      const persistedUser = (await sqlGet('SELECT username, display_name, is_deleted, deleted_by FROM users WHERE id = ?', memberId));
      assert.equal(persistedUser.username, memberUsername);
      assert.equal(persistedUser.display_name, memberDisplay);
      assert.equal(persistedUser.is_deleted, 1);
      assert.equal(persistedUser.deleted_by, (await adminRowId()));
      assert.deepEqual(getCopyCounts(getBookCard((await currentAdmin.get('/catalogo')).text, book1Id)), { Total: 2, Prestados: 0, Disponibles: 2 });
      assert.equal((await sqlGet('SELECT COUNT(*) AS count FROM loans WHERE returned_at IS NULL')).count, 0);
    });
  } catch (error) {
    if (instance) {
      console.error('Fallo de aceptación. STDOUT del servidor:\n' + instance.getLogs().stdout);
      console.error('STDERR del servidor:\n' + instance.getLogs().stderr);
    }
    throw error;
  }
});
