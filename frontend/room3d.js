// Visite photoréaliste des chambres : panoramas 360° rendus en lumière physique, navigation libre
import * as THREE from 'three';

const DIMS = {
  classique: { W: 5.2, D: 6.2, views: ['entree', 'fenetre', 'lit'] },
  deluxe: { W: 6.2, D: 7.0, views: ['entree', 'fenetre', 'lit'] },
  suite: { W: 8.4, D: 8.0, views: ['entree', 'fenetre', 'salon'], lounge: true },
  penthouse: { W: 10.0, D: 9.0, views: ['entree', 'fenetre', 'terrasse'], lounge: true }
};
const LABELS = { entree: 'Entrée', fenetre: 'La vue', lit: 'Le lit', salon: 'Salon', terrasse: 'Terrasse & jacuzzi' };

// Points de vue : mêmes positions que pour le rendu (mètres, vue de dessus)
function viewpoints(type) {
  const { W, D, lounge } = DIMS[type];
  const bl = 2.15, bx = -W / 2 + bl / 2 + 0.06, by = lounge ? -D * 0.16 : -0.1, T = 0.2;
  return {
    entree: { x: W / 2 - 1.1, y: -D / 2 + 0.9, yaw: 90 },
    lit: { x: bx + bl / 2 + 1.0, y: by - 0.3, yaw: 180 },
    fenetre: { x: 0.2, y: D / 2 - 1.6, yaw: 90 },
    salon: { x: W / 2 - 2.3, y: -D / 2 + 3.4, yaw: -90 },
    terrasse: { x: W / 6 - 0.6, y: D / 2 + T + 1.2, yaw: 90 }
  };
}

// direction 3D (sphère inversée) pour une abscisse u de l'image équirectangulaire et une élévation
const dirFromU = (u, el = 0) => new THREE.Vector3(Math.cos(2 * Math.PI * u) * Math.cos(el), Math.sin(el), Math.sin(2 * Math.PI * u) * Math.cos(el));
const uFromDir = v => { let u = Math.atan2(v.z, v.x) / (2 * Math.PI); if (u < 0) u += 1; return u; };

function markerTexture(label) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const g = c.getContext('2d');
  g.translate(256, 92);
  g.fillStyle = 'rgba(18,16,13,.55)'; g.beginPath(); g.arc(0, 0, 70, 0, Math.PI * 2); g.fill();
  g.lineWidth = 10; g.strokeStyle = '#e7c793'; g.beginPath(); g.arc(0, 0, 60, 0, Math.PI * 2); g.stroke();
  g.fillStyle = '#e7c793'; g.beginPath(); g.arc(0, 0, 22, 0, Math.PI * 2); g.fill();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.font = '600 46px Inter, system-ui, sans-serif'; g.textAlign = 'center';
  const w = g.measureText(label).width + 50;
  g.fillStyle = 'rgba(18,16,13,.72)'; g.beginPath(); g.roundRect(256 - w / 2, 180, w, 66, 33); g.fill();
  g.fillStyle = '#fbf3e4'; g.fillText(label, 256, 228);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export async function createRoom(host, { type = 'classique', number = '' } = {}) {
  const conf = DIMS[type] || DIMS.classique;
  const VP = viewpoints(type in DIMS ? type : 'classique');
  const views = conf.views;
  const base = `img/chambres/${type in DIMS ? type : 'classique'}-`;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.tabIndex = 0;
  renderer.domElement.setAttribute('aria-label', `Visite à 360° de la chambre ${number}. Glissez ou utilisez les flèches pour regarder autour.`);
  host.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 1100);
  const geo = new THREE.SphereGeometry(500, 96, 64); geo.scale(-1, 1, 1);
  const mats = [0, 1].map(() => new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
  const spheres = mats.map(m => { const s = new THREE.Mesh(geo, m); scene.add(s); return s; });
  let front = 0;

  const loader = new THREE.TextureLoader();
  const cache = new Map();
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  function load(url) {
    if (cache.has(url)) return cache.get(url);
    const p = new Promise((res, rej) => loader.load(url, t => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxAniso; t.generateMipmaps = true; res(t); }, undefined, rej));
    cache.set(url, p);
    return p;
  }

  // ----- regard : glisser, molette/pincement, clavier, gyroscope -----
  let lon = 0.5, lat = 0, fov = 75, tLon = 0.5, tLat = 0, tFov = 75;
  const look = () => { const d = dirFromU(lon, lat); camera.lookAt(d); camera.fov = fov; camera.updateProjectionMatrix(); };
  const el = renderer.domElement;
  const pointers = new Map(); let pinch0 = 0, fov0 = 75, dragged = 0;
  el.addEventListener('pointerdown', e => { el.setPointerCapture(e.pointerId); pointers.set(e.pointerId, { x: e.clientX, y: e.clientY }); dragged = 0; if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch0 = Math.hypot(a.x - b.x, a.y - b.y); fov0 = tFov; } });
  el.addEventListener('pointermove', e => {
    const p = pointers.get(e.pointerId); if (!p) return;
    if (pointers.size === 2) {
      p.x = e.clientX; p.y = e.clientY; const [a, b] = [...pointers.values()];
      tFov = THREE.MathUtils.clamp(fov0 * pinch0 / Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), 35, 95); return;
    }
    const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; dragged += Math.abs(dx) + Math.abs(dy);
    if (gyro.on) return;
    const k = fov / el.clientHeight;
    tLon = tLon - dx * k / 360; tLat = THREE.MathUtils.clamp(tLat + dy * k * Math.PI / 180, -1.35, 1.35);
  });
  const up = e => { pointers.delete(e.pointerId); };
  el.addEventListener('pointerup', e => { if (dragged < 6) pick(e); up(e); });
  el.addEventListener('pointercancel', up);
  el.addEventListener('wheel', e => { e.preventDefault(); tFov = THREE.MathUtils.clamp(tFov + e.deltaY * 0.04, 35, 95); }, { passive: false });
  const keys = e => {
    const step = 0.025;
    if (e.key === 'ArrowLeft') tLon -= step; else if (e.key === 'ArrowRight') tLon += step;
    else if (e.key === 'ArrowUp') tLat = Math.min(1.35, tLat + 0.12); else if (e.key === 'ArrowDown') tLat = Math.max(-1.35, tLat - 0.12);
    else if (e.key === '+' || e.key === '=') tFov = Math.max(35, tFov - 6); else if (e.key === '-') tFov = Math.min(95, tFov + 6);
    else return;
    e.preventDefault();
  };
  el.addEventListener('keydown', keys);

  // gyroscope (téléphone) : on tourne sur soi-même pour regarder la chambre
  const gyro = { on: false, q: new THREE.Quaternion(), offset: null, data: null };
  const zee = new THREE.Vector3(0, 0, 1), q1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5)), q0 = new THREE.Quaternion(), eul = new THREE.Euler();
  const onOrient = e => { gyro.data = e; };
  async function setGyro(on) {
    if (on) {
      if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
        const r = await DeviceOrientationEvent.requestPermission().catch(() => 'denied');
        if (r !== 'granted') return false;
      }
      gyro.offset = null; gyro.data = null; addEventListener('deviceorientation', onOrient); gyro.on = true;
    } else { removeEventListener('deviceorientation', onOrient); gyro.on = false; tLon = lon; tLat = lat; }
    return true;
  }
  function gyroQuat() {
    const e = gyro.data; if (!e || e.alpha == null) return null;
    const r = Math.PI / 180, orient = ((screen.orientation && screen.orientation.angle) || 0) * r;
    eul.set(e.beta * r, e.alpha * r, -e.gamma * r, 'YXZ');
    const q = new THREE.Quaternion().setFromEuler(eul).multiply(q1).multiply(q0.setFromAxisAngle(zee, -orient));
    if (!gyro.offset) {
      // aligne le cap du téléphone sur la direction regardée au moment de l'activation
      const f = new THREE.Vector3(0, 0, -1).applyQuaternion(q); const devYaw = Math.atan2(f.x, -f.z);
      const want = dirFromU(lon, 0); const wantYaw = Math.atan2(want.x, -want.z);
      gyro.offset = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), devYaw - wantYaw);
    }
    return gyro.offset.clone().multiply(q);
  }

  // ----- points de vue, marqueurs dorés au sol pour se déplacer -----
  const markers = new THREE.Group(); scene.add(markers);
  const ray = new THREE.Raycaster();
  let current = null;
  function buildMarkers(id) {
    markers.clear();
    const here = VP[id];
    for (const v of views) {
      if (v === id) continue;
      const to = VP[v], dx = to.x - here.x, dy = to.y - here.y, dist = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx) * 180 / Math.PI; // angle dans le plan (degrés, sens trigo)
      let delta = (ang - here.yaw) * Math.PI / 180;
      const u = ((0.5 - delta / (2 * Math.PI)) % 1 + 1) % 1;
      const elv = -Math.atan2(1.45, Math.max(1.2, dist));
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: markerTexture(LABELS[v]), depthTest: false, transparent: true }));
      sp.position.copy(dirFromU(u, elv).multiplyScalar(60));
      const s = 22 * Math.min(1.3, Math.max(0.75, 3 / dist));
      sp.scale.set(s, s / 2, 1); sp.userData.view = v; sp.renderOrder = 5;
      markers.add(sp);
    }
  }
  function pick(e) {
    const r = el.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    const hit = ray.intersectObjects(markers.children)[0];
    if (hit) { setView(hit.object.userData.view); onChange(hit.object.userData.view); }
  }
  let onChange = () => {};

  let fade = null, idle = performance.now();
  async function setView(id, first = false) {
    if (!views.includes(id) || id === current) return;
    const prev = current; current = id;
    const tex = await load(base + id + '.jpg');
    if (current !== id) return;
    const back = 1 - front;
    mats[back].map = tex; mats[back].needsUpdate = true;
    spheres[back].renderOrder = 1; spheres[front].renderOrder = 0;
    // on regarde vers la destination pendant le déplacement, puis on garde ce cap
    if (prev) {
      const a = VP[prev], b = VP[id];
      const ang = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
      const keepHeading = ((0.5 - ((ang - b.yaw) * Math.PI / 180) / (2 * Math.PI)) % 1 + 1) % 1;
      tLon = lon = keepHeading; tLat = lat = 0;
    } else { lon = tLon = 0.5; }
    fade = { t0: performance.now(), from: front, to: back, dur: first || reduced ? 1 : 750 };
    idle = performance.now();
    front = back;
    buildMarkers(id);
    if (gyro.on) gyro.offset = null;
    views.filter(v => v !== id).forEach(v => load(base + v + '.jpg')); // préchargement
  }

  function resize() {
    const w = host.clientWidth, h = host.clientHeight || 400;
    renderer.setSize(w, h, false);
    el.style.width = '100%'; el.style.height = '100%';
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize); ro.observe(host); resize();

  let running = true;
  renderer.setAnimationLoop(now => {
    if (!running) return;
    if (fade) {
      const k = Math.min(1, (now - fade.t0) / fade.dur), e = k * k * (3 - 2 * k);
      mats[fade.to].opacity = e; mats[fade.from].opacity = 1 - e;
      tFov = fov = 75 - 8 * Math.sin(Math.PI * e) * (fade.dur > 1 ? 1 : 0) + 0;
      if (k >= 1) { mats[fade.from].opacity = 0; mats[fade.to].opacity = 1; fade = null; tFov = 75; }
    }
    if (pointers.size || fade) idle = now;
    // légère rotation automatique au repos pour donner vie à la pièce
    if (!gyro.on && !reduced && now - idle > 6000) tLon += 0.000025 * 16;
    lon += (tLon - lon) * 0.18; lat += (tLat - lat) * 0.18; fov += (tFov - fov) * 0.15;
    const gq = gyro.on ? gyroQuat() : null;
    if (gq) { camera.quaternion.copy(gq); camera.fov = fov; camera.updateProjectionMatrix(); const f = new THREE.Vector3(0, 0, -1).applyQuaternion(gq); lon = tLon = uFromDir(f); }
    else look();
    renderer.render(scene, camera);
  });

  await setView(views[0], true);

  const canGyro = typeof DeviceOrientationEvent !== 'undefined' && matchMedia('(pointer: coarse)').matches;
  return {
    views: views.map(id => ({ id, label: LABELS[id] })),
    setView: id => setView(id),
    onViewChange(fn) { onChange = fn; },
    gyro: canGyro ? { toggle: async () => setGyro(!gyro.on), get on() { return gyro.on; } } : null,
    dispose() {
      running = false; renderer.setAnimationLoop(null); ro.disconnect();
      removeEventListener('deviceorientation', onOrient);
      markers.children.forEach(s => { s.material.map.dispose(); s.material.dispose(); });
      geo.dispose(); mats.forEach(m => m.dispose());
      cache.forEach(p => p.then(t => t.dispose()).catch(() => {}));
      renderer.dispose(); renderer.forceContextLoss(); el.remove();
    }
  };
}
