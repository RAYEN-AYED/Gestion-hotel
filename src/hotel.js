// Règles métier de l'hôtel : disponibilités, réservations, paiements, codes repas, scans
import QRCode from 'qrcode';
import { tx } from './db.js';
import { ROOM_TYPES, MEALS, PLANS, getSettings, quoteDays, mealsPrice, planMeals, round2, isPlan } from './catalog.js';
import { clock, today, addDays, diffDays, parseDate, minutesNow, hm, at, randomCode, looksLikeCode, codeHint, bookingRef, fail } from './util.js';

const ACTIVE = "('en_attente','confirmee','en_cours')";

export function createHotel(db, events) {
  const q = {
    room: db.prepare('SELECT * FROM rooms WHERE id = ?'),
    rooms: db.prepare('SELECT * FROM rooms ORDER BY floor, number'),
    booking: db.prepare('SELECT * FROM bookings WHERE id = ?'),
    days: db.prepare('SELECT date, plan, extension FROM booking_days WHERE booking_id = ? ORDER BY date'),
    requests: db.prepare('SELECT * FROM requests WHERE booking_id = ? ORDER BY created_at DESC'),
    vouchers: db.prepare('SELECT * FROM vouchers WHERE booking_id = ? ORDER BY date, CASE meal WHEN \'B\' THEN 1 WHEN \'L\' THEN 2 ELSE 3 END'),
    overlap: db.prepare(`SELECT id FROM bookings WHERE room_id = ? AND status IN ${ACTIVE} AND start_date < ? AND (CASE WHEN status = 'en_cours' AND end_date <= ? THEN ? ELSE end_date END) > ? AND id != ? LIMIT 1`),
    insVoucher: db.prepare('INSERT INTO vouchers(code, booking_id, date, meal, guests, source) VALUES (?,?,?,?,?,?)'),
    codeExists: db.prepare('SELECT 1 FROM vouchers WHERE code = ?')
  };

  const settings = () => getSettings(db);

  // Une réservation « en cours » dont l'heure de départ est passée occupe encore la chambre aujourd'hui
  function isOverdue(b, s = settings()) {
    return b.status === 'en_cours' && clock.now() >= at(b.end_date, s.checkout);
  }

  function roomFree(roomId, start, end, ignoreId = 0) {
    const t = today();
    return !q.overlap.get(roomId, end, t, addDays(t, 1), start, ignoreId);
  }

  // Booking qui occupe la chambre aujourd'hui (ou séjour dépassé)
  function currentBooking(roomId) {
    const t = today();
    return db.prepare(`SELECT * FROM bookings WHERE room_id = ? AND status IN ${ACTIVE}
      AND start_date <= ? AND (end_date > ? OR status = 'en_cours') ORDER BY CASE status WHEN 'en_cours' THEN 0 ELSE 1 END, start_date LIMIT 1`).get(roomId, t, t);
  }

  function roomsForClient(start, nights) {
    const end = addDays(start, nights);
    return q.rooms.all().filter(r => r.active).map(r => ({ id: r.id, number: r.number, floor: r.floor, type: r.type, available: roomFree(r.id, start, end) }));
  }

  function roomsForStaff() {
    const s = settings();
    return q.rooms.all().map(r => {
      const b = currentBooking(r.id);
      let state = 'libre';
      if (b) state = isOverdue(b, s) ? 'depassee' : 'occupee';
      return {
        id: r.id, number: r.number, floor: r.floor, type: r.type, state, active: !!r.active,
        booking: b ? { id: b.id, ref: b.ref, guest_name: b.guest_name, status: b.status, start_date: b.start_date, end_date: b.end_date, guests: b.guests } : null
      };
    });
  }

  // ---------- codes repas ----------
  function uniqueCode() {
    for (let i = 0; i < 8; i++) {
      const c = randomCode();
      if (!q.codeExists.get(c)) return c;
    }
    fail(500, 'Génération de code impossible.');
  }
  function issueVouchers(bookingId, date, meals, guests, source) {
    for (const m of meals) {
      // la contrainte UNIQUE de la base garantit qu'un code ne peut jamais exister deux fois
      for (let tries = 0; ; tries++) {
        try { q.insVoucher.run(uniqueCode(), bookingId, date, m, guests, source); break; } catch (e) { if (tries > 5 || !/UNIQUE/.test(e.message)) throw e; }
      }
    }
  }

  // ---------- lecture détaillée ----------
  async function bookingView(b, { withCodes = false, staff = false } = {}) {
    const s = settings();
    const days = q.days.all(b.id).map(d => ({ ...d, extension: !!d.extension, plan_name: PLANS[d.plan] }));
    const requests = q.requests.all(b.id).map(r => ({ id: r.id, kind: r.kind, payload: JSON.parse(r.payload), amount: r.amount, status: r.status, created_at: r.created_at, paid_at: r.paid_at }));
    let vouchers = q.vouchers.all(b.id);
    const out = {
      id: b.id, ref: b.ref, status: b.status, overdue: isOverdue(b, s),
      room: { id: b.room_id, number: b.room_number, type: b.room_type, type_name: ROOM_TYPES[b.room_type]?.name },
      start_date: b.start_date, end_date: b.end_date, nights: diffDays(b.start_date, b.end_date), guests: b.guests,
      guest_name: b.guest_name, guest_phone: b.guest_phone, guest_email: b.guest_email, guest_nationality: b.guest_nationality, note: b.note,
      total: b.total, paid: b.paid, created_at: b.created_at, paid_at: b.paid_at, checkin_at: b.checkin_at, checkout_at: b.checkout_at,
      days, requests,
      meals_served: vouchers.filter(v => v.status === 'utilise').length,
      meals_total: vouchers.filter(v => v.status !== 'annule').length
    };
    if (withCodes && ['confirmee', 'en_cours'].includes(b.status)) {
      const t = today();
      out.vouchers = [];
      for (const v of vouchers) {
        if (v.status === 'annule') continue;
        const item = { id: v.id, date: v.date, meal: v.meal, meal_name: MEALS[v.meal].name, guests: v.guests, source: v.source, status: v.status, used_at: v.used_at, hours: s.hours[v.meal] };
        if (v.status === 'actif' && v.date >= t) {
          item.code = v.code;
          item.qr = await QRCode.toString(v.code, { type: 'svg', errorCorrectionLevel: 'M', margin: 1, color: { dark: '#12100d', light: '#ffffff' } });
        }
        out.vouchers.push(item);
      }
    } else if (staff) {
      out.vouchers = vouchers.filter(v => v.status !== 'annule').map(v => ({ id: v.id, date: v.date, meal: v.meal, meal_name: MEALS[v.meal].name, guests: v.guests, status: v.status, used_at: v.used_at, source: v.source }));
    }
    return out;
  }

  // ---------- réservation ----------
  function createBooking(user, input) {
    const s = settings();
    const room = q.room.get(Number(input.roomId));
    if (!room || !room.active) fail(404, 'Chambre introuvable.');
    const start = input.start;
    if (!parseDate(start)) fail(400, 'Date d\'arrivée invalide.');
    if (start < today()) fail(400, 'La date d\'arrivée est déjà passée.');
    if (diffDays(today(), start) > 365) fail(400, 'Réservation possible jusqu\'à un an à l\'avance.');
    const plans = input.plans;
    if (!Array.isArray(plans) || plans.length < 1 || plans.length > 30 || !plans.every(isPlan)) fail(400, 'Choisissez une formule pour chaque jour (30 jours maximum).');
    const guests = Number(input.guests);
    const cap = ROOM_TYPES[room.type].cap;
    if (!Number.isInteger(guests) || guests < 1 || guests > cap) fail(400, `Cette chambre accueille ${cap} personne${cap > 1 ? 's' : ''} au maximum.`);
    const end = addDays(start, plans.length);
    const quote = quoteDays(s, room.type, plans, guests);
    return tx(db, () => {
      if (!roomFree(room.id, start, end)) fail(409, 'Cette chambre vient d\'être réservée sur ces dates. Choisissez-en une autre.');
      let ref;
      do { ref = bookingRef(); } while (db.prepare('SELECT 1 FROM bookings WHERE ref = ?').get(ref));
      const r = db.prepare(`INSERT INTO bookings(ref, user_id, room_id, room_number, room_type, start_date, end_date, guests, guest_name, guest_phone, guest_email, guest_nationality, note, status, total, created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?, 'en_attente', ?, ?)`).run(ref, user.id, room.id, room.number, room.type, start, end, guests,
        input.guestName, input.guestPhone, user.email, input.nationality || '', input.note || '', quote.total, clock.now());
      const id = Number(r.lastInsertRowid);
      const ins = db.prepare('INSERT INTO booking_days(booking_id, date, plan) VALUES (?,?,?)');
      plans.forEach((p, i) => ins.run(id, addDays(start, i), p));
      return { id, ref, total: quote.total, end };
    });
  }

  function confirmPayment(bookingId) {
    return tx(db, () => {
      const b = q.booking.get(bookingId);
      if (!b) fail(404, 'Réservation introuvable.');
      if (b.status !== 'en_attente') fail(409, 'Cette réservation est déjà réglée ou annulée.');
      db.prepare("UPDATE bookings SET status = 'confirmee', paid = total, paid_at = ? WHERE id = ?").run(clock.now(), b.id);
      for (const d of q.days.all(b.id)) issueVouchers(b.id, d.date, planMeals(d.plan), b.guests, 'sejour');
      return b;
    });
  }

  function cancelBooking(b) {
    tx(db, () => {
      db.prepare("UPDATE bookings SET status = 'annulee' WHERE id = ?").run(b.id);
      db.prepare("UPDATE vouchers SET status = 'annule' WHERE booking_id = ? AND status = 'actif'").run(b.id);
      db.prepare("UPDATE requests SET status = 'refusee' WHERE booking_id = ? AND status = 'en_attente'").run(b.id);
    });
  }

  function checkout(b) {
    tx(db, () => {
      db.prepare("UPDATE bookings SET status = 'terminee', checkout_at = ? WHERE id = ?").run(clock.now(), b.id);
      db.prepare("UPDATE vouchers SET status = 'annule' WHERE booking_id = ? AND status = 'actif'").run(b.id);
      db.prepare("UPDATE requests SET status = 'expiree' WHERE booking_id = ? AND status = 'en_attente'").run(b.id);
    });
  }

  // ---------- demandes après confirmation : repas en plus, prolongation ----------
  function createRequest(b, input) {
    const s = settings();
    if (!['confirmee', 'en_cours'].includes(b.status)) fail(409, 'Le séjour doit être confirmé (payé) pour ajouter une demande.');
    if (clock.now() >= at(b.end_date, s.checkout)) fail(409, 'Le séjour est terminé.');
    if (db.prepare("SELECT COUNT(*) n FROM requests WHERE booking_id = ? AND status = 'en_attente'").get(b.id).n >= 5) fail(429, 'Réglez d\'abord vos demandes en attente.');
    let payload, amount;
    if (input.kind === 'repas') {
      const date = input.date;
      if (!parseDate(date) || date < b.start_date || date >= b.end_date) fail(400, 'Choisissez un jour de votre séjour.');
      if (date < today()) fail(400, 'Ce jour est déjà passé.');
      const meals = Array.isArray(input.meals) ? [...new Set(input.meals)].filter(m => MEALS[m]) : [];
      if (!meals.length) fail(400, 'Choisissez au moins un repas.');
      const guests = input.guests == null ? b.guests : Number(input.guests);
      if (!Number.isInteger(guests) || guests < 1 || guests > 8) fail(400, 'Nombre de personnes invalide.');
      payload = { date, meals: meals.sort((x, y) => 'BLD'.indexOf(x) - 'BLD'.indexOf(y)), guests };
      amount = mealsPrice(s, meals, guests);
    } else if (input.kind === 'prolongation') {
      const plans = input.plans;
      if (!Array.isArray(plans) || plans.length < 1 || plans.length > 14 || !plans.every(isPlan)) fail(400, 'Choisissez une formule pour chaque jour ajouté (14 jours maximum).');
      const room = q.room.get(b.room_id);
      if (!room) fail(409, 'Chambre indisponible.');
      if (!roomFree(room.id, b.end_date, addDays(b.end_date, plans.length), b.id)) fail(409, 'La chambre est déjà réservée après votre séjour. Contactez la réception.');
      payload = { from: b.end_date, plans };
      amount = quoteDays(s, room.type, plans, b.guests).total;
    } else fail(400, 'Type de demande inconnu.');
    const r = db.prepare("INSERT INTO requests(booking_id, kind, payload, amount, status, created_at) VALUES (?,?,?,?, 'en_attente', ?)").run(b.id, input.kind, JSON.stringify(payload), amount, clock.now());
    return { id: Number(r.lastInsertRowid), kind: input.kind, payload, amount };
  }

  function payRequest(reqId) {
    return tx(db, () => {
      const r = db.prepare('SELECT * FROM requests WHERE id = ?').get(reqId);
      if (!r) fail(404, 'Demande introuvable.');
      if (r.status !== 'en_attente') fail(409, 'Cette demande n\'est plus en attente.');
      const b = q.booking.get(r.booking_id);
      if (!['confirmee', 'en_cours'].includes(b.status)) fail(409, 'Le séjour n\'est plus actif.');
      const p = JSON.parse(r.payload);
      if (r.kind === 'repas') {
        issueVouchers(b.id, p.date, p.meals, p.guests, 'extra');
      } else {
        if (p.from !== b.end_date) fail(409, 'Le séjour a changé, refaites la demande.');
        const newEnd = addDays(b.end_date, p.plans.length);
        if (!roomFree(b.room_id, b.end_date, newEnd, b.id)) fail(409, 'La chambre n\'est plus libre sur ces dates.');
        const ins = db.prepare('INSERT INTO booking_days(booking_id, date, plan, extension) VALUES (?,?,?,1)');
        p.plans.forEach((pl, i) => {
          const d = addDays(b.end_date, i);
          ins.run(b.id, d, pl);
          issueVouchers(b.id, d, planMeals(pl), b.guests, 'sejour');
        });
        db.prepare('UPDATE bookings SET end_date = ?, overdue_notified = 0 WHERE id = ?').run(newEnd, b.id);
      }
      db.prepare('UPDATE bookings SET total = round(total + ?, 2), paid = round(paid + ?, 2) WHERE id = ?').run(r.amount, r.amount, b.id);
      db.prepare("UPDATE requests SET status = 'payee', paid_at = ? WHERE id = ?").run(clock.now(), r.id);
      return { request: r, booking: b, payload: p };
    });
  }

  // ---------- scan au restaurant ----------
  function scan(guard, raw) {
    const s = settings();
    const code = typeof raw === 'string' ? raw.trim() : '';
    const log = (voucherId, result, reason) => db.prepare('INSERT INTO scans(voucher_id, code_hint, result, reason, guard_id, at) VALUES (?,?,?,?,?,?)').run(voucherId, codeHint(code), result, reason, guard.id, clock.now());
    const refuse = (reason, v = null, extra = {}) => { log(v ? v.id : null, 'refuse', reason); return { ok: false, reason, ...extra }; };
    if (!looksLikeCode(code)) return refuse('Code invalide : ce n\'est pas un code Alcôve.');
    const v = db.prepare(`SELECT v.*, b.status AS b_status, b.room_number, b.guest_name, b.user_id FROM vouchers v JOIN bookings b ON b.id = v.booking_id WHERE v.code = ?`).get(code);
    if (!v) return refuse('Code inconnu : aucun repas ne correspond.');
    const info = { meal: MEALS[v.meal].name, room: v.room_number, guests: v.guests, guest: v.guest_name.split(' ')[0], date: v.date };
    if (v.status === 'utilise') {
      const d = new Date(v.used_at);
      return refuse(`Déjà utilisé le ${d.toLocaleDateString('fr-FR')} à ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}.`, v, info);
    }
    if (v.status === 'annule' || !['confirmee', 'en_cours'].includes(v.b_status)) return refuse('Code annulé : séjour non actif.', v, info);
    const t = today();
    if (v.date !== t) return refuse(v.date > t ? `Pas encore valable : prévu le ${v.date.split('-').reverse().join('/')}.` : `Expiré : prévu le ${v.date.split('-').reverse().join('/')}.`, v, info);
    const [h1, h2] = s.hours[v.meal];
    const now = minutesNow();
    if (s.strictHours && (now < hm(h1) - 15 || now > hm(h2))) return refuse(`Hors horaires du ${MEALS[v.meal].name.toLowerCase()} (${h1}–${h2}).`, v, info);
    // Mise à jour atomique : un code ne peut passer qu'une seule fois, même avec deux scans simultanés
    const r = db.prepare("UPDATE vouchers SET status = 'utilise', used_at = ?, used_by = ? WHERE id = ? AND status = 'actif'").run(clock.now(), guard.id, v.id);
    if (r.changes !== 1) return refuse('Déjà utilisé à l\'instant.', v, info);
    log(v.id, 'ok', 'Valide');
    if (v.user_id) {
      events.send(v.user_id, 'voucher-used', { id: v.id, meal: info.meal, date: v.date });
      events.notify(v.user_id, 'repas', `${info.meal} validé — bon appétit !`, `Votre code a été scanné à l'entrée du restaurant (${info.guests} pers.). Il est maintenant supprimé de l'application.`);
    }
    events.toRoles(['directeur'], 'changed', { scope: 'scans' });
    return { ok: true, reason: 'Valide', ...info };
  }

  // ---------- tâches planifiées ----------
  const REMIND_MS = Number(process.env.REMIND_MS || 3 * 3600e3);
  function tick() {
    const s = settings();
    const t = today(), now = clock.now(), mins = minutesNow();
    // 1. heure des repas réglés
    for (const m of ['B', 'L', 'D']) {
      const [h1, h2] = s.hours[m];
      if (mins < hm(h1) || mins >= hm(h2)) continue;
      const due = db.prepare(`SELECT v.id, v.guests, b.user_id, b.room_number FROM vouchers v JOIN bookings b ON b.id = v.booking_id
        WHERE v.date = ? AND v.meal = ? AND v.status = 'actif' AND v.notified_at IS NULL AND b.status IN ('confirmee','en_cours')`).all(t, m);
      for (const v of due) {
        db.prepare('UPDATE vouchers SET notified_at = ? WHERE id = ?').run(now, v.id);
        if (v.user_id) events.notify(v.user_id, 'repas', `C'est l'heure du ${MEALS[m].name.toLowerCase()} 🍽️`, `Servi de ${h1} à ${h2} au restaurant. Présentez votre QR code à l'entrée (${v.guests} pers.).`);
      }
    }
    // 2. demandes non payées : rappels puis expiration en fin de séjour
    const pend = db.prepare(`SELECT r.*, b.user_id, b.end_date, b.status AS b_status, b.room_number FROM requests r JOIN bookings b ON b.id = r.booking_id WHERE r.status = 'en_attente'`).all();
    for (const r of pend) {
      const label = r.kind === 'repas' ? 'repas supplémentaire' : 'prolongation du séjour';
      if (!['confirmee', 'en_cours'].includes(r.b_status) || now >= at(r.end_date, s.checkout)) {
        db.prepare("UPDATE requests SET status = 'expiree' WHERE id = ?").run(r.id);
        if (r.user_id) events.notify(r.user_id, 'paiement', 'Demande non prise en compte', `Votre ${label} (${r.amount} €) n'a pas été réglée avant la fin du séjour : elle est annulée.`);
        events.changed('requests', [r.user_id]);
        continue;
      }
      if (!r.last_reminder_at || now - r.last_reminder_at >= REMIND_MS) {
        db.prepare('UPDATE requests SET last_reminder_at = ? WHERE id = ?').run(now, r.id);
        if (r.user_id && r.last_reminder_at) events.notify(r.user_id, 'paiement', 'Rappel : paiement en attente', `Votre ${label} (${r.amount} €) n'est pas encore réglée. Passez à la réception : sans paiement, elle ne sera pas prise en compte.`);
      }
    }
    // 3. séjours dépassés : clé non rendue → alerte à la réception
    const over = db.prepare("SELECT * FROM bookings WHERE status = 'en_cours' AND overdue_notified = 0").all().filter(b => isOverdue(b, s));
    for (const b of over) {
      db.prepare('UPDATE bookings SET overdue_notified = 1 WHERE id = ?').run(b.id);
      events.notifyRoles(['responsable', 'directeur'], 'alerte', `Chambre ${b.room_number} : départ dépassé`, `${b.guest_name} devait partir le ${b.end_date.split('-').reverse().join('/')} à ${s.checkout} et n'a pas rendu la clé.`);
      events.changed('rooms');
    }
    // 4. réservations jamais réglées : libérées au bout de 24 h
    const stale = db.prepare("SELECT * FROM bookings WHERE status = 'en_attente' AND created_at < ?").all(now - 24 * 3600e3);
    for (const b of stale) {
      cancelBooking(b);
      if (b.user_id) events.notify(b.user_id, 'paiement', 'Réservation annulée', `La réservation ${b.ref} n'a pas été réglée sous 24 h : la chambre ${b.room_number} est libérée.`);
      events.changed('rooms', [b.user_id]);
    }
  }

  return { settings, isOverdue, roomFree, currentBooking, roomsForClient, roomsForStaff, bookingView, createBooking, confirmPayment, cancelBooking, checkout, createRequest, payRequest, scan, tick, issueVouchers, q };
}
