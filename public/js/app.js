/* =========================================================
   Alcôve — application (client, responsable, contrôle restaurant, directeur)
   ========================================================= */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- gabarits HTML sûrs (tout est échappé sauf raw()) ---------- */
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const raw = s => new Raw(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const part = v => (v instanceof Raw ? v.s : Array.isArray(v) ? v.map(part).join('') : v === false || v == null ? '' : esc(v));
function html(strings, ...vals) { let o = ''; strings.forEach((s, i) => { o += s; if (i < vals.length) o += part(vals[i]); }); return raw(o); }
const render = (el, tpl) => { el.innerHTML = tpl.s; return el; };

/* ---------- formats ---------- */
const money = n => (Math.round(n * 100) / 100).toLocaleString('fr-FR', { maximumFractionDigits: 2 }).replace(/ | /g, ' ') + ' €';
const fromIso = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const toIso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (s, n) => { const d = fromIso(s); d.setDate(d.getDate() + n); return toIso(d); };
const dShort = s => fromIso(s).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
const dLong = s => fromIso(s).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const dNum = s => s.split('-').reverse().join('/');
const tHM = ms => new Date(ms).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
const ago = ms => { const m = Math.round((Date.now() - ms) / 60000); if (m < 1) return 'à l\'instant'; if (m < 60) return `il y a ${m} min`; const h = Math.round(m / 60); if (h < 24) return `il y a ${h} h`; return new Date(ms).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }); };
const initials = n => String(n || '?').split(/\s+/).map(x => x[0]).join('').slice(0, 2).toUpperCase();
const ROLE = { client: 'Client', responsable: 'Responsable', gardien: 'Contrôle restaurant', directeur: 'Directeur' };
const STATUS = { en_attente: 'À régler', confirmee: 'Confirmé', en_cours: 'En cours', terminee: 'Terminé', annulee: 'Annulé' };
const REQ = { en_attente: 'En attente de paiement', payee: 'Réglée', expiree: 'Expirée — non prise en compte', refusee: 'Annulée' };
const MEAL_IC = { B: '☕', L: '🍽️', D: '🌙' };
const ICON = {
  check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  cross: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  key: '<svg viewBox="0 0 24 24"><circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M15 8l2 2"/></svg>',
  cash: '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/></svg>',
  cam: '<svg viewBox="0 0 24 24"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  photo: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-8 8"/></svg>',
  qr: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM18 18h3v3h-3zM14 20h2M20 14v2"/></svg>'
};

/* ---------- état ---------- */
const S = { user: null, catalog: null, es: null, notifs: [], view: null, pending: 0 };

/* ---------- API ---------- */
async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch('/api' + path, {
    method, credentials: 'same-origin',
    headers: { 'X-Alcove': '1', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  let data = null;
  try { data = await res.json(); } catch { /* réponse vide */ }
  if (res.status === 401 && S.user && path !== '/auth/login') { S.user = null; stopEvents(); go('#/connexion'); }
  if (!res.ok) { const e = new Error(data?.error || 'Erreur réseau, réessayez.'); e.status = res.status; throw e; }
  return data;
}
async function act(btn, fn) {
  if (btn) btn.classList.add('busy');
  try { return await fn(); } catch (e) { toast(e.message, 'bad'); return null; } finally { if (btn) btn.classList.remove('busy'); }
}

/* ---------- toasts, plein écran, modale ---------- */
function toast(msg, kind = '', title = '') {
  const t = document.createElement('div');
  t.className = 'toast ' + kind; t.setAttribute('role', kind === 'bad' ? 'alert' : 'status');
  render(t, html`<div>${title ? html`<b>${title}</b>` : ''}${msg}</div>`);
  $('#toasts').appendChild(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 320); }, title ? 4200 : 2900);
}
let flashT;
function flash(kind, title, text, sub = 'Touchez pour fermer', ms = 3200) {
  const f = $('#flash');
  f.className = 'flash ' + kind;
  render(f, html`<div class="big">${raw(kind === 'bad' ? ICON.cross : ICON.check)}</div><h2>${title}</h2><p>${text}</p><small>${sub}</small>`);
  f.hidden = false;
  clearTimeout(flashT); flashT = setTimeout(() => { f.hidden = true; }, ms);
  if (navigator.vibrate) navigator.vibrate(kind === 'bad' ? [120, 60, 120] : 90);
  beep(kind === 'bad' ? 220 : 880);
}
$('#flash').addEventListener('click', () => { $('#flash').hidden = true; });
let actx;
function beep(freq) {
  try {
    actx = actx || new AudioContext();
    const o = actx.createOscillator(), g = actx.createGain();
    o.frequency.value = freq; o.type = 'sine'; g.gain.value = .08;
    o.connect(g); g.connect(actx.destination); o.start();
    g.gain.exponentialRampToValueAtTime(.0001, actx.currentTime + .35); o.stop(actx.currentTime + .36);
  } catch { /* audio indisponible */ }
}

let modalClose = null, lastFocus = null;
function openModal(tpl, { wide = false, onClose } = {}) {
  const m = $('#modal'), box = $('#modalBox');
  if (!m.hidden && modalClose) modalClose(true);
  lastFocus = document.activeElement;
  box.className = 'modal__box' + (wide ? ' wide' : '');
  render(box, html`<button class="iconbtn modal__x" type="button" data-close aria-label="Fermer">${raw(ICON.cross)}</button>${tpl}`);
  m.hidden = false;
  document.body.style.overflow = 'hidden';
  modalClose = silent => { m.hidden = true; document.body.style.overflow = ''; box.innerHTML = ''; modalClose = null; if (onClose) onClose(); if (!silent && lastFocus) lastFocus.focus({ preventScroll: true }); };
  setTimeout(() => { const f = box.querySelector('[autofocus]') || box.querySelector('input,select,button:not(.modal__x)'); if (f) f.focus({ preventScroll: true }); }, 40);
  return box;
}
const closeModal = () => modalClose && modalClose();
$('#modal').addEventListener('click', e => { if (e.target.closest('[data-close]')) closeModal(); });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !$('#modal').hidden) closeModal();
  if (e.key === 'Tab' && !$('#modal').hidden) {
    const f = $$('#modalBox button:not([disabled]), #modalBox input, #modalBox select, #modalBox textarea, #modalBox [tabindex="0"]').filter(x => x.offsetParent);
    if (!f.length) return;
    if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
  }
});
function confirmBox(title, text, okLabel = 'Confirmer', danger = false) {
  return new Promise(resolve => {
    let done = false;
    const box = openModal(html`<h2 id="modalTitle">${title}</h2><p class="muted">${text}</p>
      <div class="row" style="margin-top:22px;justify-content:flex-end"><button class="btn btn--ghost" type="button" data-no>Annuler</button><button class="btn ${danger ? 'btn--danger' : 'btn--gold'}" type="button" data-yes autofocus>${okLabel}</button></div>`,
      { onClose: () => { if (!done) resolve(false); } });
    box.querySelector('[data-no]').onclick = () => closeModal();
    box.querySelector('[data-yes]').onclick = () => { done = true; resolve(true); closeModal(); };
  });
}

/* ---------- thème, menu ---------- */
const root = document.documentElement;
$('#themeBtn').addEventListener('click', () => {
  const n = root.dataset.theme === 'dark' ? 'light' : 'dark';
  root.dataset.theme = n;
  try { localStorage.setItem('alcove-theme', n); } catch { /* ignoré */ }
  $('meta[name="theme-color"]').content = n === 'dark' ? '#12100d' : '#f7f1e7';
});
const nav = $('#nav'), burger = $('#burger');
function setMenu(open) { nav.classList.toggle('open', open); burger.setAttribute('aria-expanded', String(open)); burger.setAttribute('aria-label', open ? 'Fermer le menu' : 'Ouvrir le menu'); }
burger.addEventListener('click', () => setMenu(!nav.classList.contains('open')));
nav.addEventListener('click', e => { if (e.target.closest('a')) setMenu(false); });

/* ---------- dégradés partagés (portes, graphiques) ---------- */
document.body.insertAdjacentHTML('afterbegin', `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
<linearGradient id="gFree" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe29a"/><stop offset=".5" stop-color="#f0c255"/><stop offset="1" stop-color="#c38b25"/></linearGradient>
<linearGradient id="gBusy" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4f95d6"/><stop offset=".55" stop-color="#2f6fa8"/><stop offset="1" stop-color="#1b4673"/></linearGradient>
<linearGradient id="gLate" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f07467"/><stop offset=".55" stop-color="#d0453a"/><stop offset="1" stop-color="#8e231b"/></linearGradient>
<linearGradient id="gDraft" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8b8478"/><stop offset=".55" stop-color="#6b655b"/><stop offset="1" stop-color="#4a453e"/></linearGradient>
<radialGradient id="gLight" cx=".5" cy=".6" r=".7"><stop offset="0" stop-color="#fff4d6"/><stop offset="1" stop-color="#f0c255"/></radialGradient>
<radialGradient id="gGlow" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#f0c255" stop-opacity=".55"/><stop offset="1" stop-color="#f0c255" stop-opacity="0"/></radialGradient>
<linearGradient id="barGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e7c793"/><stop offset="1" stop-color="#b98f55"/></linearGradient>
</defs></svg>`);

function doorSvg(num) {
  return `<svg viewBox="0 0 80 140" aria-hidden="true">
    <ellipse class="glow" cx="40" cy="134" rx="40" ry="9" fill="url(#gGlow)"/>
    <path class="frame" d="M3 136V40a37 37 0 0 1 74 0v96z"/>
    <path class="light" d="M11 136V42a29 29 0 0 1 58 0v94z"/>
    <g class="leaf">
      <path class="leafbg" d="M11 136V42a29 29 0 0 1 58 0v94z"/>
      <path class="panel" d="M19 70V46a21 21 0 0 1 42 0v24z"/>
      <rect class="panel" x="19" y="96" width="42" height="32" rx="3"/>
      <rect class="plate" x="23" y="76" width="34" height="16" rx="4"/>
      <text class="num" x="40" y="88.5">${esc(num)}</text>
      <circle class="knob" cx="61" cy="104" r="3.2"/>
    </g>
  </svg>`;
}

/* ---------- temps réel ---------- */
function startEvents() {
  stopEvents();
  const es = new EventSource('/api/events');
  S.es = es;
  es.addEventListener('notification', e => {
    const n = JSON.parse(e.data);
    S.notifs.unshift({ ...n, read_at: null });
    renderBell();
    toast(n.body, '', n.title);
    if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
      try { new Notification(n.title, { body: n.body, icon: 'img/icon.svg', tag: 'alcove-' + n.id }); } catch { /* ignoré */ }
    }
  });
  es.addEventListener('voucher-used', e => {
    const v = JSON.parse(e.data);
    const card = $(`.voucher[data-id="${v.id}"]`);
    if (card) { card.classList.add('gone'); setTimeout(() => refreshView(), 650); }
    flash('ok', 'Code scanné ✓', `${v.meal} validé à l'entrée du restaurant. Bon appétit !`, 'Ce code est supprimé de l\'application', 4200);
  });
  es.addEventListener('changed', () => { refreshView(); updatePending(); });
}
function stopEvents() { if (S.es) { S.es.close(); S.es = null; } }
let rvT;
function refreshView() { clearTimeout(rvT); rvT = setTimeout(() => { if (S.view && S.view.refresh && $('#modal').hidden) S.view.refresh(); }, 250); }

/* ---------- notifications ---------- */
async function loadNotifs() { S.notifs = await api('/notifications').catch(() => []); renderBell(); }
const NIC = { repas: '🍽️', paiement: '💳', sejour: '🔑', alerte: '⚠️', bienvenue: '✨' };
function renderBell() {
  const unread = S.notifs.filter(n => !n.read_at).length;
  const b = $('#bellN'); b.hidden = !unread; b.textContent = unread > 9 ? '9+' : unread;
  $('#bellBtn').setAttribute('aria-label', `Notifications${unread ? ` (${unread} non lue${unread > 1 ? 's' : ''})` : ''}`);
  render($('#bellList'), S.notifs.length ? html`${S.notifs.slice(0, 40).map(n => html`<li class="${n.read_at ? '' : 'unread'}"><span class="ic" aria-hidden="true">${NIC[n.kind] || '•'}</span><div><b>${n.title}</b><p>${n.body}</p><small>${ago(n.created_at)}</small></div></li>`)}` : html`<li class="muted">Aucune notification</li>`);
  const p = $('#notifPerm');
  p.hidden = !('Notification' in window) || Notification.permission !== 'default';
}
$('#bellBtn').addEventListener('click', async e => {
  e.stopPropagation();
  const p = $('#bellPanel'), open = p.hidden;
  p.hidden = !open; $('#bellBtn').setAttribute('aria-expanded', String(open));
  if (open && S.notifs.some(n => !n.read_at)) {
    await api('/notifications/read', { method: 'POST' }).catch(() => {});
    setTimeout(() => { S.notifs.forEach(n => { n.read_at = n.read_at || Date.now(); }); renderBell(); }, 1500);
  }
});
document.addEventListener('click', e => { if (!e.target.closest('.bell')) { $('#bellPanel').hidden = true; $('#bellBtn').setAttribute('aria-expanded', 'false'); } });
$('#notifPerm').addEventListener('click', async () => {
  const r = await Notification.requestPermission();
  toast(r === 'granted' ? 'Notifications activées sur cet appareil.' : 'Notifications refusées par le navigateur.', r === 'granted' ? 'ok' : 'bad');
  renderBell();
});

/* ---------- navigation ---------- */
const ROUTES = {
  connexion: { roles: null, view: viewLogin },
  hotel: { roles: ['client', 'responsable', 'directeur'], label: r => (r === 'client' ? 'Réserver' : 'Chambres'), view: viewHotel },
  sejour: { roles: ['client'], label: () => 'Mon séjour', view: viewStay },
  tableau: { roles: ['directeur'], label: () => 'Tableau de bord', view: viewDashboard },
  paiements: { roles: ['responsable', 'directeur'], label: () => 'Encaissements', view: viewPayments },
  gestion: { roles: ['responsable', 'directeur'], label: () => 'Gestion des chambres', view: viewRooms },
  comptes: { roles: ['responsable', 'directeur'], label: () => 'Comptes', view: viewUsers },
  scanner: { roles: ['gardien', 'directeur'], label: () => 'Scanner', view: viewScanner },
  tarifs: { roles: ['directeur'], label: () => 'Tarifs', view: viewSettings },
  journal: { roles: ['directeur'], label: () => 'Journal', view: viewJournal }
};
const ORDER = ['tableau', 'hotel', 'sejour', 'paiements', 'gestion', 'comptes', 'scanner', 'tarifs', 'journal'];
const HOME = { client: 'hotel', responsable: 'hotel', gardien: 'scanner', directeur: 'tableau' };
const go = h => { if (location.hash === h) route(); else location.hash = h; };

function renderNav() {
  const r = S.user.role;
  render(nav, html`${ORDER.filter(k => ROUTES[k].roles.includes(r)).map(k => html`<a href="#/${k}" data-r="${k}">${ROUTES[k].label(r)}${k === 'paiements' ? html`<span class="pill" id="payBadge" hidden>0</span>` : ''}</a>`)}`);
  $('#meAv').textContent = initials(S.user.name);
  $('#meName').textContent = S.user.name;
  $('#meRole').textContent = ROLE[r];
}
async function updatePending() {
  if (!S.user || !['responsable', 'directeur'].includes(S.user.role)) return;
  const p = await api('/payments/pending').catch(() => null);
  if (!p) return;
  S.pending = p.bookings.length + p.requests.length;
  const b = $('#payBadge'); if (b) { b.hidden = !S.pending; b.textContent = S.pending; }
}

async function route() {
  const key = (location.hash.match(/^#\/([a-z]+)/) || [])[1] || '';
  if (S.view && S.view.leave) S.view.leave();
  S.view = null;
  if (!$('#modal').hidden) closeModal();
  if (!S.user) {
    $('#bar').hidden = true;
    if (key !== 'connexion') return go('#/connexion');
    S.view = ROUTES.connexion.view() || {};
    return;
  }
  const r = ROUTES[key];
  if (!r || !r.roles || !r.roles.includes(S.user.role)) return go('#/' + HOME[S.user.role]);
  $('#bar').hidden = false;
  $$('#nav a').forEach(a => { if (a.dataset.r === key) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  const v = $('#view');
  v.innerHTML = '';
  S.view = (await r.view(v)) || {};
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);

async function boot() {
  S.catalog = await api('/catalog');
  const me = await api('/me');
  S.user = me.user;
  if (S.user) await enter(false);
  else route();
}
async function enter(redirect = true) {
  renderNav();
  startEvents();
  loadNotifs();
  updatePending();
  if (redirect) go('#/' + HOME[S.user.role]); else route();
}

/* ---------- mon compte ---------- */
$('#meBtn').addEventListener('click', () => {
  const box = openModal(html`<p class="eyebrow">${ROLE[S.user.role]}</p><h2 id="modalTitle">Mon compte</h2>
    <form class="stack" id="pf" novalidate style="margin-top:14px">
      <label class="field">Nom complet<input name="name" value="${S.user.name}" autocomplete="name"></label>
      <label class="field">Téléphone<input name="phone" value="${S.user.phone}" autocomplete="tel"></label>
      <label class="field">E-mail<input value="${S.user.email}" disabled></label>
      <button class="btn btn--soft" type="submit">Enregistrer</button>
    </form>
    <form class="stack" id="pw" novalidate style="margin-top:22px">
      <p class="sect" style="margin:0">Mot de passe</p>
      <label class="field">Mot de passe actuel<input name="current" type="password" autocomplete="current-password"></label>
      <label class="field">Nouveau mot de passe<input name="next" type="password" autocomplete="new-password" placeholder="10 caractères, lettres et chiffres"></label>
      <button class="btn btn--soft" type="submit">Changer le mot de passe</button>
    </form>
    <button class="btn btn--danger btn--block" type="button" id="logout" style="margin-top:22px">Se déconnecter</button>`);
  box.querySelector('#pf').onsubmit = async e => {
    e.preventDefault(); const f = new FormData(e.target);
    const ok = await act(e.submitter, () => api('/me', { method: 'PATCH', body: { name: f.get('name'), phone: f.get('phone') } }));
    if (ok) { S.user.name = f.get('name').trim(); S.user.phone = f.get('phone').trim(); renderNav(); toast('Profil mis à jour.', 'ok'); }
  };
  box.querySelector('#pw').onsubmit = async e => {
    e.preventDefault(); const f = new FormData(e.target);
    const ok = await act(e.submitter, () => api('/me/password', { method: 'POST', body: { current: f.get('current'), next: f.get('next') } }));
    if (ok) { e.target.reset(); toast('Mot de passe modifié. Vos autres sessions sont fermées.', 'ok'); }
  };
  box.querySelector('#logout').onclick = async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    S.user = null; stopEvents(); closeModal(); go('#/connexion');
  };
});

/* =========================================================
   VUE : connexion / inscription
   ========================================================= */
function viewLogin() {
  const v = $('#view');
  render(v, html`<div class="auth">
    <section class="auth__art">
      <a class="logo" href="index.html" aria-label="Retour au site Alcôve"><span class="logo__mark" aria-hidden="true"><svg viewBox="0 0 64 64"><path d="M18 50V28a14 14 0 0 1 28 0v22"/><circle cx="32" cy="34" r="4"/></svg></span><span class="logo__word" style="color:#fbf3e4">Alcôve</span></a>
      <div><p class="eyebrow">Hôtel cinq étoiles · Sidi Bou Saïd</p><h1>Chaque porte,<br><em>une histoire.</em></h1><p>Choisissez une porte dorée, visitez la chambre à 360°, composez vos repas jour par jour et recevez vos QR codes pour le restaurant.</p></div>
      <div class="auth__doors" aria-hidden="true">${raw(['free', 'busy', 'free', 'late', 'free'].map((c, i) => `<span class="door ${c}">${doorSvg(String(301 + i))}</span>`).join(''))}</div>
    </section>
    <section class="auth__form">
      <div class="auth__box">
        <div class="tabs" role="tablist" aria-label="Connexion ou inscription">
          <button type="button" role="tab" aria-selected="true" data-t="login">Connexion</button>
          <button type="button" role="tab" aria-selected="false" data-t="register">Créer un compte</button>
        </div>
        <form class="stack" id="loginF" novalidate>
          <h2 style="font-size:38px">Bon retour</h2>
          <label class="field">E-mail<input name="email" type="email" autocomplete="username" required></label>
          <label class="field">Mot de passe<input name="password" type="password" autocomplete="current-password" required></label>
          <p class="err" id="loginErr" role="alert"></p>
          <button class="btn btn--gold btn--block" type="submit">Se connecter</button>
        </form>
        <form class="stack" id="regF" novalidate hidden>
          <h2 style="font-size:38px">Bienvenue</h2>
          <label class="field">Nom complet<input name="name" autocomplete="name" required></label>
          <label class="field">E-mail<input name="email" type="email" autocomplete="email" required></label>
          <label class="field">Téléphone<input name="phone" type="tel" autocomplete="tel" placeholder="+216 ..." required></label>
          <label class="field">Mot de passe<input name="password" type="password" autocomplete="new-password" placeholder="10 caractères, lettres et chiffres" required></label>
          <p class="err" id="regErr" role="alert"></p>
          <button class="btn btn--gold btn--block" type="submit">Créer mon compte client</button>
        </form>
        ${S.catalog.demo ? html`<div class="demo"><p>Comptes de démonstration (mot de passe <b class="mono">Alcove#2026</b>)</p><div class="demo__l">
          ${[['client@alcove.tn', 'Client', 'Salma Ben Ali'], ['reception@alcove.tn', 'Responsable', 'Karim Haddad'], ['restaurant@alcove.tn', 'Contrôle restaurant', 'Sami Gharbi'], ['direction@alcove.tn', 'Directeur', 'Leïla Mansour']].map(([e, r, n]) => html`<button type="button" data-demo="${e}"><b>${r}</b>${n}</button>`)}
        </div></div>` : ''}
      </div>
    </section>
  </div>`);
  const tabsEl = $$('.tabs button', v);
  tabsEl.forEach(b => b.onclick = () => {
    tabsEl.forEach(x => x.setAttribute('aria-selected', String(x === b)));
    $('#loginF').hidden = b.dataset.t !== 'login'; $('#regF').hidden = b.dataset.t !== 'register';
  });
  $$('[data-demo]', v).forEach(b => b.onclick = () => { $('#loginF [name=email]').value = b.dataset.demo; $('#loginF [name=password]').value = 'Alcove#2026'; $('#loginF button[type=submit]').focus(); });
  $('#loginF').onsubmit = async e => {
    e.preventDefault(); const f = new FormData(e.target); $('#loginErr').textContent = '';
    try { e.submitter?.classList.add('busy'); const r = await api('/auth/login', { method: 'POST', body: { email: f.get('email'), password: f.get('password') } }); S.user = r.user; await enter(); }
    catch (err) { $('#loginErr').textContent = err.message; } finally { e.submitter?.classList.remove('busy'); }
  };
  $('#regF').onsubmit = async e => {
    e.preventDefault(); const f = new FormData(e.target); $('#regErr').textContent = '';
    try { e.submitter?.classList.add('busy'); const r = await api('/auth/register', { method: 'POST', body: Object.fromEntries(f) }); S.user = r.user; await enter(); }
    catch (err) { $('#regErr').textContent = err.message; } finally { e.submitter?.classList.remove('busy'); }
  };
  return {};
}

/* =========================================================
   VUE : l'hôtel — portes par étage
   ========================================================= */
const typeName = t => S.catalog.types[t]?.name || t;
function floorLabel(f) { return f === 0 ? 'Rez-de-chaussée' : `${f}${f === 1 ? 'er' : 'e'} étage`; }
function floorsHtml(rooms, cls) {
  const floors = [...new Set(rooms.map(r => r.floor))].sort((a, b) => b - a);
  if (!floors.length) return html`<p class="empty">Aucune chambre. Ajoutez-en dans « Gestion des chambres ».</p>`;
  return html`<div class="floors">${floors.map(f => {
    const list = rooms.filter(r => r.floor === f).sort((a, b) => a.number.localeCompare(b.number, 'fr', { numeric: true }));
    return html`<section class="floorrow" aria-label="${floorLabel(f)}"><div class="floorrow__h"><b>${f === 0 ? 'RDC' : f}</b><small>${floorLabel(f)} · ${list.length} ch.</small></div>
      <div class="corridor">${list.map(r => { const c = cls(r); return html`<button class="door ${c.cls}" type="button" data-room="${r.id}" data-num="${r.number}" aria-label="${c.label}">${raw(doorSvg(r.number))}<span class="type">${typeName(r.type)}</span></button>`; })}</div></section>`;
  })}</div>`;
}

async function viewHotel(v) {
  return S.user.role === 'client' ? clientHotel(v) : staffHotel(v);
}

async function clientHotel(v) {
  const q = { start: S.catalog.today, nights: 2 };
  render(v, html`<div class="page">
    <div class="phead"><div><p class="eyebrow">Réserver</p><h1>Choisissez votre porte</h1><p>Les portes dorées sont disponibles : ouvrez-en une pour visiter la chambre en 3D, choisir vos repas jour par jour et réserver.</p></div></div>
    <div class="hotelbar">
      <label class="field">Arrivée<input type="date" id="hStart" min="${S.catalog.today}" value="${q.start}"></label>
      <div class="field">Nuits<div class="stepper"><button type="button" id="nMinus" aria-label="Une nuit de moins">−</button><output id="nOut" aria-live="polite">2 nuits</output><button type="button" id="nPlus" aria-label="Une nuit de plus">+</button></div></div>
      <div class="legend" aria-label="Légende"><span><i class="l-free"></i>Disponible <b id="cFree">0</b></span><span><i class="l-busy"></i>Occupée <b id="cBusy">0</b></span></div>
    </div>
    <div id="floors"><p class="empty">Chargement des chambres…</p></div>
  </div>`);
  let rooms = [];
  async function load() {
    const d = await api(`/rooms?start=${q.start}&nights=${q.nights}`).catch(e => { toast(e.message, 'bad'); return null; });
    if (!d || !$('#floors')) return;
    rooms = d.rooms;
    $('#cFree').textContent = rooms.filter(r => r.available).length;
    $('#cBusy').textContent = rooms.filter(r => !r.available).length;
    render($('#floors'), floorsHtml(rooms, r => ({ cls: r.available ? 'free' : 'busy', label: `Chambre ${r.number}, ${typeName(r.type)}, ${r.available ? 'disponible' : 'occupée'}` })));
  }
  const setN = n => { q.nights = Math.min(30, Math.max(1, n)); $('#nOut').textContent = q.nights + (q.nights > 1 ? ' nuits' : ' nuit'); load(); };
  $('#nMinus').onclick = () => setN(q.nights - 1);
  $('#nPlus').onclick = () => setN(q.nights + 1);
  $('#hStart').onchange = e => { if (e.target.value && e.target.value >= S.catalog.today) { q.start = e.target.value; load(); } else { e.target.value = q.start; } };
  $('#floors').addEventListener('click', e => {
    const d = e.target.closest('.door'); if (!d) return;
    const r = rooms.find(x => String(x.id) === d.dataset.room);
    if (!r.available) {
      d.classList.remove('shake'); void d.offsetWidth; d.classList.add('shake');
      toast(`Quelqu'un séjourne déjà dans la chambre ${r.number} à ces dates. Choisissez une porte dorée.`, 'bad', 'Chambre occupée');
      return;
    }
    d.classList.add('opening');
    setTimeout(() => { d.classList.remove('opening'); openTour(r, q); }, reduced ? 0 : 560);
  });
  await load();
  return { refresh: load };
}

/* ---------- visite 3D + réservation ---------- */
function planCost(type, plan, guests) {
  const c = S.catalog;
  return c.types[type].price + plan.split('').reduce((a, m) => a + c.meals[m].price, 0) * guests + c.tax * guests;
}
function planLabel(p) { return S.catalog.plans[p]; }
const PLAN_KEYS = ['', 'B', 'L', 'D', 'BL', 'BD', 'LD', 'BLD'];
const SHORT_PLAN = { '': 'Logement seul', B: '+ Petit-déjeuner', L: '+ Déjeuner', D: '+ Dîner', BL: '+ Petit-déj. & déjeuner', BD: '+ Petit-déj. & dîner', LD: '+ Déjeuner & dîner', BLD: 'Pension complète' };
const mealIcons = p => p.split('').map(m => MEAL_IC[m]).join(' ') || '🛏️';

async function openTour(room, q) {
  const T = S.catalog.types[room.type];
  const st = { start: q.start, nights: q.nights, guests: Math.min(2, T.cap), plans: Array(q.nights).fill('B'), viewer: null };
  const box = openModal(html`<div class="tour">
    <div class="tour__3d" id="t3d"><div class="tour__load">Ouverture de la chambre…</div>
      <p class="tour__hint" id="tHint">Visite à 360° · glissez pour regarder autour, pincez pour zoomer, touchez les cercles dorés pour vous déplacer</p>
      <div class="tour__title"><small>${T.name}</small><b>Chambre ${room.number}</b></div>
      <div class="tour__hud" id="tHud"></div>
    </div>
    <div class="tour__side">
      <p class="eyebrow">${floorLabel(room.floor)} · vue ${T.view.toLowerCase()}</p>
      <h2 id="modalTitle">Chambre ${T.name}</h2>
      <p class="muted" style="margin:0">${T.desc}</p>
      <div class="facts"><div><b>${T.size} m²</b><small>Superficie</small></div><div><b>${T.cap}</b><small>Personnes max.</small></div><div><b>${money(T.price)}</b><small>La nuit</small></div></div>
      <div class="grid3">
        <label class="field">Arrivée<input type="date" id="bStart" min="${S.catalog.today}" value="${st.start}"></label>
        <label class="field">Jours<select id="bNights">${Array.from({ length: 30 }, (_, i) => html`<option value="${i + 1}" ${i + 1 === st.nights ? raw('selected') : ''}>${i + 1}</option>`)}</select></label>
        <label class="field">Personnes<select id="bGuests">${Array.from({ length: T.cap }, (_, i) => html`<option value="${i + 1}" ${i + 1 === st.guests ? raw('selected') : ''}>${i + 1}</option>`)}</select></label>
      </div>
      <p class="err" id="availErr" role="alert"></p>
      <p class="sect">Formules (prix par jour)</p>
      <div class="plans" id="plansAll"></div>
      <p class="sect">Repas jour par jour</p>
      <div class="days" id="days"></div>
      <p class="sect">Personne qui séjourne</p>
      <form class="stack" id="bookF" novalidate>
        <div class="grid2">
          <label class="field">Nom complet<input name="guestName" value="${S.user.name}" autocomplete="name"></label>
          <label class="field">Téléphone<input name="guestPhone" value="${S.user.phone}" autocomplete="tel"></label>
        </div>
        <label class="field">Nationalité<input name="nationality" placeholder="Ex. Tunisienne"></label>
        <label class="field">Message pour la réception (facultatif)<textarea name="note" maxlength="300" placeholder="Heure d'arrivée, lit bébé…"></textarea></label>
        <div class="sum" id="sum"></div>
        <p class="err" id="bookErr" role="alert"></p>
        <button class="btn btn--gold btn--block" type="submit" id="bookBtn">Réserver</button>
        <p class="muted" style="font-size:12px;text-align:center;margin:0">Paiement à la réception sous 24 h. La réservation est confirmée et les QR codes repas créés dès le paiement.</p>
      </form>
    </div>
  </div>`, { wide: true, onClose: () => { if (st.viewer) st.viewer.dispose(); } });

  // ----- 3D -----
  import('./room3d.bundle.js').then(async m => {
    const host = box.querySelector('#t3d');
    if (!host) return;
    st.viewer = await m.createRoom(host, { type: room.type, number: room.number });
    host.querySelector('.tour__load')?.remove();
    render(box.querySelector('#tHud'), html`${st.viewer.views.map((x, i) => html`<button class="chip" type="button" data-v="${x.id}" aria-pressed="${i === 0}">${x.label}</button>`)}${st.viewer.gyro ? html`<button class="chip" type="button" id="gyroBtn" aria-pressed="false">📱 Bouger le téléphone</button>` : ''}`);
    const mark = id => $$('#tHud [data-v]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.v === id)));
    st.viewer.onViewChange(mark);
    box.querySelector('#tHud').onclick = async e => {
      const g = e.target.closest('#gyroBtn');
      if (g) { const ok = await st.viewer.gyro.toggle(); if (ok === false) toast('Le capteur de mouvement n\'est pas autorisé sur ce téléphone.', 'bad'); g.setAttribute('aria-pressed', String(st.viewer.gyro.on)); return; }
      const c = e.target.closest('[data-v]'); if (!c) return; mark(c.dataset.v); st.viewer.setView(c.dataset.v);
    };
    setTimeout(() => { const h = box.querySelector('#tHint'); if (h) h.style.opacity = '0'; }, 5000);
  }).catch(() => { const l = box.querySelector('.tour__load'); if (l) l.textContent = 'La visite 3D n\'est pas disponible sur cet appareil.'; });

  // ----- formules & total -----
  function renderPlans() {
    render(box.querySelector('#plansAll'), html`${PLAN_KEYS.map(p => html`<button class="plan" type="button" data-p="${p}" aria-pressed="${st.plans.every(x => x === p)}"><b>${mealIcons(p)} ${SHORT_PLAN[p]}</b><span>${money(planCost(room.type, p, st.guests))}</span></button>`)}`);
    render(box.querySelector('#days'), html`${st.plans.map((p, i) => { const d = addDays(st.start, i); return html`<div class="day"><div><b>Jour ${i + 1}</b><small>${dShort(d)}</small></div>
      <select data-i="${i}" aria-label="Formule du jour ${i + 1}, ${dShort(d)}">${PLAN_KEYS.map(k => html`<option value="${k}" ${k === p ? raw('selected') : ''}>${SHORT_PLAN[k]}</option>`)}</select>
      <output>${money(planCost(room.type, p, st.guests))}</output></div>`; })}`);
    const c = S.catalog;
    const roomT = c.types[room.type].price * st.nights;
    const meals = st.plans.reduce((a, p) => a + p.split('').reduce((x, m) => x + c.meals[m].price, 0) * st.guests, 0);
    const tax = c.tax * st.guests * st.nights;
    const counts = { B: 0, L: 0, D: 0 }; st.plans.forEach(p => p.split('').forEach(m => counts[m]++));
    render(box.querySelector('#sum'), html`<ul>
      <li><span>Chambre · ${st.nights} nuit${st.nights > 1 ? 's' : ''}</span><span>${money(roomT)}</span></li>
      ${Object.entries(counts).filter(([, n]) => n).map(([m, n]) => html`<li><span>${c.meals[m].name} × ${n} jour${n > 1 ? 's' : ''} × ${st.guests} pers.</span><span>${money(n * c.meals[m].price * st.guests)}</span></li>`)}
      <li><span>Taxe de séjour</span><span>${money(tax)}</span></li></ul>
      <div class="tot"><span>Total</span><strong>${money(roomT + meals + tax)}</strong></div>`);
    box.querySelector('#bookBtn').textContent = `Réserver — ${money(roomT + meals + tax)}`;
  }
  async function checkAvail() {
    const d = await api(`/rooms?start=${st.start}&nights=${st.nights}`).catch(() => null);
    const ok = d && d.rooms.find(r => r.id === room.id)?.available;
    box.querySelector('#availErr').textContent = ok ? '' : 'La chambre n\'est pas libre sur toute cette période : changez les dates ou le nombre de jours.';
    box.querySelector('#bookBtn').disabled = !ok;
  }
  box.querySelector('#plansAll').onclick = e => { const b = e.target.closest('[data-p]'); if (!b) return; st.plans = st.plans.map(() => b.dataset.p); renderPlans(); };
  box.querySelector('#days').onchange = e => { const s = e.target.closest('select'); if (!s) return; st.plans[Number(s.dataset.i)] = s.value; renderPlans(); };
  box.querySelector('#bGuests').onchange = e => { st.guests = Number(e.target.value); renderPlans(); };
  box.querySelector('#bNights').onchange = e => {
    const n = Number(e.target.value), last = st.plans[st.plans.length - 1] ?? 'B';
    st.plans = Array.from({ length: n }, (_, i) => st.plans[i] ?? last); st.nights = n; renderPlans(); checkAvail();
  };
  box.querySelector('#bStart').onchange = e => { if (e.target.value >= S.catalog.today) { st.start = e.target.value; renderPlans(); checkAvail(); } else e.target.value = st.start; };
  box.querySelector('#bookF').onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target), err = box.querySelector('#bookErr');
    err.textContent = '';
    if (String(f.get('guestName')).trim().length < 3) { err.textContent = 'Indiquez le nom complet de la personne qui séjourne.'; return; }
    const btn = box.querySelector('#bookBtn'); btn.classList.add('busy');
    try {
      const r = await api('/bookings', { method: 'POST', body: { roomId: room.id, start: st.start, plans: st.plans, guests: st.guests, ...Object.fromEntries(f) } });
      render(box.querySelector('.tour__side'), html`<div style="text-align:center;padding:30px 6px">
        <div class="av" style="width:74px;height:74px;margin:0 auto 18px;font-size:30px">✓</div>
        <p class="eyebrow">Réservation enregistrée</p><h2>${r.ref}</h2>
        <p class="muted">Chambre ${room.number} · du ${dNum(st.start)} au ${dNum(r.end)}</p>
        <div class="alert alert--warn" style="text-align:left">Montant à régler à la réception : <b>&nbsp;${money(r.total)}</b>. Votre séjour sera confirmé et vos QR codes repas créés dès le paiement (sous 24 h).</div>
        <a class="btn btn--gold btn--block" href="#/sejour" id="toStay">Voir mon séjour</a></div>`);
      box.querySelector('#toStay').onclick = () => closeModal();
    } catch (x) { err.textContent = x.message; } finally { btn.classList.remove('busy'); }
  };
  renderPlans();
}

/* ---------- réception : portes + fiche du client ---------- */
async function staffHotel(v) {
  render(v, html`<div class="page">
    <div class="phead"><div><p class="eyebrow">Réception</p><h1>Les chambres en direct</h1><p>Touchez une porte bleue ou rouge pour voir le client, encaisser, remettre ou récupérer la clé.</p></div>
      <div class="legend" aria-label="Légende"><span><i class="l-free"></i>Libre <b id="cFree">0</b></span><span><i class="l-busy"></i>Occupée <b id="cBusy">0</b></span><span><i class="l-late"></i>Départ dépassé · clé non rendue <b id="cLate">0</b></span><span><i class="l-draft"></i>En préparation <b id="cDraft">0</b></span></div></div>
    <div class="split"><div id="floors"><p class="empty">Chargement…</p></div><aside class="drawer" id="drawer" aria-live="polite"><p class="muted" style="margin:0">Sélectionnez une porte pour afficher la fiche de la chambre.</p></aside></div>
  </div>`);
  let rooms = [], sel = null;
  async function load() {
    const d = await api('/rooms').catch(e => { toast(e.message, 'bad'); return null; });
    if (!d || !$('#drawer')) return;
    rooms = d.rooms;
    $('#cFree').textContent = rooms.filter(r => r.state === 'libre').length;
    $('#cBusy').textContent = rooms.filter(r => r.state === 'occupee').length;
    $('#cLate').textContent = rooms.filter(r => r.state === 'depassee').length;
    $('#cDraft').textContent = rooms.filter(r => !r.active).length;
    const C = { libre: 'free', occupee: 'busy', depassee: 'late' }, L = { libre: 'libre', occupee: 'occupée', depassee: 'départ dépassé, clé non rendue' };
    render($('#floors'), floorsHtml(rooms, r => ({ cls: (r.active || r.state !== 'libre' ? C[r.state] : 'draft') + (sel === r.id ? ' sel' : ''), label: `Chambre ${r.number}, ${r.active ? L[r.state] : 'en préparation, invisible pour les clients'}${r.booking ? ', ' + r.booking.guest_name : ''}` })));
    if (sel) showRoom(sel, false);
  }
  async function showRoom(id, scroll = true) {
    sel = id;
    $$('.door', v).forEach(d => d.classList.toggle('sel', Number(d.dataset.room) === id));
    const d = await api('/rooms/' + id).catch(e => { toast(e.message, 'bad'); return null; });
    if (!d || !$('#drawer')) return;
    const dr = $('#drawer'), b = d.current, room = d.room;
    if (!b) {
      render(dr, html`<p class="eyebrow">${typeName(room.type)} · ${floorLabel(room.floor)}</p><h2>${room.number}</h2>${room.active ? html`<span class="badge confirmee">Libre</span>` : html`<span class="badge terminee">En préparation</span><div class="alert alert--warn">Cette chambre n'est pas encore proposée aux clients.</div><button class="btn btn--gold btn--block" type="button" id="openRoom">Ouvrir la chambre aux clients</button>`}
        <dl class="dl"><div><dt>Tarif / nuit</dt><dd>${money(S.catalog.types[room.type].price)}</dd></div><div><dt>Capacité</dt><dd>${S.catalog.types[room.type].cap} pers.</dd></div></dl>
        <p class="sect">Prochaines arrivées</p>
        ${d.upcoming.length ? html`<ul class="daylist">${d.upcoming.map(u => html`<li><span>${u.guest_name}</span><span>${dNum(u.start_date)} → ${dNum(u.end_date)}</span></li>`)}</ul>` : html`<p class="muted">Aucune réservation à venir.</p>`}
        <a class="btn btn--soft btn--block" href="#/gestion">Modifier ou supprimer la chambre</a>`);
      const op = dr.querySelector('#openRoom');
      if (op) op.onclick = () => act(op, async () => { await api('/rooms/' + room.id, { method: 'PATCH', body: { active: true } }); toast(`Chambre ${room.number} ouverte aux clients.`, 'ok'); load(); });
    } else {
      const pendReq = b.requests.filter(r => r.status === 'en_attente');
      render(dr, html`<p class="eyebrow">${typeName(room.type)} · ${floorLabel(room.floor)}</p><h2>${room.number}</h2>
        <span class="badge ${b.overdue ? 'late' : b.status}">${b.overdue ? 'Départ dépassé' : STATUS[b.status]}</span>
        ${b.overdue ? html`<div class="alert alert--bad">Le départ était prévu le ${dNum(b.end_date)} à ${S.catalog.checkout}. La clé n'a pas été rendue.</div>` : ''}
        ${pendReq.length ? html`<div class="alert alert--warn">${pendReq.length} demande${pendReq.length > 1 ? 's' : ''} non réglée${pendReq.length > 1 ? 's' : ''} : elle${pendReq.length > 1 ? 's' : ''} ne compte${pendReq.length > 1 ? 'nt' : ''} pas tant que le client n'a pas payé.</div>` : ''}
        <dl class="dl">
          <div><dt>Client</dt><dd>${b.guest_name}</dd></div>
          <div><dt>Téléphone</dt><dd><a href="tel:${b.guest_phone.replace(/[^\d+]/g, '')}">${b.guest_phone}</a></dd></div>
          ${b.guest_email ? html`<div><dt>E-mail</dt><dd>${b.guest_email}</dd></div>` : ''}
          ${b.guest_nationality ? html`<div><dt>Nationalité</dt><dd>${b.guest_nationality}</dd></div>` : ''}
          <div><dt>Personnes</dt><dd>${b.guests}</dd></div>
          <div><dt>Séjour</dt><dd>${dNum(b.start_date)} → ${dNum(b.end_date)} · ${b.nights} nuit${b.nights > 1 ? 's' : ''}</dd></div>
          <div><dt>Réservation</dt><dd class="mono">${b.ref}</dd></div>
          <div><dt>Total · payé</dt><dd>${money(b.total)} · ${money(b.paid)}</dd></div>
          <div><dt>Repas servis</dt><dd>${b.meals_served} / ${b.meals_total}</dd></div>
          ${b.checkin_at ? html`<div><dt>Arrivée</dt><dd>${new Date(b.checkin_at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}</dd></div>` : ''}
          ${b.note ? html`<div><dt>Message</dt><dd>${b.note}</dd></div>` : ''}
        </dl>
        <ul class="daylist">${b.days.map(x => html`<li class="${x.extension ? 'ext' : ''}"><span>${dShort(x.date)}</span><span>${mealIcons(x.plan)} ${SHORT_PLAN[x.plan]}</span></li>`)}</ul>
        ${pendReq.map(r => html`<div class="req"><div class="spacer"><b>${r.kind === 'repas' ? `Repas en plus · ${dShort(r.payload.date)}` : `Prolongation · ${r.payload.plans.length} jour${r.payload.plans.length > 1 ? 's' : ''}`}</b><small>${money(r.amount)} · non réglée</small></div><button class="btn btn--gold btn--sm" type="button" data-payreq="${r.id}" data-amt="${r.amount}">Encaisser</button></div>`)}
        <div class="actions">
          ${b.status === 'en_attente' ? html`<button class="btn btn--gold" type="button" data-a="pay">${raw(ICON.cash)} Encaisser ${money(b.total)}</button>` : ''}
          ${b.status === 'confirmee' ? html`<button class="btn btn--gold" type="button" data-a="checkin" ${b.start_date > S.catalog.today ? raw('disabled') : ''}>${raw(ICON.key)} Remettre la clé — arrivée</button>` : ''}
          ${b.status === 'en_cours' ? html`<button class="btn ${b.overdue ? 'btn--danger' : 'btn--gold'}" type="button" data-a="checkout">${raw(ICON.key)} Clé rendue — départ</button>` : ''}
          ${['en_attente', 'confirmee'].includes(b.status) ? html`<button class="btn btn--ghost" type="button" data-a="cancel">Annuler la réservation</button>` : ''}
        </div>`);
      dr.onclick = async e => {
        const pr = e.target.closest('[data-payreq]');
        if (pr) { if (await confirmBox('Encaisser la demande', `Confirmez la réception de ${money(Number(pr.dataset.amt))}.`, 'Paiement reçu')) await act(pr, async () => { await api(`/requests/${pr.dataset.payreq}/pay`, { method: 'POST' }); toast('Demande encaissée.', 'ok'); load(); updatePending(); }); return; }
        const a = e.target.closest('[data-a]'); if (!a) return;
        const A = {
          pay: ['Encaisser le paiement', `Confirmez la réception de ${money(b.total)} de ${b.guest_name}. Les QR codes repas seront créés.`, 'Paiement reçu', 'pay', 'Paiement encaissé — séjour confirmé.'],
          checkin: ['Remise de la clé', `${b.guest_name} entre en chambre ${room.number}.`, 'Clé remise', 'checkin', 'Arrivée enregistrée.'],
          checkout: ['Clé rendue', `Le départ de ${b.guest_name} libère la chambre ${room.number}. Les demandes non réglées sont annulées.`, 'Départ confirmé', 'checkout', 'Départ enregistré — chambre libre.'],
          cancel: ['Annuler la réservation', `La réservation ${b.ref} sera annulée et ses QR codes désactivés.`, 'Annuler la réservation', 'cancel', 'Réservation annulée.']
        }[a.dataset.a];
        if (await confirmBox(A[0], A[1], A[2], a.dataset.a === 'cancel')) await act(a, async () => { await api(`/bookings/${b.id}/${A[3]}`, { method: 'POST' }); toast(A[4], 'ok'); await load(); updatePending(); });
      };
    }
    if (scroll && innerWidth < 1180) dr.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  }
  $('#floors').addEventListener('click', e => { const d = e.target.closest('.door'); if (d) showRoom(Number(d.dataset.room)); });
  await load();
  return { refresh: load };
}

/* =========================================================
   VUE : mon séjour (client)
   ========================================================= */
async function viewStay(v) {
  render(v, html`<div class="page"><div class="phead"><div><p class="eyebrow">Mon séjour</p><h1>Vos réservations & repas</h1><p>Vos QR codes repas apparaissent ici après le paiement. Chaque code ne sert qu'une seule fois : il disparaît dès qu'il est scanné à l'entrée du restaurant.</p></div></div><div id="stays"><p class="empty">Chargement…</p></div></div>`);
  let list = [];
  async function load() {
    list = await api('/bookings/mine').catch(e => { toast(e.message, 'bad'); return null; });
    if (!list) return;
    const box = $('#stays');
    if (!box) return;
    if (!list.length) { render(box, html`<div class="empty">Aucune réservation pour le moment.<br><br><a class="btn btn--gold" href="#/hotel">Choisir une chambre</a></div>`); return; }
    render(box, html`<div class="stays">${list.map(stayCard)}</div>`);
  }
  function stayCard(b) {
    const active = ['confirmee', 'en_cours'].includes(b.status);
    const t = S.catalog.today;
    const codes = (b.vouchers || []).filter(x => x.status === 'actif' && x.code);
    const used = (b.vouchers || []).filter(x => x.status === 'utilise');
    const byDate = {};
    codes.forEach(c => { (byDate[c.date] = byDate[c.date] || []).push(c); });
    const dLabel = d => (d === t ? 'Aujourd\'hui' : d === addDays(t, 1) ? 'Demain' : dLong(d));
    return html`<article class="stay" data-b="${b.id}">
      <div class="stay__info">
        <div class="row"><span class="badge ${b.status}">${STATUS[b.status]}</span><span class="mono muted" style="font-size:12.5px">${b.ref}</span></div>
        <h2 style="margin-top:10px">Chambre ${b.room.number}</h2>
        <p class="muted" style="margin:4px 0 0">${b.room.type_name} · ${b.guests} pers. · ${dLong(b.start_date)} → ${dLong(b.end_date)}</p>
        ${b.status === 'en_attente' ? html`<div class="alert alert--warn">À régler à la réception : <b>&nbsp;${money(b.total)}</b>. Sans paiement sous 24 h, la chambre est libérée.</div>` : ''}
        <ul class="daylist">${b.days.map(x => html`<li class="${x.extension ? 'ext' : ''}"><span>${dShort(x.date)}${x.extension ? ' · prolongation' : ''}</span><span>${mealIcons(x.plan)} ${SHORT_PLAN[x.plan]}</span></li>`)}</ul>
        <dl class="dl"><div><dt>Total</dt><dd>${money(b.total)}</dd></div><div><dt>Payé</dt><dd>${money(b.paid)}</dd></div></dl>
        ${b.requests.length ? html`<p class="sect">Mes demandes</p>${b.requests.map(r => html`<div class="req"><div class="spacer"><b>${r.kind === 'repas' ? `Repas en plus · ${dShort(r.payload.date)} · ${r.payload.meals.map(m => S.catalog.meals[m].name).join(', ')}` : `Prolongation · ${r.payload.plans.length} jour${r.payload.plans.length > 1 ? 's' : ''}`}</b><small>${money(r.amount)} · ${REQ[r.status]}</small></div>${r.status === 'en_attente' ? html`<button class="btn btn--ghost btn--sm" type="button" data-cancelreq="${r.id}">Annuler</button>` : html`<span class="badge ${r.status}">${r.status === 'payee' ? 'Réglée' : r.status === 'expiree' ? 'Expirée' : 'Annulée'}</span>`}</div>`)}` : ''}
        ${b.requests.some(r => r.status === 'en_attente') ? html`<div class="alert alert--warn">Une demande non réglée n'est pas prise en compte. Passez à la réception pour la payer avant la fin du séjour.</div>` : ''}
        <div class="actions">
          ${active ? html`<button class="btn btn--gold" type="button" data-addmeal="${b.id}">${raw(ICON.plus)} Ajouter un repas</button><button class="btn btn--soft" type="button" data-extend="${b.id}">Prolonger le séjour</button>` : ''}
          ${b.status === 'en_attente' ? html`<button class="btn btn--ghost" type="button" data-cancelb="${b.id}">Annuler la réservation</button>` : ''}
        </div>
      </div>
      <div class="stay__codes">
        <p class="eyebrow">Mes QR codes repas</p>
        ${!active ? html`<p class="empty">${b.status === 'en_attente' ? 'Vos QR codes seront créés dès le paiement.' : 'Aucun code actif pour ce séjour.'}</p>` :
          !codes.length ? html`<p class="empty">Aucun repas à venir. Ajoutez un repas si vous le souhaitez.</p>` :
          Object.keys(byDate).sort().map(d => html`<div class="vgroup"><h3>${dLabel(d)}${d === t ? html`<span class="pill">${byDate[d].length}</span>` : ''}</h3><div class="vouchers">${byDate[d].map(c => html`<div class="voucher" data-id="${c.id}">
            <div class="voucher__h"><b>${MEAL_IC[c.meal]} ${c.meal_name}</b><small>${c.hours[0]}–${c.hours[1]}</small></div>
            <div class="qr" role="img" aria-label="QR code ${c.meal_name} du ${dShort(c.date)}">${raw(c.qr)}</div>
            <div class="code" title="Code à usage unique">${c.code}</div>
            <div class="meta"><span>${c.guests} pers.${c.source === 'extra' ? ' · supplément' : ''}</span><span>Usage unique</span></div></div>`)}</div></div>`)}
        ${used.length ? html`<details style="margin-top:12px"><summary class="muted" style="cursor:pointer;font-size:13px">${used.length} repas déjà servi${used.length > 1 ? 's' : ''}</summary><ul class="daylist">${used.map(u => html`<li><span>${dShort(u.date)} · ${u.meal_name}</span><span>${u.used_at ? 'scanné à ' + tHM(u.used_at) : ''}</span></li>`)}</ul></details>` : ''}
      </div>
    </article>`;
  }
  $('#stays').addEventListener('click', async e => {
    const t = e.target;
    const am = t.closest('[data-addmeal]'), ex = t.closest('[data-extend]'), cr = t.closest('[data-cancelreq]'), cb = t.closest('[data-cancelb]');
    if (am) mealModal(list.find(b => b.id === Number(am.dataset.addmeal)), load);
    if (ex) extendModal(list.find(b => b.id === Number(ex.dataset.extend)), load);
    if (cr && await confirmBox('Annuler la demande', 'Cette demande non réglée sera retirée.', 'Annuler la demande', true)) await act(cr, async () => { await api(`/requests/${cr.dataset.cancelreq}/cancel`, { method: 'POST' }); toast('Demande annulée.'); load(); });
    if (cb && await confirmBox('Annuler la réservation', 'La chambre sera libérée.', 'Annuler la réservation', true)) await act(cb, async () => { await api(`/bookings/${cb.dataset.cancelb}/cancel`, { method: 'POST' }); toast('Réservation annulée.'); load(); });
  });
  await load();
  return { refresh: load };
}

function mealModal(b, done) {
  const c = S.catalog, t = c.today;
  const days = b.days.map(d => d.date).filter(d => d >= t);
  const st = { date: days[0], meals: new Set(['D']), guests: b.guests };
  const box = openModal(html`<p class="eyebrow">Chambre ${b.room.number}</p><h2 id="modalTitle">Ajouter un repas</h2>
    <p class="muted">Le repas est ajouté après paiement à la réception. Vous recevez alors son QR code.</p>
    <div class="stack" style="margin-top:16px">
      <label class="field">Jour<select id="mDay">${days.map(d => html`<option value="${d}">${dLong(d)}</option>`)}</select></label>
      <div class="plans" id="mMeals">${['B', 'L', 'D'].map(m => html`<button class="plan" type="button" data-m="${m}" aria-pressed="${st.meals.has(m)}"><b>${MEAL_IC[m]} ${c.meals[m].name}</b><span>${money(c.meals[m].price)} / pers. · ${c.meals[m].hours[0]}–${c.meals[m].hours[1]}</span></button>`)}</div>
      <label class="field">Personnes<select id="mGuests">${Array.from({ length: 8 }, (_, i) => html`<option ${i + 1 === b.guests ? raw('selected') : ''}>${i + 1}</option>`)}</select></label>
      <div class="sum"><div class="tot"><span>À régler</span><strong id="mTot">0 €</strong></div></div>
      <button class="btn btn--gold btn--block" type="button" id="mOk">Demander ce repas</button>
    </div>`);
  const upd = () => { $('#mTot').textContent = money([...st.meals].reduce((a, m) => a + c.meals[m].price, 0) * st.guests); $('#mOk').disabled = !st.meals.size; };
  box.querySelector('#mMeals').onclick = e => { const x = e.target.closest('[data-m]'); if (!x) return; st.meals.has(x.dataset.m) ? st.meals.delete(x.dataset.m) : st.meals.add(x.dataset.m); x.setAttribute('aria-pressed', String(st.meals.has(x.dataset.m))); upd(); };
  box.querySelector('#mGuests').onchange = e => { st.guests = Number(e.target.value); upd(); };
  box.querySelector('#mDay').onchange = e => { st.date = e.target.value; };
  box.querySelector('#mOk').onclick = e => act(e.currentTarget, async () => {
    await api(`/bookings/${b.id}/requests`, { method: 'POST', body: { kind: 'repas', date: st.date, meals: [...st.meals], guests: st.guests } });
    closeModal(); toast('Demande envoyée : réglez-la à la réception pour recevoir le QR code.', 'ok'); done();
  });
  upd();
}

function extendModal(b, done) {
  const st = { plans: ['BD'] };
  const box = openModal(html`<p class="eyebrow">Chambre ${b.room.number} · départ prévu le ${dNum(b.end_date)}</p><h2 id="modalTitle">Prolonger le séjour</h2>
    <p class="muted">La prolongation n'est prise en compte qu'après paiement à la réception. Sans paiement avant la fin du séjour, elle est annulée.</p>
    <div class="stack" style="margin-top:16px">
      <div class="field">Jours en plus<div class="stepper" style="max-width:220px"><button type="button" id="eMinus" aria-label="Un jour de moins">−</button><output id="eN">1 jour</output><button type="button" id="ePlus" aria-label="Un jour de plus">+</button></div></div>
      <div class="days" id="eDays"></div>
      <div class="sum"><div class="tot"><span>À régler</span><strong id="eTot">0 €</strong></div></div>
      <p class="err" id="eErr" role="alert"></p>
      <button class="btn btn--gold btn--block" type="button" id="eOk">Demander la prolongation</button>
    </div>`);
  const upd = () => {
    $('#eN').textContent = st.plans.length + (st.plans.length > 1 ? ' jours' : ' jour');
    render($('#eDays'), html`${st.plans.map((p, i) => { const d = addDays(b.end_date, i); return html`<div class="day"><div><b>+ Jour ${i + 1}</b><small>${dShort(d)}</small></div><select data-i="${i}" aria-label="Formule du ${dShort(d)}">${PLAN_KEYS.map(k => html`<option value="${k}" ${k === p ? raw('selected') : ''}>${SHORT_PLAN[k]}</option>`)}</select><output>${money(planCost(b.room.type, p, b.guests))}</output></div>`; })}`);
    $('#eTot').textContent = money(st.plans.reduce((a, p) => a + planCost(b.room.type, p, b.guests), 0));
  };
  box.querySelector('#eMinus').onclick = () => { if (st.plans.length > 1) { st.plans.pop(); upd(); } };
  box.querySelector('#ePlus').onclick = () => { if (st.plans.length < 14) { st.plans.push(st.plans[st.plans.length - 1]); upd(); } };
  box.querySelector('#eDays').onchange = e => { const s = e.target.closest('select'); if (s) { st.plans[Number(s.dataset.i)] = s.value; upd(); } };
  box.querySelector('#eOk').onclick = async e => {
    $('#eErr').textContent = '';
    const btn = e.currentTarget; btn.classList.add('busy');
    try { await api(`/bookings/${b.id}/requests`, { method: 'POST', body: { kind: 'prolongation', plans: st.plans } }); closeModal(); toast('Prolongation demandée : réglez-la à la réception.', 'ok'); done(); }
    catch (x) { $('#eErr').textContent = x.message; } finally { btn.classList.remove('busy'); }
  };
  upd();
}

/* =========================================================
   VUE : encaissements
   ========================================================= */
async function viewPayments(v) {
  render(v, html`<div class="page"><div class="phead"><div><p class="eyebrow">Réception</p><h1>Encaissements</h1><p>Une réservation, un repas en plus ou une prolongation n'est pris en compte qu'une fois payé et confirmé ici.</p></div></div><div class="cols"><section><h3 class="sect" style="margin-top:0">Réservations à régler</h3><div class="list" id="pB"></div></section><section><h3 class="sect" style="margin-top:0">Demandes à régler</h3><div class="list" id="pR"></div></section></div></div>`);
  async function load() {
    const p = await api('/payments/pending').catch(e => { toast(e.message, 'bad'); return null; });
    if (!p || !$('#pB')) return;
    render($('#pB'), p.bookings.length ? html`${p.bookings.map(b => html`<div class="item"><span class="av">${initials(b.guest_name)}</span><div class="item__main"><b>${b.guest_name}</b><small>${b.ref} · ch. ${b.room_number} · ${dNum(b.start_date)} → ${dNum(b.end_date)} · ${b.guests} pers. · ${ago(b.created_at)}</small></div><span class="item__amt">${money(b.total)}</span><div class="row"><button class="btn btn--ghost btn--sm" type="button" data-cb="${b.id}">Annuler</button><button class="btn btn--gold btn--sm" type="button" data-pb="${b.id}" data-amt="${b.total}" data-n="${b.guest_name}">${raw(ICON.cash)} Encaisser</button></div></div>`)}` : html`<p class="empty">Rien à encaisser.</p>`);
    render($('#pR'), p.requests.length ? html`${p.requests.map(r => html`<div class="item"><span class="av">${initials(r.guest_name)}</span><div class="item__main"><b>${r.kind === 'repas' ? `Repas en plus · ${r.payload.meals.map(m => S.catalog.meals[m].name).join(', ')}` : `Prolongation · ${r.payload.plans.length} jour${r.payload.plans.length > 1 ? 's' : ''}`}</b><small>${r.guest_name} · ch. ${r.room_number} · ${r.kind === 'repas' ? dShort(r.payload.date) : 'à partir du ' + dNum(r.payload.from)} · ${ago(r.created_at)}</small></div><span class="item__amt">${money(r.amount)}</span><button class="btn btn--gold btn--sm" type="button" data-pr="${r.id}" data-amt="${r.amount}" data-n="${r.guest_name}">${raw(ICON.cash)} Encaisser</button></div>`)}` : html`<p class="empty">Aucune demande en attente.</p>`);
  }
  v.addEventListener('click', async e => {
    const pb = e.target.closest('[data-pb]'), pr = e.target.closest('[data-pr]'), cb = e.target.closest('[data-cb]');
    const x = pb || pr;
    if (x && await confirmBox('Confirmer le paiement', `${money(Number(x.dataset.amt))} reçus de ${x.dataset.n} ?`, 'Paiement reçu')) {
      await act(x, async () => { await api(pb ? `/bookings/${pb.dataset.pb}/pay` : `/requests/${pr.dataset.pr}/pay`, { method: 'POST' }); toast('Paiement encaissé. Le client est notifié.', 'ok'); load(); updatePending(); });
    }
    if (cb && await confirmBox('Annuler la réservation', 'La chambre sera libérée et le client prévenu.', 'Annuler', true)) await act(cb, async () => { await api(`/bookings/${cb.dataset.cb}/cancel`, { method: 'POST' }); load(); updatePending(); });
  });
  await load();
  return { refresh: load };
}

/* =========================================================
   VUE : gestion des chambres (ajout, type, suppression)
   ========================================================= */
async function viewRooms(v) {
  render(v, html`<div class="page">
    <div class="phead"><div><p class="eyebrow">Gestion</p><h1>Chambres & étages</h1><p>Ajoutez une chambre ou un étage complet : les nouvelles chambres restent en préparation, invisibles pour les clients, jusqu'à ce que vous les ouvriez. Une chambre avec une réservation active ne peut pas être supprimée.</p></div></div>
    <div class="card" style="margin-bottom:20px">
      <div class="seg" role="group" aria-label="Type d'ajout"><button type="button" aria-pressed="true" data-mode="one">Une chambre</button><button type="button" aria-pressed="false" data-mode="floor">Un étage complet</button></div>
      <form class="addbox" id="addF" novalidate style="margin-top:16px">
        <label class="field">Étage<input name="floor" type="number" min="0" max="60" required></label>
        <label class="field" id="fNum">Numéro (facultatif)<input name="number" placeholder="Automatique" maxlength="5"></label>
        <label class="field" id="fCount" hidden>Nombre de chambres<input name="count" type="number" min="1" max="20" value="6"></label>
        <label class="field">Catégorie<select name="type">${Object.entries(S.catalog.types).map(([k, t]) => html`<option value="${k}">${t.name} · ${money(t.price)}</option>`)}</select></label>
        <button class="btn btn--gold" type="submit">${raw(ICON.plus)} <span id="addL">Ajouter la chambre</span></button>
        <label class="check"><input type="checkbox" name="active"> <span>Visible tout de suite pour les clients <small class="muted">(sinon : en préparation, invisible jusqu'à son ouverture)</small></span></label>
      </form>
    </div>
    <div id="fls"></div></div>`);
  let mode = 'one', rooms = [];
  $$('.seg button', v).forEach(b => b.onclick = () => {
    mode = b.dataset.mode; $$('.seg button', v).forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    $('#fNum').hidden = mode !== 'one'; $('#fCount').hidden = mode === 'one';
    $('#addL').textContent = mode === 'one' ? 'Ajouter la chambre' : 'Créer l\'étage';
    if (mode === 'floor') $('#addF [name=floor]').value = rooms.length ? Math.max(...rooms.map(r => r.floor)) + 1 : 1;
  });
  async function load() {
    const d = await api('/rooms').catch(e => { toast(e.message, 'bad'); return null; });
    if (!d || !$('#fls')) return;
    rooms = d.rooms;
    const floors = [...new Set(rooms.map(r => r.floor))].sort((a, b) => b - a);
    render($('#fls'), floors.length ? html`${floors.map(f => { const fr = rooms.filter(r => r.floor === f), hidden = fr.filter(r => !r.active).length; return html`<section class="fl"><div class="fl__h"><h3>${floorLabel(f)}</h3><span class="pill">${fr.length} chambres</span>${hidden ? html`<span class="badge terminee">${hidden} en préparation</span>` : ''}<span class="spacer"></span>
      ${hidden ? html`<button class="btn btn--gold btn--sm" type="button" data-floorvis="${f}" data-on="1">Ouvrir l'étage aux clients</button>` : html`<button class="btn btn--ghost btn--sm" type="button" data-floorvis="${f}" data-on="0">Mettre l'étage en préparation</button>`}</div><div class="rooms">
      ${rooms.filter(r => r.floor === f).sort((a, b) => a.number.localeCompare(b.number, 'fr', { numeric: true })).map(r => html`<div class="rm" data-id="${r.id}"><div class="rm__h"><b>${r.number}</b><button class="iconbtn del" type="button" data-del="${r.id}" data-n="${r.number}" aria-label="Supprimer la chambre ${r.number}" ${r.state !== 'libre' ? raw('disabled title="Chambre occupée"') : ''}>${raw(ICON.trash)}</button></div>
        <select data-type="${r.id}" aria-label="Catégorie de la chambre ${r.number}">${Object.entries(S.catalog.types).map(([k, t]) => html`<option value="${k}" ${k === r.type ? raw('selected') : ''}>${t.name}</option>`)}</select>
        <label class="switch"><input type="checkbox" data-vis="${r.id}" data-n="${r.number}" ${r.active ? raw('checked') : ''}><span>${r.active ? 'Visible' : 'En préparation'}</span></label>
        <small class="muted">${r.state === 'libre' ? 'Libre' : r.state === 'occupee' ? 'Occupée' : 'Départ dépassé'}</small></div>`)}</div></section>`; })}` : html`<p class="empty">Aucune chambre.</p>`);
  }
  $('#addF').onsubmit = async e => {
    e.preventDefault(); const f = new FormData(e.target);
    const body = { floor: Number(f.get('floor')), type: f.get('type') };
    if (mode === 'one') { if (f.get('number')) body.number = String(f.get('number')).trim(); } else body.count = Number(f.get('count'));
    body.active = f.get('active') === 'on';
    if (f.get('floor') === '') { toast('Indiquez l\'étage.', 'bad'); return; }
    await act(e.submitter, async () => { const r = await api('/rooms', { method: 'POST', body }); toast(`${r.added.length > 1 ? 'Chambres ajoutées' : 'Chambre ajoutée'} : ${r.added.join(', ')}${r.active ? '' : ' · en préparation'}`, 'ok'); $('#addF [name=number]').value = ''; await load(); });
  };
  $('#fls').addEventListener('change', async e => {
    const vis = e.target.closest('[data-vis]');
    if (vis) { await act(null, async () => { await api('/rooms/' + vis.dataset.vis, { method: 'PATCH', body: { active: vis.checked } }); toast(vis.checked ? `Chambre ${vis.dataset.n} ouverte aux clients.` : `Chambre ${vis.dataset.n} en préparation : invisible pour les clients.`, 'ok'); }); load(); return; }
    const s = e.target.closest('[data-type]'); if (!s) return;
    await act(null, async () => { await api('/rooms/' + s.dataset.type, { method: 'PATCH', body: { type: s.value } }); toast('Catégorie mise à jour.', 'ok'); });
  });
  $('#fls').addEventListener('click', async e => {
    const fv = e.target.closest('[data-floorvis]');
    if (fv) {
      const on = fv.dataset.on === '1', f = Number(fv.dataset.floorvis);
      if (!await confirmBox(on ? 'Ouvrir l\'étage aux clients' : 'Mettre l\'étage en préparation', on ? `Toutes les chambres du ${floorLabel(f)} deviennent visibles et réservables.` : `Les chambres du ${floorLabel(f)} ne seront plus proposées aux clients (les séjours en cours restent valables).`, on ? 'Ouvrir l\'étage' : 'Mettre en préparation')) return;
      await act(fv, async () => { await api(`/floors/${f}/visibility`, { method: 'POST', body: { active: on } }); toast(on ? `${floorLabel(f)} ouvert aux clients.` : `${floorLabel(f)} en préparation.`, 'ok'); load(); });
      return;
    }
    const d = e.target.closest('[data-del]'); if (!d) return;
    if (!await confirmBox(`Supprimer la chambre ${d.dataset.n} ?`, 'Elle disparaît du plan, des portes et des réservations futures possibles. L\'historique des séjours est conservé.', 'Supprimer', true)) return;
    const card = d.closest('.rm');
    await act(d, async () => { await api('/rooms/' + d.dataset.del, { method: 'DELETE' }); card.classList.add('out'); toast(`Chambre ${d.dataset.n} supprimée.`, 'ok'); setTimeout(load, 350); });
  });
  await load();
  return { refresh: load };
}

/* =========================================================
   VUE : comptes et rôles
   ========================================================= */
async function viewUsers(v) {
  render(v, html`<div class="page"><div class="phead"><div><p class="eyebrow">Sécurité</p><h1>Comptes & rôles</h1><p>Chaque rôle ne voit que ce qui le concerne. Seul un directeur peut créer ou modifier un compte directeur.</p></div><button class="btn btn--gold" type="button" id="newU">${raw(ICON.plus)} Nouveau compte</button></div>
    <div class="row" style="margin-bottom:14px"><div class="seg" role="group" aria-label="Filtrer par rôle" id="uf"><button type="button" aria-pressed="true" data-f="">Tous</button>${Object.entries(ROLE).map(([k, l]) => html`<button type="button" aria-pressed="false" data-f="${k}">${l}</button>`)}</div><input class="input" id="uq" type="search" placeholder="Rechercher…" aria-label="Rechercher un compte" style="max-width:260px"></div>
    <div class="tablewrap"><table class="table"><thead><tr><th>Compte</th><th class="hide-m">Téléphone</th><th>Rôle</th><th><span class="sr">Actions</span></th></tr></thead><tbody id="ub"></tbody></table></div></div>`);
  let data = { users: [], assignable: [] }, filter = '', q = '';
  function draw() {
    const rows = data.users.filter(u => (!filter || u.role === filter) && (!q || (u.name + u.email).toLowerCase().includes(q)));
    render($('#ub'), rows.length ? html`${rows.map(u => {
      const self = u.id === S.user.id, locked = self || (u.role === 'directeur' && S.user.role !== 'directeur');
      return html`<tr><td><div class="user"><span class="av">${initials(u.name)}</span><div><b>${u.name}${self ? ' (vous)' : ''}</b><small>${u.email}</small></div></div></td><td class="hide-m">${u.phone}</td>
        <td>${locked ? html`<span class="role ${u.role}">${ROLE[u.role]}</span>` : html`<select class="input" style="padding:8px 10px;font-size:13px" data-role="${u.id}" aria-label="Rôle de ${u.name}">${data.assignable.map(r => html`<option value="${r}" ${r === u.role ? raw('selected') : ''}>${ROLE[r]}</option>`)}</select>`}</td>
        <td style="text-align:right">${locked ? '' : html`<button class="iconbtn" type="button" data-deluser="${u.id}" data-n="${u.name}" aria-label="Supprimer le compte de ${u.name}">${raw(ICON.trash)}</button>`}</td></tr>`;
    })}` : html`<tr><td colspan="4" class="muted">Aucun compte.</td></tr>`);
  }
  async function load() { const d = await api('/users').catch(e => { toast(e.message, 'bad'); return null; }); if (d && $('#ub')) { data = d; draw(); } }
  $('#uf').onclick = e => { const b = e.target.closest('[data-f]'); if (!b) return; filter = b.dataset.f; $$('#uf button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); draw(); };
  $('#uq').oninput = e => { q = e.target.value.toLowerCase(); draw(); };
  $('#ub').addEventListener('change', async e => {
    const s = e.target.closest('[data-role]'); if (!s) return;
    const u = data.users.find(x => x.id === Number(s.dataset.role));
    if (!await confirmBox('Changer le rôle', `${u.name} devient « ${ROLE[s.value]} ». Sa session sera fermée pour appliquer les nouveaux droits.`, 'Changer le rôle')) { s.value = u.role; return; }
    await act(null, async () => { await api('/users/' + u.id, { method: 'PATCH', body: { role: s.value } }); toast('Rôle modifié.', 'ok'); });
    load();
  });
  $('#ub').addEventListener('click', async e => {
    const d = e.target.closest('[data-deluser]'); if (!d) return;
    if (!await confirmBox('Supprimer le compte', `Le compte de ${d.dataset.n} sera supprimé définitivement. Ses séjours restent dans l'historique.`, 'Supprimer', true)) return;
    await act(d, async () => { await api('/users/' + d.dataset.deluser, { method: 'DELETE' }); toast('Compte supprimé.', 'ok'); load(); });
  });
  $('#newU').onclick = () => {
    const gen = () => { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789#$%&*+-=?@'; const a = new Uint32Array(14); crypto.getRandomValues(a); let s = [...a].map(x => A[x % A.length]).join(''); if (!/\d/.test(s)) s += '7'; return s; };
    const box = openModal(html`<p class="eyebrow">Nouveau compte</p><h2 id="modalTitle">Créer un compte</h2>
      <form class="stack" id="nuF" novalidate style="margin-top:14px">
        <label class="field">Nom complet<input name="name" required></label>
        <div class="grid2"><label class="field">E-mail<input name="email" type="email" required></label><label class="field">Téléphone<input name="phone" type="tel" required></label></div>
        <label class="field">Rôle<select name="role">${data.assignable.map(r => html`<option value="${r}">${ROLE[r]}</option>`)}</select></label>
        <label class="field">Mot de passe provisoire<div class="row" style="flex-wrap:nowrap"><input class="input mono" name="password" value="${gen()}" required><button class="btn btn--soft btn--sm" type="button" id="regen">Générer</button></div></label>
        <p class="err" id="nuErr" role="alert"></p>
        <button class="btn btn--gold btn--block" type="submit">Créer le compte</button>
      </form>`);
    box.querySelector('#regen').onclick = () => { box.querySelector('[name=password]').value = gen(); };
    box.querySelector('#nuF').onsubmit = async e => {
      e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
      try { await api('/users', { method: 'POST', body: f }); closeModal(); toast(`Compte créé. Communiquez le mot de passe provisoire à ${f.name}.`, 'ok'); load(); }
      catch (x) { $('#nuErr').textContent = x.message; }
    };
  };
  await load();
  return { refresh: load };
}

/* =========================================================
   VUE : scanner du restaurant
   ========================================================= */
async function viewScanner(v) {
  render(v, html`<div class="page"><div class="phead"><div><p class="eyebrow">Entrée du restaurant</p><h1>Contrôle des QR codes</h1><p>Vert : repas valide, le code est aussitôt détruit. Rouge : code faux, déjà utilisé, d'un autre jour ou hors horaires.</p></div></div>
    <div class="scan">
      <section>
        <div class="viewfinder" id="vf"><div class="idle" id="vfIdle">${raw(ICON.qr)}<span>Activez la caméra ou prenez une photo du QR code du client.</span></div></div>
        <div class="scanbtns">
          <button class="btn btn--gold" type="button" id="camBtn">${raw(ICON.cam)} Activer la caméra</button>
          <label class="btn btn--soft" for="photoIn">${raw(ICON.photo)} Prendre une photo</label>
          <input id="photoIn" type="file" accept="image/*" capture="environment" class="sr">
        </div>
        <form class="manual" id="manF" novalidate><input class="input" name="code" maxlength="64" autocomplete="off" spellcheck="false" aria-label="Saisir le code à la main" placeholder="Ou saisissez le code (30 caractères)"><button class="btn btn--soft" type="submit">Vérifier</button></form>
      </section>
      <section>
        <div class="counts"><div class="g"><b id="nOk">0</b><small>Repas validés aujourd'hui</small></div><div class="r"><b id="nBad">0</b><small>Codes refusés</small></div></div>
        <h3 class="sect" style="margin-top:0">Derniers scans</h3>
        <ul class="slog" id="slog"></ul>
      </section>
    </div></div>`);
  const scanner = await import('./scanner.js');
  let busy = false;
  async function check(code) {
    if (busy || !code) return;
    busy = true;
    try {
      const r = await api('/scan', { method: 'POST', body: { code } });
      if (r.ok) flash('ok', 'Valide', `${r.meal} · chambre ${r.room} · ${r.guests} pers. · ${r.guest}`, 'Code détruit — il ne pourra plus servir');
      else flash('bad', 'Refusé', r.reason, r.room ? `${r.meal || ''} · chambre ${r.room}` : 'Touchez pour fermer');
      load();
    } catch (e) { toast(e.message, 'bad'); }
    setTimeout(() => { busy = false; }, 2200);
  }
  const cam = scanner.createScanner($('#vf'), code => check(code));
  $('#camBtn').onclick = async () => {
    if (cam.running) { cam.stop(); $('#camBtn').innerHTML = ICON.cam + ' Activer la caméra'; $('#vfIdle').hidden = false; return; }
    try { await cam.start(); $('#vfIdle').hidden = true; $('#camBtn').innerHTML = ICON.cross + ' Arrêter la caméra'; }
    catch (e) { toast(e.message, 'bad', 'Caméra indisponible'); }
  };
  $('#photoIn').onchange = async e => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    const code = await scanner.decodeFile(f);
    if (code) check(code); else flash('bad', 'Illisible', 'Aucun QR code trouvé sur la photo. Recommencez de plus près, sans reflet.');
  };
  $('#manF').onsubmit = e => { e.preventDefault(); const c = e.target.code.value.trim(); e.target.code.value = ''; check(c); };
  async function load() {
    const list = await api('/scans').catch(() => null);
    if (!list || !$('#slog')) return;
    const today0 = new Date(); today0.setHours(0, 0, 0, 0);
    const td = list.filter(s => s.at >= today0.getTime());
    $('#nOk').textContent = td.filter(s => s.result === 'ok').length;
    $('#nBad').textContent = td.filter(s => s.result !== 'ok').length;
    render($('#slog'), list.length ? html`${list.slice(0, 25).map(s => html`<li class="${s.result}"><span class="dot"></span><div class="spacer"><b>${s.result === 'ok' ? `${s.meal_name} · ch. ${s.room_number} · ${s.guests} pers.` : s.reason}</b><br><small>${tHM(s.at)} · ${s.code_hint}${S.user.role === 'directeur' && s.guard ? ' · ' + s.guard : ''}</small></div></li>`)}` : html`<li class="muted">Aucun scan aujourd'hui.</li>`);
  }
  await load();
  return { refresh: load, leave: () => cam.stop() };
}

/* =========================================================
   VUE : tableau de bord du directeur
   ========================================================= */
async function viewDashboard(v) {
  render(v, html`<div class="page"><div class="phead"><div><p class="eyebrow">Direction</p><h1>Tableau de bord</h1><p>Tout ce qui se passe dans l'hôtel, en direct.</p></div><span class="pill" id="live">● En direct</span></div><div id="dash"><p class="empty">Chargement…</p></div></div>`);
  async function load() {
    const [s, a] = await Promise.all([api('/stats'), api('/audit')]).catch(e => { toast(e.message, 'bad'); return [null]; });
    if (!s || !$('#dash')) return;
    const max = Math.max(1, ...s.revenue.map(r => r.value));
    const W = 640, H = 220, bw = W / s.revenue.length;
    render($('#dash'), html`
      <div class="kpis">
        <div class="kpi"><p>Occupation</p><b>${s.occupancy} %</b><small>${s.rooms.occupied} / ${s.rooms.total} chambres</small></div>
        <div class="kpi ${s.rooms.overdue ? 'bad' : ''}"><p>Départs dépassés</p><b>${s.rooms.overdue}</b><small>Clé non rendue${s.rooms.preparing ? ` · ${s.rooms.preparing} ch. en préparation` : ''}</small></div>
        <div class="kpi"><p>Encaissé</p><b>${money(s.paid_total)}</b><small>Séjours et demandes réglés</small></div>
        <div class="kpi ${s.pending_count ? 'warn' : ''}"><p>À encaisser</p><b>${money(s.pending_total)}</b><small>${s.pending_count} paiement${s.pending_count > 1 ? 's' : ''} en attente</small></div>
      </div>
      <div class="cols">
        <section class="card"><h3 style="font-size:26px">Encaissements · 14 jours</h3>
          <div class="chart"><svg viewBox="0 0 ${W} ${H + 26}" role="img" aria-label="Encaissements des 14 derniers jours">
            ${[0, .5, 1].map(f => raw(`<line class="gl" x1="0" x2="${W}" y1="${H - f * (H - 20)}" y2="${H - f * (H - 20)}"/>`))}
            ${s.revenue.map((r, i) => { const h = r.value / max * (H - 20); return raw(`<rect class="bar-r" x="${i * bw + 5}" y="${H - h}" width="${bw - 10}" height="${Math.max(2, h)}" rx="5"><title>${dShort(r.date)} : ${money(r.value)}</title></rect>${i % 2 === 0 || i === s.revenue.length - 1 ? `<text x="${i * bw + bw / 2}" y="${H + 18}" text-anchor="middle">${esc(dNum(r.date).slice(0, 5))}</text>` : ''}`); })}
          </svg></div></section>
        <section class="card"><h3 style="font-size:26px">Restaurant · aujourd'hui</h3>
          ${['B', 'L', 'D'].map(m => { const x = s.meals[m]; return html`<div class="mrow"><span>${MEAL_IC[m]} ${S.catalog.meals[m].name}</span><div class="meter"><i style="width:${x.planned ? Math.round(x.served / x.planned * 100) : 0}%"></i></div><b>${x.served}/${x.planned}</b></div>`; })}
          <div class="counts" style="margin-top:18px"><div class="g"><b>${s.scans.ok}</b><small>Scans valides</small></div><div class="r"><b>${s.scans.refused}</b><small>Scans refusés</small></div></div>
          <dl class="dl"><div><dt>Arrivées du jour</dt><dd>${s.arrivals}</dd></div><div><dt>Départs du jour</dt><dd>${s.departures}</dd></div><div><dt>Comptes</dt><dd>${Object.entries(s.users).map(([r, n]) => `${n} ${ROLE[r].toLowerCase()}${n > 1 && r !== 'gardien' ? 's' : ''}`).join(' · ')}</dd></div></dl>
        </section>
      </div>
      <section class="card" style="margin-top:20px"><div class="row"><h3 style="font-size:26px">Activité en direct</h3><span class="spacer"></span><a class="link" href="#/journal">Tout le journal</a></div>
        <ul class="feed" style="margin-top:10px">${a.slice(0, 14).map(x => html`<li><time>${tHM(x.at)}</time><span><b>${x.user_name || 'Système'}</b> · ${x.action}${x.detail ? ' · ' + x.detail : ''}</span></li>`)}</ul></section>`);
  }
  await load();
  return { refresh: load };
}

/* =========================================================
   VUE : tarifs & horaires (directeur)
   ========================================================= */
async function viewSettings(v) {
  S.catalog = await api('/catalog');
  const c = S.catalog;
  render(v, html`<div class="page"><div class="phead"><div><p class="eyebrow">Direction</p><h1>Tarifs & horaires</h1><p>Les prix sont toujours recalculés par le serveur : un client ne peut jamais modifier un montant.</p></div></div>
    <form class="stack" id="setF" novalidate>
      <div class="card"><h3 class="sect" style="margin-top:0">Chambres (par nuit)</h3><div class="grid2">${Object.entries(c.types).map(([k, t]) => html`<label class="field">${t.name}<input type="number" min="1" step="1" name="p_${k}" value="${t.price}"></label>`)}</div></div>
      <div class="card"><h3 class="sect" style="margin-top:0">Repas (par personne) et horaires du restaurant</h3>
        ${['B', 'L', 'D'].map(m => html`<div class="grid3" style="margin-bottom:12px"><label class="field">${c.meals[m].name} (€)<input type="number" min="0" step="0.5" name="m_${m}" value="${c.meals[m].price}"></label><label class="field">Ouverture<input type="time" name="h1_${m}" value="${c.meals[m].hours[0]}"></label><label class="field">Fermeture<input type="time" name="h2_${m}" value="${c.meals[m].hours[1]}"></label></div>`)}
        <div class="grid3"><label class="field">Taxe de séjour (€ / pers. / nuit)<input type="number" min="0" step="0.5" name="tax" value="${c.tax}"></label><label class="field">Heure de départ<input type="time" name="checkout" value="${c.checkout}"></label>
        <label class="field">Contrôle des horaires au scan<select name="strict"><option value="1" ${c.strictHours ? raw('selected') : ''}>Activé (recommandé)</option><option value="0" ${!c.strictHours ? raw('selected') : ''}>Désactivé</option></select></label></div></div>
      <div class="row"><span class="spacer"></span><button class="btn btn--gold" type="submit">Enregistrer les tarifs</button></div>
    </form></div>`);
  $('#setF').onsubmit = async e => {
    e.preventDefault(); const f = new FormData(e.target), n = k => Number(f.get(k));
    const body = { prices: Object.fromEntries(Object.keys(c.types).map(k => [k, n('p_' + k)])), meals: { B: n('m_B'), L: n('m_L'), D: n('m_D') }, tax: n('tax'), hours: Object.fromEntries(['B', 'L', 'D'].map(m => [m, [f.get('h1_' + m), f.get('h2_' + m)]])), checkout: f.get('checkout'), strictHours: f.get('strict') === '1' };
    await act(e.submitter, async () => { await api('/settings', { method: 'PUT', body }); S.catalog = await api('/catalog'); toast('Tarifs enregistrés.', 'ok'); });
  };
  return {};
}

/* =========================================================
   VUE : journal (directeur)
   ========================================================= */
async function viewJournal(v) {
  render(v, html`<div class="page"><div class="phead"><div><p class="eyebrow">Direction</p><h1>Journal de l'hôtel</h1><p>Chaque action sensible est tracée : connexions, paiements, clés, chambres, comptes et scans.</p></div></div>
    <div class="cols"><section class="card"><h3 style="font-size:26px">Actions</h3><ul class="feed" id="jA" style="max-height:none"></ul></section><section class="card"><h3 style="font-size:26px">Scans du restaurant · 7 jours</h3><ul class="slog" id="jS" style="margin-top:12px"></ul></section></div></div>`);
  async function load() {
    const [a, s] = await Promise.all([api('/audit'), api('/scans')]).catch(() => [null, null]);
    if (!a || !$('#jA')) return;
    render($('#jA'), html`${a.map(x => html`<li><time>${new Date(x.at).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' })}<br>${tHM(x.at)}</time><span><b>${x.user_name || 'Système'}</b> · ${x.action}${x.detail ? ' · ' + x.detail : ''}</span></li>`)}`);
    render($('#jS'), html`${s.slice(0, 60).map(x => html`<li class="${x.result}"><span class="dot"></span><div class="spacer"><b>${x.result === 'ok' ? `${x.meal_name} · ch. ${x.room_number}` : x.reason}</b><br><small>${new Date(x.at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })} · ${x.code_hint} · ${x.guard || ''}</small></div></li>`)}`);
  }
  await load();
  return { refresh: load };
}

boot().catch(() => render($('#view'), html`<div class="page"><p class="empty">Le serveur Alcôve ne répond pas. Lancez-le avec « npm start ».</p></div>`));
