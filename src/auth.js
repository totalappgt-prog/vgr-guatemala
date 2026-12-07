'use strict';

const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const store = require('./store');

const COOKIE = 'vgr_admin';
const MAX_AGE = 1000 * 60 * 60 * 24 * 7;
const SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

function sign(value) {
  return crypto.createHmac('sha256', SECRET).update(value).digest('base64url');
}

function encode(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${sign(body)}`;
}

function decode(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  const expected = sign(body);
  const a = Buffer.from(sig || '');
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch (_) {
    return null;
  }
}

function createSession(res, email) {
  const payload = {
    email,
    csrf: crypto.randomBytes(18).toString('hex'),
    exp: Date.now() + MAX_AGE
  };
  res.cookie(COOKIE, encode(payload), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: MAX_AGE,
    path: '/'
  });
  return payload;
}

function clearSession(res) {
  res.clearCookie(COOKIE, { path: '/' });
}

function refreshSession(res, session) {
  res.cookie(COOKIE, encode({ ...session, exp: Date.now() + MAX_AGE }), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: MAX_AGE,
    path: '/'
  });
}

function loadAdmin(req, res, next) {
  const session = decode(req.cookies ? req.cookies[COOKIE] : '');
  if (session && session.exp > Date.now()) {
    req.admin = session;
    res.locals.admin = session;
    // Renueva la sesión mientras el administrador esté trabajando.
    if (req.path.startsWith('/admin') && !req.path.startsWith('/admin/login')) {
      refreshSession(res, session);
    }
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!req.admin) {
    const target = encodeURIComponent(req.originalUrl || '/admin');
    return res.redirect('/admin/login?next=' + target);
  }
  next();
}

function requireAdminApi(req, res, next) {
  if (!req.admin) return res.status(401).json({ ok: false, error: 'Sesión expirada. Inicia sesión de nuevo.' });
  next();
}

function csrfProtect(req, res, next) {
  if (req.method !== 'POST') return next();
  if (!req.admin) return res.redirect('/admin/login?expired=1');
  const token = req.body && req.body._csrf;
  if (!token || token !== req.admin.csrf) {
    return res.redirect('/admin/login?expired=1');
  }
  next();
}

function checkCredentials(email, password) {
  const admin = store.settings().admin;
  if (!admin) return false;
  const cleanEmail = String(email || '').trim().toLowerCase();
  const aliases = ['admin', 'gabriel', 'vgr'];
  if (cleanEmail !== admin.email && !aliases.includes(cleanEmail)) return false;
  return bcrypt.compareSync(String(password || ''), admin.passwordHash);
}

function changePassword(current, next) {
  const admin = store.settings().admin;
  if (!admin || !bcrypt.compareSync(String(current || ''), admin.passwordHash)) {
    return { ok: false, error: 'La contraseña actual no es correcta.' };
  }
  if (String(next || '').length < 8) return { ok: false, error: 'La nueva contraseña debe tener al menos 8 caracteres.' };
  admin.passwordHash = bcrypt.hashSync(String(next), 10);
  admin.updatedAt = new Date().toISOString();
  store.save();
  return { ok: true };
}

module.exports = {
  createSession,
  clearSession,
  loadAdmin,
  requireAdmin,
  requireAdminApi,
  csrfProtect,
  checkCredentials,
  changePassword,
  COOKIE
};
