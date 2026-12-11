// Alcôve — démarrage du serveur (HTTP + HTTPS local pour la caméra du scanner sur téléphone)
process.env.TZ = process.env.TZ || 'Africa/Tunis';
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import selfsigned from 'selfsigned';
import { createApp } from './src/app.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const HTTPS_PORT = Number(process.env.HTTPS_PORT || 3443);
const limits = {};
for (const [k, env] of [['login', 'LOGIN_MAX'], ['ip', 'IP_MAX'], ['register', 'REGISTER_MAX']]) if (process.env[env]) limits[k] = Number(process.env[env]);
const { app } = createApp({ dbFile: process.env.DB_FILE || path.join(ROOT, 'data', 'alcove.db'), demo: process.env.DEMO !== '0', limits });

http.createServer(app).listen(PORT, () => {
  const lan = Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address);
  console.log(`\n  Alcôve est lancé\n  → Sur cet ordinateur : http://localhost:${PORT}`);
  if (process.env.HTTPS !== '0') {
    for (const ip of lan) console.log(`  → Sur un téléphone du même Wi-Fi (caméra du scanner) : https://${ip}:${HTTPS_PORT}`);
  }
  console.log('');
});

// Les navigateurs n'ouvrent la caméra qu'en HTTPS (ou sur localhost) : un certificat local est créé au premier lancement.
if (process.env.HTTPS !== '0') {
  const dir = path.join(ROOT, 'data', 'certs');
  const keyFile = path.join(dir, 'key.pem'), certFile = path.join(dir, 'cert.pem');
  if (!fs.existsSync(keyFile)) {
    fs.mkdirSync(dir, { recursive: true });
    const pems = selfsigned.generate([{ name: 'commonName', value: 'alcove.local' }], { days: 825, keySize: 2048, algorithm: 'sha256' });
    fs.writeFileSync(keyFile, pems.private, { mode: 0o600 });
    fs.writeFileSync(certFile, pems.cert);
  }
  https.createServer({ key: fs.readFileSync(keyFile), cert: fs.readFileSync(certFile) }, app).listen(HTTPS_PORT);
}
