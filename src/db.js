// Base de données SQLite (module natif node:sqlite, aucune compilation nécessaire)
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const SCHEMA = `
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  phone TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL CHECK (role IN ('client','responsable','gardien','directeur')),
  pass_hash TEXT NOT NULL,
  failed INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  id_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS rooms (
  id INTEGER PRIMARY KEY,
  number TEXT NOT NULL UNIQUE,
  floor INTEGER NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('classique','deluxe','suite','penthouse')),
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY,
  ref TEXT NOT NULL UNIQUE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  room_id INTEGER REFERENCES rooms(id) ON DELETE SET NULL,
  room_number TEXT NOT NULL,
  room_type TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  guests INTEGER NOT NULL,
  guest_name TEXT NOT NULL,
  guest_phone TEXT NOT NULL,
  guest_email TEXT NOT NULL DEFAULT '',
  guest_nationality TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('en_attente','confirmee','en_cours','terminee','annulee')),
  total REAL NOT NULL,
  paid REAL NOT NULL DEFAULT 0,
  overdue_notified INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  paid_at INTEGER,
  checkin_at INTEGER,
  checkout_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_bookings_room ON bookings(room_id, start_date, end_date);
CREATE TABLE IF NOT EXISTS booking_days (
  id INTEGER PRIMARY KEY,
  booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  plan TEXT NOT NULL,
  extension INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS requests (
  id INTEGER PRIMARY KEY,
  booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('repas','prolongation')),
  payload TEXT NOT NULL,
  amount REAL NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('en_attente','payee','expiree','refusee')),
  created_at INTEGER NOT NULL,
  paid_at INTEGER,
  last_reminder_at INTEGER
);
CREATE TABLE IF NOT EXISTS vouchers (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  meal TEXT NOT NULL CHECK (meal IN ('B','L','D')),
  guests INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT 'sejour',
  status TEXT NOT NULL CHECK (status IN ('actif','utilise','annule')) DEFAULT 'actif',
  used_at INTEGER,
  used_by INTEGER,
  notified_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_vouchers_booking ON vouchers(booking_id);
CREATE TABLE IF NOT EXISTS scans (
  id INTEGER PRIMARY KEY,
  voucher_id INTEGER REFERENCES vouchers(id) ON DELETE SET NULL,
  code_hint TEXT NOT NULL,
  result TEXT NOT NULL CHECK (result IN ('ok','refuse')),
  reason TEXT NOT NULL,
  guard_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  read_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, created_at);
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY,
  user_id INTEGER,
  user_name TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  at INTEGER NOT NULL
);
`;

export function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 3000;');
  db.exec(SCHEMA);
  // mise à niveau d'une base existante : chambres « en préparation » (invisibles pour les clients)
  if (!db.prepare('PRAGMA table_info(rooms)').all().some(c => c.name === 'active')) db.exec('ALTER TABLE rooms ADD COLUMN active INTEGER NOT NULL DEFAULT 1');
  return db;
}

// Exécute une fonction dans une transaction (annulée en cas d'erreur)
export function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
