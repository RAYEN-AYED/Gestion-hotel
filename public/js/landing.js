// Page d'accueil : façade vivante (occupation réelle), formules et chambres depuis l'API
(function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = n => n.toLocaleString('fr-FR').replace(/ | /g, ' ') + ' €';
  const sv = (t, a) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); return e; };

  document.body.insertAdjacentHTML('afterbegin', '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>' +
    '<filter id="lglow" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>' +
    '<linearGradient id="gFree" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe29a"/><stop offset=".5" stop-color="#f0c255"/><stop offset="1" stop-color="#c38b25"/></linearGradient>' +
    '<linearGradient id="lwall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3b3a44"/><stop offset="1" stop-color="#25242b"/></linearGradient>' +
    '<radialGradient id="gGlow" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#f0c255" stop-opacity=".55"/><stop offset="1" stop-color="#f0c255" stop-opacity="0"/></radialGradient></defs></svg>');

  function facade(rooms) {
    const svg = $('#facade');
    const floors = [...new Set(rooms.map(r => r.floor))].sort((a, b) => b - a);
    const per = Math.max(4, ...floors.map(f => rooms.filter(r => r.floor === f).length));
    const step = 44, W = Math.max(440, 80 + per * step), rowH = 80, top = 86;
    const H = top + floors.length * rowH + 70;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.innerHTML = `<ellipse cx="${W / 2}" cy="${H - 8}" rx="${W / 2}" ry="10" fill="rgba(0,0,0,.35)"/>
      <path d="M${W / 2 - 30} 52 a30 30 0 0 1 60 0 z" fill="url(#lwall)"/><rect x="${W / 2 - 4}" y="10" width="8" height="14" rx="3" fill="#d6b07a"/>
      <rect x="30" y="52" width="${W - 60}" height="${H - 62}" rx="4" fill="url(#lwall)"/><rect x="22" y="44" width="${W - 44}" height="12" rx="3" fill="url(#lwall)"/>
      <text x="${W / 2}" y="76" text-anchor="middle" font-family="Cormorant Garamond, serif" font-size="20" font-weight="600" letter-spacing="7" fill="#d6b07a">ALCÔVE</text>
      <path d="M${W / 2 - 24} ${H - 10} V${H - 44} a24 24 0 0 1 48 0 V${H - 10} Z" fill="#2f6fa8"/>
      <g filter="url(#lglow)"><circle cx="${W / 2 - 54}" cy="${H - 46}" r="5" fill="#ffcf7a"/><circle cx="${W / 2 + 54}" cy="${H - 46}" r="5" fill="#ffcf7a"/></g>`;
    floors.forEach((f, fi) => {
      const list = rooms.filter(r => r.floor === f).sort((a, b) => a.number.localeCompare(b.number, 'fr', { numeric: true }));
      const x0 = (W - list.length * step) / 2 + 8, y = top + fi * rowH;
      list.forEach((r, i) => {
        const x = x0 + i * step;
        svg.appendChild(sv('rect', { x: x - 6, y: y + 6, width: 4, height: 44, rx: 1.5, fill: '#2f6fa8' }));
        svg.appendChild(sv('rect', { x: x + 30, y: y + 6, width: 4, height: 44, rx: 1.5, fill: '#2f6fa8' }));
        const w = sv('path', { d: `M${x} ${y + 50} V${y + 14} a14 14 0 0 1 28 0 V${y + 50} Z`, class: 'win ' + (r.occupied ? 'on' : 'off') });
        const t = sv('title', {}); t.textContent = `Chambre ${r.number} · ${r.occupied ? 'occupée' : 'libre'}`; w.appendChild(t);
        svg.appendChild(w);
        svg.appendChild(sv('rect', { x: x - 4, y: y + 50, width: 36, height: 4, rx: 2, fill: '#c9bda9', opacity: '.8' }));
      });
    });
    $('#freeN').textContent = rooms.filter(r => !r.occupied).length;
    $('#allN').textContent = rooms.length;
  }

  const door = n => `<span class="door free" aria-hidden="true"><svg viewBox="0 0 80 140"><ellipse class="glow" cx="40" cy="134" rx="40" ry="9" fill="url(#gGlow)"/><path class="frame" d="M3 136V40a37 37 0 0 1 74 0v96z"/><g class="leaf"><path class="leafbg" d="M11 136V42a29 29 0 0 1 58 0v94z"/><path class="panel" d="M19 70V46a21 21 0 0 1 42 0v24z"/><rect class="panel" x="19" y="96" width="42" height="32" rx="3"/><rect class="plate" x="23" y="76" width="34" height="16" rx="4"/><text class="num" x="40" y="88.5">${esc(n)}</text><circle class="knob" cx="61" cy="104" r="3.2"/></g></svg></span>`;
  const IC = { B: '☕', L: '🍽️', D: '🌙' };

  fetch('/api/catalog').then(r => r.json()).then(c => {
    $('#plans').innerHTML = Object.entries(c.plans).map(([k, label]) => {
      const p = k.split('').reduce((a, m) => a + c.meals[m].price, 0);
      return `<div class="lplan"><div class="ic" aria-hidden="true">${k ? k.split('').map(m => IC[m]).join('') : '🛏️'}</div><b>${esc(label)}</b><span>${p ? '+ ' + money(p) + ' / pers.' : 'Chambre seule'}</span></div>`;
    }).join('');
    const nums = { classique: '104', deluxe: '206', suite: '308', penthouse: '408' };
    $('#types').innerHTML = Object.entries(c.types).map(([k, t]) => `<article class="ltype">${door(nums[k])}<div><h3>${esc(t.name)}</h3><p>${t.size} m² · ${t.cap} pers. · vue ${esc(t.view.toLowerCase())}</p><p>${esc(t.desc)}</p><strong>${money(t.price)}</strong> <small class="muted">/ nuit</small></div></article>`).join('');
  }).catch(() => {});
  fetch('/api/public/facade').then(r => r.json()).then(facade).catch(() => {});
})();
