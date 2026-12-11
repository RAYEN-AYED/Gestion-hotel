// Outils : dates locales, codes aléatoires, mots de passe, validation
import crypto from 'node:crypto';

// ---------- horloge (remplaçable dans les tests) ----------
let offsetMs = 0;
export const clock = {
  now: () => Date.now() + offsetMs,
  set(ms) { offsetMs = ms - Date.now(); },
  reset() { offsetMs = 0; }
};

const pad = n => String(n).padStart(2, '0');
export function isoDate(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
export function today() { return isoDate(new Date(clock.now())); }
export function parseDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d ? dt : null;
}
export function addDays(s, n) { const d = parseDate(s); d.setDate(d.getDate() + n); return isoDate(d); }
export function diffDays(a, b) { return Math.round((parseDate(b) - parseDate(a)) / 864e5); }
export function minutesNow() { const d = new Date(clock.now()); return d.getHours() * 60 + d.getMinutes(); }
export function hm(s) { const [h, m] = s.split(':').map(Number); return h * 60 + m; }
export function at(dateStr, hhmm) { const d = parseDate(dateStr); const [h, m] = hhmm.split(':').map(Number); d.setHours(h, m, 0, 0); return d.getTime(); }

// ---------- codes repas : 30 caractères, lettres + chiffres + symboles ----------
// Caractères ambigus exclus (0/O, 1/l/I) pour une saisie manuelle sans erreur.
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const DIGITS = '23456789';
const SYMBOLS = '!#$%&*+-=?@^_~';
export const CODE_ALPHABET = UPPER + LOWER + DIGITS + SYMBOLS;
export const CODE_LENGTH = 30;
export function randomCode() {
  // Au moins un caractère de chaque famille, le reste tiré dans l'alphabet complet,
  // puis mélange de Fisher-Yates — tout avec le générateur cryptographique.
  const pick = set => set[crypto.randomInt(set.length)];
  const chars = [pick(UPPER), pick(LOWER), pick(DIGITS), pick(SYMBOLS)];
  while (chars.length < CODE_LENGTH) chars.push(pick(CODE_ALPHABET));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}
export const looksLikeCode = s => typeof s === 'string' && s.length === CODE_LENGTH && [...s].every(c => CODE_ALPHABET.includes(c));
export const codeHint = s => (typeof s === 'string' ? s.slice(0, 4).replace(/[^\x21-\x7e]/g, '?') : '') + '…';

// ---------- mots de passe (scrypt) ----------
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(pw, salt, 64, SCRYPT);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}
export function verifyPassword(pw, stored) {
  const [alg, s, k] = String(stored).split('$');
  if (alg !== 'scrypt' || !s || !k) return false;
  const key = crypto.scryptSync(pw, Buffer.from(s, 'base64'), 64, SCRYPT);
  const ref = Buffer.from(k, 'base64');
  return ref.length === key.length && crypto.timingSafeEqual(ref, key);
}
// Hachage factice pour garder un temps de réponse constant quand l'e-mail n'existe pas
export const DUMMY_HASH = hashPassword(crypto.randomBytes(12).toString('hex'));

export const sha256 = s => crypto.createHash('sha256').update(s).digest('hex');
export const token = () => crypto.randomBytes(32).toString('base64url');
export function bookingRef() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = 'ALC-';
  for (let i = 0; i < 6; i++) s += A[crypto.randomInt(A.length)];
  return s;
}

// ---------- validation ----------
export const clean = (s, max = 120) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max) : '');
export const isEmail = s => typeof s === 'string' && s.length <= 160 && /^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/i.test(s);
export const isPhone = s => typeof s === 'string' && /^[+\d][\d\s.-]{7,19}$/.test(s) && s.replace(/\D/g, '').length >= 8;
export const strongPassword = s => typeof s === 'string' && s.length >= 10 && s.length <= 128 && /[a-zA-Z]/.test(s) && /\d/.test(s);
export const intIn = (v, a, b) => Number.isInteger(v) && v >= a && v <= b;

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export const fail = (status, message) => { throw new HttpError(status, message); };
