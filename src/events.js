// Temps réel : flux Server-Sent Events par utilisateur + notifications enregistrées
export function createEvents(db, clock) {
  const streams = new Map(); // userId -> Set(res)

  function attach(user, res) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no'
    });
    res.write('retry: 4000\n\n');
    if (!streams.has(user.id)) streams.set(user.id, new Set());
    const set = streams.get(user.id);
    set.add(res);
    const ping = setInterval(() => res.write(': ping\n\n'), 25000);
    res.on('close', () => { clearInterval(ping); set.delete(res); if (!set.size) streams.delete(user.id); });
  }

  function send(userId, event, data) {
    const set = streams.get(userId);
    if (!set) return;
    const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of set) res.write(msg);
  }

  const usersWithRoles = roles => db.prepare(`SELECT id FROM users WHERE role IN (${roles.map(() => '?').join(',')})`).all(...roles).map(r => r.id);

  function toRoles(roles, event, data) { for (const id of usersWithRoles(roles)) send(id, event, data); }

  function notify(userId, kind, title, body) {
    const r = db.prepare('INSERT INTO notifications(user_id, kind, title, body, created_at) VALUES (?,?,?,?,?)').run(userId, kind, title, body, clock.now());
    send(userId, 'notification', { id: Number(r.lastInsertRowid), kind, title, body, created_at: clock.now() });
  }

  function notifyRoles(roles, kind, title, body) { for (const id of usersWithRoles(roles)) notify(id, kind, title, body); }

  // Signal « quelque chose a changé » pour rafraîchir les écrans concernés
  function changed(scope, extraUserIds = []) {
    toRoles(['responsable', 'directeur'], 'changed', { scope });
    for (const id of extraUserIds) if (id) send(id, 'changed', { scope });
  }

  function closeAll() { for (const set of streams.values()) for (const res of set) res.end(); streams.clear(); }

  return { attach, send, toRoles, notify, notifyRoles, changed, closeAll };
}
