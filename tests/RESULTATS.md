# Résultats des tests — Alcôve

- Date : 2026-12-10 16:15
- Serveur réel (Node.js + SQLite) démarré sur une base de test temporaire
- Outil : Playwright (Chromium) — desktop 1440×900 et mobile 390×844 (tactile)
- Contrôles ajoutés à chaque test : aucune erreur console, aucun débordement horizontal

## Parcours dans le navigateur (`python tests/test_e2e.py`) : 28/28 réussis (103 s)

| Format | Scénario | Résultat |
|---|---|---|
| desktop | Connexion : erreur générique, comptes de démonstration, déconnexion | ✅ |
| desktop | Client : inscription, portes dorées / bleues, porte occupée refusée avec message | ✅ |
| desktop | Client : visite photoréaliste 360°, 8 formules, repas différents chaque jour, total exact, réservation | ✅ |
| desktop | Réception : encaissement — le client est notifié et ses QR codes apparaissent en direct | ✅ |
| desktop | Restaurant : code valide (vert) supprimé chez le client, réutilisation et faux code (rouge) | ✅ |
| desktop | Restaurant : lecture du QR code par photo (comme un appareil photo) | ✅ |
| desktop | Client : repas en plus et prolongation — rien n'est pris en compte avant paiement | ✅ |
| desktop | Réception : porte rouge (clé non rendue), fiche du client, clé rendue → porte dorée | ✅ |
| desktop | Gestion des chambres : ajouter un étage, supprimer une chambre, chambre occupée protégée | ✅ |
| desktop | Comptes : le responsable ne touche pas au directeur, crée, modifie et supprime un compte | ✅ |
| desktop | Directeur : tableau de bord, tarifs appliqués aux clients, journal | ✅ |
| desktop | Accès : chaque rôle ne voit que ses écrans (redirection et refus de l'API) | ✅ |
| desktop | Sécurité : un nom piégé (HTML) s'affiche comme du texte | ✅ |
| desktop | Accessibilité : langue, lien d'évitement, champs étiquetés, boutons nommés | ✅ |
| mobile | Connexion : erreur générique, comptes de démonstration, déconnexion | ✅ |
| mobile | Client : inscription, portes dorées / bleues, porte occupée refusée avec message | ✅ |
| mobile | Client : visite photoréaliste 360°, 8 formules, repas différents chaque jour, total exact, réservation | ✅ |
| mobile | Réception : encaissement — le client est notifié et ses QR codes apparaissent en direct | ✅ |
| mobile | Restaurant : code valide (vert) supprimé chez le client, réutilisation et faux code (rouge) | ✅ |
| mobile | Restaurant : lecture du QR code par photo (comme un appareil photo) | ✅ |
| mobile | Client : repas en plus et prolongation — rien n'est pris en compte avant paiement | ✅ |
| mobile | Réception : porte rouge (clé non rendue), fiche du client, clé rendue → porte dorée | ✅ |
| mobile | Gestion des chambres : ajouter un étage, supprimer une chambre, chambre occupée protégée | ✅ |
| mobile | Comptes : le responsable ne touche pas au directeur, crée, modifie et supprime un compte | ✅ |
| mobile | Directeur : tableau de bord, tarifs appliqués aux clients, journal | ✅ |
| mobile | Accès : chaque rôle ne voit que ses écrans (redirection et refus de l'API) | ✅ |
| mobile | Sécurité : un nom piégé (HTML) s'affiche comme du texte | ✅ |
| mobile | Accessibilité : langue, lien d'évitement, champs étiquetés, boutons nommés | ✅ |

## Tests de l'API et de la sécurité (`npm test`) : 19/19 réussis

| Test | Résultat |
|---|---|
| en-têtes de sécurité (CSP, anti-iframe, nosniff) présents | ✅ |
| anti-CSRF : une requête sans en-tête applicatif ou d'une autre origine est refusée | ✅ |
| connexion : message générique, cookie HttpOnly SameSite=Strict, verrouillage après 5 erreurs | ✅ |
| inscription : mot de passe faible refusé, compte créé avec le rôle client uniquement | ✅ |
| rôles : chacun ne voit que ce qui le concerne | ✅ |
| comptes : seul un directeur gère les directeurs, il en reste toujours un | ✅ |
| codes repas : 30 caractères, lettres + chiffres + symboles, jamais répétés | ✅ |
| réservation : prix recalculé par le serveur, double réservation refusée, client isolé | ✅ |
| paiement : les QR codes sont créés, un par repas et par jour, tous uniques | ✅ |
| scan : vert une seule fois, puis rouge ; faux code, autre jour et hors horaires refusés | ✅ |
| scan simultané du même code : un seul passage accepté | ✅ |
| temps réel : le client reçoit l'événement « code utilisé » au moment du scan | ✅ |
| repas en plus : rien sans paiement, rappel, puis QR code après encaissement | ✅ |
| prolongation non payée : expirée en fin de séjour, comme si rien ne s'était passé ; porte rouge si la clé n'est pas rendue | ✅ |
| prolongation payée : séjour allongé et nouveaux QR codes | ✅ |
| notifications aux heures des repas réglés | ✅ |
| chambres : ajout d'un étage, changement de catégorie, suppression protégée | ✅ |
| chambres en préparation : invisibles et non réservables jusqu'à leur ouverture | ✅ |
| entrées malveillantes : JSON invalide, champs trop longs, injection SQL sans effet | ✅ |
