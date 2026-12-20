// =============================================================
//  MÉTÉO (Open-Meteo, gratuit, sans compte ni clé)
// =============================================================
//  - meteoDuFoyer(supabase, foyerId) : « 6 °C ☁️ » pour la ville
//    choisie dans Mon compte › Ville de la météo (ou null).
//  - chercherVilles(texte) : propositions de villes (Belgique d'abord).
//
//  La ville et ses coordonnées sont rangées dans la base (table
//  foyer), jamais dans le code. Seules les coordonnées de la
//  commune sont envoyées à Open-Meteo, rien d'autre.
//
//  La météo est gardée 30 minutes dans le téléphone (pas d'appel
//  à chaque ouverture du tableau de bord).
// =============================================================

const ADRESSE_METEO = 'https://api.open-meteo.com/v1/forecast';
const ADRESSE_VILLES = 'https://geocoding-api.open-meteo.com/v1/search';
const DUREE_CACHE_MIN = 30;
const CLE_CACHE = 'meteo-cache';

/** Code météo (WMO) → emoji. « jour » = faux la nuit (lune au lieu du soleil). */
export function emojiMeteo(code, jour = true) {
  if (code === 0) return jour ? '☀️' : '🌙';
  if (code === 1) return jour ? '🌤️' : '🌙';
  if (code === 2) return '⛅';
  if (code === 3) return '☁️';
  if (code === 45 || code === 48) return '🌫️';
  if (code >= 51 && code <= 57) return '🌦️';
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return '🌧️';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return '🌨️';
  if (code >= 95) return '⛈️';
  return '';
}

/** Texte affiché : « 6 °C ☁️ » (espaces insécables). */
function texte(temperature, code, jour) {
  return `${Math.round(temperature)}\u00A0°C\u00A0${emojiMeteo(code, jour)}`.trim();
}

/** Coordonnées de la ville du foyer : { ville, lat, lon } ou null. */
export async function villeDuFoyer(supabase, foyerId) {
  const { data, error } = await supabase.from('foyer')
    .select('meteo_ville, meteo_lat, meteo_lon').eq('id', foyerId).maybeSingle();
  if (error) throw error;   // ex. le script SQL de la météo n'a pas encore été lancé
  if (!data || !data.meteo_ville || data.meteo_lat === null || data.meteo_lon === null) return null;
  return { ville: data.meteo_ville, lat: Number(data.meteo_lat), lon: Number(data.meteo_lon) };
}

/** « 6 °C ☁️ » ou null (pas de ville choisie, pas de réseau…). */
export async function meteoDuFoyer(supabase, foyerId) {
  const lieu = await villeDuFoyer(supabase, foyerId);
  if (!lieu) return null;

  // Déjà demandée il y a moins de 30 minutes pour la même ville ?
  try {
    const c = JSON.parse(localStorage.getItem(CLE_CACHE) || 'null');
    if (c && c.lat === lieu.lat && c.lon === lieu.lon && Date.now() - c.quand < DUREE_CACHE_MIN * 60000) {
      return texte(c.temperature, c.code, c.jour);
    }
  } catch { /* cache illisible : on redemande */ }

  const parametres = new URLSearchParams({
    latitude: String(lieu.lat), longitude: String(lieu.lon),
    current: 'temperature_2m,weather_code,is_day', timezone: 'Europe/Brussels',
  });
  const rep = await fetch(`${ADRESSE_METEO}?${parametres}`, { credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!rep.ok) throw new Error(`Météo indisponible (${rep.status})`);
  const corps = await rep.json();
  const actuel = corps && corps.current;
  if (!actuel || typeof actuel.temperature_2m !== 'number') throw new Error('Météo : réponse inattendue');
  const valeurs = {
    lat: lieu.lat, lon: lieu.lon, quand: Date.now(),
    temperature: actuel.temperature_2m, code: actuel.weather_code, jour: actuel.is_day !== 0,
  };
  try { localStorage.setItem(CLE_CACHE, JSON.stringify(valeurs)); } catch { /* tant pis */ }
  return texte(valeurs.temperature, valeurs.code, valeurs.jour);
}

/** Oublie la météo gardée (après un changement de ville). */
export function oublierMeteo() {
  try { localStorage.removeItem(CLE_CACHE); } catch { /* rien */ }
}

/**
 * Propositions de villes pour un nom tapé (2 lettres minimum),
 * Belgique d'abord : [{ nom, detail, lat, lon }].
 */
export async function chercherVilles(nom) {
  const parametres = new URLSearchParams({ name: nom.trim(), count: '10', language: 'fr', format: 'json' });
  const rep = await fetch(`${ADRESSE_VILLES}?${parametres}`, { credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!rep.ok) throw new Error(`Recherche impossible (${rep.status})`);
  const corps = await rep.json();
  const liste = (corps && corps.results) || [];
  return liste
    .map((v, i) => ({
      nom: v.name,
      detail: [v.admin1, v.country].filter(Boolean).join(', '),
      lat: Math.round(v.latitude * 1000) / 1000,
      lon: Math.round(v.longitude * 1000) / 1000,
      belge: v.country_code === 'BE',
      rang: i,
    }))
    .sort((a, b) => (b.belge - a.belge) || (a.rang - b.rang))
    .slice(0, 6);
}
