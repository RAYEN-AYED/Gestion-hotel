// Lecture des QR codes : caméra en direct, photo ou image — décodage local avec jsQR
let loading = null;
function loadJsQR() {
  if (window.jsQR) return Promise.resolve(window.jsQR);
  if (!loading) loading = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'vendor/jsQR.min.js'; s.onload = () => res(window.jsQR); s.onerror = () => rej(new Error('Lecteur QR indisponible.'));
    document.head.appendChild(s);
  });
  return loading;
}

function decodeCanvas(ctx, w, h) {
  const img = ctx.getImageData(0, 0, w, h);
  const r = window.jsQR(img.data, w, h, { inversionAttempts: 'attemptBoth' });
  return r && r.data ? r.data : null;
}

export function createScanner(box, onCode) {
  let stream = null, raf = 0, video = null, last = '', lastAt = 0;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const api = {
    running: false,
    async start() {
      if (!window.isSecureContext) throw new Error('La caméra demande une connexion sécurisée (https). Utilisez « Prendre une photo » ou l\'adresse https affichée au lancement du serveur.');
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Ce navigateur ne donne pas accès à la caméra. Utilisez « Prendre une photo ».');
      await loadJsQR();
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 1280 } }, audio: false })
        .catch(() => { throw new Error('Accès à la caméra refusé. Autorisez-la dans le navigateur ou utilisez « Prendre une photo ».'); });
      video = document.createElement('video');
      video.setAttribute('playsinline', ''); video.muted = true; video.srcObject = stream;
      box.prepend(video);
      const aim = document.createElement('div'); aim.className = 'aim'; box.appendChild(aim);
      const laser = document.createElement('div'); laser.className = 'laser'; box.appendChild(laser);
      await video.play();
      api.running = true;
      const loop = () => {
        if (!api.running) return;
        if (video.readyState >= 2) {
          const s = Math.min(1, 720 / Math.max(video.videoWidth, video.videoHeight));
          const w = Math.round(video.videoWidth * s), h = Math.round(video.videoHeight * s);
          if (w && h) {
            canvas.width = w; canvas.height = h;
            ctx.drawImage(video, 0, 0, w, h);
            const code = decodeCanvas(ctx, w, h);
            // même code lu plusieurs fois de suite : un seul envoi
            if (code && (code !== last || Date.now() - lastAt > 4000)) { last = code; lastAt = Date.now(); onCode(code); }
          }
        }
        raf = requestAnimationFrame(loop);
      };
      loop();
    },
    stop() {
      api.running = false;
      cancelAnimationFrame(raf);
      if (stream) stream.getTracks().forEach(t => t.stop());
      stream = null;
      box.querySelectorAll('video,.aim,.laser').forEach(e => e.remove());
    }
  };
  return api;
}

export async function decodeFile(file) {
  await loadJsQR();
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    // plusieurs tailles : les photos de téléphone sont souvent très grandes
    for (const max of [1000, 1600, 700, 2200]) {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      canvas.width = Math.round(img.width * s); canvas.height = Math.round(img.height * s);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const code = decodeCanvas(ctx, canvas.width, canvas.height);
      if (code) return code;
    }
    return null;
  } catch { return null; } finally { URL.revokeObjectURL(url); }
}
