// Données de démonstration (hôtel, clients et chiffres fictifs)
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { DEFAULT_SETTINGS, saveSettings, quoteDays, planMeals } from './catalog.js';
import { today, addDays, hashPassword, randomCode, clock } from './util.js';

export const DEMO_PASSWORD = 'Alcove#2026';
export const DEMO_ACCOUNTS = [
  { name: 'Leïla Mansour', email: 'direction@alcove.tn', phone: '+216 71 000 001', role: 'directeur' },
  { name: 'Karim Haddad', email: 'reception@alcove.tn', phone: '+216 71 000 002', role: 'responsable' },
  { name: 'Sami Gharbi', email: 'restaurant@alcove.tn', phone: '+216 71 000 003', role: 'gardien' },
  { name: 'Salma Ben Ali', email: 'client@alcove.tn', phone: '+216 22 345 678', role: 'client' }
];

function rng(seed) {
  return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export function seed(db, { demo = true } = {}) {
  const now = clock.now();
  saveSettings(db, DEFAULT_SETTINGS);
  const typeOf = (f, n) => (f === 4 ? (n <= 4 ? 'deluxe' : n <= 7 ? 'suite' : 'penthouse') : n <= 5 ? 'classique' : n <= 7 ? 'deluxe' : 'suite');
  const insRoom = db.prepare('INSERT INTO rooms(number, floor, type) VALUES (?,?,?)');
  for (let f = 1; f <= 4; f++) for (let n = 1; n <= 8; n++) insRoom.run(String(f * 100 + n), f, typeOf(f, n));

  const pw = hashPassword(DEMO_PASSWORD);
  const insUser = db.prepare('INSERT INTO users(name, email, phone, role, pass_hash, created_at) VALUES (?,?,?,?,?,?)');
  const ids = {};
  for (const a of DEMO_ACCOUNTS) ids[a.role] = Number(insUser.run(a.name, a.email, a.phone, a.role, pw, now - 30 * 864e5).lastInsertRowid);
  if (!demo) return;

  const t = today();
  const rooms = db.prepare('SELECT * FROM rooms').all();
  const byNum = Object.fromEntries(rooms.map(r => [r.number, r]));
  const r = rng(20261210);
  const FIRST = ['Yassine', 'Inès', 'Karim', 'Léa', 'Omar', 'Nour', 'Hugo', 'Amira', 'Clara', 'Mehdi', 'Lina', 'Youssef', 'Emma', 'Rania', 'Adam', 'Sofia', 'Malek', 'Chloé', 'Aziz', 'Maya', 'Elias', 'Jade', 'Walid', 'Nadia'];
  const LAST = ['Trabelsi', 'Martin', 'Rossi', 'Dubois', 'Jaziri', 'Weber', 'Lefèvre', 'Bouaziz', 'Moreau', 'Chaabane', 'Garcia', 'Sassi', 'Karoui', 'Ferchichi'];
  const NAT = ['Tunisienne', 'Française', 'Italienne', 'Allemande', 'Algérienne', 'Belge', 'Espagnole'];
  const PLANS = ['', 'B', 'B', 'BD', 'BD', 'BLD', 'LD', 'D'];
  const s = DEFAULT_SETTINGS;
  const insB = db.prepare(`INSERT INTO bookings(ref, user_id, room_id, room_number, room_type, start_date, end_date, guests, guest_name, guest_phone, guest_email, guest_nationality, note, status, total, paid, created_at, paid_at, checkin_at, checkout_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const insD = db.prepare('INSERT INTO booking_days(booking_id, date, plan) VALUES (?,?,?)');
  const insV = db.prepare('INSERT INTO vouchers(code, booking_id, date, meal, guests, source, status, used_at, used_by, notified_at) VALUES (?,?,?,?,?,?,?,?,?,?)');
  let n = 1;
  const ref = () => 'ALC-' + (1679616 + n++ * 7919).toString(36).toUpperCase();

  function book({ room, start, plans, status, guests = 2, name, user = null, phone, email = '', created = now - 5 * 864e5, paidAt, checkin, nat = 'Tunisienne', note = '' }) {
    const rm = byNum[room];
    const end = addDays(start, plans.length);
    const total = quoteDays(s, rm.type, plans, guests).total;
    const paid = ['confirmee', 'en_cours', 'terminee'].includes(status);
    const id = Number(insB.run(ref(), user, rm.id, rm.number, rm.type, start, end, guests, name, phone || '+216 9' + Math.floor(1e6 + r() * 8e6), email, nat, note, status, total, paid ? total : 0, created, paid ? (paidAt ?? created + 3600e3) : null, checkin ?? null, status === 'terminee' ? now - 864e5 : null).lastInsertRowid);
    plans.forEach((p, i) => insD.run(id, addDays(start, i), p));
    if (paid) plans.forEach((p, i) => {
      const d = addDays(start, i);
      for (const m of planMeals(p)) {
        const used = d < t || status === 'terminee';
        insV.run(randomCode(), id, d, m, guests, 'sejour', used ? 'utilise' : 'actif', used ? now - 864e5 : null, used ? ids.gardien : null, used ? now - 864e5 : null);
      }
    });
    return id;
  }
  const person = () => FIRST[Math.floor(r() * FIRST.length)] + ' ' + LAST[Math.floor(r() * LAST.length)];
  const plansFor = k => Array.from({ length: k }, () => PLANS[Math.floor(r() * PLANS.length)]);

  // Séjour du compte client de démonstration : chambre 204, arrivée hier, 3 nuits
  const salma = book({ room: '204', start: addDays(t, -1), plans: ['BLD', 'BD', 'B'], status: 'en_cours', name: 'Salma Ben Ali', user: ids.client, phone: '+216 22 345 678', email: 'client@alcove.tn', checkin: now - 26 * 3600e3, created: now - 6 * 864e5, nat: 'Tunisienne', note: 'Arrivée vers 15 h' });
  const ext = quoteDays(s, 'classique', ['BD'], 2).total;
  db.prepare("INSERT INTO requests(booking_id, kind, payload, amount, status, created_at, last_reminder_at) VALUES (?, 'prolongation', ?, ?, 'en_attente', ?, ?)").run(salma, JSON.stringify({ from: addDays(t, 2), plans: ['BD'] }), ext, now - 2 * 3600e3, now - 2 * 3600e3);

  // Clients en séjour, arrivées du jour, séjour dépassé, réservations à venir et historique
  const occupied = ['101', '103', '106', '108', '202', '205', '207', '301', '304', '305', '308', '402', '405', '408'];
  occupied.forEach((num, i) => {
    const back = 1 + Math.floor(r() * 3), k = back + 1 + Math.floor(r() * 4);
    const cap = { classique: 2, deluxe: 3, suite: 4, penthouse: 4 }[byNum[num].type];
    book({ room: num, start: addDays(t, -back), plans: plansFor(k), status: 'en_cours', guests: 1 + Math.floor(r() * cap), name: person(), checkin: now - back * 864e5, nat: NAT[i % NAT.length], created: now - (back + 4) * 864e5, paidAt: now - (i % 13) * 864e5 - 5 * 3600e3 });
  });
  book({ room: '303', start: addDays(t, -3), plans: ['B', 'B'], status: 'en_cours', name: 'Hugo Weber', phone: '+33 6 12 34 56 78', nat: 'Allemande', checkin: now - 3 * 864e5, created: now - 8 * 864e5, paidAt: now - 8 * 864e5 });
  ['102', '206', '403'].forEach((num, i) => book({ room: num, start: t, plans: plansFor(2 + i), status: 'confirmee', name: person(), nat: NAT[(i + 3) % NAT.length], created: now - (i + 2) * 864e5, paidAt: now - (i + 1) * 864e5 }));
  ['107', '302'].forEach((num, i) => book({ room: num, start: addDays(t, 2 + i), plans: plansFor(3), status: 'en_attente', name: person(), created: now - (i + 1) * 3600e3 }));
  ['104', '201', '306', '401', '406', '208', '105'].forEach((num, i) => book({ room: num, start: addDays(t, -10 + i), plans: plansFor(2 + (i % 3)), status: 'terminee', name: person(), created: now - (16 - i) * 864e5, paidAt: now - (12 - i) * 864e5 }));

  // Notifications et historique de la démonstration
  const insN = db.prepare('INSERT INTO notifications(user_id, kind, title, body, created_at, read_at) VALUES (?,?,?,?,?,?)');
  insN.run(ids.client, 'paiement', 'Paiement reçu — séjour confirmé ✓', 'Réservation confirmée. Vos QR codes repas sont disponibles dans « Mon séjour ».', now - 5 * 864e5, now - 5 * 864e5);
  insN.run(ids.client, 'sejour', 'Bienvenue en chambre 204', 'Votre clé vous a été remise. Bon séjour à l\'Alcôve !', now - 26 * 3600e3, now - 25 * 3600e3);
  insN.run(ids.client, 'paiement', `Prolongation d'un jour : ${ext} € à régler`, 'Réglez à la réception : la demande ne sera prise en compte qu\'après paiement.', now - 2 * 3600e3, null);
  const insA = db.prepare('INSERT INTO audit(user_id, user_name, action, detail, at) VALUES (?,?,?,?,?)');
  insA.run(ids.responsable, 'Karim Haddad', 'arrivée enregistrée', 'ch. 204', now - 26 * 3600e3);
  insA.run(ids.gardien, 'Sami Gharbi', 'connexion', '', now - 3 * 3600e3);
  const insS = db.prepare('INSERT INTO scans(voucher_id, code_hint, result, reason, guard_id, at) VALUES (?,?,?,?,?,?)');
  for (const v of db.prepare("SELECT id, code FROM vouchers WHERE status = 'utilise' LIMIT 25").all()) insS.run(v.id, v.code.slice(0, 4) + '…', 'ok', 'Valide', ids.gardien, now - 864e5 + Math.floor(r() * 4e7));
  insS.run(null, 'Xk7#…', 'refuse', 'Code inconnu : aucun repas ne correspond.', ids.gardien, now - 20 * 3600e3);
}

// Lancement direct : npm run reset
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'alcove.db');
  if (process.argv.includes('--reset')) for (const f of [file, file + '-wal', file + '-shm']) fs.rmSync(f, { force: true });
  const db = openDb(file);
  if (!db.prepare('SELECT COUNT(*) n FROM users').get().n) seed(db, { demo: process.env.DEMO !== '0' });
  db.close();
  console.log('Base de démonstration prête :', file);
}
