# Alcôve — Chaque séjour, parfaitement orchestré.

Projet vitrine : la plateforme de gestion d'un hôtel boutique (hôtel, clients et chiffres fictifs). L'hôtel en 3D, le planning des chambres, le ménage, les revenus et la réservation en ligne réunis sur une seule page.

## Ouvrir
Double-cliquez sur `index.html`. Aucun serveur, aucune connexion ni clé API n'est nécessaire : les polices (Fraunces et Manrope, licence SIL OFL) sont intégrées dans `fonts.css`, et les illustrations des chambres sont dessinées en SVG directement dans la page.

## Fonctions
- **L'hôtel en 3D** : une tour de 5 étages construite en CSS 3D, dont chaque fenêtre est une vraie chambre (occupée, libre, ménage, maintenance). Rotation au glisser (souris ou doigt), rotation automatique, vue éclatée, choix d'un étage (clic sur la tour, boutons ou flèches du clavier), info-bulle par chambre et fiche de l'étage avec lien direct vers le plan de l'étage.
- **En direct** : taux d'occupation, arrivées, départs et RevPAR recalculés à chaque changement, prévision d'occupation sur 14 jours (courbe avec info-bulles), recherches de disponibilité en temps réel et fil de la réception.
- **Planning des chambres** : 30 chambres sur 14 jours. Glisser-déposer d'un séjour vers une autre date ou une autre chambre, poignée pour ajouter ou retirer des nuits, chevauchements et chambres en maintenance refusés, séjours en cours verrouillés. Au clavier : flèches pour déplacer, Maj + flèches pour la durée. Filtre par étage, taux d'occupation par jour.
- **Séjours « à placer »** : à glisser dans le planning (la catégorie demandée est vérifiée, surclassement accepté) ou à attribuer depuis une fiche qui ne propose que les chambres libres et compatibles.
- **Fiche séjour** : enregistrement de l'arrivée, décalage d'un jour, changement de chambre, prolongation et annulation en deux temps.
- **Chambres & ménage** : plan de chaque étage, état du ménage (propre, à nettoyer, maintenance), assignation d'une femme ou d'un valet de chambre, bouton « Tout l'étage est propre ». Chaque changement s'allume aussitôt sur l'hôtel en 3D.
- **Simulateur de revenus** : prix moyen, occupation, part des réservations directes et ventes additionnelles. Revenu annuel, RevPAR, nuits vendues, commissions évitées et graphique mois par mois avec la saisonnalité tunisienne. Trois scénarios prêts à l'emploi.
- **Réservation en ligne** : calendrier avec sélection de la période, voyageurs (capacité vérifiée), 4 catégories de chambre, options, taxe de séjour et total en direct, formulaire vérifié champ par champ. La réservation confirmée reçoit un code et arrive directement dans le planning (chambre attribuée automatiquement si possible).
- **Confort** : thème clair / sombre mémorisé, menu mobile, lien d'évitement, focus piégé dans les modales, animations réduites si le système le demande. Le planning, le ménage et les séjours à placer sont enregistrés dans le navigateur (`localStorage`) ; « Réinitialiser la démo » remet tout à zéro.

## Tests
```
pip install playwright
python -m playwright install chromium
python tests/test_e2e.py
```
22 scénarios lancés en desktop (1440×900) et en mobile (390×844). Résultats : `tests/RESULTATS.md`.
