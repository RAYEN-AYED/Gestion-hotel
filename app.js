/* Alcôve — gestion d'hôtel (front-end, sans dépendance) */
(() => {
  'use strict';

  /* ---------------------------------------------------------- Outils */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const nf = new Intl.NumberFormat('fr-FR');
  const fmt = n => nf.format(Math.round(n)).replace(/ | /g, ' ');
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* stockage indisponible */ } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* stockage indisponible */ } }
  };
  function rng(seed) {
    return () => {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  /* ---------------------------------------------------------- Données */
  const DAYS = 14;
  const T0 = new Date(); T0.setHours(0, 0, 0, 0);
  const dayDate = i => { const d = new Date(T0); d.setDate(d.getDate() + i); return d; };
  const dayDiff = d => Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - T0) / 864e5);
  const fDay = i => dayDate(i).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
  const fDate = d => d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });

  const TYPES = {
    classique: { name: 'Classique', price: 280, cap: 2, rank: 1, desc: '22 m² · lit queen · vue jardin' },
    superieure: { name: 'Supérieure', price: 360, cap: 3, rank: 2, desc: '28 m² · balcon · vue patio' },
    deluxe: { name: 'Deluxe vue mer', price: 480, cap: 3, rank: 3, desc: '34 m² · terrasse · vue mer' },
    suite: { name: 'Suite Alcôve', price: 720, cap: 4, rank: 4, desc: '58 m² · salon · bain à remous' }
  };
  const FLOOR_TYPE = { 1: 'classique', 2: 'classique', 3: 'superieure', 4: 'deluxe', 5: 'suite' };
  const CHANNELS = { direct: 'Direct', booking: 'Plateforme', agence: 'Agence', tel: 'Téléphone' };
  const CH_COLORS = { direct: '#d8b26e', booking: '#6aa8ff', agence: '#a98bff', tel: '#58d3a2' };
  const HK = { propre: 'Propre', nettoyer: 'À nettoyer', maintenance: 'Maintenance' };
  const ST = {
    occ: { label: 'Occupée', color: 'var(--occ)', cls: 's-occ' },
    free: { label: 'Libre', color: 'var(--free)', cls: 's-free' },
    clean: { label: 'Ménage', color: 'var(--clean)', cls: 's-clean' },
    maint: { label: 'Maintenance', color: 'var(--maint)', cls: 's-maint' }
  };
  const ROOMS = [];
  for (let f = 1; f <= 5; f++) for (let i = 1; i <= 6; i++) ROOMS.push({ no: f * 100 + i, floor: f, type: FLOOR_TYPE[f] });
  const roomBy = no => ROOMS.find(r => r.no === no);

  const NAMES = ['Sarra Ben Ali', 'Yassine Trabelsi', 'Claire Martin', 'Hedi Gharbi', 'Emma Rossi', 'Mehdi Jaziri', 'Léa Dubois', 'Omar Haddad', 'Ines Mansour', 'Lucas Bernard', 'Amira Chaabane', 'Karim Bouzid', 'Nadia Sassi', 'Julien Moreau', 'Rim Ayari', 'Sofia Keller', 'Anis Ferchichi', 'Marie Laurent', 'Walid Hammami', 'Chloé Petit', 'Skander Mejri', 'Hana Zouari', 'Thomas Weber', 'Yasmine Khelifi', 'Paul Girard', 'Salma Riahi', 'Marco Bianchi', 'Aziz Ben Amor'];

  function seedState() {
    const r = rng(2026);
    const res = [];
    let id = 1, ni = 0;
    const pickCh = () => { const x = r(); return x < .38 ? 'direct' : x < .72 ? 'booking' : x < .88 ? 'agence' : 'tel'; };
    ROOMS.forEach(room => {
      let d = -5 + Math.floor(r() * 4);
      while (d < DAYS + 2) {
        const n = 1 + Math.floor(r() * r() * 6) + (r() < .3 ? 1 : 0);
        if (r() < .72) {
          res.push({ id: id++, room: room.no, start: d, nights: n, guest: NAMES[(ni++ * 7 + room.no) % NAMES.length], channel: pickCh(), pax: 1 + Math.floor(r() * TYPES[room.type].cap), checkedIn: d < 0 });
        }
        d += n + Math.floor(r() * 4);
      }
    });
    const keep = res.filter(x => x.start + x.nights >= 0 && x.start < DAYS);
    const hk = {};
    ROOMS.forEach(room => {
      const occ = keep.some(x => x.room === room.no && x.start <= 0 && x.start + x.nights > 0);
      const left = keep.some(x => x.room === room.no && x.start + x.nights === 0);
      const v = r();
      hk[room.no] = { s: left ? 'nettoyer' : occ ? (v < .75 ? 'propre' : 'nettoyer') : (v < .62 ? 'propre' : v < .9 ? 'nettoyer' : 'maintenance'), staff: '' };
    });
    const tray = [
      { id: id++, type: 'deluxe', start: 2, nights: 3, guest: 'Famille Rossi', channel: 'agence', pax: 3 },
      { id: id++, type: 'classique', start: 4, nights: 2, guest: 'Hedi Gharbi', channel: 'booking', pax: 2 },
      { id: id++, type: 'suite', start: 6, nights: 4, guest: 'M. et Mme Laurent', channel: 'tel', pax: 2 }
    ];
    return { res: keep, hk, tray, nextId: id };
  }

  const KEY = 'alcove-state-v1';
  let S = store.get(KEY);
  if (!S || !Array.isArray(S.res) || !S.hk || S.day !== T0.toDateString()) { S = seedState(); S.day = T0.toDateString(); }
  const save = () => store.set(KEY, S);

  const covers = (x, d) => x.start <= d && x.start + x.nights > d;
  const guestOn = (no, d = 0) => S.res.find(x => x.room === no && covers(x, d));
  const overlaps = (no, start, nights, except) => S.res.find(x => x.room === no && x.id !== except && x.start < start + nights && start < x.start + x.nights);
  function status(no) {
    const h = S.hk[no].s;
    if (h === 'maintenance') return 'maint';
    if (guestOn(no)) return 'occ';
    if (h === 'nettoyer') return 'clean';
    return 'free';
  }

  /* ---------------------------------------------------------- Toasts & annonces */
  function toast(msg, bad) {
    const t = document.createElement('div');
    t.className = 'toast' + (bad ? ' bad' : '');
    t.textContent = msg;
    $('#toasts').appendChild(t);
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 400); }, 3200);
    while ($('#toasts').children.length > 3) $('#toasts').firstElementChild.remove();
  }
  const announce = m => { $('#ganttLive').textContent = m; };

  function animateNum(el, to, opt = {}) {
    const from = parseFloat(el.dataset.v || '0');
    el.dataset.v = to;
    const dur = reduced ? 0 : (opt.dur || 900), t0 = performance.now(), f = opt.fmt || fmt;
    const tok = el._tok = (el._tok || 0) + 1;
    if (!dur) { el.textContent = f(to); return; }
    const step = now => {
      if (el._tok !== tok) return;
      const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3);
      el.textContent = f(from + (to - from) * e);
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /* ---------------------------------------------------------- Illustrations de chambre */
  let artN = 0;
  function roomArt(type) {
    const k = 'a' + (artN++);
    const P = {
      classique: { w1: '#efe2cb', w2: '#d9c3a0', s1: '#9fd3c7', s2: '#5f9d82', bed: '#f8f3ea', bl: '#c98f5a', lamp: '#ffd48a', far: '#4e8a5f' },
      superieure: { w1: '#e3e7e1', w2: '#c3cdc4', s1: '#ffd9a8', s2: '#e79a6a', bed: '#fbf8f2', bl: '#6d8f86', lamp: '#ffe0a3', far: '#c97e55' },
      deluxe: { w1: '#f1e4d1', w2: '#dcc4a2', s1: '#a8dcff', s2: '#2f7fb8', bed: '#fffaf2', bl: '#2f5f86', lamp: '#ffe2a8', far: '#1d5d8f' },
      suite: { w1: '#3d3149', w2: '#241d2e', s1: '#ff9e6e', s2: '#3a3a78', bed: '#efe6d8', bl: '#b8862f', lamp: '#ffc56b', far: '#2a2a5c' }
    }[type];
    return `<svg viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
<defs><linearGradient id="${k}w" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${P.w1}"/><stop offset="1" stop-color="${P.w2}"/></linearGradient>
<linearGradient id="${k}s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${P.s1}"/><stop offset="1" stop-color="${P.s2}"/></linearGradient>
<radialGradient id="${k}l" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="${P.lamp}" stop-opacity=".85"/><stop offset="1" stop-color="${P.lamp}" stop-opacity="0"/></radialGradient></defs>
<rect width="320" height="180" fill="url(#${k}w)"/>
<path d="M150 150V62a44 44 0 0 1 88 0v88z" fill="url(#${k}s)"/>
<path d="M150 118c22-8 48-10 88-4v36h-88z" fill="${P.far}" opacity=".55"/>
<circle cx="214" cy="70" r="9" fill="#fff6dc" opacity=".85"/>
<path d="M150 150V62a44 44 0 0 1 88 0v88" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="5"/>
<path d="M194 18v132M150 100h88" stroke="#fff" stroke-opacity=".45" stroke-width="2"/>
<rect y="150" width="320" height="30" fill="#000" opacity=".16"/>
<circle cx="60" cy="88" r="46" fill="url(#${k}l)"/>
<path d="M52 70h16l6 18H46z" fill="${P.lamp}"/><rect x="58" y="88" width="4" height="36" fill="#3a2f25"/>
<rect x="18" y="104" width="130" height="34" rx="8" fill="#6b4f3a" opacity=".9"/>
<rect x="24" y="96" width="118" height="12" rx="6" fill="${P.bed}"/>
<rect x="30" y="86" width="44" height="16" rx="8" fill="#fff"/><rect x="82" y="86" width="44" height="16" rx="8" fill="#fff"/>
<rect x="24" y="108" width="118" height="30" rx="6" fill="${P.bl}"/>
<path d="M24 118h118" stroke="#fff" stroke-opacity=".35" stroke-width="2"/>
<rect x="270" y="118" width="24" height="32" rx="4" fill="#8a6b52"/>
<path d="M282 118c-14-20-8-36 0-44 8 8 14 24 0 44z" fill="#4f7d55"/><path d="M282 118c-20-10-22-26-18-34 10 4 18 18 18 34z" fill="#5f9467"/>
</svg>`;
  }

  /* ---------------------------------------------------------- Thème, navigation */
  const root = document.documentElement;
  function setThemeLabel() {
    const dark = root.getAttribute('data-theme') === 'dark';
    $('#themeBtn').setAttribute('aria-label', dark ? 'Passer au thème clair' : 'Passer au thème sombre');
  }
  $('#themeBtn').addEventListener('click', () => {
    const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    root.setAttribute('data-theme', next);
    try { localStorage.setItem('alcove-theme', next); } catch (e) { /* stockage indisponible */ }
    setThemeLabel();
  });
  setThemeLabel();

  const nav = $('#nav'), burger = $('#burger');
  burger.addEventListener('click', () => {
    const open = !nav.classList.contains('open');
    nav.classList.toggle('open', open);
    burger.setAttribute('aria-expanded', open);
    burger.setAttribute('aria-label', open ? 'Fermer le menu' : 'Ouvrir le menu');
  });
  $$('#nav a').forEach(a => a.addEventListener('click', () => {
    nav.classList.remove('open'); burger.setAttribute('aria-expanded', 'false'); burger.setAttribute('aria-label', 'Ouvrir le menu');
  }));
  const topbar = $('#topbar');
  const onScroll = () => topbar.classList.toggle('scrolled', window.scrollY > 20);
  window.addEventListener('scroll', onScroll, { passive: true }); onScroll();

  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: .12 });
    $$('.reveal').forEach(el => io.observe(el));
    const navIo = new IntersectionObserver(es => es.forEach(e => {
      if (e.isIntersecting) $$('#nav a').forEach(a => a.classList.toggle('active', a.getAttribute('href') === '#' + e.target.id));
    }), { rootMargin: '-45% 0px -50% 0px' });
    $$('main > section').forEach(s => navIo.observe(s));
  } else $$('.reveal').forEach(el => el.classList.add('in'));

  /* ---------------------------------------------------------- Modale */
  const modal = $('#modal'); let lastFocus = null;
  function openModal(html) {
    lastFocus = document.activeElement;
    $('#modalBody').innerHTML = html;
    modal.hidden = false;
    document.body.style.overflow = 'hidden';
    const f = $('#modalBody button, #modalBody select, #modalBody a') || $('.modal__x');
    setTimeout(() => f.focus(), 30);
  }
  function closeModal() {
    if (modal.hidden) return;
    modal.hidden = true; document.body.style.overflow = '';
    if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
  }
  modal.addEventListener('click', e => { if (e.target.closest('[data-close]')) closeModal(); });
  document.addEventListener('keydown', e => {
    if (modal.hidden) return;
    if (e.key === 'Escape') { e.preventDefault(); closeModal(); }
    if (e.key === 'Tab') {
      const fs = $$('button, select, a[href], input', $('.modal__box')).filter(x => !x.disabled && x.offsetParent !== null);
      if (!fs.length) return;
      const first = fs[0], last = fs[fs.length - 1];
      if (!$('.modal__box').contains(document.activeElement)) { e.preventDefault(); first.focus(); return; }
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });

  /* ---------------------------------------------------------- Mise à jour globale */
  function refresh(opts = {}) {
    save();
    renderTowerStatus(opts.flash);
    renderFloorCard();
    renderKpis();
    renderForecast();
    renderBars();
    renderFoot();
    renderTray();
    renderHk();
  }

  /* ==========================================================================
     HÔTEL EN 3D
     ========================================================================== */
  const W = 300, D = 190, H = 48, LOBBY = 70;
  const rig = $('#towerRig'), tower = $('#tower');
  let rx = -16, ry = -32, spin = !reduced, exploded = false, selFloor = 0, dragT = null;

  function face(cls, w, h, tf, inner = '') {
    return `<div class="face ${cls}" style="width:${w}px;height:${h}px;left:${-w / 2}px;top:${-h / 2}px;transform:${tf}">${inner}</div>`;
  }
  function boxHtml(w, h, d, front, back, side, extraTop = '') {
    return face('face--front', w, h, `translateZ(${d / 2}px)`, front) +
      face('face--back', w, h, `rotateY(180deg) translateZ(${d / 2}px)`, back) +
      face('face--side', d, h, `rotateY(90deg) translateZ(${w / 2}px)`, side) +
      face('face--side', d, h, `rotateY(-90deg) translateZ(${w / 2}px)`, side) +
      face('face--top', w, d, `rotateX(90deg) translateZ(${h / 2}px)`, extraTop) +
      face('face--bot', w, d, `rotateX(-90deg) translateZ(${h / 2}px)`);
  }
  function buildTower() {
    let html = '';
    html += `<div class="fl lobby" data-y="lobby">${boxHtml(W + 20, LOBBY, D + 20,
      '<span class="lobby__in"><span class="sign">ALCÔVE</span><span class="lobby__row"><span class="glass"></span><span class="glass"></span><span class="door"></span><span class="glass"></span><span class="glass"></span></span></span>',
      '<span class="glass"></span><span class="glass"></span><span class="glass"></span>', '<span class="glass"></span><span class="glass"></span>')}</div>`;
    for (let f = 1; f <= 5; f++) {
      const wins = a => a.map(no => `<span class="win" data-room="${no}"></span>`).join('');
      html += `<div class="fl" data-floor="${f}" aria-hidden="true">${boxHtml(W, H, D,
        wins([f * 100 + 1, f * 100 + 2, f * 100 + 3]),
        wins([f * 100 + 4, f * 100 + 5, f * 100 + 6]),
        `<span class="sw" data-mirror="${f * 100 + 1}"></span><span class="sw" data-mirror="${f * 100 + 6}"></span>`)}</div>`;
    }
    html += `<div class="fl roof" data-y="roof">${boxHtml(W + 24, 12, D + 24, '', '', '')}</div>`;
    rig.innerHTML = html;
    placeFloors();
    // sélecteur d'étage
    $('#floorPick').innerHTML = [1, 2, 3, 4, 5].map(f => `<button type="button" role="radio" aria-checked="false" data-f="${f}" aria-label="Étage ${f}">${f}</button>`).join('');
  }
  function placeFloors() {
    const gap = exploded ? 24 : 0, base = 150;
    $('.lobby', rig).style.transform = `translate3d(0,${base - LOBBY / 2}px,0)`;
    for (let f = 1; f <= 5; f++) {
      const y = base - LOBBY - gap - (f - 1) * (H + gap) - H / 2;
      const el = $(`.fl[data-floor="${f}"]`, rig);
      const out = selFloor === f ? 46 : 0;
      el.style.transform = `translate3d(0,${y}px,${out}px)`;
      el.classList.toggle('is-sel', selFloor === f);
      el.classList.toggle('is-dim', selFloor > 0 && selFloor !== f);
    }
    const topY = base - LOBBY - gap - 4 * (H + gap) - H - gap - 6;
    $('.roof', rig).style.transform = `translate3d(0,${topY}px,0)`;
  }
  function towerScale() {
    const w = tower.clientWidth, h = tower.clientHeight;
    return Math.min(1, w / 520, h / 540);
  }
  function applyRig() { rig.style.transform = `scale(${towerScale()}) rotateX(${rx}deg) rotateY(${ry}deg)`; }
  function renderTowerStatus(flashNo) {
    $$('.win', rig).forEach(w => {
      const no = +w.dataset.room, s = status(no);
      w.className = 'win ' + ST[s].cls + (flashNo === no ? ' flash' : '');
    });
    $$('.sw', rig).forEach(w => { w.className = 'sw ' + ST[status(+w.dataset.mirror)].cls; });
    $('#heroOcc').textContent = ROOMS.filter(r => guestOn(r.no)).length;
  }
  function floorStats(f) {
    const c = { occ: 0, free: 0, clean: 0, maint: 0 };
    ROOMS.filter(r => r.floor === f).forEach(r => c[status(r.no)]++);
    return c;
  }
  function renderFloorCard() {
    if (!selFloor) {
      $('#fcKicker').textContent = 'Hôtel Alcôve';
      $('#fcTitle').textContent = 'Choisissez un étage';
      const occ = ROOMS.filter(r => status(r.no) === 'occ').length;
      $('#fcStats').innerHTML = `<li><i class="dotst st-occ"></i><b>${occ}</b> occupées</li><li><i class="dotst st-free"></i><b>${30 - occ}</b> autres</li>`;
      return;
    }
    const c = floorStats(selFloor);
    $('#fcKicker').textContent = 'Étage ' + selFloor;
    $('#fcTitle').textContent = TYPES[FLOOR_TYPE[selFloor]].name;
    $('#fcStats').innerHTML = Object.keys(ST).map(k => `<li><i class="dotst st-${k === 'occ' ? 'occ' : k === 'free' ? 'free' : k === 'clean' ? 'clean' : 'maint'}"></i><b>${c[k]}</b> ${ST[k].label.toLowerCase()}</li>`).join('');
  }
  function selectFloor(f, fromUser) {
    selFloor = selFloor === f && fromUser === 'toggle' ? 0 : f;
    placeFloors();
    $$('#floorPick button').forEach(b => b.setAttribute('aria-checked', String(+b.dataset.f === selFloor)));
    renderFloorCard();
    const fc = $('#floorCard'); fc.classList.remove('pop'); void fc.offsetWidth; fc.classList.add('pop');
  }
  function showTip(no) {
    const tip = $('#towerTip');
    if (!no) { tip.hidden = true; return; }
    const g = guestOn(no), s = status(no);
    tip.hidden = false;
    tip.textContent = `Chambre ${no} · ${ST[s].label}${g ? ' · ' + g.guest : ''}`;
  }

  buildTower();
  applyRig();
  renderTowerStatus();

  $('#floorPick').addEventListener('click', e => { const b = e.target.closest('button'); if (b) selectFloor(+b.dataset.f); });
  $('#floorPick').addEventListener('keydown', e => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    const d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : -1;
    const f = clamp((selFloor || 1) + (selFloor ? d : 0), 1, 5);
    selectFloor(f); $(`#floorPick button[data-f="${f}"]`).focus();
  });
  $('#explodeBtn').addEventListener('click', e => {
    exploded = !exploded; e.currentTarget.setAttribute('aria-pressed', String(exploded)); placeFloors();
  });
  $('#spinBtn').addEventListener('click', e => {
    spin = !spin; e.currentTarget.setAttribute('aria-pressed', String(spin));
  });
  $('#fcGo').addEventListener('click', () => { if (selFloor) setHkFloor(selFloor); });

  tower.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    dragT = { x: e.clientX, y: e.clientY, rx, ry, moved: false, id: e.pointerId };
  });
  tower.addEventListener('pointermove', e => {
    if (!dragT) {
      const w = e.target.closest && e.target.closest('.win');
      if (e.pointerType === 'mouse') showTip(w ? +w.dataset.room : 0);
      return;
    }
    const dx = e.clientX - dragT.x, dy = e.clientY - dragT.y;
    if (!dragT.moved && Math.hypot(dx, dy) > 6) {
      dragT.moved = true; tower.classList.add('grabbing');
      try { tower.setPointerCapture(dragT.id); } catch (err) { /* déjà relâché */ }
      if (spin) { spin = false; $('#spinBtn').setAttribute('aria-pressed', 'false'); }
    }
    if (dragT.moved) {
      ry = dragT.ry + dx * .45;
      rx = clamp(dragT.rx - dy * .25, -40, 8);
      applyRig();
    }
  });
  const endDrag = e => {
    if (!dragT) return;
    const was = dragT; dragT = null; tower.classList.remove('grabbing');
    if (!was.moved && e.type === 'pointerup') {
      const fl = e.target.closest && e.target.closest('.fl[data-floor]');
      const w = e.target.closest && e.target.closest('.win');
      if (fl) selectFloor(+fl.dataset.floor, w ? undefined : 'toggle');
      showTip(w ? +w.dataset.room : 0);
    }
  };
  tower.addEventListener('pointerup', endDrag);
  tower.addEventListener('pointercancel', endDrag);
  tower.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse' && !dragT) showTip(0); });
  window.addEventListener('resize', applyRig);
  (function loop() {
    if (spin && !dragT && !document.hidden) { ry += .12; applyRig(); }
    requestAnimationFrame(loop);
  })();

  /* ==========================================================================
     EN DIRECT
     ========================================================================== */
  const sum = (a, f) => a.reduce((s, x) => s + f(x), 0);
  const priceOf = x => TYPES[roomBy(x.room).type].price;
  function renderKpis() {
    const here = S.res.filter(x => covers(x, 0));
    const occ = Math.round(here.length / ROOMS.length * 100);
    const arr = S.res.filter(x => x.start === 0), dep = S.res.filter(x => x.start + x.nights === 0);
    const set = (id, v, f) => { const el = $(id); if (el.dataset.v !== String(v)) { animateNum(el, v, { fmt: f }); const k = el.closest('.kpi'); if (k) { k.classList.remove('tick'); void k.offsetWidth; k.classList.add('tick'); } } };
    set('#kpiOcc', occ); set('#kpiArr', arr.length); set('#kpiDep', dep.length);
    set('#kpiRev', Math.round(sum(here, priceOf) / ROOMS.length));
    $('#kpiOccBar').style.width = occ + '%';
    const done = arr.filter(x => x.checkedIn).length;
    $('#kpiArrS').textContent = arr.length ? `${done} enregistrée${done > 1 ? 's' : ''} sur ${arr.length}` : 'aucune arrivée';
    $('#kpiDepS').textContent = dep.length ? `${dep.length} chambre${dep.length > 1 ? 's' : ''} à libérer` : 'aucun départ';
  }
  const forecast = () => Array.from({ length: DAYS }, (_, d) => S.res.filter(x => covers(x, d)).length);
  function renderForecast() {
    const el = $('#forecastChart'), w = 640, h = 260, pl = 34, pr = 10, pt = 14, pb = 30;
    const data = forecast();
    const X = i => pl + i * (w - pl - pr) / (DAYS - 1), Y = v => pt + (1 - v / ROOMS.length) * (h - pt - pb);
    const pts = data.map((v, i) => [X(i), Y(v)]);
    let line = `M${pts[0][0]},${pts[0][1]}`;
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], cx = (x0 + x1) / 2;
      line += ` C${cx},${y0} ${cx},${y1} ${x1},${y1}`;
    }
    const area = line + ` L${X(DAYS - 1)},${h - pb} L${pl},${h - pb} Z`;
    if (!$('svg', el)) {
      el.innerHTML = `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><defs><linearGradient id="fcGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d8b26e" stop-opacity=".45"/><stop offset="1" stop-color="#d8b26e" stop-opacity="0"/></linearGradient></defs>
        <g class="axis">${[0, 50, 100].map(p => `<line class="gridline" x1="${pl}" x2="${w - pr}" y1="${Y(p / 100 * ROOMS.length)}" y2="${Y(p / 100 * ROOMS.length)}"/><text x="0" y="${Y(p / 100 * ROOMS.length) + 4}">${p}%</text>`).join('')}
        ${data.map((_, i) => i % 2 === 0 ? `<text x="${X(i)}" y="${h - 8}" text-anchor="middle">${dayDate(i).getDate()}</text>` : '').join('')}</g>
        <path class="fc-area" d="${area}" style="transition:d .7s"/><path class="fc-line" d="${line}" style="transition:d .7s"/>
        <g class="fc-dots">${pts.map((p, i) => `<circle class="fc-dot" r="4.5" cx="${p[0]}" cy="${p[1]}" data-i="${i}" tabindex="0" role="img" style="transition:cy .7s,r .2s"/>`).join('')}</g></svg>`;
      const tip = $('#forecastTip');
      const show = c => {
        const i = +c.dataset.i, v = forecast()[i];
        const r = c.getBoundingClientRect(), pr0 = el.parentElement.getBoundingClientRect();
        tip.hidden = false;
        tip.textContent = `${fDay(i)} · ${Math.round(v / ROOMS.length * 100)} % · ${v} chambres`;
        tip.style.left = (r.left + r.width / 2 - pr0.left) + 'px';
        tip.style.top = (r.top - pr0.top) + 'px';
      };
      el.addEventListener('pointerover', e => { if (e.target.classList.contains('fc-dot')) show(e.target); });
      el.addEventListener('pointerout', e => { if (e.target.classList.contains('fc-dot')) tip.hidden = true; });
      el.addEventListener('focusin', e => { if (e.target.classList.contains('fc-dot')) show(e.target); });
      el.addEventListener('focusout', () => { tip.hidden = true; });
    } else {
      $('.fc-area', el).setAttribute('d', area);
      $('.fc-line', el).setAttribute('d', line);
    }
    $$('.fc-dot', el).forEach((c, i) => { c.setAttribute('cy', pts[i][1]); c.setAttribute('aria-label', `${fDay(i)} : ${Math.round(data[i] / ROOMS.length * 100)} %`); });
  }

  // Recherches en temps réel (simulation locale)
  const spark = []; const sr = rng(77);
  let sv = 24;
  for (let i = 0; i < 40; i++) { sv = clamp(sv + (sr() - .5) * 8, 8, 60); spark.push(sv); }
  function renderSpark() {
    const el = $('#sparkChart'), w = 400, h = 100;
    const X = i => i * w / (spark.length - 1), Y = v => h - v / 64 * h;
    const pts = spark.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ');
    el.innerHTML = `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><defs><linearGradient id="spGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#58d3a2" stop-opacity=".35"/><stop offset="1" stop-color="#58d3a2" stop-opacity="0"/></linearGradient></defs>
      <polygon class="sp-area" points="0,${h} ${pts} ${w},${h}"/><polyline class="sp-line" points="${pts}"/><circle cx="${w}" cy="${Y(spark[spark.length - 1])}" r="4" fill="#58d3a2"/></svg>`;
    $('#searchNow').textContent = Math.round(spark[spark.length - 1]) + ' / min';
  }
  renderSpark();
  setInterval(() => {
    if (document.hidden) return;
    sv = clamp(sv + (Math.random() - .5) * 10, 8, 60); spark.push(sv); spark.shift(); renderSpark();
  }, 2000);

  const feedEl = $('#feed');
  function feed(txt, color) {
    const li = document.createElement('li');
    const now = new Date();
    li.innerHTML = `<i style="background:${color}"></i><span>${esc(txt)}</span><time>${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}</time>`;
    feedEl.prepend(li);
    while (feedEl.children.length > 5) feedEl.lastElementChild.remove();
  }
  const FEED = [
    () => { const x = S.res.filter(r => covers(r, 0)); const r = x[Math.floor(Math.random() * x.length)]; return r ? [`Room service · Ch. ${r.room} · petit-déjeuner servi`, 'var(--occ)'] : null; },
    () => ['Nouvelle demande de disponibilité · suite, 3 nuits', 'var(--free)'],
    () => { const r = ROOMS[Math.floor(Math.random() * 30)]; return [`Ménage en cours · Ch. ${r.no}`, 'var(--clean)']; },
    () => ['Avis client · 5/5 · « Une vue inoubliable »', 'var(--gold)'],
    () => ['Navette aéroport confirmée · 14:30', 'var(--ch-agence)']
  ];
  feed('Ouverture de la réception · équipe du matin', 'var(--gold)');
  feed('Arrivées du jour préparées', 'var(--free)');
  setInterval(() => {
    if (document.hidden) return;
    const v = FEED[Math.floor(Math.random() * FEED.length)]();
    if (v) feed(v[0], v[1]);
  }, 4500);

  /* ==========================================================================
     PLANNING (glisser-déposer)
     ========================================================================== */
  const grid = $('#ganttGrid');
  let gFloor = 0;
  const visRooms = () => ROOMS.filter(r => !gFloor || r.floor === gFloor);
  $('#ganttFloors').innerHTML = ['Tous', 1, 2, 3, 4, 5].map((f, i) => `<button type="button" data-f="${i}" aria-pressed="${i === 0}">${i ? 'Étage ' + f : 'Tous les étages'}</button>`).join('');
  $('#ganttFloors').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    gFloor = +b.dataset.f;
    $$('#ganttFloors button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    buildGantt();
  });

  function buildGantt() {
    const we = i => [0, 6].includes(dayDate(i).getDay());
    let h = `<div class="g-head"><div class="lab"></div>${Array.from({ length: DAYS }, (_, i) => {
      const d = dayDate(i);
      return `<div class="${i === 0 ? 'today' : ''} ${we(i) ? 'we' : ''}">${d.toLocaleDateString('fr-FR', { weekday: 'short' })}<b>${d.getDate()}</b></div>`;
    }).join('')}</div>`;
    visRooms().forEach(r => {
      h += `<div class="g-row" data-room="${r.no}"><div class="lab">${r.no} <small>${TYPES[r.type].name.split(' ')[0]}</small></div>${Array.from({ length: DAYS }, (_, i) => `<div class="cell ${i === 0 ? 'today' : ''} ${we(i) ? 'we' : ''}"></div>`).join('')}</div>`;
    });
    h += `<div class="g-foot" id="gFoot"></div><div class="g-bars" id="gBars"></div>`;
    grid.innerHTML = h;
    renderBars(); renderFoot();
  }
  function renderFoot() {
    const f = $('#gFoot'); if (!f) return;
    const data = forecast();
    f.innerHTML = `<div class="lab">Occupation</div>` + data.map(v => { const p = Math.round(v / 30 * 100); return `<div class="${p >= 80 ? 'hi' : ''}">${p}%</div>`; }).join('');
  }
  const rowIndex = no => visRooms().findIndex(r => r.no === no);
  function barGeom(x) {
    const s = Math.max(0, x.start), e = Math.min(DAYS, x.start + x.nights);
    return { s, n: e - s };
  }
  function placeBar(el, x, ri) {
    const g = barGeom(x);
    el.style.left = `calc(var(--lab) + var(--col) * ${g.s} + 3px)`;
    el.style.width = `calc(var(--col) * ${g.n} - 6px)`;
    el.style.top = `calc(var(--head) + var(--row) * ${ri} + 5px)`;
  }
  function barLabel(x) {
    return `${x.guest}, chambre ${x.room}, du ${fDay(x.start)} au ${fDay(x.start + x.nights)}, ${x.nights} nuit${x.nights > 1 ? 's' : ''}${x.start < 0 ? ', séjour en cours' : ''}`;
  }
  function renderBars(newId) {
    const layer = $('#gBars'); if (!layer) return;
    const seen = new Set();
    S.res.forEach(x => {
      const ri = rowIndex(x.room);
      if (ri < 0 || x.start >= DAYS || x.start + x.nights <= 0) return;
      seen.add(String(x.id));
      let el = layer.querySelector(`.bar[data-id="${x.id}"]`);
      if (!el) {
        el = document.createElement('button');
        el.type = 'button'; el.dataset.id = x.id;
        layer.appendChild(el);
      }
      const isNew = newId === x.id || el.classList.contains('new');
      el.className = `bar c-${x.channel}${x.start < 0 ? ' locked cut-l' : ''}${isNew ? ' new' : ''}`;
      if (isNew) el.addEventListener('animationend', () => el.classList.remove('new'), { once: true });
      el.innerHTML = `${x.checkedIn ? '<span class="in" aria-hidden="true">✓</span>' : ''}<span>${esc(x.guest)}</span><i class="grip" aria-hidden="true"></i>`;
      el.setAttribute('aria-label', barLabel(x));
      placeBar(el, x, ri);
    });
    $$('.bar', layer).forEach(b => { if (!seen.has(b.dataset.id)) b.remove(); });
  }
  function metrics() {
    const cell = $('.g-row .cell', grid), row = $('.g-row', grid);
    return { col: cell ? cell.getBoundingClientRect().width : 62, row: row ? row.getBoundingClientRect().height : 44 };
  }
  function dropBox(ri, s, n, ok) {
    let d = $('#gBars .drop');
    if (!d) { d = document.createElement('div'); d.className = 'drop'; $('#gBars').appendChild(d); }
    d.classList.toggle('bad', !ok);
    const ss = Math.max(0, s), e = Math.min(DAYS, s + n);
    d.style.left = `calc(var(--lab) + var(--col) * ${ss} + 2px)`;
    d.style.width = `calc(var(--col) * ${Math.max(1, e - ss)} - 4px)`;
    d.style.top = `calc(var(--head) + var(--row) * ${ri} + 4px)`;
  }
  const clearDrop = () => { const d = $('#gBars .drop'); if (d) d.remove(); };
  const resById = id => S.res.find(x => x.id === id);

  function tryMove(x, room, start, nights, how) {
    const target = roomBy(room);
    if (x.start < 0 && (room !== x.room || start !== x.start)) return { ok: false, msg: 'Séjour en cours : seule la durée peut changer.' };
    if (start < 0) return { ok: false, msg: 'Impossible de réserver dans le passé.' };
    if (start >= DAYS) return { ok: false, msg: 'Hors de la période affichée.' };
    if (nights < 1) return { ok: false, msg: 'Un séjour dure au moins une nuit.' };
    if (S.hk[room].s === 'maintenance' && start === 0) return { ok: false, msg: `La chambre ${room} est en maintenance.` };
    const c = overlaps(room, start, nights, x.id);
    if (c) return { ok: false, msg: `Chevauchement avec le séjour de ${c.guest} (ch. ${room}).` };
    void target; void how;
    return { ok: true };
  }
  function commitMove(x, room, start, nights) {
    const moved = room !== x.room || start !== x.start;
    x.room = room; x.start = start; x.nights = nights;
    const msg = moved ? `${x.guest} → chambre ${room}, ${fDay(start)} (${nights} nuit${nights > 1 ? 's' : ''})` : `${x.guest} : séjour de ${nights} nuit${nights > 1 ? 's' : ''}`;
    toast(msg); announce(msg);
    refresh();
  }
  function shake(el) { el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); }

  let bDrag = null, suppressClick = false;
  grid.addEventListener('pointerdown', e => {
    const bar = e.target.closest('.bar');
    if (!bar || e.button !== 0) return;
    const x = resById(+bar.dataset.id); if (!x) return;
    const resize = !!e.target.closest('.grip');
    bDrag = { bar, x, resize, sx: e.clientX, sy: e.clientY, moved: false, m: metrics(), ri: rowIndex(x.room), tgt: null, id: e.pointerId };
  });
  grid.addEventListener('pointermove', e => {
    if (!bDrag) return;
    const dx = e.clientX - bDrag.sx, dy = e.clientY - bDrag.sy, { x, m } = bDrag;
    if (!bDrag.moved) {
      if (Math.hypot(dx, dy) < 5) return;
      if (x.start < 0 && !bDrag.resize) { bDrag = null; toast('Séjour en cours : étirez-le pour le prolonger.', true); return; }
      bDrag.moved = true;
      try { bDrag.bar.setPointerCapture(bDrag.id); } catch (err) { /* déjà relâché */ }
      bDrag.bar.style.transition = 'none'; bDrag.bar.style.zIndex = 6;
    }
    e.preventDefault();
    const rows = visRooms();
    if (bDrag.resize) {
      const n = clamp(x.nights + Math.round(dx / m.col), 1, DAYS - x.start);
      bDrag.bar.style.width = `calc(var(--col) * ${barGeom({ start: x.start, nights: n }).n} - 6px)`;
      const r = tryMove(x, x.room, x.start, n);
      bDrag.tgt = { room: x.room, start: x.start, nights: n, ok: r.ok, msg: r.msg };
      dropBox(bDrag.ri, x.start, n, r.ok);
    } else {
      bDrag.bar.style.transform = `translate(${dx}px,${dy}px) rotate(-1deg)`;
      const s = clamp(x.start + Math.round(dx / m.col), 0, DAYS - 1);
      const ri = clamp(bDrag.ri + Math.round(dy / m.row), 0, rows.length - 1);
      const room = rows[ri].no;
      const r = tryMove(x, room, s, x.nights);
      bDrag.tgt = { room, start: s, nights: x.nights, ok: r.ok, msg: r.msg };
      dropBox(ri, s, x.nights, r.ok);
    }
  });
  const barUp = e => {
    if (!bDrag) return;
    const d = bDrag; bDrag = null;
    clearDrop();
    d.bar.style.transition = ''; d.bar.style.transform = ''; d.bar.style.zIndex = '';
    if (!d.moved) return;
    suppressClick = true; setTimeout(() => { suppressClick = false; }, 50);
    const t = d.tgt;
    if (e.type === 'pointercancel' || !t) { renderBars(); return; }
    const same = t.room === d.x.room && t.start === d.x.start && t.nights === d.x.nights;
    if (same) { renderBars(); return; }
    if (!t.ok) { renderBars(); shake(d.bar); toast(t.msg, true); announce(t.msg); return; }
    commitMove(d.x, t.room, t.start, t.nights);
  };
  grid.addEventListener('pointerup', barUp);
  grid.addEventListener('pointercancel', barUp);
  grid.addEventListener('click', e => {
    const bar = e.target.closest('.bar'); if (!bar || suppressClick) return;
    openRes(+bar.dataset.id);
  });
  grid.addEventListener('keydown', e => {
    const bar = e.target.closest('.bar'); if (!bar) return;
    const x = resById(+bar.dataset.id); if (!x) return;
    const k = e.key; let room = x.room, start = x.start, nights = x.nights;
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(k)) return;
    e.preventDefault();
    if (e.shiftKey && (k === 'ArrowLeft' || k === 'ArrowRight')) nights += k === 'ArrowRight' ? 1 : -1;
    else if (k === 'ArrowLeft' || k === 'ArrowRight') start += k === 'ArrowRight' ? 1 : -1;
    else {
      const rows = visRooms(), ri = rowIndex(x.room) + (k === 'ArrowDown' ? 1 : -1);
      if (ri < 0 || ri >= rows.length) return;
      room = rows[ri].no;
    }
    if (start + nights > DAYS) { toast('Hors de la période affichée.', true); return; }
    const r = tryMove(x, room, start, nights);
    if (!r.ok) { shake(bar); toast(r.msg, true); announce(r.msg); return; }
    commitMove(x, room, start, nights);
    const nb = $(`#gBars .bar[data-id="${x.id}"]`); if (nb) nb.focus();
  });

  /* ----- Détail d'un séjour */
  function openRes(id) {
    const x = resById(id); if (!x) return;
    const room = roomBy(x.room), total = TYPES[room.type].price * x.nights;
    const opts = ROOMS.map(r => `<option value="${r.no}" ${r.no === x.room ? 'selected' : ''}>${r.no} · ${TYPES[r.type].name}</option>`).join('');
    const locked = x.start < 0;
    openModal(`<p class="kicker">Séjour · ${CHANNELS[x.channel]}</p><h3 id="modalTitle">${esc(x.guest)}</h3>
      <div class="mrows">
        <div><span>Chambre</span><b>${x.room} · ${TYPES[room.type].name}</b></div>
        <div><span>Voyageurs</span><b>${x.pax}</b></div>
        <div><span>Arrivée</span><b>${fDay(x.start)}</b></div>
        <div><span>Départ</span><b>${fDay(x.start + x.nights)}</b></div>
        <div><span>Nuits</span><b id="mNights">${x.nights}</b></div>
        <div><span>Total</span><b>${fmt(total)} DT</b></div>
      </div>
      ${locked ? '<p class="sec-sub" style="font-size:14px;margin-bottom:14px">Séjour en cours : le client est déjà dans sa chambre.</p>' : `
      <div class="mmove" role="group" aria-label="Déplacer le séjour">
        <button class="btn btn--ghost btn--sm" type="button" data-act="prev">− 1 jour</button>
        <button class="btn btn--ghost btn--sm" type="button" data-act="next">+ 1 jour</button>
        <label class="sr-only" for="mRoom">Chambre</label><select id="mRoom">${opts}</select>
        <button class="btn btn--ghost btn--sm" type="button" data-act="room">Changer de chambre</button>
      </div>`}
      <div class="mact">
        ${x.start === 0 && !x.checkedIn ? '<button class="btn btn--gold btn--sm" type="button" data-act="checkin">Enregistrer l\'arrivée</button>' : ''}
        ${x.checkedIn && x.start === 0 ? '<span class="pill">Arrivée enregistrée ✓</span>' : ''}
        <button class="btn btn--ghost btn--sm" type="button" data-act="extend">Prolonger d'une nuit</button>
        <button class="btn btn--danger btn--sm" type="button" data-act="cancel">Annuler le séjour</button>
      </div>`);
    const body = $('#modalBody');
    body.onclick = e => {
      const b = e.target.closest('[data-act]'); if (!b) return;
      const a = b.dataset.act;
      if (a === 'checkin') {
        x.checkedIn = true; S.hk[x.room].s = 'propre';
        feed(`Arrivée enregistrée · Ch. ${x.room} · ${x.guest}`, 'var(--free)');
        toast(`Bienvenue ${x.guest} ! Chambre ${x.room}.`);
        refresh({ flash: x.room }); closeModal(); return;
      }
      if (a === 'cancel') {
        if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Confirmer l\'annulation'; return; }
        S.res = S.res.filter(r => r.id !== x.id);
        toast(`Séjour de ${x.guest} annulé.`); refresh(); closeModal(); return;
      }
      let room = x.room, start = x.start, nights = x.nights;
      if (a === 'prev') start--; if (a === 'next') start++;
      if (a === 'extend') nights++;
      if (a === 'room') room = +$('#mRoom').value;
      if (start + nights > DAYS && a !== 'extend') { toast('Hors de la période affichée.', true); return; }
      const r = tryMove(x, room, start, nights);
      if (!r.ok) { toast(r.msg, true); return; }
      closeModal(); commitMove(x, room, start, nights);
    };
  }

  /* ----- Séjours à placer */
  function renderTray() {
    const l = $('#trayList');
    l.innerHTML = S.tray.map(t => `<li><button type="button" class="titem" data-t="${t.id}" aria-label="${esc(t.guest)}, ${TYPES[t.type].name}, ${fDay(t.start)}, ${t.nights} nuits : à placer">
      <b>${esc(t.guest)}</b><small>${TYPES[t.type].name} · ${fDay(t.start)} · ${t.nights} nuit${t.nights > 1 ? 's' : ''}</small>
      <span class="tag" style="background:${CH_COLORS[t.channel]}">${CHANNELS[t.channel]}</span></button></li>`).join('');
    $('#trayN').textContent = S.tray.length;
    const b = $('#trayCount');
    if (b.textContent !== String(S.tray.length)) { b.textContent = S.tray.length; b.classList.add('bump'); setTimeout(() => b.classList.remove('bump'), 300); }
    $('#tray').classList.toggle('empty', !S.tray.length);
  }
  function placeCheck(t, room) {
    const r = roomBy(room);
    if (TYPES[r.type].rank < TYPES[t.type].rank) return { ok: false, msg: `Catégorie inférieure à la demande (${TYPES[t.type].name}).` };
    if (S.hk[room].s === 'maintenance' && t.start === 0) return { ok: false, msg: `La chambre ${room} est en maintenance.` };
    const c = overlaps(room, t.start, t.nights);
    if (c) return { ok: false, msg: `Chambre ${room} déjà prise par ${c.guest}.` };
    return { ok: true, up: TYPES[r.type].rank > TYPES[t.type].rank };
  }
  function placeTray(t, room) {
    const c = placeCheck(t, room);
    if (!c.ok) { toast(c.msg, true); announce(c.msg); return false; }
    S.tray = S.tray.filter(z => z.id !== t.id);
    const x = { id: t.id, room, start: t.start, nights: t.nights, guest: t.guest, channel: t.channel, pax: t.pax, checkedIn: false };
    S.res.push(x);
    const m = `${t.guest} placé en chambre ${room}${c.up ? ' · surclassement offert' : ''}.`;
    toast(m); announce(m);
    save(); renderBars(x.id); refresh();
    return true;
  }
  const freeFor = t => ROOMS.filter(r => placeCheck(t, r.no).ok);
  let tDrag = null;
  $('#trayList').addEventListener('pointerdown', e => {
    const it = e.target.closest('.titem'); if (!it || e.button !== 0) return;
    tDrag = { it, t: S.tray.find(z => z.id === +it.dataset.t), sx: e.clientX, sy: e.clientY, moved: false, id: e.pointerId, ghost: null, room: null };
  });
  document.addEventListener('pointermove', e => {
    if (!tDrag) return;
    if (!tDrag.moved) {
      if (Math.hypot(e.clientX - tDrag.sx, e.clientY - tDrag.sy) < 5) return;
      tDrag.moved = true;
      const g = document.createElement('div');
      g.className = 'ghost'; g.textContent = tDrag.t.guest; g.style.background = CH_COLORS[tDrag.t.channel];
      g.style.width = Math.max(90, metrics().col * tDrag.t.nights - 6) + 'px';
      document.body.appendChild(g); tDrag.ghost = g;
      tDrag.it.style.opacity = '.4';
    }
    e.preventDefault();
    tDrag.ghost.style.left = (e.clientX - 20) + 'px';
    tDrag.ghost.style.top = (e.clientY - 17) + 'px';
    const sc = $('#ganttScroll').getBoundingClientRect();
    tDrag.room = null; clearDrop();
    if (e.clientX < sc.left || e.clientX > sc.right) return;
    const row = $$('.g-row', grid).find(r => { const b = r.getBoundingClientRect(); return e.clientY >= b.top && e.clientY < b.bottom; });
    if (!row) return;
    const room = +row.dataset.room;
    tDrag.room = room;
    dropBox(rowIndex(room), tDrag.t.start, tDrag.t.nights, placeCheck(tDrag.t, room).ok);
  }, { passive: false });
  const trayUp = () => {
    if (!tDrag) return;
    const d = tDrag; tDrag = null; clearDrop();
    d.it.style.opacity = '';
    if (d.ghost) d.ghost.remove();
    if (!d.moved) { openTray(d.t); return; }
    if (d.room) placeTray(d.t, d.room);
  };
  document.addEventListener('pointerup', trayUp);
  document.addEventListener('pointercancel', () => { if (tDrag) { if (tDrag.ghost) tDrag.ghost.remove(); tDrag.it.style.opacity = ''; tDrag = null; clearDrop(); } });
  $('#trayList').addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const it = e.target.closest('.titem'); if (!it) return;
    e.preventDefault(); openTray(S.tray.find(z => z.id === +it.dataset.t));
  });
  function openTray(t) {
    if (!t) return;
    const free = freeFor(t);
    openModal(`<p class="kicker">À placer · ${CHANNELS[t.channel]}</p><h3 id="modalTitle">${esc(t.guest)}</h3>
      <div class="mrows"><div><span>Demande</span><b>${TYPES[t.type].name}</b></div><div><span>Voyageurs</span><b>${t.pax}</b></div>
      <div><span>Arrivée</span><b>${fDay(t.start)}</b></div><div><span>Nuits</span><b>${t.nights}</b></div></div>
      ${free.length ? `<label class="field"><span>Chambre libre sur ces dates</span><select id="tRoom">${free.map(r => `<option value="${r.no}">${r.no} · ${TYPES[r.type].name}${r.type !== t.type ? ' (surclassement)' : ''}</option>`).join('')}</select></label>
      <div class="mact"><button class="btn btn--gold btn--sm" type="button" id="tPlace">Attribuer la chambre</button></div>` : '<p class="sec-sub">Aucune chambre compatible n\'est libre sur ces dates.</p>'}`);
    const b = $('#tPlace');
    if (b) b.addEventListener('click', () => { if (placeTray(t, +$('#tRoom').value)) closeModal(); });
  }

  /* ==========================================================================
     CHAMBRES & MÉNAGE
     ========================================================================== */
  let hkFloor = 1, hkRoom = 0;
  $('#hkTabs').innerHTML = [1, 2, 3, 4, 5].map(f => `<button type="button" role="tab" id="hkTab${f}" aria-controls="plan" aria-selected="${f === 1}" tabindex="${f === 1 ? 0 : -1}" data-f="${f}">Étage ${f}</button>`).join('');
  function setHkFloor(f) {
    hkFloor = f;
    $$('#hkTabs button').forEach(b => { const on = +b.dataset.f === f; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; });
    $('#plan').setAttribute('aria-labelledby', 'hkTab' + f);
    if (hkRoom && roomBy(hkRoom).floor !== f) hkRoom = 0;
    $('#hkNote').textContent = '';
    renderHk();
  }
  $('#hkTabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setHkFloor(+b.dataset.f); });
  $('#hkTabs').addEventListener('keydown', e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const f = clamp(hkFloor + (e.key === 'ArrowRight' ? 1 : -1), 1, 5);
    setHkFloor(f); $('#hkTab' + f).focus();
  });
  function renderHk() {
    const c = { occ: 0, free: 0, clean: 0, maint: 0 };
    ROOMS.forEach(r => c[status(r.no)]++);
    const lab = { occ: 'Occupées', free: 'Libres & prêtes', clean: 'À nettoyer', maint: 'Maintenance' };
    $('#hkSum').innerHTML = Object.keys(c).map(k => `<div class="hks" data-k="${k}"><i style="background:${ST[k].color}"></i><div><b>${c[k]}</b><span>${lab[k]}</span></div></div>`).join('');
    const rooms = ROOMS.filter(r => r.floor === hkFloor);
    const tile = r => {
      const s = status(r.no), g = guestOn(r.no), st = S.hk[r.no];
      const sub = s === 'occ' ? `${g.guest} · départ ${fDay(g.start + g.nights).split(' ').slice(0, 2).join(' ')}` : s === 'clean' ? 'Ménage à faire' : s === 'maint' ? 'Intervention prévue' : 'Prête à accueillir';
      return `<button type="button" class="room${hkRoom === r.no ? ' sel' : ''}" data-room="${r.no}" style="--c:${ST[s].color}" aria-pressed="${hkRoom === r.no}" aria-label="Chambre ${r.no}, ${ST[s].label}${g ? ', ' + esc(g.guest) : ''}">
        <span class="no">${r.no}</span><span class="ty">${TYPES[r.type].name}</span><span class="gst">${esc(sub)}</span><span class="stt">${ST[s].label}${s === 'occ' && st.s === 'nettoyer' ? ' · recouche' : ''}</span>${st.staff ? `<span class="stf">${esc(st.staff)}</span>` : ''}</button>`;
    };
    $('#plan').innerHTML = rooms.slice(0, 3).map(tile).join('') + '<div class="corridor" aria-hidden="true">Couloir · ascenseur</div>' + rooms.slice(3).map(tile).join('');
    renderSide();
  }
  function renderSide() {
    const has = !!hkRoom;
    $('#rsEmpty').hidden = has; $('#rsBody').hidden = !has;
    if (!has) return;
    const r = roomBy(hkRoom), g = guestOn(r.no), st = S.hk[r.no];
    if ($('#rsArt').dataset.t !== r.type) { $('#rsArt').innerHTML = roomArt(r.type); $('#rsArt').dataset.t = r.type; }
    $('#rsType').textContent = `${TYPES[r.type].name} · étage ${r.floor}`;
    $('#rsTitle').textContent = 'Chambre ' + r.no;
    $('#rsGuest').textContent = g ? `${g.guest} · ${g.pax} voyageur${g.pax > 1 ? 's' : ''} · départ ${fDay(g.start + g.nights)}` : 'Aucun client ce soir';
    $$('#rsStates button').forEach(b => { const on = b.dataset.hk === st.s; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    $('#rsStaff').value = st.staff || '';
  }
  $('#plan').addEventListener('click', e => {
    const b = e.target.closest('.room'); if (!b) return;
    hkRoom = +b.dataset.room; renderHk();
    if (window.innerWidth < 1100) $('#roomSide').scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'nearest' });
  });
  $('#rsStates').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || !hkRoom) return;
    const v = b.dataset.hk;
    if (S.hk[hkRoom].s === v) return;
    S.hk[hkRoom].s = v;
    $('#hkNote').textContent = `Chambre ${hkRoom} : ${HK[v].toLowerCase()}.`;
    refresh({ flash: hkRoom });
    const t = $(`#plan .room[data-room="${hkRoom}"]`); if (t) t.classList.add('swap');
  });
  $('#rsStaff').addEventListener('change', e => {
    if (!hkRoom) return;
    S.hk[hkRoom].staff = e.target.value;
    $('#hkNote').textContent = e.target.value ? `${e.target.value} s'occupe de la chambre ${hkRoom}.` : `Chambre ${hkRoom} : personne n'est assigné.`;
    save(); renderHk();
  });
  $('#cleanFloor').addEventListener('click', () => {
    const todo = ROOMS.filter(r => r.floor === hkFloor && S.hk[r.no].s === 'nettoyer');
    if (!todo.length) { $('#hkNote').textContent = 'Rien à nettoyer sur cet étage.'; return; }
    todo.forEach(r => { S.hk[r.no].s = 'propre'; });
    $('#hkNote').textContent = `${todo.length} chambre${todo.length > 1 ? 's' : ''} passée${todo.length > 1 ? 's' : ''} à propre.`;
    refresh();
    todo.forEach((r, i) => setTimeout(() => {
      const w = $(`.win[data-room="${r.no}"]`, rig); if (w) { w.classList.remove('flash'); void w.offsetWidth; w.classList.add('flash'); }
      const t = $(`#plan .room[data-room="${r.no}"]`); if (t) t.classList.add('swap');
    }, i * 140));
  });

  /* ==========================================================================
     SIMULATEUR DE REVENUS
     ========================================================================== */
  const SEASON = [.62, .66, .74, .86, .96, 1.12, 1.3, 1.34, 1.08, .9, .7, .72];
  const SMEAN = SEASON.reduce((a, b) => a + b) / 12;
  const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  const MDAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const PRESETS = { prudent: [300, 58, 25, 25], equilibre: [380, 72, 40, 45], ambitieux: [520, 84, 65, 90] };
  const sIn = { price: $('#sPrice'), occ: $('#sOcc'), direct: $('#sDirect'), extra: $('#sExtra') };
  function simCompute() {
    const price = +sIn.price.value, occ = +sIn.occ.value / 100, direct = +sIn.direct.value / 100, extra = +sIn.extra.value;
    let total = 0, nights = 0, roomRev = 0, saved = 0;
    const months = SEASON.map((s, m) => {
      const o = Math.min(1, occ * s / SMEAN), p = price * (.75 + .25 * s / SMEAN);
      const n = 30 * MDAYS[m] * o, rr = n * p, com = rr * (1 - direct) * .18;
      const v = rr - com + n * extra;
      total += v; nights += n; roomRev += rr; saved += rr * direct * .18;
      return v;
    });
    return { months, total, nights, revpar: roomRev / (30 * 365), saved };
  }
  function simRender() {
    Object.values(sIn).forEach(i => i.style.setProperty('--p', ((i.value - i.min) / (i.max - i.min) * 100) + '%'));
    $('#oPrice').textContent = sIn.price.value + ' DT';
    $('#oOcc').textContent = sIn.occ.value + ' %';
    $('#oDirect').textContent = sIn.direct.value + ' %';
    $('#oExtra').textContent = sIn.extra.value + ' DT';
    const r = simCompute();
    animateNum($('#simTotal'), Math.round(r.total), { dur: 600 });
    animateNum($('#simRevpar'), Math.round(r.revpar), { dur: 600, fmt: v => fmt(v) + ' DT' });
    animateNum($('#simNights'), Math.round(r.nights), { dur: 600 });
    animateNum($('#simSaved'), Math.round(r.saved), { dur: 600, fmt: v => fmt(v) + ' DT' });
    const el = $('#simChart'), w = 640, h = 270, pb = 28, pt = 10, max = Math.max(...r.months) * 1.08;
    const bw = (w - 20) / 12;
    if (!$('svg', el)) {
      el.innerHTML = `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><defs><linearGradient id="mbG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f1d8a3"/><stop offset="1" stop-color="#b8862f"/></linearGradient><linearGradient id="mbH" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd590"/><stop offset="1" stop-color="#f2b35e"/></linearGradient></defs>
        <g class="axis">${MONTHS.map((m, i) => `<text x="${10 + i * bw + bw / 2}" y="${h - 8}" text-anchor="middle">${m}</text>`).join('')}</g>
        <g>${MONTHS.map((m, i) => `<rect class="mbar" data-i="${i}" x="${10 + i * bw + 7}" y="${pt}" width="${bw - 14}" height="${h - pb - pt}" rx="8" fill="url(#mbG)" tabindex="0" role="img" style="transform:scaleY(0)"/>`).join('')}</g></svg>`;
      const tip = $('#simTip');
      const show = b => {
        const i = +b.dataset.i, v = simCompute().months[i], br = b.getBoundingClientRect(), pr0 = el.parentElement.getBoundingClientRect();
        tip.hidden = false; tip.textContent = `${MONTHS[i]} · ${fmt(v)} DT`;
        tip.style.left = (br.left + br.width / 2 - pr0.left) + 'px'; tip.style.top = (br.top - pr0.top) + 'px';
      };
      el.addEventListener('pointerover', e => { if (e.target.classList.contains('mbar')) show(e.target); });
      el.addEventListener('pointerout', () => { $('#simTip').hidden = true; });
      el.addEventListener('focusin', e => { if (e.target.classList.contains('mbar')) show(e.target); });
      el.addEventListener('focusout', () => { $('#simTip').hidden = true; });
    }
    const peak = r.months.indexOf(Math.max(...r.months));
    requestAnimationFrame(() => $$('.mbar', el).forEach((b, i) => {
      b.style.transform = `scaleY(${(r.months[i] / max).toFixed(4)})`;
      b.setAttribute('fill', i === peak ? 'url(#mbH)' : 'url(#mbG)');
      b.setAttribute('aria-label', `${MONTHS[i]} : ${fmt(r.months[i])} DT`);
    }));
    $('#simPeak').textContent = 'Pic : ' + MONTHS[peak].replace('.', '');
  }
  Object.values(sIn).forEach(i => i.addEventListener('input', () => { $$('#simPresets button').forEach(b => b.classList.remove('on')); simRender(); }));
  $('#simPresets').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const p = PRESETS[b.dataset.p];
    [sIn.price.value, sIn.occ.value, sIn.direct.value, sIn.extra.value] = p;
    $$('#simPresets button').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); });
    simRender();
  });
  $$('#simPresets button').forEach(x => x.setAttribute('aria-pressed', x.classList.contains('on')));

  /* ==========================================================================
     RÉSERVATION EN LIGNE
     ========================================================================== */
  const B = { month: new Date(T0.getFullYear(), T0.getMonth(), 1), a: null, d: null, ad: 2, ch: 0, type: null, opts: new Set() };
  const OPT = { breakfast: { l: 'Petit-déjeuner', f: (n, p) => 35 * p * n }, spa: { l: 'Spa & hammam', f: () => 120 }, transfer: { l: 'Transfert aéroport', f: () => 60 }, early: { l: 'Arrivée anticipée', f: () => 50 } };
  const nightsB = () => B.a && B.d ? Math.round((B.d - B.a) / 864e5) : 0;
  function renderCal() {
    const m = B.month, y = m.getFullYear(), mo = m.getMonth();
    $('#calTitle').textContent = m.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
    const first = (new Date(y, mo, 1).getDay() + 6) % 7, nd = new Date(y, mo + 1, 0).getDate();
    let h = '';
    for (let i = 0; i < first; i++) h += '<span></span>';
    for (let d = 1; d <= nd; d++) {
      const dt = new Date(y, mo, d), t = +dt, past = dt < T0;
      const cls = [];
      if (B.a && t === +B.a) cls.push('start');
      if (B.d && t === +B.d) cls.push('end');
      if (B.a && B.d && t > +B.a && t < +B.d) cls.push('in-range');
      if (t === +T0) cls.push('today');
      h += `<button type="button" data-t="${t}" class="${cls.join(' ')}" ${past ? 'disabled' : ''} aria-label="${dt.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}" aria-pressed="${cls.includes('start') || cls.includes('end')}">${d}</button>`;
    }
    $('#calGrid').innerHTML = h;
    $('#calPrev').disabled = +m <= +new Date(T0.getFullYear(), T0.getMonth(), 1);
    const n = nightsB();
    $('#calSel').textContent = !B.a ? 'Choisissez votre date d\'arrivée.' : !B.d ? `Arrivée ${fDate(B.a)} · choisissez la date de départ.` : `Du ${fDate(B.a)} au ${fDate(B.d)} · ${n} nuit${n > 1 ? 's' : ''}`;
  }
  $('#calPrev').addEventListener('click', () => { B.month = new Date(B.month.getFullYear(), B.month.getMonth() - 1, 1); renderCal(); });
  $('#calNext').addEventListener('click', () => { B.month = new Date(B.month.getFullYear(), B.month.getMonth() + 1, 1); renderCal(); });
  $('#calGrid').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    const d = new Date(+b.dataset.t);
    if (!B.a || B.d || d <= B.a) { B.a = d; B.d = null; }
    else if ((d - B.a) / 864e5 > 30) { toast('Un séjour dure 30 nuits au maximum.', true); return; }
    else B.d = d;
    $('#eDates').textContent = '';
    renderCal(); renderSummary();
  });
  function renderTypes() {
    const pax = B.ad + B.ch;
    $('#types').innerHTML = Object.entries(TYPES).map(([k, t]) => {
      const dis = pax > t.cap;
      return `<button type="button" class="type" role="radio" data-type="${k}" aria-checked="${B.type === k}" aria-disabled="${dis}" tabindex="${(B.type ? B.type === k : k === 'classique') ? 0 : -1}">
        <span class="type__art">${roomArt(k)}</span>
        <span class="type__b"><b>${t.name}</b><small>${t.desc} · ${t.cap} pers. max</small><span class="type__p">${t.price} DT / nuit</span>${dis ? '<span class="type__full">Capacité dépassée</span>' : ''}</span></button>`;
    }).join('');
  }
  $('#types').addEventListener('click', e => {
    const b = e.target.closest('.type'); if (!b) return;
    if (b.getAttribute('aria-disabled') === 'true') { toast(`Cette chambre accueille ${TYPES[b.dataset.type].cap} personnes au maximum.`, true); return; }
    B.type = b.dataset.type; $('#eDates').textContent = '';
    $$('#types .type').forEach(x => { x.setAttribute('aria-checked', String(x === b)); x.tabIndex = x === b ? 0 : -1; });
    renderSummary();
  });
  $('#types').addEventListener('keydown', e => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    const all = $$('#types .type'), i = all.indexOf(document.activeElement);
    const n = all[(i + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length];
    n.focus(); n.click();
  });
  $$('[data-step]').forEach(b => b.addEventListener('click', () => {
    const k = b.dataset.step, d = +b.dataset.d;
    if (k === 'ad') B.ad = clamp(B.ad + d, 1, 4); else B.ch = clamp(B.ch + d, 0, 3);
    $('#nAd').textContent = B.ad; $('#nCh').textContent = B.ch;
    if (B.type && B.ad + B.ch > TYPES[B.type].cap) { B.type = null; toast('Capacité dépassée : choisissez une chambre plus grande.', true); }
    renderTypes(); renderSummary();
  }));
  $$('.opts input').forEach(i => i.addEventListener('change', () => { if (i.checked) B.opts.add(i.value); else B.opts.delete(i.value); renderSummary(); }));
  function bookTotal() {
    const n = nightsB(); if (!n || !B.type) return null;
    const room = TYPES[B.type].price * n;
    const opts = [...B.opts].map(k => [OPT[k].l, OPT[k].f(n, B.ad + B.ch)]);
    const tax = 3 * B.ad * n;
    return { n, room, opts, tax, total: room + tax + opts.reduce((s, o) => s + o[1], 0) };
  }
  function renderSummary() {
    const t = bookTotal(), l = $('#sumList');
    if (!t) {
      l.innerHTML = `<li class="muted">${!nightsB() ? 'Choisissez vos dates d\'arrivée et de départ.' : 'Choisissez une chambre.'}</li>`;
      const st = $('#sumTotal'); st._tok = (st._tok || 0) + 1; st.textContent = '0 DT'; st.dataset.v = 0; return;
    }
    l.innerHTML = `<li><span>${TYPES[B.type].name} × ${t.n} nuit${t.n > 1 ? 's' : ''}</span><b>${fmt(t.room)} DT</b></li>` +
      t.opts.map(o => `<li><span>${o[0]}</span><b>${fmt(o[1])} DT</b></li>`).join('') +
      `<li><span>Taxe de séjour</span><b>${fmt(t.tax)} DT</b></li><li class="muted"><span>${B.ad} adulte${B.ad > 1 ? 's' : ''}${B.ch ? ', ' + B.ch + ' enfant' + (B.ch > 1 ? 's' : '') : ''}</span><span>${fDate(B.a)} → ${fDate(B.d)}</span></li>`;
    animateNum($('#sumTotal'), t.total, { dur: 500, fmt: v => fmt(v) + ' DT' });
  }
  const fields = { name: $('#fName'), mail: $('#fMail'), tel: $('#fTel') };
  function check(only) {
    const err = {};
    const n = fields.name.value.trim();
    if (!n) err.name = 'Indiquez votre nom.'; else if (n.split(/\s+/).length < 2) err.name = 'Indiquez votre prénom et votre nom.';
    const m = fields.mail.value.trim();
    if (!m) err.mail = 'Indiquez votre e-mail.'; else if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(m)) err.mail = 'Cette adresse e-mail n\'est pas valide.';
    const p = fields.tel.value.replace(/[\s.-]/g, '');
    if (!p) err.tel = 'Indiquez votre téléphone.'; else if (!/^\+?\d{8,15}$/.test(p)) err.tel = 'Numéro invalide (8 chiffres minimum).';
    if (!$('#fCgv').checked) err.cgv = 'Merci d\'accepter les conditions.';
    if (!nightsB()) err.dates = 'Choisissez vos dates de séjour.'; else if (!B.type) err.dates = 'Choisissez un type de chambre.';
    const show = k => !only || only === k;
    const E = { name: '#eName', mail: '#eMail', tel: '#eTel', cgv: '#eCgv', dates: '#eDates' };
    Object.keys(E).forEach(k => { if (show(k)) $(E[k]).textContent = err[k] || ''; });
    ['name', 'mail', 'tel'].forEach(k => {
      if (!show(k)) return;
      fields[k].closest('.field').classList.toggle('invalid', !!err[k]);
      fields[k].setAttribute('aria-invalid', !!err[k]);
    });
    return err;
  }
  Object.entries(fields).forEach(([k, f]) => f.addEventListener('blur', () => { if (f.value) check(k); }));
  $('#fCgv').addEventListener('change', () => { if ($('#fCgv').checked) $('#eCgv').textContent = ''; });
  $('#bookForm').addEventListener('submit', e => {
    e.preventDefault();
    const err = check();
    const first = Object.keys(err)[0];
    if (first) {
      const target = { name: fields.name, mail: fields.mail, tel: fields.tel, cgv: $('#fCgv') }[first];
      if (target) target.focus(); else $('#cal').scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
      return;
    }
    const t = bookTotal(), start = dayDiff(B.a), name = fields.name.value.trim();
    const code = 'ALC-' + String(1000 + Math.floor(Math.random() * 9000));
    const id = S.nextId++;
    const pax = B.ad + B.ch;
    let where;
    const req = { id, type: B.type, start, nights: t.n, guest: name, channel: 'direct', pax };
    if (start >= 0 && start < DAYS) {
      const room = ROOMS.find(r => r.type === B.type && placeCheck(req, r.no).ok);
      if (room) {
        S.res.push({ id, room: room.no, start, nights: t.n, guest: name, channel: 'direct', pax, checkedIn: false });
        where = `Chambre ${room.no} attribuée automatiquement : le séjour apparaît déjà dans le planning.`;
        feed(`Nouvelle réservation directe · Ch. ${room.no} · ${name}`, 'var(--gold)');
        save(); renderBars(id);
      }
    }
    if (!where) {
      S.tray.push(req);
      where = 'Le séjour rejoint les réservations « à placer » du planning.';
      feed(`Nouvelle réservation directe · ${name} · à placer`, 'var(--gold)');
    }
    refresh();
    openModal(`<p class="kicker">Réservation confirmée</p><h3 id="modalTitle">Merci, ${esc(name.split(' ')[0])} !</h3>
      <div class="ticket"><p>Votre code</p><div class="code" id="bookCode">${code}</div><p>${TYPES[B.type].name} · ${fDate(B.a)} → ${fDate(B.d)} · ${t.n} nuit${t.n > 1 ? 's' : ''} · ${fmt(t.total)} DT</p></div>
      <p class="sec-sub" style="font-size:14px;margin-bottom:16px" id="bookWhere">${where}</p>
      <div class="mact"><a class="btn btn--gold btn--sm" href="#planning" data-close>Voir dans le planning</a><button class="btn btn--ghost btn--sm" type="button" data-close>Fermer</button></div>`);
    // remise à zéro
    $('#bookForm').reset();
    B.a = B.d = null; B.type = null; B.opts.clear(); $$('.opts input').forEach(i => { i.checked = false; });
    renderCal(); renderTypes(); renderSummary();
  });

  /* ---------------------------------------------------------- Réinitialisation */
  $('#resetBtn').addEventListener('click', () => {
    store.del(KEY);
    S = seedState(); S.day = T0.toDateString();
    hkRoom = 0; refresh(); buildGantt();
    toast('Démo réinitialisée.');
  });

  /* ---------------------------------------------------------- Démarrage */
  buildGantt();
  setHkFloor(1);
  renderCal(); renderTypes(); renderSummary();
  simRender();
  refresh();
  selectFloor(3);

  // point d'accès pour les tests automatisés
  window.Alcove = {
    get state() { return S; }, overlaps, status, roomBy,
    freeSlot(nights, type) {
      for (const r of ROOMS) { if (type && r.type !== type) continue; for (let s = 1; s + nights <= DAYS; s++) if (!overlaps(r.no, s, nights) && S.hk[r.no].s !== 'maintenance') return { room: r.no, start: s }; }
      return null;
    }
  };
})();
