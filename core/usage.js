// =============================================================
//  USAGE DES MODULES (pour l'épaisseur des contours)
// =============================================================
//  Chaque téléphone compte, pour lui seul, combien de fois chaque
//  section a été ouverte ces 30 derniers jours. Rien n'est envoyé
//  à la base : tout reste dans ce téléphone (localStorage).
//
//  Le tableau de bord s'en sert pour dessiner le contour des
//  bulles : fin (peu utilisée), épais, doublé (très utilisée).
//
//  Réglages ci-dessous.
// =============================================================

const CLE = 'usage-modules';
const JOURS_GARDES = 30;

// Une section est « très utilisée » (contour doublé) si elle a au
// moins la moitié des ouvertures de la plus utilisée ET au moins 8
// ouvertures ; « utilisée » (contour épais) : au moins 20 % et 3.
const SEUIL_DOUBLE = { part: 0.5, minimum: 8 };
const SEUIL_EPAIS = { part: 0.2, minimum: 3 };

// Sections jamais comptées (le tableau de bord lui-même, le compte).
const IGNORES = ['accueil', 'compte'];

const deux = (n) => String(n).padStart(2, '0');
const jour = (d) => `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`;

function lire() {
  try {
    const donnees = JSON.parse(localStorage.getItem(CLE) || '{}');
    return donnees && typeof donnees === 'object' ? donnees : {};
  } catch {
    return {};
  }
}

/** Plus ancien jour gardé (texte « 2026-11-21 »). */
function limite() {
  const d = new Date();
  d.setDate(d.getDate() - (JOURS_GARDES - 1));
  return jour(d);
}

/** Note une ouverture de la section « id » aujourd'hui. */
export function noterVisite(id) {
  if (!id || IGNORES.includes(id)) return;
  const donnees = lire();
  const auj = jour(new Date());
  const depuis = limite();
  donnees[id] = donnees[id] || {};
  donnees[id][auj] = (donnees[id][auj] || 0) + 1;
  // On oublie ce qui a plus de 30 jours.
  for (const section of Object.keys(donnees)) {
    for (const j of Object.keys(donnees[section] || {})) if (j < depuis) delete donnees[section][j];
    if (!Object.keys(donnees[section] || {}).length) delete donnees[section];
  }
  try { localStorage.setItem(CLE, JSON.stringify(donnees)); } catch { /* stockage plein ou refusé : tant pis */ }
}

/** Nombre d'ouvertures de chaque section sur 30 jours : { courses: 12, … }. */
export function visites() {
  const donnees = lire();
  const depuis = limite();
  const total = {};
  for (const [section, jours] of Object.entries(donnees)) {
    total[section] = Object.entries(jours || {})
      .filter(([j]) => j >= depuis)
      .reduce((somme, [, n]) => somme + (Number(n) || 0), 0);
  }
  return total;
}

/**
 * Niveau de contour (1 fin, 2 épais, 3 doublé) pour chaque groupe
 * de sections : { repas: ['repas'], maison: ['maison', 'budget'] }.
 * Les sections d'un groupe s'additionnent.
 */
export function niveauxContour(groupes) {
  const v = visites();
  const comptes = {};
  for (const [cle, ids] of Object.entries(groupes)) {
    comptes[cle] = ids.reduce((s, id) => s + (v[id] || 0), 0);
  }
  const max = Math.max(0, ...Object.values(v));
  const niveaux = {};
  for (const [cle, n] of Object.entries(comptes)) {
    if (n >= SEUIL_DOUBLE.minimum && n >= max * SEUIL_DOUBLE.part) niveaux[cle] = 3;
    else if (n >= SEUIL_EPAIS.minimum && n >= max * SEUIL_EPAIS.part) niveaux[cle] = 2;
    else niveaux[cle] = 1;
  }
  return niveaux;
}
