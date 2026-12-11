// Tests de l'API et de la sécurité (node --test) — base en mémoire, serveur sur un port libre
process.env.TZ = 'Africa/Tunis';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../src/app.js';
import { clock, today, addDays, at, randomCode, looksLikeCode, CODE_ALPHABET, CODE_LENGTH } from '../src/util.js';

let srv, base, ctx;
const PW = 'Alcove#2026';

before(async () => {
  ctx = createApp({ dbFile: ':memory:', demo: true, limits: { login: 1000, ip: 5000, register: 1000 } });
  srv = http.createServer(ctx.app);
  await new Promise(r => srv.listen(0, r));
  base = `http://127.0.0.1:${srv.address().port}`;
});
after(() => { ctx.close(); srv.close(); clock.reset(); });

// petit client HTTP avec cookie de session
function agent() {
  let cookie = '';
  const call = async (method, path, body, { csrf = true } = {}) => {
    const res = await fetch(base + '/api' + path, {
      method, headers: { ...(csrf ? { 'X-Alcove': '1' } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined
    });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    let data = null; try { data = await res.json(); } catch { /* vide */ }
    return { status: res.status, data, headers: res.headers };
  };
  return { call, get: p => call('GET', p), post: (p, b) => call('POST', p, b || {}), patch: (p, b) => call('PATCH', p, b), put: (p, b) => call('PUT', p, b), del: p => call('DELETE', p), cookie: () => cookie };
}
async function login(email) { const a = agent(); const r = await a.post('/auth/login', { email, password: PW }); assert.equal(r.status, 200, JSON.stringify(r.data)); return a; }
let n = 0;
async function newClient() { const a = agent(); n++; const r = await a.post('/auth/register', { name: 'Test Client ' + n, email: `t${n}.${Date.now()}@exemple.tn`, phone: '+216 20 000 0' + String(n).padStart(2, '0'), password: 'MotDePasse' + n + 'x' }); assert.equal(r.status, 201, JSON.stringify(r.data)); return a; }
async function freeRoom(a, start, nights, type) {
  const r = await a.get(`/rooms?start=${start}&nights=${nights}`);
  return r.data.rooms.find(x => x.available && (!type || x.type === type));
}

test('en-têtes de sécurité (CSP, anti-iframe, nosniff) présents', async () => {
  const r = await fetch(base + '/api/catalog');
  assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
  assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(r.headers.get('x-powered-by'), null);
});

test('anti-CSRF : une requête sans en-tête applicatif ou d\'une autre origine est refusée', async () => {
  const a = agent();
  const r = await a.call('POST', '/auth/login', { email: 'client@alcove.tn', password: PW }, { csrf: false });
  assert.equal(r.status, 403);
  const r2 = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'X-Alcove': '1', 'Content-Type': 'application/json', Origin: 'https://pirate.example' }, body: JSON.stringify({ email: 'client@alcove.tn', password: PW }) });
  assert.equal(r2.status, 403);
});

test('connexion : message générique, cookie HttpOnly SameSite=Strict, verrouillage après 5 erreurs', async () => {
  const a = agent();
  const bad = await a.post('/auth/login', { email: 'client@alcove.tn', password: 'faux-mot-de-passe1' });
  assert.equal(bad.status, 401);
  const unknown = await a.post('/auth/login', { email: 'personne@alcove.tn', password: 'faux-mot-de-passe1' });
  assert.equal(unknown.data.error, bad.data.error);
  const ok = await a.call('POST', '/auth/login', { email: 'restaurant@alcove.tn', password: PW });
  const sc = ok.headers.get('set-cookie');
  assert.match(sc, /HttpOnly/i); assert.match(sc, /SameSite=Strict/i);
  // verrouillage
  const v = await newClient(); const me = (await v.get('/me')).data.user;
  const x = agent();
  for (let i = 0; i < 5; i++) await x.post('/auth/login', { email: me.email, password: 'mauvais' + i + 'xxxx' });
  const locked = await x.post('/auth/login', { email: me.email, password: 'MotDePasse' + n + 'x' });
  assert.equal(locked.status, 429);
});

test('inscription : mot de passe faible refusé, compte créé avec le rôle client uniquement', async () => {
  const a = agent();
  const weak = await a.post('/auth/register', { name: 'Faible', email: 'faible@exemple.tn', phone: '+216 20 111 222', password: 'court' });
  assert.equal(weak.status, 400);
  const sneaky = await a.post('/auth/register', { name: 'Pirate', email: 'pirate@exemple.tn', phone: '+216 20 111 223', password: 'Directeur2026', role: 'directeur' });
  assert.equal(sneaky.status, 201);
  assert.equal(sneaky.data.user.role, 'client');
});

test('rôles : chacun ne voit que ce qui le concerne', async () => {
  const c = await login('client@alcove.tn'), g = await login('restaurant@alcove.tn'), r = await login('reception@alcove.tn');
  assert.equal((await c.get('/users')).status, 403);
  assert.equal((await c.post('/scan', { code: 'x' })).status, 403);
  assert.equal((await c.get('/stats')).status, 403);
  assert.equal((await c.get('/payments/pending')).status, 403);
  assert.equal((await g.get('/rooms')).status, 403);
  assert.equal((await g.get('/users')).status, 403);
  assert.equal((await g.get('/bookings')).status, 403);
  assert.equal((await r.get('/stats')).status, 403);
  assert.equal((await r.put('/settings', { tax: 0 })).status, 403);
  assert.equal((await r.post('/scan', { code: 'x' })).status, 403);
  assert.equal((await agent().get('/bookings/mine')).status, 401);
  // le client ne voit jamais les noms des autres clients
  const rooms = (await c.get('/rooms')).data.rooms;
  assert.ok(rooms.every(x => !('booking' in x) && !('guest_name' in x)));
});

test('comptes : seul un directeur gère les directeurs, il en reste toujours un', async () => {
  const r = await login('reception@alcove.tn'), d = await login('direction@alcove.tn');
  const users = (await r.get('/users')).data.users;
  const dir = users.find(u => u.role === 'directeur');
  assert.equal((await r.patch('/users/' + dir.id, { role: 'client' })).status, 403);
  assert.equal((await r.del('/users/' + dir.id)).status, 403);
  assert.equal((await r.post('/users', { name: 'Nouveau Chef', email: 'chef@alcove.tn', phone: '+216 71 000 009', role: 'directeur', password: 'Directeur2026x' })).status, 403);
  const created = await r.post('/users', { name: 'Garde Deux', email: 'garde2@alcove.tn', phone: '+216 71 000 010', role: 'gardien', password: 'GardeDeux2026' });
  assert.equal(created.status, 201);
  // le directeur ne peut pas se rétrograder lui-même, ni supprimer le dernier directeur
  assert.equal((await d.patch('/users/' + dir.id, { role: 'client' })).status, 403);
  const g2 = (await d.get('/users')).data.users.find(u => u.email === 'garde2@alcove.tn');
  assert.equal((await d.patch('/users/' + g2.id, { role: 'responsable' })).status, 200);
  assert.equal((await d.del('/users/' + g2.id)).status, 200);
});

test('codes repas : 30 caractères, lettres + chiffres + symboles, jamais répétés', () => {
  const seen = new Set();
  for (let i = 0; i < 20000; i++) {
    const c = randomCode();
    assert.equal(c.length, CODE_LENGTH);
    assert.ok(looksLikeCode(c));
    assert.match(c, /[A-Z]/); assert.match(c, /[a-z]/); assert.match(c, /\d/); assert.match(c, /[!#$%&*+\-=?@^_~]/);
    assert.ok(!seen.has(c)); seen.add(c);
  }
  assert.ok(![...CODE_ALPHABET].some(ch => '0O1lI'.includes(ch)));
});

test('réservation : prix recalculé par le serveur, double réservation refusée, client isolé', async () => {
  const a = await newClient(), b = await newClient();
  const start = addDays(today(), 40);
  const room = await freeRoom(a, start, 3, 'classique');
  const cat = (await a.get('/catalog')).data;
  const r = await a.post('/bookings', { roomId: room.id, start, plans: ['', 'BD', 'BLD'], guests: 2, guestName: 'Client Test', guestPhone: '+216 20 333 444', total: 1 });
  assert.equal(r.status, 201);
  const p = cat.types.classique.price, m = cat.meals;
  const expected = 3 * p + 2 * (m.B.price + m.D.price) + 2 * (m.B.price + m.L.price + m.D.price) + 3 * 2 * cat.tax;
  assert.equal(r.data.total, expected);
  const clash = await b.post('/bookings', { roomId: room.id, start: addDays(start, 1), plans: ['B'], guests: 1, guestName: 'Autre Client', guestPhone: '+216 20 333 445' });
  assert.equal(clash.status, 409);
  assert.equal((await b.post(`/bookings/${r.data.id}/cancel`)).status, 404);
  const tooMany = await b.post('/bookings', { roomId: room.id, start: addDays(start, 10), plans: ['B'], guests: 5, guestName: 'Autre Client', guestPhone: '+216 20 333 445' });
  assert.equal(tooMany.status, 400);
  const past = await b.post('/bookings', { roomId: room.id, start: addDays(today(), -2), plans: ['B'], guests: 1, guestName: 'Autre Client', guestPhone: '+216 20 333 445' });
  assert.equal(past.status, 400);
});

async function paidStayToday(plans = ['BLD', 'BLD']) {
  const a = await newClient(), r = await login('reception@alcove.tn');
  const room = await freeRoom(a, today(), plans.length);
  const b = await a.post('/bookings', { roomId: room.id, start: today(), plans, guests: 2, guestName: 'Séjour Test', guestPhone: '+216 20 555 666' });
  assert.equal(b.status, 201);
  assert.equal((await a.get('/bookings/mine')).data[0].vouchers, undefined, 'pas de QR code avant paiement');
  assert.equal((await r.post(`/bookings/${b.data.id}/pay`)).status, 200);
  const mine = (await a.get('/bookings/mine')).data.find(x => x.id === b.data.id);
  return { a, r, booking: mine, room };
}

test('paiement : les QR codes sont créés, un par repas et par jour, tous uniques', async () => {
  const { booking } = await paidStayToday(['BLD', 'BD']);
  assert.equal(booking.status, 'confirmee');
  assert.equal(booking.vouchers.length, 5);
  assert.equal(new Set(booking.vouchers.map(v => v.code)).size, 5);
  assert.ok(booking.vouchers.every(v => looksLikeCode(v.code) && v.qr.startsWith('<svg')));
});

test('scan : vert une seule fois, puis rouge ; faux code, autre jour et hors horaires refusés', async () => {
  const d = await login('direction@alcove.tn');
  await d.put('/settings', { strictHours: false });
  const { a, booking } = await paidStayToday(['BLD', 'BLD']);
  const g = await login('restaurant@alcove.tn');
  const todayV = booking.vouchers.filter(v => v.date === today());
  const tomorrowV = booking.vouchers.find(v => v.date !== today());
  const ok = await g.post('/scan', { code: todayV[0].code });
  assert.equal(ok.data.ok, true);
  assert.equal(ok.data.room, booking.room.number);
  const again = await g.post('/scan', { code: todayV[0].code });
  assert.equal(again.data.ok, false); assert.match(again.data.reason, /Déjà utilisé/);
  const fake = await g.post('/scan', { code: todayV[1].code.slice(0, 29) + (todayV[1].code[29] === 'A' ? 'B' : 'A') });
  assert.equal(fake.data.ok, false); assert.match(fake.data.reason, /inconnu/);
  const junk = await g.post('/scan', { code: '<script>alert(1)</script>' });
  assert.equal(junk.data.ok, false); assert.match(junk.data.reason, /invalide/);
  const later = await g.post('/scan', { code: tomorrowV.code });
  assert.equal(later.data.ok, false); assert.match(later.data.reason, /Pas encore valable/);
  // le code utilisé disparaît de l'application du client
  const mine = (await a.get('/bookings/mine')).data.find(x => x.id === booking.id);
  const used = mine.vouchers.find(v => v.id === todayV[0].id);
  assert.equal(used.status, 'utilise'); assert.equal(used.code, undefined);
  // horaires stricts : un petit-déjeuner scanné à 20 h est refusé
  await d.put('/settings', { strictHours: true });
  clock.set(at(today(), '20:00'));
  const lunch = todayV.find(v => v.meal === 'L');
  const h = await g.post('/scan', { code: lunch.code });
  assert.equal(h.data.ok, false); assert.match(h.data.reason, /Hors horaires du déjeuner/);
  clock.reset();
  await d.put('/settings', { strictHours: false });
});

test('scan simultané du même code : un seul passage accepté', async () => {
  const { booking } = await paidStayToday(['BLD']);
  const g1 = await login('restaurant@alcove.tn'), g2 = await login('direction@alcove.tn');
  const code = booking.vouchers[0].code;
  const res = await Promise.all([g1.post('/scan', { code }), g2.post('/scan', { code }), g1.post('/scan', { code })]);
  assert.equal(res.filter(r => r.data.ok).length, 1);
});

test('temps réel : le client reçoit l\'événement « code utilisé » au moment du scan', async () => {
  const { a, booking } = await paidStayToday(['BLD']);
  const ac = new AbortController();
  const res = await fetch(base + '/api/events', { headers: { Cookie: a.cookie() }, signal: ac.signal });
  const reader = res.body.getReader();
  const g = await login('restaurant@alcove.tn');
  await g.post('/scan', { code: booking.vouchers[0].code });
  let txt = '';
  const t0 = Date.now();
  while (!txt.includes('voucher-used') && Date.now() - t0 < 3000) { const { value } = await reader.read(); txt += new TextDecoder().decode(value); }
  ac.abort();
  assert.match(txt, /event: voucher-used/);
  assert.match(txt, /event: notification/);
});

test('repas en plus : rien sans paiement, rappel, puis QR code après encaissement', async () => {
  const { a, r, booking } = await paidStayToday(['', '']);
  const req = await a.post(`/bookings/${booking.id}/requests`, { kind: 'repas', date: today(), meals: ['D'], guests: 2 });
  assert.equal(req.status, 201);
  let mine = (await a.get('/bookings/mine')).data.find(x => x.id === booking.id);
  assert.equal(mine.vouchers.length, 0);
  // rappels de paiement par le planificateur
  ctx.db.prepare('UPDATE requests SET last_reminder_at = ? WHERE id = ?').run(clock.now() - 4 * 3600e3, req.data.id);
  ctx.hotel.tick();
  const notes = (await a.get('/notifications')).data;
  assert.ok(notes.some(x => /Rappel : paiement en attente/.test(x.title)));
  assert.equal((await a.post(`/requests/${req.data.id}/pay`)).status, 403);
  assert.equal((await r.post(`/requests/${req.data.id}/pay`)).status, 200);
  mine = (await a.get('/bookings/mine')).data.find(x => x.id === booking.id);
  assert.equal(mine.vouchers.length, 1);
  assert.equal(mine.vouchers[0].meal, 'D');
  assert.equal(mine.total, booking.total + req.data.amount);
});

test('prolongation non payée : expirée en fin de séjour, comme si rien ne s\'était passé ; porte rouge si la clé n\'est pas rendue', async () => {
  const { a, r, booking } = await paidStayToday(['B']);
  assert.equal((await r.post(`/bookings/${booking.id}/checkin`)).status, 200);
  const req = await a.post(`/bookings/${booking.id}/requests`, { kind: 'prolongation', plans: ['BD', 'BLD'] });
  assert.equal(req.status, 201);
  clock.set(at(booking.end_date, '12:30'));
  ctx.hotel.tick();
  const r2 = await login('reception@alcove.tn'); // nouvelle session : le temps a avancé
  const room = (await r2.get('/rooms')).data.rooms.find(x => x.number === booking.room.number);
  assert.equal(room.state, 'depassee');
  const cur = (await r2.get('/rooms/' + room.id)).data.current;
  assert.equal(cur.end_date, booking.end_date, 'la date de départ n\'a pas bougé');
  assert.equal(cur.requests[0].status, 'expiree');
  assert.equal(cur.total, booking.total, 'le montant n\'a pas bougé');
  const staffNotes = (await r2.get('/notifications')).data;
  assert.ok(staffNotes.some(x => x.title.includes(`Chambre ${booking.room.number}`)));
  const clientNotes = ctx.db.prepare("SELECT title FROM notifications WHERE user_id = (SELECT user_id FROM bookings WHERE id = ?)").all(booking.id);
  assert.ok(clientNotes.some(x => /non prise en compte/.test(x.title)));
  // la clé est rendue : la chambre redevient libre
  assert.equal((await r2.post(`/bookings/${booking.id}/checkout`)).status, 200);
  const after = (await r2.get('/rooms')).data.rooms.find(x => x.number === booking.room.number);
  assert.notEqual(after.state, 'depassee');
  clock.reset();
});

test('prolongation payée : séjour allongé et nouveaux QR codes', async () => {
  const { a, r, booking } = await paidStayToday(['B']);
  const room = (await r.get('/rooms')).data.rooms.find(x => x.number === booking.room.number);
  ctx.db.prepare("UPDATE bookings SET status = 'annulee' WHERE room_id = ? AND id != ? AND start_date >= ?").run(room.id, booking.id, booking.end_date);
  const req = await a.post(`/bookings/${booking.id}/requests`, { kind: 'prolongation', plans: ['BD', 'L'] });
  assert.equal(req.status, 201);
  assert.equal((await r.post(`/requests/${req.data.id}/pay`)).status, 200);
  const mine = (await a.get('/bookings/mine')).data.find(x => x.id === booking.id);
  assert.equal(mine.end_date, addDays(booking.end_date, 2));
  assert.equal(mine.days.filter(d => d.extension).length, 2);
  assert.equal(mine.vouchers.filter(v => v.date >= booking.end_date).length, 3);
});

test('notifications aux heures des repas réglés', async () => {
  const { a } = await paidStayToday(['BLD']);
  clock.set(at(today(), '12:45'));
  ctx.hotel.tick();
  clock.reset();
  const notes = (await a.get('/notifications')).data;
  assert.ok(notes.some(x => /heure du déjeuner/.test(x.title)));
  assert.ok(!notes.some(x => /heure du dîner/.test(x.title)));
});

test('chambres : ajout d\'un étage, changement de catégorie, suppression protégée', async () => {
  const r = await login('reception@alcove.tn');
  const add = await r.post('/rooms', { floor: 7, count: 4, type: 'suite' });
  assert.equal(add.status, 201);
  assert.deepEqual(add.data.added, ['701', '702', '703', '704']);
  assert.equal((await r.post('/rooms', { floor: 7, number: '701', type: 'suite' })).status, 409);
  const rooms = (await r.get('/rooms')).data.rooms;
  const r701 = rooms.find(x => x.number === '701');
  assert.equal((await r.patch('/rooms/' + r701.id, { type: 'penthouse' })).status, 200);
  assert.equal((await r.del('/rooms/' + r701.id)).status, 200);
  const busy = rooms.find(x => x.state !== 'libre');
  assert.equal((await r.del('/rooms/' + busy.id)).status, 409);
  assert.equal((await r.post('/rooms', { floor: 'x', type: 'suite' })).status, 400);
});

test('chambres en préparation : invisibles et non réservables jusqu\'à leur ouverture', async () => {
  const d = await login('direction@alcove.tn'), c = await login('client@alcove.tn');
  const add = await d.post('/rooms', { floor: 9, count: 3, type: 'deluxe' });
  assert.equal(add.status, 201); assert.equal(add.data.active, false);
  const seen = () => c.get(`/rooms?start=${addDays(today(), 50)}&nights=1`).then(r => r.data.rooms.filter(x => x.floor === 9));
  assert.equal((await seen()).length, 0);
  const staff = (await d.get('/rooms')).data.rooms.filter(x => x.floor === 9);
  assert.equal(staff.length, 3); assert.ok(staff.every(x => x.active === false));
  const a = await newClient();
  const bk = await a.post('/bookings', { roomId: staff[0].id, start: addDays(today(), 50), plans: ['B'], guests: 1, guestName: 'Client Test', guestPhone: '+216 20 333 444' });
  assert.equal(bk.status, 404);
  assert.ok(!(await (await fetch(base + '/api/public/facade')).json()).some(x => x.floor === 9));
  assert.equal((await d.patch('/rooms/' + staff[0].id, { active: true })).status, 200);
  assert.equal((await seen()).length, 1);
  assert.equal((await d.post('/floors/9/visibility', { active: true })).data.rooms, 3);
  assert.equal((await seen()).length, 3);
  assert.equal((await c.post('/floors/9/visibility', { active: false })).status, 403);
  assert.equal((await d.post('/floors/9/visibility', { active: false })).status, 200);
  assert.equal((await seen()).length, 0);
});

test('entrées malveillantes : JSON invalide, champs trop longs, injection SQL sans effet', async () => {
  const res = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'X-Alcove': '1', 'Content-Type': 'application/json' }, body: '{"email":' });
  assert.equal(res.status, 400);
  const a = agent();
  const sql = await a.post('/auth/login', { email: "' OR 1=1 --", password: "' OR '1'='1" });
  assert.equal(sql.status, 401);
  const big = await fetch(base + '/api/auth/register', { method: 'POST', headers: { 'X-Alcove': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'x'.repeat(50000) }) });
  assert.equal(big.status, 400);
});
