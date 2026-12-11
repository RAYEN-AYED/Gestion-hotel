// Applique le thème mémorisé avant l'affichage (évite un flash de couleur)
try { var t = localStorage.getItem('alcove-theme'); if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t); } catch (e) { /* stockage indisponible */ }
