// Sécurité : sessions, rôles, anti-CSRF, limitation de débit, en-têtes HTTP
import helmet from 'helmet';
import { sha256, token, HttpError } from './util.js';

export const COOKIE = 'alcove_sid';
const SESSION_MS = 12 * 60 * 60 * 1000;

export function headers() {
  return helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        'default-src': ["'self'"],
        'script-src': ["'self'"],
        'style-src': ["'self'", "'unsafe-inline'"],
        'img-src': ["'self'", 'data:', 'blob:'],
        'media-src': ["'self'", 'blob:'],
        'font-src': ["'self'", 'data:'],
        'connect-src': ["'self'"],
        'worker-src': ["'self'", 'blob:'],
        'object-src': ["'none'"],
        'base-uri': ["'none'"],
        'form-action': ["'self'"],
        'frame-ancestors': ["'none'"]
      }
    },
    crossOriginEmbedderPolicy: false,
    hsts: false,
    referrerPolicy: { policy: 'same-origin' }
  });
}

export function permissions(req, res, next) {
  // La caméra n'est autorisée que pour l'application elle-même (scanner du restaurant)
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(), payment=()');
  next();
}

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function sessions(db, clock) {
  const getUser = db.prepare(`SELECT u.id, u.name, u.email, u.phone, u.role, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id_hash = ?`);
  const touch = db.prepare('UPDATE sessions SET expires_at = ? WHERE id_hash = ?');
  const del = db.prepare('DELETE FROM sessions WHERE id_hash = ?');
  return {
    middleware(req, res, next) {
      const sid = parseCookies(req.headers.cookie)[COOKIE];
      req.user = null;
      if (sid && sid.length < 100) {
        const h = sha256(sid);
        const u = getUser.get(h);
        if (u && u.expires_at > clock.now()) {
          req.user = { id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role };
          req.sid = h;
          // session glissante : prolongée si elle a plus d'une heure
          if (u.expires_at - clock.now() < SESSION_MS - 3600e3) touch.run(clock.now() + SESSION_MS, h);
        } else if (u) del.run(h);
      }
      next();
    },
    create(res, req, userId) {
      const sid = token();
      db.prepare('INSERT INTO sessions(id_hash, user_id, created_at, expires_at) VALUES (?,?,?,?)').run(sha256(sid), userId, clock.now(), clock.now() + SESSION_MS);
      res.cookie(COOKIE, sid, { httpOnly: true, sameSite: 'strict', secure: req.secure, path: '/', maxAge: SESSION_MS });
    },
    destroy(res, req) {
      if (req.sid) del.run(req.sid);
      res.clearCookie(COOKIE, { path: '/' });
    }
  };
}

// Anti-CSRF : toute requête qui modifie des données doit venir de l'application
// (en-tête personnalisé impossible à envoyer depuis un autre site sans CORS) et de la même origine.
export function csrf(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('X-Alcove') !== '1') return next(new HttpError(403, 'Requête refusée.'));
  const origin = req.get('Origin');
  if (origin) {
    let host = '';
    try { host = new URL(origin).host; } catch { /* origine invalide */ }
    if (host !== req.get('Host')) return next(new HttpError(403, 'Origine refusée.'));
  }
  next();
}

export function requireAuth(req, res, next) {
  if (!req.user) return next(new HttpError(401, 'Connexion requise.'));
  next();
}
export const requireRole = (...roles) => (req, res, next) => {
  if (!req.user) return next(new HttpError(401, 'Connexion requise.'));
  if (!roles.includes(req.user.role)) return next(new HttpError(403, 'Accès réservé.'));
  next();
};

// Limiteur de débit en mémoire (fenêtre glissante)
export function rateLimit({ windowMs, max, key = req => req.ip, message = 'Trop de tentatives, réessayez plus tard.' }) {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [k, arr] of hits) { const f = arr.filter(t => now - t < windowMs); if (f.length) hits.set(k, f); else hits.delete(k); }
  }, windowMs).unref();
  return (req, res, next) => {
    const k = key(req), now = Date.now();
    const arr = (hits.get(k) || []).filter(t => now - t < windowMs);
    if (arr.length >= max) {
      res.setHeader('Retry-After', Math.ceil(windowMs / 1000));
      return next(new HttpError(429, message));
    }
    arr.push(now); hits.set(k, arr);
    next();
  };
}
