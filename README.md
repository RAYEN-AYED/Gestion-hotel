# Alcôve — Chaque porte, une histoire.

Application complète de gestion d'un hôtel cinq étoiles à Sidi Bou Saïd (hôtel, clients et chiffres fictifs) : réservation porte par porte, visite des chambres en 3D, formules repas jour par jour, QR codes à usage unique contrôlés à l'entrée du restaurant, et quatre rôles qui ne voient chacun que ce qui les concerne.

Serveur **Node.js + Express + SQLite** (module `node:sqlite` intégré, aucune compilation), interface en HTML/CSS/JavaScript sans framework, visite 3D avec Three.js. Tout fonctionne en local, sans connexion Internet ni clé d'API.

## Lancer l'application

Prérequis : **Node.js 22.13 ou plus récent**.

```
npm install
npm start
```

- Sur l'ordinateur : http://localhost:3000 (site) et http://localhost:3000/app (application)
- Sur un téléphone du même Wi-Fi (scanner du restaurant avec la caméra) : l'adresse `https://…:3443` affichée au lancement. Le certificat est local : acceptez l'avertissement du navigateur la première fois. Sans HTTPS, le scanner fonctionne aussi avec « Prendre une photo ».

`npm run reset` remet la base de démonstration à zéro.

### Comptes de démonstration (mot de passe `Alcove#2026`)

| Rôle | E-mail |
|---|---|
| Client | client@alcove.tn |
| Responsable (réception) | reception@alcove.tn |
| Contrôle du restaurant | restaurant@alcove.tn |
| Directeur | direction@alcove.tn |

Pour une mise en service sans données fictives : `$env:DEMO=0; npm run reset` (PowerShell) ou `DEMO=0 npm run reset` (macOS, Linux), puis changez le mot de passe du directeur.

## Les quatre rôles

| | Client | Responsable | Contrôle restaurant | Directeur |
|---|:-:|:-:|:-:|:-:|
| Portes et visite 3D, réservation, repas jour par jour | ✓ | | | |
| Mon séjour : QR codes, repas en plus, prolongation, rappels | ✓ | | | |
| Portes en 3 couleurs et fiche du client (bleu / rouge) | | ✓ | | ✓ |
| Encaissements, remise et retour des clés | | ✓ | | ✓ |
| Ajouter des chambres et des étages, les ouvrir aux clients, les supprimer | | ✓ | | ✓ |
| Comptes : créer, changer le rôle, supprimer | | ✓ (sauf directeurs) | | ✓ |
| Scanner des QR codes à l'entrée du restaurant | | | ✓ | ✓ |
| Tableau de bord, tarifs et horaires, journal | | | | ✓ |

## Fonctions

- **Les portes** : chaque étage sur sa propre ligne, le numéro de la chambre sur chaque porte. Pour le client : dorée = disponible sur les dates choisies, bleue = occupée (un message explique qu'une personne y séjourne). Pour la réception : un troisième état, **rouge**, quand l'heure de départ est passée et que la clé n'a pas été rendue. Une porte bleue ou rouge ouvre la fiche du client saisie à la réservation (nom, téléphone, e-mail, nationalité, personnes, jours, repas, paiements, demandes en attente).
- **Visite photoréaliste à 360°** : chaque catégorie (Classique, Deluxe, Suite, Penthouse) est modélisée en 3D dans Blender puis rendue avec Cycles (lumière physique : soleil, ciel, réflexions, ombres douces) en panoramas 360° de 3 points de vue. On regarde tout autour au doigt, à la souris ou aux flèches, on zoome en pinçant, on se déplace en touchant les cercles dorés, et sur téléphone on peut simplement tourner l'appareil (gyroscope). Le script de modélisation et de rendu est dans `tools/chambres_blender.py`.
- **Les 8 formules** : logement seul, + petit-déjeuner, + déjeuner, + dîner, + petit-déjeuner et déjeuner, + petit-déjeuner et dîner, + déjeuner et dîner, pension complète. Une formule différente pour chaque jour, total calculé en direct (chambre, repas × personnes, taxe de séjour), puis **recalculé par le serveur** : un montant ne peut pas être modifié depuis le navigateur.
- **Paiement** : une réservation, un repas en plus ou une prolongation n'est pris en compte qu'après encaissement par la réception. Sans paiement, le client reçoit des rappels ; une demande toujours impayée à la fin du séjour est annulée, comme si rien ne s'était passé. Une réservation impayée est libérée au bout de 24 h.
- **QR codes** : un code par repas et par jour, créé au paiement. 30 caractères tirés au hasard par le générateur cryptographique (majuscules, minuscules, chiffres et symboles mélangés, au moins un de chaque famille, caractères ambigus 0/O/1/l/I exclus) et **unicité garantie par la base de données**.
- **Contrôle au restaurant** : caméra, photo ou saisie manuelle. Plein écran vert si le repas est valide, rouge sinon (code inconnu, déjà utilisé avec la date et l'heure, autre jour, hors horaires, séjour annulé). Un code validé est détruit de façon atomique : même scanné deux fois au même instant, il ne passe qu'une fois. Le client voit aussitôt le message « Code scanné — bon appétit » et le code disparaît de son application.
- **Notifications en direct** (Server-Sent Events) : paiement reçu, heure du petit-déjeuner, du déjeuner et du dîner pour les repas réglés, rappels de paiement, départ dépassé pour la réception. Elles peuvent aussi s'afficher en notification du téléphone ou de l'ordinateur.
- **Gestion des chambres** (directeur et responsable) : ajouter une chambre ou un étage complet (numéros automatiques). Les nouvelles chambres restent **en préparation** : portes grises en pointillé pour l'équipe, invisibles et non réservables pour les clients, jusqu'à leur ouverture (chambre par chambre ou tout l'étage d'un clic). Changer la catégorie, remettre en préparation, supprimer (refusé si la chambre a une réservation active, l'historique est conservé).
- **Direction** : occupation, départs dépassés, encaissé, à encaisser, graphique des 14 derniers jours, repas servis aujourd'hui, scans valides et refusés, activité en direct, tarifs et horaires modifiables, journal de chaque action sensible.

## Sécurité

- Mots de passe hachés avec **scrypt** et sel aléatoire, comparaison en temps constant, 10 caractères minimum avec lettres et chiffres.
- Sessions par jeton aléatoire de 256 bits, stocké **haché** en base, cookie `HttpOnly`, `SameSite=Strict`, `Secure` en HTTPS, expiration de 12 h ; les sessions d'un compte sont fermées quand son rôle change, et ses autres sessions quand son mot de passe change.
- Protection contre la force brute : limitation des tentatives par adresse IP et par compte, verrouillage 15 min après 5 erreurs, message d'erreur identique que l'e-mail existe ou non.
- Anti-CSRF : en-tête applicatif obligatoire et contrôle de l'origine sur chaque requête qui modifie des données.
- Contrôle des rôles **côté serveur** sur chaque route ; un client ne voit jamais les données d'un autre client ; seul un directeur gère les directeurs et l'hôtel garde toujours au moins un directeur.
- En-têtes HTTP stricts (Content-Security-Policy sans script externe ni script en ligne, anti-iframe, `nosniff`, Referrer-Policy, Permissions-Policy limitant la caméra à l'application).
- Requêtes SQL toujours paramétrées, entrées validées et bornées, corps JSON limité à 20 Ko, affichage systématiquement échappé contre les injections HTML.
- Transactions pour les réservations et les paiements (pas de double réservation), journal d'audit de chaque action sensible.

## Tests

```
npm test                    # 19 tests de l'API et de la sécurité (node:test)
pip install playwright
python -m playwright install chromium
python tests/test_e2e.py    # 14 parcours complets en desktop et en mobile (28 tests) + rapport
```

Résultats : `tests/RESULTATS.md`.

## Organisation

```
server.js            démarrage HTTP + HTTPS local
src/app.js           routes de l'API
src/hotel.js         règles de l'hôtel : disponibilités, paiements, codes, scans, tâches planifiées
src/security.js      sessions, rôles, anti-CSRF, limitation de débit, en-têtes
src/util.js          dates, codes aléatoires, mots de passe, validation
src/db.js            schéma SQLite
src/seed.js          données de démonstration
public/              site (index.html) et application (app.html)
frontend/room3d.js   visionneuse 360° (npm run build → public/js/room3d.bundle.js)
tools/               modélisation et rendu des chambres (Blender / Cycles)
public/img/chambres/ panoramas 360° rendus
tests/               tests de l'API et parcours dans le navigateur
```

Polices Cormorant Garamond et Inter (SIL Open Font License), Three.js et jsQR (licences MIT et Apache 2.0) inclus localement. Mobilier 3D des panoramas : « Glam Velvet Sofa », « Sheen Wood Leather Sofa » et « Chair Damask Purplegold » de Wayfair (CC BY 4.0), « Sheen Chair » (CC0), issus des glTF Sample Assets du Khronos Group ; texture de parquet des exemples Three.js (MIT).
