// Tarifs, formules repas et calcul des prix (toujours recalculés côté serveur)
export const ROOM_TYPES = {
  classique: { name: 'Classique', cap: 2, size: 24, view: 'Jardin', desc: 'Lit queen, douche à l\'italienne' },
  deluxe: { name: 'Deluxe', cap: 3, size: 32, view: 'Mer partielle', desc: 'Balcon, baignoire' },
  suite: { name: 'Suite', cap: 4, size: 48, view: 'Mer', desc: 'Salon séparé, terrasse' },
  penthouse: { name: 'Penthouse', cap: 4, size: 95, view: 'Golfe de Tunis', desc: 'Toit-terrasse, jacuzzi' }
};

export const MEALS = {
  B: { name: 'Petit-déjeuner', short: 'Petit-déj.' },
  L: { name: 'Déjeuner', short: 'Déjeuner' },
  D: { name: 'Dîner', short: 'Dîner' }
};

// Les 8 formules : logement seul, + 1 repas, + 2 repas, pension complète
export const PLANS = {
  '': 'Logement seul',
  B: 'Logement + petit-déjeuner',
  L: 'Logement + déjeuner',
  D: 'Logement + dîner',
  BL: 'Logement + petit-déjeuner et déjeuner',
  BD: 'Logement + petit-déjeuner et dîner',
  LD: 'Logement + déjeuner et dîner',
  BLD: 'Pension complète (petit-déjeuner, déjeuner et dîner)'
};

export const DEFAULT_SETTINGS = {
  prices: { classique: 140, deluxe: 210, suite: 340, penthouse: 620 },
  meals: { B: 18, L: 32, D: 38 },
  tax: 3,
  hours: { B: ['07:00', '10:30'], L: ['12:30', '15:00'], D: ['19:30', '22:30'] },
  checkout: '12:00',
  strictHours: true
};

export function getSettings(db) {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'tarifs'").get();
  const s = row ? JSON.parse(row.value) : {};
  return {
    ...DEFAULT_SETTINGS, ...s,
    prices: { ...DEFAULT_SETTINGS.prices, ...(s.prices || {}) },
    meals: { ...DEFAULT_SETTINGS.meals, ...(s.meals || {}) },
    hours: { ...DEFAULT_SETTINGS.hours, ...(s.hours || {}) }
  };
}

export function saveSettings(db, s) {
  db.prepare("INSERT INTO settings(key, value) VALUES ('tarifs', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(s));
}

export const isPlan = p => typeof p === 'string' && Object.prototype.hasOwnProperty.call(PLANS, p);
export const planMeals = p => p.split('').filter(m => MEALS[m]);
export const round2 = n => Math.round(n * 100) / 100;

// Prix d'une journée : chambre + repas × voyageurs + taxe de séjour
export function dayPrice(settings, type, plan, guests) {
  const room = settings.prices[type];
  const meals = planMeals(plan).reduce((a, m) => a + settings.meals[m], 0) * guests;
  const tax = settings.tax * guests;
  return { room, meals, tax, total: round2(room + meals + tax) };
}

export function quoteDays(settings, type, plans, guests) {
  const lines = plans.map(p => dayPrice(settings, type, p, guests));
  return {
    lines,
    room: round2(lines.reduce((a, l) => a + l.room, 0)),
    meals: round2(lines.reduce((a, l) => a + l.meals, 0)),
    tax: round2(lines.reduce((a, l) => a + l.tax, 0)),
    total: round2(lines.reduce((a, l) => a + l.total, 0))
  };
}

export function mealsPrice(settings, meals, guests) {
  return round2(meals.reduce((a, m) => a + settings.meals[m], 0) * guests);
}
