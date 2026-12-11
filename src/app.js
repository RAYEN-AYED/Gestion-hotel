// Application Express : API sécurisée + fichiers du site
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { createEvents } from './events.js';
import { createHotel } from './hotel.js';
import { headers, permissions, sessions, csrf, requireAuth, requireRole, rateLimit } from './security.js';
import { ROOM_TYPES, MEALS, PLANS, saveSettings, quoteDays, isPlan } from './catalog.js';
import { clock, today, addDays, parseDate, diffDays, hashPassword, verifyPassword, DUMMY_HASH, clean, isEmail, isPhone, strongPassword, intIn, fail, HttpError } from './util.js';
import { seed } from './seed.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STAFF = ['responsable', 'directeur'];
const ROLE_NAMES = { client: 'Client', responsable: 'Responsable', gardien: 'Contrôle restaurant', directeur: 'Directeur' };

export function createApp({ dbFile = path.join(ROOT, 'data', 'alcove.db'), demo = true, limits = {} } = {}) {
  const LIM = { login: 10, ip: 60, register: 10, ...limits };
  const db = openDb(dbFile);
  if (!db.prepare('SELECT COUNT(*) n FROM users').get().n) seed(db, { demo });
  const events = createEvents(db, clock);
  const hotel = createHotel(db, events);
  const sess = sessions(db, clock);
  const app = express();

  app.disable('x-powered-by');
  app.use(headers());
  app.use(permissions);
  app.use(express.json({ limit: '20kb' }));
  app.use(sess.middleware);

  const audit = (req, action, detail = '') => db.prepare('INSERT INTO audit(user_id, user_name, action, detail, at) VALUES (?,?,?,?,?)').run(req.user?.id ?? null, req.user?.name ?? '', action, detail, clock.now());
  const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  const api = express.Router();
  api.use((req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
  api.use(csrf);

  // ---------------- public ----------------
  api.get('/catalog', (req, res) => {
    const s = hotel.settings();
    res.json({
      types: Object.fromEntries(Object.entries(ROOM_TYPES).map(([k, t]) => [k, { ...t, price: s.prices[k] }])),
      meals: Object.fromEntries(Object.entries(MEALS).map(([k, m]) => [k, { ...m, price: s.meals[k], hours: s.hours[k] }])),
      plans: PLANS, tax: s.tax, checkout: s.checkout, strictHours: s.strictHours, today: today(), demo
    });
  });
  api.get('/public/facade', (req, res) => {
    res.json(hotel.roomsForStaff().filter(r => r.active).map(r => ({ number: r.number, floor: r.floor, type: r.type, occupied: r.state !== 'libre' })));
  });

  // ---------------- authentification ----------------
  const loginLimiter = rateLimit({ windowMs: 15 * 60e3, max: LIM.login, key: req => req.ip + '|' + String(req.body?.email || '').toLowerCase() });
  const ipLimiter = rateLimit({ windowMs: 15 * 60e3, max: LIM.ip });
  api.post('/auth/login', ipLimiter, loginLimiter, (req, res) => {
    const email = clean(req.body?.email, 160).toLowerCase(), pw = typeof req.body?.password === 'string' ? req.body.password.slice(0, 128) : '';
    const u = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    const ok = verifyPassword(pw, u ? u.pass_hash : DUMMY_HASH);
    if (u && u.locked_until > clock.now()) fail(429, 'Compte verrouillé quelques minutes après plusieurs erreurs. Réessayez plus tard.');
    if (!u || !ok) {
      if (u) {
        const failed = u.failed + 1;
        db.prepare('UPDATE users SET failed = ?, locked_until = ? WHERE id = ?').run(failed >= 5 ? 0 : failed, failed >= 5 ? clock.now() + 15 * 60e3 : 0, u.id);
      }
      fail(401, 'E-mail ou mot de passe incorrect.');
    }
    db.prepare('UPDATE users SET failed = 0, locked_until = 0 WHERE id = ?').run(u.id);
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(clock.now());
    sess.create(res, req, u.id);
    req.user = u; audit(req, 'connexion');
    res.json({ user: { id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role } });
  });
  api.post('/auth/register', ipLimiter, rateLimit({ windowMs: 60 * 60e3, max: LIM.register }), (req, res) => {
    const name = clean(req.body?.name, 80), email = clean(req.body?.email, 160).toLowerCase(), phone = clean(req.body?.phone, 24), pw = req.body?.password;
    if (name.length < 3) fail(400, 'Indiquez votre nom complet.');
    if (!isEmail(email)) fail(400, 'Adresse e-mail invalide.');
    if (!isPhone(phone)) fail(400, 'Numéro de téléphone invalide.');
    if (!strongPassword(pw)) fail(400, 'Mot de passe : 10 caractères minimum, avec au moins une lettre et un chiffre.');
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) fail(409, 'Un compte existe déjà avec cet e-mail.');
    const r = db.prepare("INSERT INTO users(name, email, phone, role, pass_hash, created_at) VALUES (?,?,?, 'client', ?, ?)").run(name, email, phone, hashPassword(pw), clock.now());
    const id = Number(r.lastInsertRowid);
    sess.create(res, req, id);
    req.user = { id, name }; audit(req, 'inscription', email);
    events.notify(id, 'bienvenue', 'Bienvenue à l\'Alcôve', 'Choisissez une porte dorée pour visiter la chambre en 3D et réserver.');
    res.status(201).json({ user: { id, name, email, phone, role: 'client' } });
  });
  api.post('/auth/logout', (req, res) => { if (req.user) audit(req, 'déconnexion'); sess.destroy(res, req); res.json({ ok: true }); });
  api.get('/me', (req, res) => res.json({ user: req.user }));
  api.patch('/me', requireAuth, (req, res) => {
    const name = clean(req.body?.name, 80), phone = clean(req.body?.phone, 24);
    if (name.length < 3) fail(400, 'Nom invalide.');
    if (!isPhone(phone)) fail(400, 'Numéro de téléphone invalide.');
    db.prepare('UPDATE users SET name = ?, phone = ? WHERE id = ?').run(name, phone, req.user.id);
    res.json({ ok: true });
  });
  api.post('/me/password', requireAuth, rateLimit({ windowMs: 15 * 60e3, max: 10, key: req => 'pw' + req.user?.id }), (req, res) => {
    const u = db.prepare('SELECT pass_hash FROM users WHERE id = ?').get(req.user.id);
    if (!verifyPassword(String(req.body?.current || ''), u.pass_hash)) fail(400, 'Mot de passe actuel incorrect.');
    if (!strongPassword(req.body?.next)) fail(400, 'Nouveau mot de passe : 10 caractères minimum, avec une lettre et un chiffre.');
    db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(hashPassword(req.body.next), req.user.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND id_hash != ?').run(req.user.id, req.sid);
    audit(req, 'mot de passe modifié');
    res.json({ ok: true });
  });

  // ---------------- temps réel & notifications ----------------
  api.get('/events', requireAuth, (req, res) => events.attach(req.user, res));
  api.get('/notifications', requireAuth, (req, res) => {
    res.json(db.prepare('SELECT id, kind, title, body, created_at, read_at FROM notifications WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 60').all(req.user.id));
  });
  api.post('/notifications/read', requireAuth, (req, res) => {
    db.prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL').run(clock.now(), req.user.id);
    res.json({ ok: true });
  });

  // ---------------- chambres ----------------
  api.get('/rooms', requireRole('client', ...STAFF), (req, res) => {
    if (req.user.role === 'client') {
      const start = parseDate(req.query.start) ? req.query.start : today();
      const nights = Math.min(30, Math.max(1, parseInt(req.query.nights, 10) || 1));
      if (start < today()) fail(400, 'La date d\'arrivée est déjà passée.');
      return res.json({ start, nights, rooms: hotel.roomsForClient(start, nights) });
    }
    res.json({ start: today(), rooms: hotel.roomsForStaff() });
  });
  api.get('/rooms/:id', requireRole(...STAFF), wrap(async (req, res) => {
    const room = hotel.q.room.get(Number(req.params.id));
    if (!room) fail(404, 'Chambre introuvable.');
    const cur = hotel.currentBooking(room.id);
    const upcoming = db.prepare("SELECT id, ref, guest_name, start_date, end_date, status FROM bookings WHERE room_id = ? AND status IN ('en_attente','confirmee') AND start_date > ? ORDER BY start_date LIMIT 5").all(room.id, today());
    res.json({ room, current: cur ? await hotel.bookingView(cur, { staff: true }) : null, upcoming });
  }));
  const roomNumber = s => (typeof s === 'string' && /^\d{1,4}[A-Z]?$/.test(s) ? s : null);
  api.post('/rooms', requireRole(...STAFF), (req, res) => {
    const type = req.body?.type, floor = Number(req.body?.floor);
    if (!ROOM_TYPES[type]) fail(400, 'Type de chambre invalide.');
    if (!intIn(floor, 0, 60)) fail(400, 'Étage invalide (0 à 60).');
    const count = req.body?.count == null ? 1 : Number(req.body.count);
    if (!intIn(count, 1, 20)) fail(400, 'De 1 à 20 chambres à la fois.');
    let numbers = [];
    if (count === 1 && req.body?.number) {
      const n = roomNumber(String(req.body.number).toUpperCase());
      if (!n) fail(400, 'Numéro de chambre invalide (ex. 412).');
      numbers = [n];
    } else {
      const used = new Set(db.prepare('SELECT number FROM rooms').all().map(r => r.number));
      for (let i = 1; numbers.length < count && i < 100; i++) { const n = String(floor * 100 + i); if (!used.has(n)) numbers.push(n); }
    }
    const visible = req.body?.active === true ? 1 : 0; // par défaut : en préparation, invisible pour les clients
    const ins = db.prepare('INSERT INTO rooms(number, floor, type, active) VALUES (?,?,?,?)');
    try {
      db.exec('BEGIN'); for (const n of numbers) ins.run(n, floor, type, visible); db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); if (/UNIQUE/.test(e.message)) fail(409, 'Ce numéro de chambre existe déjà.'); throw e; }
    audit(req, 'chambres ajoutées', numbers.join(', ') + (visible ? '' : ' · en préparation'));
    events.changed('rooms');
    res.status(201).json({ added: numbers, active: !!visible });
  });
  api.patch('/rooms/:id', requireRole(...STAFF), (req, res) => {
    const room = hotel.q.room.get(Number(req.params.id));
    if (!room) fail(404, 'Chambre introuvable.');
    const b = req.body || {};
    if (b.type == null && typeof b.active !== 'boolean') fail(400, 'Rien à modifier.');
    if (b.type != null) {
      if (!ROOM_TYPES[b.type]) fail(400, 'Type de chambre invalide.');
      db.prepare('UPDATE rooms SET type = ? WHERE id = ?').run(b.type, room.id);
      audit(req, 'chambre modifiée', `${room.number} → ${ROOM_TYPES[b.type].name}`);
    }
    if (typeof b.active === 'boolean') {
      db.prepare('UPDATE rooms SET active = ? WHERE id = ?').run(b.active ? 1 : 0, room.id);
      audit(req, b.active ? 'chambre ouverte aux clients' : 'chambre mise en préparation', room.number);
    }
    events.changed('rooms');
    res.json({ ok: true });
  });
  api.post('/floors/:floor/visibility', requireRole(...STAFF), (req, res) => {
    const floor = Number(req.params.floor);
    if (!intIn(floor, 0, 60) || typeof req.body?.active !== 'boolean') fail(400, 'Requête invalide.');
    const r = db.prepare('UPDATE rooms SET active = ? WHERE floor = ?').run(req.body.active ? 1 : 0, floor);
    if (!r.changes) fail(404, 'Aucune chambre à cet étage.');
    audit(req, req.body.active ? 'étage ouvert aux clients' : 'étage mis en préparation', `étage ${floor} · ${r.changes} chambres`);
    events.changed('rooms');
    res.json({ ok: true, rooms: r.changes });
  });
  api.delete('/rooms/:id', requireRole(...STAFF), (req, res) => {
    const room = hotel.q.room.get(Number(req.params.id));
    if (!room) fail(404, 'Chambre introuvable.');
    const busy = db.prepare("SELECT COUNT(*) n FROM bookings WHERE room_id = ? AND status IN ('en_attente','confirmee','en_cours')").get(room.id).n;
    if (busy) fail(409, `Impossible : la chambre ${room.number} a ${busy} réservation${busy > 1 ? 's' : ''} active${busy > 1 ? 's' : ''}.`);
    db.prepare('DELETE FROM rooms WHERE id = ?').run(room.id);
    audit(req, 'chambre supprimée', room.number);
    events.changed('rooms');
    res.json({ ok: true });
  });

  // ---------------- devis & réservations ----------------
  api.post('/quote', requireRole('client', ...STAFF), (req, res) => {
    const room = hotel.q.room.get(Number(req.body?.roomId));
    const plans = req.body?.plans, guests = Number(req.body?.guests);
    if (!room || !Array.isArray(plans) || !plans.length || plans.length > 30 || !plans.every(isPlan) || !intIn(guests, 1, 8)) fail(400, 'Devis invalide.');
    res.json(quoteDays(hotel.settings(), room.type, plans, guests));
  });
  api.post('/bookings', requireRole('client'), rateLimit({ windowMs: 60 * 60e3, max: 20, key: req => 'bk' + req.user.id }), (req, res) => {
    const b = req.body || {};
    const input = { roomId: b.roomId, start: b.start, plans: b.plans, guests: b.guests, guestName: clean(b.guestName, 80), guestPhone: clean(b.guestPhone, 24), nationality: clean(b.nationality, 40), note: clean(b.note, 300) };
    if (input.guestName.length < 3) fail(400, 'Indiquez le nom complet de la personne qui séjourne.');
    if (!isPhone(input.guestPhone)) fail(400, 'Numéro de téléphone invalide.');
    if (db.prepare("SELECT COUNT(*) n FROM bookings WHERE user_id = ? AND status = 'en_attente'").get(req.user.id).n >= 3) fail(429, 'Vous avez déjà 3 réservations à régler. Réglez-les d\'abord à la réception.');
    const r = hotel.createBooking(req.user, input);
    audit(req, 'réservation créée', `${r.ref} · ${r.total} €`);
    events.notify(req.user.id, 'paiement', `Réservation ${r.ref} enregistrée`, `Montant : ${r.total} €. Elle sera confirmée dès le paiement à la réception (sous 24 h).`);
    events.notifyRoles(STAFF, 'paiement', 'Nouvelle réservation à encaisser', `${input.guestName} · ${r.ref} · ${r.total} €`);
    events.changed('rooms', [req.user.id]);
    res.status(201).json(r);
  });
  api.get('/bookings/mine', requireRole('client'), wrap(async (req, res) => {
    const rows = db.prepare("SELECT * FROM bookings WHERE user_id = ? ORDER BY CASE status WHEN 'en_cours' THEN 0 WHEN 'confirmee' THEN 1 WHEN 'en_attente' THEN 2 ELSE 3 END, start_date DESC LIMIT 30").all(req.user.id);
    const out = [];
    for (const b of rows) out.push(await hotel.bookingView(b, { withCodes: true }));
    res.json(out);
  }));
  api.get('/bookings', requireRole(...STAFF), wrap(async (req, res) => {
    const st = req.query.status;
    const rows = st && /^[a-z_]+$/.test(st)
      ? db.prepare('SELECT * FROM bookings WHERE status = ? ORDER BY start_date DESC LIMIT 200').all(st)
      : db.prepare('SELECT * FROM bookings ORDER BY created_at DESC LIMIT 200').all();
    const out = [];
    for (const b of rows) out.push(await hotel.bookingView(b, { staff: true }));
    res.json(out);
  }));
  const loadBooking = (req, own = false) => {
    const b = hotel.q.booking.get(Number(req.params.id));
    if (!b) fail(404, 'Réservation introuvable.');
    if (own && req.user.role === 'client' && b.user_id !== req.user.id) fail(404, 'Réservation introuvable.');
    return b;
  };
  api.post('/bookings/:id/pay', requireRole(...STAFF), (req, res) => {
    const b = hotel.confirmPayment(Number(req.params.id));
    audit(req, 'paiement encaissé', `${b.ref} · ${b.total} €`);
    if (b.user_id) events.notify(b.user_id, 'paiement', 'Paiement reçu — séjour confirmé ✓', `Réservation ${b.ref} confirmée. Vos QR codes repas sont disponibles dans « Mon séjour ».`);
    events.changed('bookings', [b.user_id]);
    res.json({ ok: true });
  });
  api.post('/bookings/:id/checkin', requireRole(...STAFF), (req, res) => {
    const b = loadBooking(req);
    if (b.status !== 'confirmee') fail(409, b.status === 'en_attente' ? 'Encaissez d\'abord le paiement.' : 'Arrivée impossible pour ce séjour.');
    if (b.start_date > today()) fail(409, 'L\'arrivée est prévue le ' + b.start_date.split('-').reverse().join('/') + '.');
    db.prepare("UPDATE bookings SET status = 'en_cours', checkin_at = ? WHERE id = ?").run(clock.now(), b.id);
    audit(req, 'arrivée enregistrée', `${b.ref} · ch. ${b.room_number}`);
    if (b.user_id) events.notify(b.user_id, 'sejour', `Bienvenue en chambre ${b.room_number}`, 'Votre clé vous a été remise. Bon séjour à l\'Alcôve !');
    events.changed('rooms', [b.user_id]);
    res.json({ ok: true });
  });
  api.post('/bookings/:id/checkout', requireRole(...STAFF), (req, res) => {
    const b = loadBooking(req);
    if (b.status !== 'en_cours') fail(409, 'Ce séjour n\'est pas en cours.');
    hotel.checkout(b);
    audit(req, 'clé rendue — départ', `${b.ref} · ch. ${b.room_number}`);
    if (b.user_id) events.notify(b.user_id, 'sejour', 'Merci et à bientôt', `Départ de la chambre ${b.room_number} enregistré.`);
    events.changed('rooms', [b.user_id]);
    res.json({ ok: true });
  });
  api.post('/bookings/:id/cancel', requireRole('client', ...STAFF), (req, res) => {
    const b = loadBooking(req, true);
    if (req.user.role === 'client' && b.status !== 'en_attente') fail(409, 'Un séjour déjà réglé ne peut être annulé qu\'à la réception.');
    if (!['en_attente', 'confirmee'].includes(b.status)) fail(409, 'Ce séjour ne peut plus être annulé.');
    hotel.cancelBooking(b);
    audit(req, 'réservation annulée', b.ref);
    if (b.user_id && b.user_id !== req.user.id) events.notify(b.user_id, 'sejour', `Réservation ${b.ref} annulée`, 'Contactez la réception pour toute question.');
    events.changed('rooms', [b.user_id]);
    res.json({ ok: true });
  });

  // ---------------- demandes : repas en plus, prolongation ----------------
  api.post('/bookings/:id/requests', requireRole('client'), rateLimit({ windowMs: 60 * 60e3, max: 30, key: req => 'rq' + req.user.id }), (req, res) => {
    const b = loadBooking(req, true);
    const r = hotel.createRequest(b, req.body || {});
    const label = r.kind === 'repas' ? 'Repas supplémentaire' : `Prolongation de ${r.payload.plans.length} jour${r.payload.plans.length > 1 ? 's' : ''}`;
    audit(req, 'demande créée', `${b.ref} · ${label} · ${r.amount} €`);
    events.notify(req.user.id, 'paiement', `${label} : ${r.amount} € à régler`, 'Réglez à la réception : la demande ne sera prise en compte qu\'après paiement.');
    events.notifyRoles(STAFF, 'paiement', 'Demande à encaisser', `Ch. ${b.room_number} · ${label} · ${r.amount} €`);
    events.changed('requests', [req.user.id]);
    res.status(201).json(r);
  });
  api.post('/requests/:id/pay', requireRole(...STAFF), (req, res) => {
    const { request: r, booking: b, payload } = hotel.payRequest(Number(req.params.id));
    const label = r.kind === 'repas' ? 'Repas supplémentaire confirmé' : `Séjour prolongé de ${payload.plans.length} jour${payload.plans.length > 1 ? 's' : ''}`;
    audit(req, 'demande encaissée', `${b.ref} · ${r.amount} €`);
    if (b.user_id) events.notify(b.user_id, 'paiement', `${label} ✓`, `Paiement de ${r.amount} € reçu. Vos nouveaux QR codes sont dans « Mon séjour ».`);
    events.changed('requests', [b.user_id]);
    res.json({ ok: true });
  });
  api.post('/requests/:id/cancel', requireRole('client', ...STAFF), (req, res) => {
    const r = db.prepare('SELECT r.*, b.user_id FROM requests r JOIN bookings b ON b.id = r.booking_id WHERE r.id = ?').get(Number(req.params.id));
    if (!r || (req.user.role === 'client' && r.user_id !== req.user.id)) fail(404, 'Demande introuvable.');
    if (r.status !== 'en_attente') fail(409, 'Cette demande n\'est plus en attente.');
    db.prepare("UPDATE requests SET status = 'refusee' WHERE id = ?").run(r.id);
    audit(req, 'demande annulée', String(r.id));
    events.changed('requests', [r.user_id]);
    res.json({ ok: true });
  });
  api.get('/payments/pending', requireRole(...STAFF), (req, res) => {
    const bookings = db.prepare("SELECT id, ref, guest_name, guest_phone, room_number, room_type, start_date, end_date, guests, total, created_at FROM bookings WHERE status = 'en_attente' ORDER BY created_at").all();
    const requests = db.prepare("SELECT r.id, r.kind, r.payload, r.amount, r.created_at, b.ref, b.guest_name, b.room_number, b.end_date FROM requests r JOIN bookings b ON b.id = r.booking_id WHERE r.status = 'en_attente' ORDER BY r.created_at").all().map(r => ({ ...r, payload: JSON.parse(r.payload) }));
    res.json({ bookings, requests });
  });

  // ---------------- restaurant : scan des QR codes ----------------
  api.post('/scan', requireRole('gardien', 'directeur'), rateLimit({ windowMs: 60e3, max: 40, key: req => 'scan' + req.user.id, message: 'Trop de scans en une minute.' }), (req, res) => {
    const raw = typeof req.body?.code === 'string' ? req.body.code.slice(0, 64) : '';
    res.json(hotel.scan(req.user, raw));
  });
  api.get('/scans', requireRole('gardien', 'directeur'), (req, res) => {
    const mine = req.user.role === 'gardien';
    const since = new Date(clock.now()); since.setHours(0, 0, 0, 0);
    const rows = db.prepare(`SELECT s.id, s.code_hint, s.result, s.reason, s.at, u.name AS guard, v.meal, v.guests, b.room_number
      FROM scans s LEFT JOIN users u ON u.id = s.guard_id LEFT JOIN vouchers v ON v.id = s.voucher_id LEFT JOIN bookings b ON b.id = v.booking_id
      WHERE ${mine ? 's.guard_id = ? AND s.at >= ?' : 's.at >= ?'} ORDER BY s.at DESC LIMIT 100`).all(...(mine ? [req.user.id, since.getTime()] : [since.getTime() - 6 * 864e5]));
    res.json(rows.map(r => ({ ...r, meal_name: r.meal ? MEALS[r.meal].name : null })));
  });

  // ---------------- comptes (responsable & directeur) ----------------
  const assignable = actor => (actor.role === 'directeur' ? ['client', 'gardien', 'responsable', 'directeur'] : ['client', 'gardien', 'responsable']);
  const directeurs = () => db.prepare("SELECT COUNT(*) n FROM users WHERE role = 'directeur'").get().n;
  api.get('/users', requireRole(...STAFF), (req, res) => {
    res.json({ assignable: assignable(req.user), users: db.prepare('SELECT id, name, email, phone, role, created_at, locked_until FROM users ORDER BY CASE role WHEN \'directeur\' THEN 0 WHEN \'responsable\' THEN 1 WHEN \'gardien\' THEN 2 ELSE 3 END, name').all() });
  });
  api.post('/users', requireRole(...STAFF), (req, res) => {
    const name = clean(req.body?.name, 80), email = clean(req.body?.email, 160).toLowerCase(), phone = clean(req.body?.phone, 24), role = req.body?.role;
    if (name.length < 3) fail(400, 'Nom invalide.');
    if (!isEmail(email)) fail(400, 'E-mail invalide.');
    if (!isPhone(phone)) fail(400, 'Téléphone invalide.');
    if (!assignable(req.user).includes(role)) fail(403, 'Vous ne pouvez pas attribuer ce rôle.');
    if (!strongPassword(req.body?.password)) fail(400, 'Mot de passe : 10 caractères minimum, avec une lettre et un chiffre.');
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) fail(409, 'Un compte existe déjà avec cet e-mail.');
    db.prepare('INSERT INTO users(name, email, phone, role, pass_hash, created_at) VALUES (?,?,?,?,?,?)').run(name, email, phone, role, hashPassword(req.body.password), clock.now());
    audit(req, 'compte créé', `${email} · ${ROLE_NAMES[role]}`);
    res.status(201).json({ ok: true });
  });
  const loadTarget = req => {
    const t = db.prepare('SELECT id, name, email, role FROM users WHERE id = ?').get(Number(req.params.id));
    if (!t) fail(404, 'Compte introuvable.');
    if (t.id === req.user.id) fail(403, 'Vous ne pouvez pas modifier votre propre compte ici.');
    if (t.role === 'directeur' && req.user.role !== 'directeur') fail(403, 'Seul un directeur peut modifier un compte directeur.');
    return t;
  };
  api.patch('/users/:id', requireRole(...STAFF), (req, res) => {
    const t = loadTarget(req), role = req.body?.role;
    if (!assignable(req.user).includes(role)) fail(403, 'Vous ne pouvez pas attribuer ce rôle.');
    if (t.role === 'directeur' && role !== 'directeur' && directeurs() <= 1) fail(409, 'L\'hôtel doit garder au moins un directeur.');
    db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, t.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(t.id); // reconnexion obligatoire avec les nouveaux droits
    audit(req, 'rôle modifié', `${t.email} : ${ROLE_NAMES[t.role]} → ${ROLE_NAMES[role]}`);
    res.json({ ok: true });
  });
  api.delete('/users/:id', requireRole(...STAFF), (req, res) => {
    const t = loadTarget(req);
    if (t.role === 'directeur' && directeurs() <= 1) fail(409, 'L\'hôtel doit garder au moins un directeur.');
    db.prepare('DELETE FROM users WHERE id = ?').run(t.id);
    audit(req, 'compte supprimé', `${t.email} · ${ROLE_NAMES[t.role]}`);
    res.json({ ok: true });
  });

  // ---------------- direction ----------------
  api.get('/stats', requireRole('directeur'), (req, res) => {
    const t = today();
    const all = hotel.roomsForStaff(), rooms = all.filter(r => r.active);
    const occ = rooms.filter(r => r.state !== 'libre').length;
    const sum = (sql, ...a) => db.prepare(sql).get(...a).v || 0;
    const dayStart = new Date(clock.now()); dayStart.setHours(0, 0, 0, 0);
    const revenue = [];
    for (let i = 13; i >= 0; i--) {
      const d0 = dayStart.getTime() - i * 864e5;
      const v = sum('SELECT SUM(total) v FROM bookings WHERE paid_at >= ? AND paid_at < ?', d0, d0 + 864e5) + sum("SELECT SUM(amount) v FROM requests WHERE status = 'payee' AND paid_at >= ? AND paid_at < ?", d0, d0 + 864e5);
      revenue.push({ date: addDays(t, -i), value: Math.round(v) });
    }
    const meals = db.prepare("SELECT meal, SUM(CASE WHEN status = 'utilise' THEN guests ELSE 0 END) served, SUM(guests) planned FROM vouchers WHERE date = ? AND status != 'annule' GROUP BY meal").all(t);
    res.json({
      rooms: { total: rooms.length, occupied: occ, overdue: rooms.filter(r => r.state === 'depassee').length, free: rooms.length - occ, preparing: all.length - rooms.length },
      occupancy: rooms.length ? Math.round(occ / rooms.length * 100) : 0,
      paid_total: Math.round(sum("SELECT SUM(paid) v FROM bookings WHERE status != 'annulee'")),
      pending_total: Math.round(sum("SELECT SUM(total) v FROM bookings WHERE status = 'en_attente'") + sum("SELECT SUM(amount) v FROM requests WHERE status = 'en_attente'")),
      pending_count: sum("SELECT COUNT(*) v FROM bookings WHERE status = 'en_attente'") + sum("SELECT COUNT(*) v FROM requests WHERE status = 'en_attente'"),
      arrivals: sum("SELECT COUNT(*) v FROM bookings WHERE start_date = ? AND status IN ('confirmee','en_attente')", t),
      departures: sum("SELECT COUNT(*) v FROM bookings WHERE end_date = ? AND status = 'en_cours'", t),
      scans: { ok: sum("SELECT COUNT(*) v FROM scans WHERE result = 'ok' AND at >= ?", dayStart.getTime()), refused: sum("SELECT COUNT(*) v FROM scans WHERE result = 'refuse' AND at >= ?", dayStart.getTime()) },
      meals: Object.fromEntries(['B', 'L', 'D'].map(m => { const r = meals.find(x => x.meal === m); return [m, { served: r?.served || 0, planned: r?.planned || 0 }]; })),
      users: Object.fromEntries(db.prepare('SELECT role, COUNT(*) n FROM users GROUP BY role').all().map(r => [r.role, r.n])),
      revenue
    });
  });
  api.get('/audit', requireRole('directeur'), (req, res) => {
    res.json(db.prepare('SELECT id, user_name, action, detail, at FROM audit ORDER BY at DESC, id DESC LIMIT 150').all());
  });
  api.put('/settings', requireRole('directeur'), (req, res) => {
    const cur = hotel.settings(), b = req.body || {};
    const num = (v, a, z) => typeof v === 'number' && Number.isFinite(v) && v >= a && v <= z;
    const time = v => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
    const next = { ...cur };
    if (b.prices) { for (const k of Object.keys(ROOM_TYPES)) if (!num(b.prices[k], 1, 20000)) fail(400, 'Prix de chambre invalide.'); next.prices = Object.fromEntries(Object.keys(ROOM_TYPES).map(k => [k, Math.round(b.prices[k] * 100) / 100])); }
    if (b.meals) { for (const k of 'BLD') if (!num(b.meals[k], 0, 1000)) fail(400, 'Prix de repas invalide.'); next.meals = { B: b.meals.B, L: b.meals.L, D: b.meals.D }; }
    if (b.tax != null) { if (!num(b.tax, 0, 100)) fail(400, 'Taxe invalide.'); next.tax = b.tax; }
    if (b.hours) { for (const k of 'BLD') if (!Array.isArray(b.hours[k]) || !time(b.hours[k][0]) || !time(b.hours[k][1]) || b.hours[k][0] >= b.hours[k][1]) fail(400, 'Horaires invalides.'); next.hours = { B: b.hours.B, L: b.hours.L, D: b.hours.D }; }
    if (b.checkout != null) { if (!time(b.checkout)) fail(400, 'Heure de départ invalide.'); next.checkout = b.checkout; }
    if (b.strictHours != null) next.strictHours = !!b.strictHours;
    saveSettings(db, { prices: next.prices, meals: next.meals, tax: next.tax, hours: next.hours, checkout: next.checkout, strictHours: next.strictHours });
    audit(req, 'tarifs modifiés');
    res.json({ ok: true });
  });

  api.use((req, res, next) => next(new HttpError(404, 'Ressource introuvable.')));
  app.use('/api', api);

  // ---------------- site ----------------
  app.use(express.static(path.join(ROOT, 'public'), { extensions: ['html'], maxAge: '1h', setHeaders: (res, p) => { if (p.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache'); } }));
  app.get('/app', (req, res) => res.sendFile(path.join(ROOT, 'public', 'app.html')));

  // ---------------- erreurs ----------------
  app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    if (err.type === 'entity.parse.failed' || err.type === 'entity.too.large') return res.status(400).json({ error: 'Requête invalide.' });
    console.error(err);
    res.status(500).json({ error: 'Erreur interne. Réessayez.' });
  });

  const timer = setInterval(() => { try { hotel.tick(); } catch (e) { console.error('tick', e); } }, Number(process.env.TICK_MS || 30000));
  timer.unref();
  return { app, db, hotel, events, close() { clearInterval(timer); events.closeAll(); db.close(); } };
}
