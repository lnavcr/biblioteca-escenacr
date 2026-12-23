'use strict';

/**
 * Cliente PostgreSQL mínimo, sin dependencias externas.
 *
 * Implementa el protocolo de mensajes v3 sobre node:net/node:tls, con
 * autenticación trust, password, MD5 y SCRAM-SHA-256. Las consultas usan el
 * protocolo extendido (Parse/Bind/Describe/Execute/Sync) y todos los valores
 * viajan como texto, por lo que no se interpolan en el SQL.
 *
 * No pretende reemplazar a un driver completo: cubre las funciones que usa
 * SBCECR. Los tipos de texto se conservan como string; los enteros y booleanos
 * se convierten a number/boolean.
 */

const net = require('node:net');
const tls = require('node:tls');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const CONNECT_TIMEOUT_MS = 15_000;
const QUERY_TIMEOUT_MS = 25_000;
const MAX_MESSAGE_BYTES = 64 * 1024 * 1024;
const INT_OIDS = new Set([20, 21, 23, 26]);

function i16(value) {
  const buffer = Buffer.allocUnsafe(2);
  buffer.writeInt16BE(value, 0);
  return buffer;
}

function i32(value) {
  const buffer = Buffer.allocUnsafe(4);
  buffer.writeInt32BE(value, 0);
  return buffer;
}

function cstring(value) {
  return Buffer.from(`${value}\0`, 'utf8');
}

function frame(type, body) {
  const output = Buffer.allocUnsafe(5 + body.length);
  output[0] = type.charCodeAt(0);
  output.writeInt32BE(body.length + 4, 1);
  body.copy(output, 5);
  return output;
}

function parseErrorFields(body) {
  const fields = {};
  let position = 0;
  while (position < body.length && body[position] !== 0) {
    const code = String.fromCharCode(body[position]);
    const end = body.indexOf(0, position + 1);
    if (end === -1) break;
    fields[code] = body.toString('utf8', position + 1, end);
    position = end + 1;
  }
  return fields;
}

function postgresError(fields, connectionError = false) {
  const error = new Error(fields.M || 'PostgreSQL devolvió un error.');
  error.name = 'PostgresError';
  error.code = fields.C || 'PG_ERROR';
  error.severity = fields.S || fields.V || null;
  error.detail = fields.D || null;
  error.hint = fields.H || null;
  error.connectionError = connectionError;
  return error;
}

function readOneByte(socket, timeoutMs) {
  return new Promise((resolve, reject) => {
    let buffer = Buffer.alloc(0);
    let settled = false;

    function cleanup() {
      clearTimeout(timer);
      socket.removeListener('data', onData);
      socket.removeListener('error', onError);
      socket.removeListener('end', onEnd);
      socket.removeListener('close', onClose);
    }

    function finish(error, value) {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) reject(error);
      else resolve(value);
    }

    function onData(chunk) {
      buffer = Buffer.concat([buffer, chunk]);
      if (buffer.length === 0) return;
      socket.pause();
      if (buffer.length > 1) socket.unshift(buffer.subarray(1));
      finish(null, buffer[0]);
    }

    function onError(error) {
      finish(error);
    }

    function onEnd() {
      finish(new Error('PostgreSQL cerró la conexión antes de responder.'));
    }

    function onClose() {
      finish(new Error('PostgreSQL cerró la conexión antes de responder.'));
    }

    const timer = setTimeout(() => {
      finish(new Error('Tiempo de espera agotado al conectar con PostgreSQL.'));
    }, timeoutMs);

    socket.on('data', onData);
    socket.once('error', onError);
    socket.once('end', onEnd);
    socket.once('close', onClose);
  });
}

class MessageReader {
  constructor(socket) {
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
    this.waiters = [];
    this.failure = null;
    this._onData = (chunk) => {
      if (this.failure) return;
      this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : chunk;
      this._flush();
    };
    this._onError = (error) => this._fail(error);
    this._onClose = () => this._fail(new Error('La conexión con PostgreSQL se cerró.'));
    socket.on('data', this._onData);
    socket.on('error', this._onError);
    socket.on('close', this._onClose);
  }

  _take() {
    if (this.buffer.length < 5) return null;
    const type = String.fromCharCode(this.buffer[0]);
    const length = this.buffer.readInt32BE(1);
    if (length < 4 || length > MAX_MESSAGE_BYTES) {
      throw new Error(`Mensaje de PostgreSQL con longitud inválida (${length}).`);
    }
    const total = length + 1;
    if (this.buffer.length < total) return null;
    const message = this.buffer.subarray(0, total);
    this.buffer = this.buffer.subarray(total);
    return { type, body: message.subarray(5) };
  }

  _flush() {
    try {
      while (this.waiters.length > 0) {
        const message = this._take();
        if (!message) break;
        const waiter = this.waiters.shift();
        clearTimeout(waiter.timer);
        waiter.resolve(message);
      }
    } catch (error) {
      this._fail(error);
    }
  }

  _fail(error) {
    if (this.failure) return;
    const failure = error instanceof Error ? error : new Error(String(error));
    failure.connectionError = true;
    this.failure = failure;
    const waiters = this.waiters.splice(0);
    for (const waiter of waiters) {
      clearTimeout(waiter.timer);
      waiter.reject(failure);
    }
    try {
      this.socket.destroy();
    } catch {
      // La conexión ya estaba cerrada.
    }
  }

  read(timeoutMs = QUERY_TIMEOUT_MS) {
    if (this.failure) return Promise.reject(this.failure);
    try {
      const message = this._take();
      if (message) return Promise.resolve(message);
    } catch (error) {
      this._fail(error);
      return Promise.reject(this.failure);
    }

    return new Promise((resolve, reject) => {
      const waiter = { resolve, reject, timer: null };
      waiter.timer = setTimeout(() => {
        const index = this.waiters.indexOf(waiter);
        if (index !== -1) this.waiters.splice(index, 1);
        this._fail(new Error('Tiempo de espera agotado esperando una respuesta de PostgreSQL.'));
      }, timeoutMs);
      this.waiters.push(waiter);
    });
  }

  detach() {
    this.socket.removeListener('data', this._onData);
    this.socket.removeListener('error', this._onError);
    this.socket.removeListener('close', this._onClose);
  }
}

function decodeConnectionPart(value, label) {
  try {
    return decodeURIComponent(value);
  } catch {
    throw new Error(`La parte "${label}" de DATABASE_URL no está codificada correctamente.`);
  }
}

function parseConnectionOptions(connectionString, env = process.env) {
  let url;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error('DATABASE_URL no es una URL válida.');
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
    throw new Error('DATABASE_URL debe comenzar con postgres:// o postgresql://.');
  }

  const host = (url.searchParams.get('host') || url.hostname).replace(/^\[|\]$/g, '');
  const port = Number(url.port || 5432);
  const user = decodeConnectionPart(url.username, 'usuario');
  const password = decodeConnectionPart(url.password, 'contraseña');
  const database = decodeConnectionPart(url.pathname.replace(/^\/+/, ''), 'base de datos') || user;

  if (!host) throw new Error('DATABASE_URL no incluye el servidor.');
  if (!user) throw new Error('DATABASE_URL no incluye el usuario.');
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('DATABASE_URL incluye un puerto inválido.');
  }

  const localHost = ['localhost', '127.0.0.1', '::1'].includes(host);
  let sslmode = (url.searchParams.get('sslmode') || env.PGSSLMODE || '').toLowerCase();
  if (!sslmode) {
    sslmode = localHost ? 'disable' : (url.searchParams.get('ssl') === 'true' ? 'require' : 'prefer');
  }
  if (sslmode === 'no-verify') sslmode = 'require';
  if (sslmode === 'allow') sslmode = 'prefer';
  if (!['disable', 'prefer', 'require', 'verify-ca', 'verify-full'].includes(sslmode)) {
    throw new Error(`sslmode="${sslmode}" no está soportado. Usa disable, prefer, require, verify-ca o verify-full.`);
  }

  const rootCertPath = url.searchParams.get('sslrootcert') || env.PGSSLROOTCERT || null;
  let rootCert = null;
  if (rootCertPath && ['verify-ca', 'verify-full', 'require'].includes(sslmode)) {
    try {
      rootCert = fs.readFileSync(path.resolve(rootCertPath));
    } catch {
      throw new Error(`No se pudo leer el certificado raíz de PostgreSQL: ${rootCertPath}`);
    }
  }

  return { host, port, user, password, database, sslmode, rootCert };
}

function openSocket(host, port, timeoutMs) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host, port });
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      socket.destroy();
      reject(new Error(`Tiempo de espera agotado al conectar con PostgreSQL en ${host}:${port}.`));
    }, timeoutMs);

    function onError(error) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error);
    }

    socket.once('error', onError);
    socket.once('connect', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.removeListener('error', onError);
      socket.setNoDelay(true);
      socket.setKeepAlive(true, 30_000);
      resolve(socket);
    });
  });
}

function upgradeToTls(rawSocket, options, timeoutMs) {
  return new Promise((resolve, reject) => {
    const verify = options.sslmode === 'verify-ca' || options.sslmode === 'verify-full';
    const tlsOptions = {
      socket: rawSocket,
      host: options.host,
      rejectUnauthorized: verify
    };
    if (!net.isIP(options.host)) tlsOptions.servername = options.host;
    if (options.rootCert) tlsOptions.ca = options.rootCert;
    if (options.sslmode === 'verify-ca') tlsOptions.checkServerIdentity = () => undefined;

    let settled = false;
    const tlsSocket = tls.connect(tlsOptions);
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      tlsSocket.destroy();
      reject(new Error('Tiempo de espera agotado durante el handshake TLS con PostgreSQL.'));
    }, timeoutMs);

    tlsSocket.once('secureConnect', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(tlsSocket);
    });
    tlsSocket.once('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error);
    });
  });
}

function parseScramAttributes(text) {
  const values = {};
  for (const part of text.split(',')) {
    const separator = part.indexOf('=');
    if (separator < 1) throw new Error('Respuesta SCRAM inválida de PostgreSQL.');
    values[part.slice(0, separator)] = part.slice(separator + 1);
  }
  return values;
}

function hmacSha256(key, text) {
  return crypto.createHmac('sha256', key).update(text, 'utf8').digest();
}

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest();
}

function xorBuffers(left, right) {
  const output = Buffer.allocUnsafe(left.length);
  for (let i = 0; i < left.length; i += 1) output[i] = left[i] ^ right[i];
  return output;
}

function formatParameter(value) {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'bigint') return String(value);
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (value instanceof Date) return value.toISOString();
  throw new TypeError(`Tipo de parámetro no soportado para PostgreSQL: ${typeof value}`);
}

function toPgPlaceholders(sql) {
  let index = 0;
  return sql.replace(/\?/g, () => `$${++index}`);
}

function parseRowDescription(body) {
  const count = body.readInt16BE(0);
  const fields = [];
  let position = 2;
  for (let i = 0; i < count; i += 1) {
    const nameEnd = body.indexOf(0, position);
    if (nameEnd === -1) throw new Error('RowDescription inválido de PostgreSQL.');
    const name = body.toString('utf8', position, nameEnd);
    position = nameEnd + 1;
    // tableOid (4), column attribute (2), typeOid (4), type size (2), modifier (4), format (2)
    const typeOid = body.readInt32BE(position + 6);
    position += 18;
    fields.push({ name, typeOid });
  }
  return fields;
}

function decodeValue(text, typeOid) {
  if (INT_OIDS.has(typeOid)) {
    const numeric = Number(text);
    return Number.isSafeInteger(numeric) ? numeric : text;
  }
  if (typeOid === 16) return text === 't' || text === 'true';
  return text;
}

function parseDataRow(body, fields) {
  const count = body.readInt16BE(0);
  const row = {};
  let position = 2;
  for (let i = 0; i < count; i += 1) {
    const length = body.readInt32BE(position);
    position += 4;
    const field = fields[i];
    if (length === -1) {
      if (field) row[field.name] = null;
      continue;
    }
    const text = body.toString('utf8', position, position + length);
    position += length;
    if (field) row[field.name] = decodeValue(text, field.typeOid);
  }
  return row;
}

class PgConnection {
  constructor(connectionString, { env = process.env, applicationName = 'SBCECR' } = {}) {
    this.options = parseConnectionOptions(connectionString, env);
    this.applicationName = applicationName;
    this.socket = null;
    this.reader = null;
    this.ready = false;
    this.dead = false;
    this.txStatus = 'I';
    this.serverParameters = {};
    this._sasl = null;
  }

  async connect() {
    try {
      this.socket = await this._openSocket();
      this.reader = new MessageReader(this.socket);
      await this._startup();
      this.ready = true;
      return this;
    } catch (error) {
      this._markDead();
      throw error;
    }
  }

  async _openSocket() {
    const options = this.options;
    const rawSocket = await openSocket(options.host, options.port, CONNECT_TIMEOUT_MS);
    if (options.sslmode === 'disable') return rawSocket;

    // SSLRequest: longitud 8 y código 80877103.
    const request = Buffer.alloc(8);
    request.writeInt32BE(8, 0);
    request.writeInt32BE(80877103, 4);
    rawSocket.write(request);

    let reply;
    try {
      reply = await readOneByte(rawSocket, CONNECT_TIMEOUT_MS);
    } catch (error) {
      rawSocket.destroy();
      throw error;
    }

    if (reply === 0x53) { // 'S': el servidor acepta TLS.
      try {
        return await upgradeToTls(rawSocket, options, CONNECT_TIMEOUT_MS);
      } catch (error) {
        rawSocket.destroy();
        throw error;
      }
    }
    if (reply === 0x4e) { // 'N': sin TLS.
      if (options.sslmode === 'prefer') return rawSocket;
      rawSocket.destroy();
      throw new Error('PostgreSQL rechazó TLS. Usa sslmode=disable solo en una red local confiable.');
    }
    rawSocket.destroy();
    throw new Error('Respuesta inválida de PostgreSQL durante la negociación TLS.');
  }

  _startupMessage() {
    const pairs = {
      user: this.options.user,
      database: this.options.database,
      client_encoding: 'UTF8',
      application_name: this.applicationName
    };
    const parts = [i32(196608)];
    for (const [key, value] of Object.entries(pairs)) {
      parts.push(cstring(key), cstring(value));
    }
    parts.push(Buffer.from([0]));
    const body = Buffer.concat(parts);
    return Buffer.concat([i32(body.length + 4), body]);
  }

  _write(buffer) {
    if (this.dead || !this.socket) {
      const error = new Error('La conexión con PostgreSQL no está disponible.');
      error.connectionError = true;
      throw error;
    }
    this.socket.write(buffer);
  }

  async _startup() {
    this._write(this._startupMessage());
    let authenticated = false;

    for (;;) {
      const message = await this.reader.read(CONNECT_TIMEOUT_MS);
      if (message.type === 'R') {
        const code = message.body.readInt32BE(0);
        if (code === 0) {
          authenticated = true;
        } else if (code === 3) {
          this._write(frame('p', cstring(this.options.password)));
        } else if (code === 5) {
          const salt = message.body.subarray(4, 8);
          const inner = crypto.createHash('md5')
            .update(this.options.password + this.options.user, 'utf8').digest('hex');
          const outer = crypto.createHash('md5')
            .update(inner, 'utf8').update(salt).digest('hex');
          this._write(frame('p', cstring(`md5${outer}`)));
        } else if (code === 10) {
          this._startSasl(message.body.subarray(4));
        } else if (code === 11) {
          this._continueSasl(message.body.subarray(4).toString('utf8'));
        } else if (code === 12) {
          this._finishSasl(message.body.subarray(4).toString('utf8'));
        } else {
          throw new Error(`Método de autenticación de PostgreSQL no soportado (código ${code}).`);
        }
      } else if (message.type === 'E') {
        throw postgresError(parseErrorFields(message.body));
      } else if (message.type === 'Z') {
        if (!authenticated) throw new Error('PostgreSQL no completó la autenticación.');
        this.txStatus = String.fromCharCode(message.body[0]);
        return;
      } else if (message.type === 'S') {
        const [name, ...rest] = message.body.toString('utf8').split('\0');
        this.serverParameters[name] = rest.join('\0');
      }
      // K (BackendKeyData), N (NoticeResponse) y otros avisos se ignoran.
    }
  }

  _startSasl(mechanismsBody) {
    const mechanisms = mechanismsBody.toString('utf8').split('\0').filter(Boolean);
    if (!mechanisms.includes('SCRAM-SHA-256')) {
      throw new Error('PostgreSQL no ofreció SCRAM-SHA-256 para autenticarse.');
    }
    const clientNonce = crypto.randomBytes(18).toString('base64');
    const clientFirstBare = `n=,r=${clientNonce}`;
    const clientFirst = `n,,${clientFirstBare}`;
    this._sasl = { clientNonce, clientFirstBare, expectedServerSignature: null };
    this._write(frame('p', Buffer.concat([
      cstring('SCRAM-SHA-256'),
      i32(Buffer.byteLength(clientFirst)),
      Buffer.from(clientFirst, 'utf8')
    ])));
  }

  _continueSasl(serverFirst) {
    if (!this._sasl) throw new Error('PostgreSQL envió un desafío SCRAM inesperado.');
    const attributes = parseScramAttributes(serverFirst);
    if (attributes.e) throw new Error(`SCRAM rechazado por PostgreSQL: ${attributes.e}`);
    const serverNonce = attributes.r || '';
    if (!serverNonce.startsWith(this._sasl.clientNonce) || serverNonce.length <= this._sasl.clientNonce.length) {
      throw new Error('El nonce SCRAM recibido de PostgreSQL no es válido.');
    }
    const salt = Buffer.from(attributes.s || '', 'base64');
    const iterations = Number(attributes.i);
    if (salt.length === 0 || !Number.isInteger(iterations) || iterations < 1 || iterations > 2_000_000) {
      throw new Error('Los parámetros SCRAM recibidos de PostgreSQL no son válidos.');
    }

    const password = this.options.password.normalize('NFKC');
    const saltedPassword = crypto.pbkdf2Sync(Buffer.from(password, 'utf8'), salt, iterations, 32, 'sha256');
    const clientKey = hmacSha256(saltedPassword, 'Client Key');
    const storedKey = sha256(clientKey);
    const clientFinalWithoutProof = `c=biws,r=${serverNonce}`;
    const authMessage = `${this._sasl.clientFirstBare},${serverFirst},${clientFinalWithoutProof}`;
    const clientSignature = hmacSha256(storedKey, authMessage);
    const proof = xorBuffers(clientKey, clientSignature).toString('base64');
    const serverKey = hmacSha256(saltedPassword, 'Server Key');
    this._sasl.expectedServerSignature = hmacSha256(serverKey, authMessage);

    this._write(frame('p', Buffer.from(`${clientFinalWithoutProof},p=${proof}`, 'utf8')));
  }

  _finishSasl(serverFinal) {
    if (!this._sasl || !this._sasl.expectedServerSignature) {
      throw new Error('PostgreSQL envió una firma SCRAM inesperada.');
    }
    const attributes = parseScramAttributes(serverFinal);
    if (attributes.e) throw new Error(`SCRAM rechazado por PostgreSQL: ${attributes.e}`);
    const received = Buffer.from(attributes.v || '', 'base64');
    const expected = this._sasl.expectedServerSignature;
    if (received.length !== expected.length || !crypto.timingSafeEqual(received, expected)) {
      throw new Error('La firma del servidor PostgreSQL no es válida.');
    }
    this._sasl = null;
  }

  _queryMessages(sql, params) {
    const pgSql = toPgPlaceholders(sql);
    const parse = frame('P', Buffer.concat([cstring(''), cstring(pgSql), i16(0)]));

    const bindParts = [cstring(''), cstring(''), i16(params.length > 0 ? 1 : 0)];
    if (params.length > 0) bindParts.push(i16(0));
    bindParts.push(i16(params.length));
    for (const param of params) {
      if (param === null || param === undefined) {
        bindParts.push(i32(-1));
      } else {
        const encoded = Buffer.from(formatParameter(param), 'utf8');
        bindParts.push(i32(encoded.length), encoded);
      }
    }
    bindParts.push(i16(1), i16(0));
    const bind = frame('B', Buffer.concat(bindParts));
    const describe = frame('D', Buffer.concat([Buffer.from('P'), cstring('')]));
    const execute = frame('E', Buffer.concat([cstring(''), i32(0)]));
    const sync = frame('S', Buffer.alloc(0));
    return Buffer.concat([parse, bind, describe, execute, sync]);
  }

  async query(sql, params = []) {
    if (this.dead || !this.ready) {
      const error = new Error('La conexión con PostgreSQL no está disponible.');
      error.connectionError = true;
      throw error;
    }
    try {
      this._write(this._queryMessages(sql, params || []));
      let fields = [];
      let rows = [];
      let commandTag = '';
      let queryError = null;

      for (;;) {
        const message = await this.reader.read(QUERY_TIMEOUT_MS);
        if (message.type === 'T') {
          fields = parseRowDescription(message.body);
        } else if (message.type === 'D') {
          rows.push(parseDataRow(message.body, fields));
        } else if (message.type === 'C') {
          commandTag = message.body.toString('utf8').replace(/\0$/, '');
        } else if (message.type === 'E') {
          queryError = postgresError(parseErrorFields(message.body));
        } else if (message.type === 'Z') {
          this.txStatus = String.fromCharCode(message.body[0]);
          if (queryError) throw queryError;
          const match = commandTag.match(/(\d+)$/);
          return {
            rows,
            command: commandTag,
            rowCount: match ? Number(match[1]) : rows.length
          };
        }
        // 1 ParseComplete, 2 BindComplete, 3 CloseComplete, n NoData,
        // N NoticeResponse, S ParameterStatus, A NotificationResponse: se ignoran.
      }
    } catch (error) {
      if (error && error.connectionError) this._markDead();
      throw error;
    }
  }

  /** Consulta simple: permite varias sentencias DDL en un solo mensaje. */
  async exec(sql) {
    if (this.dead || !this.ready) {
      const error = new Error('La conexión con PostgreSQL no está disponible.');
      error.connectionError = true;
      throw error;
    }
    try {
      this._write(frame('Q', cstring(sql)));
      let queryError = null;
      for (;;) {
        const message = await this.reader.read(QUERY_TIMEOUT_MS);
        if (message.type === 'E') queryError = postgresError(parseErrorFields(message.body));
        else if (message.type === 'Z') {
          this.txStatus = String.fromCharCode(message.body[0]);
          if (queryError) throw queryError;
          return;
        }
      }
    } catch (error) {
      if (error && error.connectionError) this._markDead();
      throw error;
    }
  }

  _markDead() {
    this.dead = true;
    this.ready = false;
    try {
      if (this.socket) this.socket.destroy();
    } catch {
      // Ya estaba destruido.
    }
  }

  close() {
    this.dead = true;
    this.ready = false;
    this._sasl = null;
    if (this.reader) {
      try {
        this.reader.detach();
      } catch {
        // Sin efecto: la conexión se está cerrando.
      }
    }
    try {
      if (this.socket) this.socket.destroy();
    } catch {
      // Ya estaba destruido.
    }
  }
}

module.exports = {
  PgConnection,
  parseConnectionOptions,
  toPgPlaceholders,
  parseScramAttributes
};
