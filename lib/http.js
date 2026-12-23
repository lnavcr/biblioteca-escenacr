'use strict';

class HttpError extends Error {
  constructor(status, message, options = {}) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = options.code || null;
    this.fieldErrors = options.fieldErrors || null;
    this.headers = options.headers || {};
  }
}

function parsePositiveId(value) {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }
  if (typeof value !== 'string' || !/^\d{1,12}$/.test(value)) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

function safeNextPath(value, fallback = '/catalogo') {
  if (typeof value !== 'string' || value.length === 0 || value.length > 2000) return fallback;
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\') || /[\r\n]/.test(value)) {
    return fallback;
  }
  try {
    const parsed = new URL(value, 'http://sbcecr.local');
    if (parsed.origin !== 'http://sbcecr.local') return fallback;
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return fallback;
  }
}

function redirect(res, location, status = 303) {
  res.statusCode = status;
  res.setHeader('Location', location);
  res.setHeader('Cache-Control', 'no-store');
  res.end();
}

const BASE_SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'Content-Security-Policy': [
    "default-src 'self'",
    "img-src 'self'",
    "style-src 'self'",
    "script-src 'none'",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'"
  ].join('; ')
};

function applySecurityHeaders(res, extra = {}) {
  for (const [name, value] of Object.entries({ ...BASE_SECURITY_HEADERS, ...extra })) {
    res.setHeader(name, value);
  }
}

function sendHtml(res, status, html, headers = {}) {
  const body = Buffer.from(html, 'utf8');
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Content-Length', body.length);
  res.setHeader('Cache-Control', 'no-store');
  for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
  res.end(body);
}

async function readForm(req, maxBytes = 32 * 1024) {
  const contentType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/x-www-form-urlencoded') {
    throw new HttpError(415, 'El formulario debe enviarse como datos de formulario HTML.');
  }
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new HttpError(413, 'El formulario es demasiado grande.');
  }

  const chunks = [];
  let received = 0;
  for await (const chunk of req) {
    received += chunk.length;
    if (received > maxBytes) throw new HttpError(413, 'El formulario es demasiado grande.');
    chunks.push(chunk);
  }
  if (received === 0) return Object.create(null);
  const params = new URLSearchParams(Buffer.concat(chunks, received).toString('utf8'));
  const result = Object.create(null);
  for (const [key, value] of params) result[key] = value;
  return result;
}

function singleLine(value, maxLength = 500) {
  return String(value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, maxLength + 1);
}

module.exports = {
  HttpError,
  BASE_SECURITY_HEADERS,
  parsePositiveId,
  safeNextPath,
  redirect,
  applySecurityHeaders,
  sendHtml,
  readForm,
  singleLine
};
