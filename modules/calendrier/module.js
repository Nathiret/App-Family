// =============================================================
//  MODULE « CALENDRIER »
// =============================================================
//  - Agenda du foyer : rendez-vous, anniversaires, échéances,
//    vacances, sorties, enfants…
//  - Petit mois en haut (un point = un jour chargé ; toucher un
//    jour = l'agenda commence ce jour-là ; glisser = mois suivant
//    ou précédent). Il peut être replié en une seule semaine.
//  - Liste « Agenda » groupée par jour, 8 semaines à la fois,
//    puis « Voir la suite ».
//  - Deux vues : « Mes événements » (les miens + ceux à deux)
//    et « Tout le foyer »
//  - Événements sur une journée entière ou avec heures, sur un
//    ou plusieurs jours, qui se répètent (semaine, mois, année)
//  - Rappel (alerte) avant un événement : 15 min, 1 h ou la veille
//    au soir, choisi sur chaque événement (étape 5.5)
//  - Mise à jour en direct sur les deux téléphones
//
//  Écrans, selon l'adresse :
//    #/calendrier                       l'agenda
//    #/calendrier/nouveau[/<date>]      ajouter un événement
//    #/calendrier/<id>[/<date>]         aperçu d'un événement (lecture
//                                       seule, avec Waze / Plans)
//                                       (<date> = la fois touchée,
//                                       pour un événement répété)
//    #/calendrier/<id>/modifier[/<date>]  modifier un événement
//
//  Base de données : tables « evenements » et « enfants »
//  (script supabase/05-calendrier.sql). Les prénoms des enfants
//  viennent de la base, jamais de ce fichier.
//
//  Les textes affichés sont écrits directement ici : pour en
//  changer un, cherche la phrase dans ce fichier et modifie-la.
// =============================================================

import { h, vider } from '../../core/ui.js';
import { ligneGlissable, fermerLigneOuverte } from '../../core/glisser.js';


// -------------------------------------------------------------
//  RÉGLAGES
// -------------------------------------------------------------
// Catégories. Ne jamais changer un « id » existant (il est
// enregistré dans la base) ; le nom et l'icône peuvent changer.
//   enfants : true  → le choix « Concerne : (enfants) » est proposé
//   heure   : true  → un nouvel événement de cette catégorie est
//                     proposé avec une heure (pas en journée entière)
export const CATEGORIES = [
  { id: 'rendez-vous', icone: '🩺', nom: 'Rendez-vous', enfants: true, heure: true },
  { id: 'anniversaire', icone: '🎂', nom: 'Anniversaire' },
  { id: 'echeance', icone: '📌', nom: 'Échéance' },
  { id: 'vacances', icone: '🏖️', nom: 'Vacances' },
  { id: 'sortie', icone: '🎉', nom: 'Sortie / fête', heure: true },
  { id: 'enfants', icone: '👶', nom: 'Enfants', enfants: true },
  { id: 'divers', icone: '📦', nom: 'Divers' },
];

const SEMAINES_AFFICHEES = 8;   // l'agenda montre 8 semaines, puis « Voir la suite »

// Texte pour un événement qui concerne tout le monde.
const TEXTE_TOUS = 'Tous les deux';

// Choix « Répéter » (mêmes règles que le futur abonnement iPhone).
const REPETITIONS = [
  { id: '', nom: 'Jamais' },
  { id: 'semaine', nom: 'Chaque semaine', court: 'chaque semaine' },
  { id: 'mois', nom: 'Chaque mois', court: 'chaque mois' },
  { id: 'annee', nom: 'Chaque année', court: 'chaque année' },
];

// Textes du rappel (les mêmes choix que dans le formulaire).
const TEXTES_RAPPEL = { '15min': '15 minutes avant', '1h': '1 heure avant', veille: 'La veille au soir' };

// Recherche d'adresses (Photon, basé sur OpenStreetMap) : les résultats
// proches de Lasne passent en premier, puis la Belgique avant le reste.
const ADRESSES_URL = 'https://photon.komoot.io/api/';
const ADRESSES_CENTRE = { lat: 50.6667, lon: 4.4833 };
const ADRESSES_MIN_LETTRES = 3;

/** Ce qu'on donne à Waze / Plans : l'adresse seule si le lieu est « Nom · adresse ». */
function adressePourCarte(lieu) {
  const morceaux = String(lieu || '').split(' · ');
  return morceaux[morceaux.length - 1].trim();
}
const lienWaze = (lieu) => `https://waze.com/ul?q=${encodeURIComponent(adressePourCarte(lieu))}&navigate=yes`;
const lienPlans = (lieu) => `https://maps.apple.com/?q=${encodeURIComponent(adressePourCarte(lieu))}`;

/** Résultat Photon → { titre, detail, valeur } (ou null s'il n'y a rien d'utile). */
function lireAdresse(f) {
  const p = (f && f.properties) || {};
  const rue = [p.street || (p.type === 'street' ? p.name : ''), p.housenumber].filter(Boolean).join(' ');
  const ville = [p.postcode, p.city || p.town || p.village || p.locality || p.county].filter(Boolean).join(' ');
  const adresse = [rue, ville].filter(Boolean).join(', ');
  const nom = p.name && p.name !== p.street && p.type !== 'street' ? p.name : '';
  if (!nom && !adresse) return null;
  const titre = nom || rue || ville;
  const detail = nom ? adresse : ville;
  return { titre, detail, valeur: nom && adresse ? `${nom} · ${adresse}` : (nom || adresse), pays: p.countrycode || '' };
}

const JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const JOURS_LETTRES = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet',
  'août', 'septembre', 'octobre', 'novembre', 'décembre'];


// -------------------------------------------------------------
//  Dates (toujours à l'heure de l'iPhone, jamais en UTC)
// -------------------------------------------------------------
const deux = (n) => String(n).padStart(2, '0');

/** Date → texte « 2026-12-15 » (format de la base). */
function versTexte(d) {
  return `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`;
}
/** Texte « 2026-12-15 » → date (à midi, pour éviter les soucis d'heure d'été). */
function lireDate(texte) {
  const [a, m, j] = texte.split('-').map(Number);
  return new Date(a, m - 1, j, 12);
}
function ajouterJours(texte, n) {
  const d = lireDate(texte);
  d.setDate(d.getDate() + n);
  return versTexte(d);
}
/** Nombre de jours entre deux dates (b − a). */
const ecartJours = (a, b) => Math.round((lireDate(b) - lireDate(a)) / 86400000);
const aujourdhui = () => versTexte(new Date());
const indexJour = (texte) => (lireDate(texte).getDay() + 6) % 7;   // 0 = lundi
const lundiDe = (texte) => ajouterJours(texte, -indexJour(texte));
const premierDuMois = (texte) => `${texte.slice(0, 8)}01`;
const dateValide = (texte) => /^\d{4}-\d{2}-\d{2}$/.test(texte || '') && !Number.isNaN(lireDate(texte).getTime());
const joursDansMois = (annee, mois) => new Date(annee, mois, 0).getDate();   // mois : 1 à 12
const majuscule = (texte) => texte.charAt(0).toUpperCase() + texte.slice(1);

function ajouterMois(texte, n) {
  const [a, m] = texte.split('-').map(Number);
  const d = new Date(a, m - 1 + n, 1, 12);
  return versTexte(d);
}

/** « jeu. 17 déc. » (avec l'année si ce n'est pas cette année). */
function dateCourte(texte) {
  const d = lireDate(texte);
  const options = { weekday: 'short', day: 'numeric', month: 'short' };
  if (d.getFullYear() !== new Date().getFullYear()) options.year = 'numeric';
  return d.toLocaleDateString('fr-BE', options);
}
/** « jeudi 17 décembre » (avec l'année si ce n'est pas cette année). */
/** « jeudi 17 décembre », « vendredi 1er janvier » (avec l'année si ce
 *  n'est pas cette année, sauf sansAnnee : l'agenda l'affiche au-dessus). */
function dateLongue(texte, sansAnnee = false) {
  const d = lireDate(texte);
  const annee = !sansAnnee && d.getFullYear() !== new Date().getFullYear() ? ` ${d.getFullYear()}` : '';
  return `${JOURS[indexJour(texte)]} ${d.getDate() === 1 ? '1er' : d.getDate()} ${MOIS[d.getMonth()]}${annee}`;
}
const nomMois = (texte) => {
  const d = lireDate(texte);
  return `${majuscule(MOIS[d.getMonth()])} ${d.getFullYear()}`;
};

/** « 14:30:00 » → « 14:30 » */
const heureCourte = (t) => (t ? String(t).slice(0, 5) : '');
const enMinutes = (t) => {
  const [hh, mm] = heureCourte(t).split(':').map(Number);
  return hh * 60 + mm;
};
const depuisMinutes = (n) => `${deux(Math.floor(n / 60))}:${deux(n % 60)}`;
const heureValide = (t) => /^\d{2}:\d{2}$/.test(heureCourte(t));

/** Prochaine heure pleine (ex. 16:13 → 17:00), au plus tard 23:00. */
function prochaineHeurePleine() {
  return `${deux(Math.min(23, new Date().getHours() + 1))}:00`;
}


// -------------------------------------------------------------
//  Événements qui se répètent
// -------------------------------------------------------------
//  Règles (identiques au futur abonnement Apple Calendrier) :
//  - chaque semaine : même jour de la semaine ;
//  - chaque mois le 31 : seulement les mois qui ont un 31 ;
//  - chaque année le 29 février : seulement les années bissextiles ;
//  - « jusqu'au » : la dernière fois commence au plus tard ce jour-là.
// -------------------------------------------------------------

/** Les fois où « ev » a lieu et touchent la période [de, a].
 *  Renvoie [{ debut, fin }] (dates texte). */
export function occurrences(ev, de, a) {   // exportée : le tableau de bord s'en sert
  const duree = Math.max(0, ecartJours(ev.date_debut, ev.date_fin));
  const limite = ev.repetition_fin && ev.repetition_fin < a ? ev.repetition_fin : a;
  const resultat = [];
  const garder = (debut) => {
    if (debut > limite) return;   // après « jusqu'au » ou après la période
    const fin = ajouterJours(debut, duree);
    if (fin >= de && debut <= a) resultat.push({ debut, fin });
  };

  if (!ev.repetition) {
    garder(ev.date_debut);
    return resultat;
  }
  if (ev.date_debut > limite) return resultat;

  // Premier départ qui peut encore toucher la période.
  const plusTot = ajouterJours(de, -duree);

  if (ev.repetition === 'semaine') {
    let k = Math.max(0, Math.ceil(ecartJours(ev.date_debut, plusTot) / 7));
    for (let n = 0; n < 1000; n += 1, k += 1) {
      const debut = ajouterJours(ev.date_debut, 7 * k);
      if (debut > limite) break;
      garder(debut);
    }
    return resultat;
  }

  const [a0, m0, j0] = ev.date_debut.split('-').map(Number);
  if (ev.repetition === 'mois') {
    const [ap, mp] = plusTot.split('-').map(Number);
    let k = Math.max(0, (ap - a0) * 12 + (mp - m0) - 1);
    for (let n = 0; n < 1000; n += 1, k += 1) {
      const annee = a0 + Math.floor((m0 - 1 + k) / 12);
      const mois = ((m0 - 1 + k) % 12) + 1;
      if (`${annee}-${deux(mois)}-01` > limite) break;
      if (j0 > joursDansMois(annee, mois)) continue;   // pas de 31 ce mois-ci
      garder(`${annee}-${deux(mois)}-${deux(j0)}`);
    }
    return resultat;
  }

  if (ev.repetition === 'annee') {
    let annee = Math.max(a0, Number(plusTot.slice(0, 4)) - 1);
    for (let n = 0; n < 200; n += 1, annee += 1) {
      if (`${annee}-${deux(m0)}-01` > limite) break;
      if (j0 > joursDansMois(annee, m0)) continue;     // 29 février hors bissextile
      garder(`${annee}-${deux(m0)}-${deux(j0)}`);
    }
  }
  return resultat;
}

/** Tableau { 'AAAA-MM-JJ': [{ ev, debut, fin, jour, nbJours }] } pour [de, a]. */
function parJour(evenements, de, a) {
  const carte = {};
  for (const ev of evenements) {
    for (const occ of occurrences(ev, de, a)) {
      const nbJours = ecartJours(occ.debut, occ.fin) + 1;
      let jour = occ.debut < de ? de : occ.debut;
      const dernier = occ.fin > a ? a : occ.fin;
      while (jour <= dernier) {
        (carte[jour] = carte[jour] || []).push({
          ev, debut: occ.debut, fin: occ.fin, jour, nbJours,
          numero: ecartJours(occ.debut, jour) + 1,
        });
        jour = ajouterJours(jour, 1);
      }
    }
  }
  return carte;
}

/** Événement « journée entière » sur plusieurs jours (vacances…). */
const estLong = (o) => o.ev.journee_entiere && o.nbJours > 1;

/** Heure de début affichée ce jour-là (null = toute la journée). */
function heureDuJour(o) {
  if (o.ev.journee_entiere) return null;
  if (o.numero === 1) return heureCourte(o.ev.heure_debut);
  return null;
}

// Ordre dans une journée : journée entière d'abord, puis par heure.
function trierDansLaJournee(a, b) {
  const ha = heureDuJour(a);
  const hb = heureDuJour(b);
  if (!ha !== !hb) return ha ? 1 : -1;
  return String(ha || '').localeCompare(String(hb || '')) ||
    (b.nbJours - a.nbJours) ||
    a.ev.titre.localeCompare(b.ev.titre, 'fr');
}

/** Texte de la répétition dans le formulaire : « Chaque mardi », … */
function phraseRepetition(rep, dateDebut) {
  if (!rep || !dateValide(dateDebut)) return '';
  const d = lireDate(dateDebut);
  const j = d.getDate();
  if (rep === 'semaine') return `Chaque ${JOURS[indexJour(dateDebut)]}.`;
  if (rep === 'mois') {
    if (j === 31) return 'Chaque mois le 31 : seulement les mois qui ont un 31.';
    if (j === 30) return 'Chaque mois le 30 (sauf en février).';
    if (j === 29) return 'Chaque mois le 29 (en février, seulement les années bissextiles).';
    return `Chaque mois le ${j === 1 ? '1er' : j}.`;
  }
  if (rep === 'annee') {
    if (j === 29 && d.getMonth() === 1) return 'Chaque année le 29 février : seulement les années bissextiles.';
    return `Chaque année le ${j === 1 ? '1er' : j} ${MOIS[d.getMonth()]}.`;
  }
  return '';
}


// -------------------------------------------------------------
//  Petits outils
// -------------------------------------------------------------
const COLONNES = 'id, titre, categorie, pour_qui, enfants_ids, journee_entiere, date_debut, date_fin, ' +
  'heure_debut, heure_fin, lieu, notes, repetition, repetition_fin, annee_naissance, rappel, cree_le';

const categorie = (id) => CATEGORIES.find((c) => c.id === id) || CATEGORIES[CATEGORIES.length - 1];
const repetition = (id) => REPETITIONS.find((r) => r.id === (id || '')) || REPETITIONS[0];
const ageTexte = (n) => (n === 1 ? '1 an' : `${n} ans`);

/** « Margot », « Margot et Apolline » */
function texteNoms(noms) {
  if (noms.length <= 1) return noms.join('');
  return `${noms.slice(0, -1).join(', ')} et ${noms[noms.length - 1]}`;
}

function chargerStyle() {
  if (document.querySelector('link[data-module="calendrier"]')) return;
  document.head.append(h('link', { rel: 'stylesheet', href: 'modules/calendrier/style.css', 'data-module': 'calendrier' }));
}

function aller(chemin, remplacer = false) {
  if (remplacer) location.replace(`#/${chemin}`);
  else location.hash = `#/${chemin}`;
}

// Réglages gardés sur ce téléphone.
function lireReglage(cle, defaut) {
  try { return localStorage.getItem(cle) || defaut; } catch (e) { return defaut; }
}
function ecrireReglage(cle, valeur) {
  try { localStorage.setItem(cle, valeur); } catch (e) { /* sans importance */ }
}


// -------------------------------------------------------------
//  Données gardées en mémoire entre deux écrans
// -------------------------------------------------------------
const etat = {
  vue: lireReglage('calendrier-vue', 'foyer') === 'mes' ? 'mes' : 'foyer',
  replie: lireReglage('calendrier-mois', 'ouvert') === 'replie',
  jour: null,            // jour touché (l'agenda commence ce jour-là)
  repere: null,          // un jour du mois (ou de la semaine) affiché en haut
  semaines: SEMAINES_AFFICHEES,
  evenements: [],
  chargeDepuis: null,    // événements chargés à partir de cette date
  charge: false,
  membres: [],           // [{ user_id, prenom_affiche }]
  enfants: [],           // [{ id, prenom, naissance, ordre }]
  defilement: 0,
  abonne: false,         // l'iPhone lit déjà le calendrier (lien « Ouvrir le Calendrier »)
};
let nettoyagePrecedent = null;

async function chargerEvenements(supabase, depuis) {
  // Les événements qui se répètent sont toujours chargés (ils
  // peuvent revenir dans la période), les autres à partir de « depuis ».
  const { data, error } = await supabase.from('evenements')
    .select(COLONNES)
    .or(`repetition.not.is.null,date_fin.gte.${depuis}`);
  if (error) throw error;
  etat.evenements = data;
  etat.chargeDepuis = depuis;
  etat.charge = true;
}

async function chargerMembres(supabase) {
  const { data, error } = await supabase.from('membres').select('user_id, prenom_affiche');
  if (error) throw error;
  etat.membres = data;
}

async function chargerEnfants(supabase) {
  const { data, error } = await supabase.from('enfants').select('id, prenom, naissance, ordre');
  if (error) throw error;
  etat.enfants = [...data].sort((a, b) => (a.ordre - b.ordre) || a.prenom.localeCompare(b.prenom, 'fr'));
}

function memoriser(ligne) {
  const i = etat.evenements.findIndex((e) => e.id === ligne.id);
  if (i >= 0) etat.evenements[i] = ligne;
  else etat.evenements.push(ligne);
}

/** Les personnes, la personne connectée en premier. */
function personnes(moi) {
  return [...etat.membres].sort((a, b) => (b.user_id === moi) - (a.user_id === moi));
}
function nomPersonne(id, moi) {
  if (!id) return etat.membres.length > 2 ? 'Tout le monde' : TEXTE_TOUS;
  const m = etat.membres.find((x) => x.user_id === id);
  if (m && m.prenom_affiche) return m.prenom_affiche;
  return id === moi ? 'Moi' : 'Autre membre';
}
function nomsEnfants(ids) {
  return etat.enfants.filter((e) => (ids || []).includes(e.id)).map((e) => e.prenom);
}

/**
 * Icône du calendrier avec le jour du mois d'aujourd'hui (même
 * dessin que icones/modules/calendrier.svg, qui reste en secours).
 */
function iconeDuJour() {
  const NS = 'http://www.w3.org/2000/svg';
  const el = (nom, attributs) => {
    const x = document.createElementNS(NS, nom);
    for (const [cle, valeur] of Object.entries(attributs)) x.setAttribute(cle, String(valeur));
    return x;
  };
  const svg = el('svg', {
    viewBox: '0 0 64 64', fill: 'none', stroke: '#6B4A3A', 'stroke-width': 2.4,
    'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
  });
  const texte = el('text', {
    x: 32, y: 49.5, 'text-anchor': 'middle', 'font-family': '-apple-system,"SF Pro Text","Segoe UI",Arial,sans-serif',
    'font-size': 20, 'font-weight': 700, fill: '#6B4A3A', stroke: 'none',
  });
  texte.textContent = String(new Date().getDate());
  svg.append(
    // (dessin descendu de 0,5 pour être centré dans la bulle)
    el('rect', { x: 8, y: 12.5, width: 48, height: 44, rx: 8, fill: '#FFF8EF' }),
    el('path', { d: 'M8 26.5V20.5a8 8 0 0 1 8-8h32a8 8 0 0 1 8 8v6z', fill: '#E6765F' }),
    el('path', { d: 'M20 7.5v10M44 7.5v10' }),
    texte);
  return svg;
}


export default {
  id: 'calendrier',
  nom: 'Calendrier',
  icone: '📅',
  icone_svg: 'icones/modules/calendrier.svg',   // icône dessinée (secours)
  icone_dessin: iconeDuJour,                     // icône avec le jour d'aujourd'hui
  ordre: 6,

  async afficher(zone, contexte) {
    chargerStyle();
    if (nettoyagePrecedent) nettoyagePrecedent();
    const [, premier, second, troisieme] = location.hash.replace(/^#\/?/, '').split('/');
    if (premier === 'nouveau') return afficherFormulaire(zone, contexte, null, dateValide(second) ? second : null);
    if (premier && second === 'modifier') return afficherFormulaire(zone, contexte, premier, dateValide(troisieme) ? troisieme : null);
    if (premier) return afficherApercu(zone, contexte, premier, dateValide(second) ? second : null);
    return afficherAgenda(zone, contexte);
  },
};


// =============================================================
//  ÉCRAN 1 — L'AGENDA
// =============================================================
async function afficherAgenda(zone, contexte) {
  const { supabase, message } = contexte;
  const moi = contexte.utilisateur.id;
  const auj = aujourdhui();
  if (!etat.jour) etat.jour = auj;
  if (!etat.repere) etat.repere = etat.jour;

  // ---------- Vues + bouton « + » -----------------------------
  const boutonMes = h('button', { type: 'button', class: 'cal-vue', onclick: () => changerVue('mes') }, 'Mes événements');
  const boutonFoyer = h('button', { type: 'button', class: 'cal-vue', onclick: () => changerVue('foyer') }, 'Tout le foyer');
  const boutonPlus = h('button', {
    type: 'button', class: 'bouton principal cal-plus', 'aria-label': 'Nouvel événement',
    onclick: () => { etat.defilement = window.scrollY; aller(`calendrier/nouveau/${etat.jour}`); },
  });
  const haut = h('div', { class: 'cal-haut' },
    h('div', { class: 'cal-vues', role: 'group', 'aria-label': 'Vue' }, boutonMes, boutonFoyer),
    boutonPlus);

  // ---------- Petit mois --------------------------------------
  const titreMois = h('span', { class: 'cal-mois-titre' });
  const boutonAujourdhui = h('button', {
    type: 'button', class: 'cal-aujourdhui',
    onclick: () => choisirJour(aujourdhui()),
  }, 'Aujourd’hui');
  const flechePrec = h('button', { type: 'button', class: 'cal-fleche precedent', 'aria-label': 'Précédent', onclick: () => deplacer(-1) });
  const flecheSuiv = h('button', { type: 'button', class: 'cal-fleche suivant', 'aria-label': 'Suivant', onclick: () => deplacer(1) });
  const grille = h('div', { class: 'cal-grille', role: 'grid' });
  const boutonReplier = h('button', { type: 'button', class: 'cal-replier', onclick: basculerReplie });
  const mois = h('section', { class: 'cal-mois' },
    h('div', { class: 'cal-mois-entete' }, titreMois, boutonAujourdhui, flechePrec, flecheSuiv),
    h('div', { class: 'cal-jours-semaine', 'aria-hidden': 'true' }, JOURS_LETTRES.map((l) => h('span', {}, l))),
    grille,
    boutonReplier);

  // Glisser à gauche / à droite sur le mois = mois suivant / précédent.
  let departGeste = null;
  let ignorerClic = false;
  grille.addEventListener('pointerdown', (ev) => { departGeste = { x: ev.clientX, y: ev.clientY }; ignorerClic = false; });
  grille.addEventListener('pointerup', (ev) => {
    if (!departGeste) return;
    const dx = ev.clientX - departGeste.x;
    const dy = ev.clientY - departGeste.y;
    departGeste = null;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      ignorerClic = true;
      deplacer(dx < 0 ? 1 : -1);
    }
  });
  grille.addEventListener('pointercancel', () => { departGeste = null; });
  grille.addEventListener('click', (ev) => {
    if (ignorerClic) { ev.stopPropagation(); ev.preventDefault(); ignorerClic = false; }
  }, true);

  const zoneListe = h('div', { class: 'cal-agenda' });
  const zoneBas = h('div', {});
  // Lien iPhone : abonné (l'iPhone a déjà lu le calendrier) → ouvre
  // l'app Calendrier de l'iPhone ; sinon → page d'abonnement (Mon compte).
  const lienIphone = h('a', { class: 'cal-lien-iphone' });
  function dessinerLienIphone() {
    if (etat.abonne) {
      lienIphone.href = 'calshow://';
      lienIphone.onclick = null;
      lienIphone.textContent = '📲 Ouvrir le Calendrier de l’iPhone';
    } else {
      lienIphone.href = '#/compte/calendrier-iphone/agenda';
      lienIphone.onclick = () => { etat.defilement = window.scrollY; };
      lienIphone.textContent = '📲 S’abonner au Calendrier de l’iPhone';
    }
  }
  dessinerLienIphone();
  supabase.from('flux_calendrier').select('dernier_acces').eq('user_id', moi).maybeSingle()
    .then(({ data }) => {
      const abonne = Boolean(data && data.dernier_acces);
      if (abonne !== etat.abonne) { etat.abonne = abonne; dessinerLienIphone(); }
    })
    .catch(() => { /* on garde le lien d'abonnement */ });
  zone.append(haut, mois, zoneListe, zoneBas, lienIphone);

  /** Événements de la vue choisie (mes = les miens + ceux à deux). */
  const evenementsDeLaVue = () =>
    etat.vue === 'mes' ? etat.evenements.filter((e) => !e.pour_qui || e.pour_qui === moi) : etat.evenements;

  // ---------- Dessin du petit mois ----------------------------
  function periodeMois() {
    if (etat.replie) {
      const lundi = lundiDe(etat.repere);
      return { de: lundi, a: ajouterJours(lundi, 6) };
    }
    const premier = premierDuMois(etat.repere);
    const de = lundiDe(premier);
    const dernier = ajouterJours(ajouterMois(premier, 1), -1);
    const a = ajouterJours(lundiDe(dernier), 6);
    return { de, a };
  }

  function dessinerMois() {
    const { de, a } = periodeMois();
    const carte = parJour(evenementsDeLaVue(), de, a);
    const moisAffiche = etat.replie ? lundiDe(etat.repere) : etat.repere;
    titreMois.textContent = nomMois(etat.replie ? ajouterJours(moisAffiche, 3) : moisAffiche);
    const moisCourant = etat.repere.slice(0, 7);
    const ailleurs = etat.jour !== aujourdhui() || !(aujourdhui() >= de && aujourdhui() <= a);
    boutonAujourdhui.hidden = !ailleurs;
    flechePrec.setAttribute('aria-label', etat.replie ? 'Semaine précédente' : 'Mois précédent');
    flecheSuiv.setAttribute('aria-label', etat.replie ? 'Semaine suivante' : 'Mois suivant');
    mois.classList.toggle('replie', etat.replie);
    boutonReplier.setAttribute('aria-label', etat.replie ? 'Afficher tout le mois' : 'Afficher seulement la semaine');
    boutonReplier.setAttribute('aria-expanded', etat.replie ? 'false' : 'true');

    vider(grille);
    for (let jour = de; jour <= a; jour = ajouterJours(jour, 1)) {
      const classes = ['cal-jour'];
      if (!etat.replie && jour.slice(0, 7) !== moisCourant) classes.push('autre-mois');
      if (jour === aujourdhui()) classes.push('aujourdhui');
      if (jour === etat.jour) classes.push('choisi');
      if (jour < aujourdhui()) classes.push('passe');
      const nb = (carte[jour] || []).length;
      const d = lireDate(jour);
      const jourChoisi = jour;
      grille.append(h('button', {
        type: 'button',
        class: classes.join(' '),
        role: 'gridcell',
        'aria-label': `${dateLongue(jour)}${nb ? `, ${nb} événement${nb > 1 ? 's' : ''}` : ''}`,
        'aria-pressed': jour === etat.jour ? 'true' : 'false',
        onclick: () => choisirJour(jourChoisi),
      },
        h('span', { class: 'cal-jour-numero' }, String(d.getDate())),
        h('span', { class: `cal-point${nb ? ' plein' : ''}`, 'aria-hidden': 'true' })
      ));
    }
  }

  // ---------- Dessin de l'agenda ------------------------------
  function dessinerAgenda() {
    fermerLigneOuverte();
    const de = etat.jour;
    const a = ajouterJours(de, etat.semaines * 7 - 1);
    const carte = parJour(evenementsDeLaVue(), de, a);
    const auj = aujourdhui();

    vider(zoneListe);
    if (!etat.evenements.length) {
      zoneListe.append(h('div', { class: 'carte cal-vide' },
        h('p', { class: 'cal-vide-titre' }, 'Aucun événement pour l’instant 📅'),
        h('p', { class: 'petit' }, 'Touche + pour ajouter un rendez-vous, un anniversaire, des vacances…')));
    }

    let moisPrecedent = de.slice(0, 7);
    let nbJoursAffiches = 0;
    for (let jour = de; jour <= a; jour = ajouterJours(jour, 1)) {
      // Événements « journée entière » sur plusieurs jours (vacances…) :
      // seulement le premier jour, et en haut du premier jour affiché
      // ou d'aujourd'hui tant qu'ils durent (les points du mois, eux,
      // restent sur chaque jour).
      const liste = (carte[jour] || [])
        .filter((o) => !estLong(o) || o.numero === 1 || jour === de || jour === auj)
        .sort(trierDansLaJournee);
      const toujours = jour === auj || jour === de;
      if (!liste.length && !toujours) continue;
      if (!liste.length && !etat.evenements.length) continue;   // déjà la carte « Aucun événement »

      // Séparation quand on change de mois.
      if (jour.slice(0, 7) !== moisPrecedent) {
        zoneListe.append(h('h3', { class: 'cal-separation-mois' }, nomMois(jour)));
        moisPrecedent = jour.slice(0, 7);
      }

      let titre = majuscule(dateLongue(jour, true));
      let sousTitre = '';
      if (jour === auj) { titre = 'Aujourd’hui'; sousTitre = dateCourte(jour); }
      else if (jour === ajouterJours(auj, 1)) { titre = 'Demain'; sousTitre = dateCourte(jour); }
      else if (jour === ajouterJours(auj, -1)) { titre = 'Hier'; sousTitre = dateCourte(jour); }

      const classes = ['cal-jour-bloc'];
      if (jour === auj) classes.push('aujourdhui');
      if (jour < auj) classes.push('passe');
      const jourAjout = jour;
      zoneListe.append(h('section', { class: classes.join(' ') },
        h('h3', { class: 'cal-jour-titre' },
          titre,
          sousTitre ? h('span', { class: 'cal-jour-sous-titre' }, sousTitre) : null),
        liste.length
          ? h('ul', { class: 'glisse-liste' }, liste.map((o) => ligneEvenement(o)))
          : h('button', {
              type: 'button', class: 'cal-rien',
              onclick: () => { etat.defilement = window.scrollY; aller(`calendrier/nouveau/${jourAjout}`); },
            }, h('span', {}, 'Rien de prévu'), h('span', { class: 'cal-rien-ajouter' }, '+ Ajouter'))
      ));
      nbJoursAffiches += liste.length ? 1 : 0;
    }

    if (etat.evenements.length && !nbJoursAffiches) {
      zoneListe.append(h('p', { class: 'petit centre cal-rien-periode' },
        `Rien de prévu dans les ${etat.semaines} semaines à partir du ${dateCourte(de)}.`));
    }

    vider(zoneBas);
    if (etat.evenements.length) {
      const nbSuivants = etat.evenements.filter((e) => e.repetition || e.date_fin > a).length;
      if (nbSuivants) {
        zoneBas.append(h('button', {
          type: 'button', class: 'bouton large cal-suite',
          onclick: () => { etat.semaines += SEMAINES_AFFICHEES; dessinerAgenda(); },
        }, `Voir les ${SEMAINES_AFFICHEES} semaines suivantes`));
      }
      zoneBas.append(h('p', { class: 'petit centre cal-astuce' },
        'Astuce : touche un événement pour le modifier, fais-le glisser vers la gauche pour le supprimer.'));
    }
  }

  function ligneEvenement(o) {
    const ev = o.ev;
    const cat = categorie(ev.categorie);

    // Colonne de gauche : heure ou « Journée ».
    let heure = heureDuJour(o);
    let sousHeure = '';
    if (!ev.journee_entiere) {
      if (o.numero === 1 && ev.heure_fin && o.nbJours === 1) sousHeure = heureCourte(ev.heure_fin);
      // Dernier jour d'un événement sur plusieurs jours : l'heure de fin.
      if (o.numero > 1 && o.numero === o.nbJours && ev.heure_fin) {
        heure = heureCourte(ev.heure_fin);
        sousHeure = 'fin';
      }
    }
    const colonneHeure = h('span', { class: `cal-heure${heure ? '' : ' journee'}` },
      heure || 'Journée',
      sousHeure ? h('span', { class: 'cal-heure-fin' }, sousHeure) : null);

    // Détails : personne, enfants, lieu, jour 2/5, âge, répétition, notes.
    const details = [];
    if (ev.pour_qui && (etat.vue === 'foyer' || ev.pour_qui !== moi)) details.push(nomPersonne(ev.pour_qui, moi));
    const noms = cat.enfants ? nomsEnfants(ev.enfants_ids) : [];
    if (noms.length) details.push(texteNoms(noms));
    if (estLong(o)) {
      if (o.numero > 1) details.push(`jour ${o.numero}/${o.nbJours}`);
      details.push(`jusqu’au ${dateCourte(o.fin)}`);
    } else if (o.nbJours > 1) {
      details.push(`jour ${o.numero}/${o.nbJours}`);
    }
    if (ev.categorie === 'anniversaire' && ev.annee_naissance) {
      const age = Number(o.debut.slice(0, 4)) - ev.annee_naissance;
      if (age > 0) details.push(ageTexte(age));
    }
    if (ev.lieu) details.push(`📍 ${ev.lieu}`);
    if (ev.repetition) details.push(`↻ ${repetition(ev.repetition).court}`);
    if (ev.rappel) details.push('🔔');
    if (ev.notes) details.push('📝');

    // Aujourd'hui : un événement déjà terminé est grisé.
    let termine = false;
    if (o.jour === aujourdhui() && !ev.journee_entiere && o.numero === o.nbJours) {
      const maintenant = new Date();
      const minutes = maintenant.getHours() * 60 + maintenant.getMinutes();
      const fin = ev.heure_fin ? enMinutes(ev.heure_fin) : (o.nbJours === 1 ? enMinutes(ev.heure_debut) + 60 : 0);
      termine = fin <= minutes;
    }

    const li = ligneGlissable({
      classe: `cal-ligne${termine ? ' termine' : ''}`,
      contenu: [
        colonneHeure,
        h('span', { class: 'cal-icone', 'aria-hidden': 'true' }, cat.icone),
        h('span', { class: 'cal-texte' },
          h('span', { class: 'cal-titre' }, ev.titre),
          details.length ? h('span', { class: 'cal-details' }, details.join(' · ')) : null),
      ],
      actions: [{ texte: 'Supprimer', classe: 'supprimer', onclick: () => supprimer(ev) }],
      onAppui: () => ouvrir(o),
    });
    const bouton = li.querySelector('.glisse-avant');
    if (bouton) bouton.setAttribute('aria-label', `${heure ? `${sousHeure === 'fin' ? 'fin ' : ''}${heure}` : 'Journée'}, ${cat.nom} : ${ev.titre}`);
    return li;
  }

  function dessiner() {
    if (!zoneListe.isConnected) return;
    for (const [bouton, vue] of [[boutonMes, 'mes'], [boutonFoyer, 'foyer']]) {
      bouton.classList.toggle('actif', etat.vue === vue);
      bouton.setAttribute('aria-pressed', etat.vue === vue ? 'true' : 'false');
    }
    verifierPeriode();
    dessinerMois();
    dessinerAgenda();
  }

  // ---------- Actions -----------------------------------------
  function changerVue(vue) {
    if (etat.vue === vue) return;
    etat.vue = vue;
    ecrireReglage('calendrier-vue', vue);
    dessiner();
  }

  function choisirJour(jour) {
    etat.jour = jour;
    etat.repere = jour;
    etat.semaines = SEMAINES_AFFICHEES;
    dessiner();
  }

  function deplacer(sens) {
    etat.repere = etat.replie
      ? ajouterJours(lundiDe(etat.repere), 7 * sens)
      : ajouterMois(premierDuMois(etat.repere), sens);
    // Revenir sur le mois (ou la semaine) du jour choisi le remet en repère.
    const { de, a } = periodeMois();
    if (etat.jour >= de && etat.jour <= a) etat.repere = etat.jour;
    verifierPeriode();
    dessinerMois();
  }

  function basculerReplie() {
    etat.replie = !etat.replie;
    ecrireReglage('calendrier-mois', etat.replie ? 'replie' : 'ouvert');
    etat.repere = etat.jour;
    dessinerMois();
  }

  function ouvrir(o) {
    etat.defilement = window.scrollY;
    aller(o.ev.repetition ? `calendrier/${o.ev.id}/${o.debut}` : `calendrier/${o.ev.id}`);
  }

  async function supprimer(ev) {
    const texte = ev.repetition
      ? `Supprimer « ${ev.titre} » ?\n\nCet événement se répète (${repetition(ev.repetition).court}) : toutes les fois seront supprimées.`
      : `Supprimer « ${ev.titre} » ?`;
    if (!confirm(texte)) return;
    etat.evenements = etat.evenements.filter((x) => x.id !== ev.id);
    dessiner();
    const { error } = await supabase.from('evenements').delete().eq('id', ev.id);
    if (error) {
      message(error.message, 'erreur');
      return rechargerBientot();
    }
    message(`« ${ev.titre} » supprimé`, 'succes');
  }

  // ---------- Chargement et synchro en direct -----------------
  // Les événements sont chargés à partir de la date la plus ancienne
  // affichée (mois en haut ou agenda), avec un mois de marge.
  function debutNecessaire() {
    const { de } = periodeMois();
    const plusTot = [de, etat.jour, aujourdhui()].sort()[0];
    return ajouterJours(plusTot, -31);
  }
  function verifierPeriode() {
    if (etat.charge && etat.chargeDepuis && debutNecessaire() < etat.chargeDepuis) rechargerBientot();
  }

  let minuteur = null;
  function rechargerBientot() {
    clearTimeout(minuteur);
    minuteur = setTimeout(async () => {
      try {
        await chargerEvenements(supabase, debutNecessaire());
        dessiner();
      } catch (e) {
        console.error('Calendrier : rechargement impossible', e);
      }
    }, 300);
  }

  const toutCharger = () => Promise.all([
    chargerEvenements(supabase, debutNecessaire()), chargerMembres(supabase), chargerEnfants(supabase),
  ]);

  const revenir = etat.defilement;
  etat.defilement = 0;
  if (etat.charge) {
    // Déjà en mémoire (retour du formulaire) : affichage immédiat,
    // puis mise à jour en arrière-plan.
    dessiner();
    requestAnimationFrame(() => window.scrollTo(0, revenir));
    toutCharger().then(dessiner).catch((e) => console.error('Calendrier : rechargement impossible', e));
  } else {
    dessinerMois();
    zoneListe.append(h('p', { class: 'chargement' }, 'Chargement…'));
    try {
      await toutCharger();
      dessiner();
    } catch (e) {
      vider(zoneListe);
      zoneListe.append(h('p', { class: 'vide' }, 'Impossible de charger le calendrier. Vérifie ta connexion.'));
      message(e.message, 'erreur');
    }
  }

  const canal = supabase
    .channel('calendrier-agenda')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'evenements' }, rechargerBientot)
    .subscribe((etatCanal) => {
      if (etatCanal === 'CHANNEL_ERROR' || etatCanal === 'TIMED_OUT') {
        console.warn('Calendrier : synchro en direct indisponible', etatCanal);
      }
    });

  // Retour au premier plan (iPhone) : on recharge. Si le jour a
  // changé pendant la nuit, l'agenda repart d'aujourd'hui.
  let jourVu = aujourdhui();
  const auRetour = () => {
    if (document.visibilityState !== 'visible') return;
    if (aujourdhui() !== jourVu) {
      if (etat.jour === jourVu) { etat.jour = aujourdhui(); etat.repere = etat.jour; }
      jourVu = aujourdhui();
      dessiner();
    }
    rechargerBientot();
  };
  document.addEventListener('visibilitychange', auRetour);

  function nettoyer() {
    supabase.removeChannel(canal);
    document.removeEventListener('visibilitychange', auRetour);
    window.removeEventListener('hashchange', nettoyer);
    clearTimeout(minuteur);
    nettoyagePrecedent = null;
  }
  window.addEventListener('hashchange', nettoyer);
  nettoyagePrecedent = nettoyer;
}


// =============================================================
//  ÉCRAN 2 — L'APERÇU D'UN ÉVÉNEMENT (lecture seule)
// =============================================================
//  Ouvert depuis l'agenda et depuis les alertes. « Modifier » ouvre
//  le formulaire ; « Waze » et « Plans » ouvrent l'itinéraire vers le lieu.
async function afficherApercu(zone, contexte, id, dateTouchee) {
  const { supabase } = contexte;
  const moi = contexte.utilisateur.id;

  let ev = etat.evenements.find((e) => e.id === id) || null;
  if (!ev) {
    const { data } = await supabase.from('evenements').select(COLONNES).eq('id', id).maybeSingle();
    ev = data || null;
  }
  if (!ev) {
    zone.append(
      h('div', { class: 'carte' },
        h('p', {}, 'Cet événement n’existe plus (il a peut-être été supprimé sur l’autre téléphone).'),
        h('a', { class: 'bouton large', href: '#/calendrier' }, '‹ Retour au calendrier')));
    return;
  }
  const attentes = [];
  if (!etat.membres.length) attentes.push(chargerMembres(supabase));
  if (!etat.enfants.length) attentes.push(chargerEnfants(supabase));
  try { await Promise.all(attentes); } catch (e) { console.warn('Calendrier : membres ou enfants indisponibles', e); }

  const cat = categorie(ev.categorie);
  // La fois touchée (événement répété) ; sinon la première.
  const debut = dateTouchee && ev.repetition ? dateTouchee : ev.date_debut;
  const fin = ajouterJours(debut, ecartJours(ev.date_debut, ev.date_fin || ev.date_debut));
  const plusieursJours = fin !== debut;

  // ---------- Quand -------------------------------------------
  const titreQuand = plusieursJours
    ? `Du ${dateLongue(debut)} au ${dateLongue(fin)}`
    : majuscule(dateLongue(debut));
  let heures;
  if (ev.journee_entiere) {
    heures = plusieursJours ? `Journée entière · ${ecartJours(debut, fin) + 1} jours` : 'Journée entière';
  } else {
    const hd = heureCourte(ev.heure_debut);
    const hf = heureCourte(ev.heure_fin);
    heures = hf ? `${hd} ${plusieursJours ? '→' : '–'} ${hf}` : hd;
  }

  // ---------- Lignes d'infos ----------------------------------
  const lignes = [];
  const ligne = (icone, nom, valeur) => lignes.push(
    h('div', { class: 'cal-apercu-ligne' },
      h('span', { class: 'cal-apercu-icone', 'aria-hidden': 'true' }, icone),
      h('span', { class: 'cal-apercu-texte' },
        h('span', { class: 'cal-apercu-nom' }, nom),
        h('span', { class: 'cal-apercu-valeur' }, valeur))));

  ligne('👤', 'Pour', nomPersonne(ev.pour_qui, moi));
  const noms = cat.enfants ? nomsEnfants(ev.enfants_ids) : [];
  if (noms.length) ligne('👶', 'Concerne', texteNoms(noms));
  if (ev.categorie === 'anniversaire' && ev.annee_naissance) {
    const age = Number(debut.slice(0, 4)) - ev.annee_naissance;
    if (age > 0) ligne('🎂', 'Âge', ageTexte(age));
  }
  ligne('🔔', 'Rappel', TEXTES_RAPPEL[ev.rappel] || 'Aucun');
  ligne('↻', 'Répétition', ev.repetition
    ? `${phraseRepetition(ev.repetition, ev.date_debut)}${ev.repetition_fin ? ` Jusqu’au ${dateLongue(ev.repetition_fin)}.` : ''}`
    : 'Une seule fois');

  // ---------- Mise en page ------------------------------------
  const versModifier = `#/calendrier/${ev.id}/modifier${dateTouchee ? `/${dateTouchee}` : ''}`;
  const page = h('div', { class: 'cal-apercu' },
    h('div', { class: 'cal-apercu-haut' },
      h('a', { class: 'cal-retour', href: '#/calendrier' }, '‹ Agenda'),
      h('a', {
        class: 'cal-apercu-modifier', href: versModifier,
        // Remplace l'aperçu dans l'historique : « retour » revient à l'agenda.
        onclick: (e) => { e.preventDefault(); location.replace(versModifier); },
      }, 'Modifier')),

    h('div', { class: 'cal-apercu-entete' },
      h('span', { class: 'cal-apercu-rond', 'aria-hidden': 'true' }, cat.icone),
      h('span', {},
        h('span', { class: 'cal-apercu-titre' }, ev.titre),
        h('span', { class: 'cal-pilule' }, cat.nom))),

    h('section', { class: 'carte cal-apercu-carte' },
      h('div', { class: 'cal-apercu-date' }, titreQuand),
      h('div', { class: 'cal-apercu-heures' }, heures)),

    h('section', { class: 'carte cal-apercu-carte cal-apercu-lignes' }, lignes),

    ev.lieu
      ? h('section', { class: 'carte cal-apercu-carte' },
          h('div', { class: 'cal-apercu-nom' }, '📍 Lieu'),
          h('div', { class: 'cal-apercu-valeur cal-apercu-lieu' }, ev.lieu),
          h('div', { class: 'cal-apercu-boutons' },
            h('a', { class: 'bouton principal cal-apercu-bouton', href: lienWaze(ev.lieu), target: '_blank', rel: 'noopener' }, '🚗 Waze'),
            h('a', { class: 'bouton cal-apercu-bouton', href: lienPlans(ev.lieu), target: '_blank', rel: 'noopener' }, '🗺️ Plans')))
      : null,

    ev.notes
      ? h('section', { class: 'carte cal-apercu-carte' },
          h('div', { class: 'cal-apercu-nom' }, '📝 Notes'),
          h('div', { class: 'cal-apercu-valeur cal-apercu-notes' }, ev.notes))
      : null);
  zone.append(page);
}



// =============================================================
//  ÉCRAN 2 — AJOUTER / MODIFIER UN ÉVÉNEMENT
// =============================================================
async function afficherFormulaire(zone, contexte, id, dateTouchee) {
  const { supabase, message } = contexte;
  const moi = contexte.utilisateur.id;

  // L'événement à modifier (en mémoire, sinon dans la base).
  let existant = null;
  if (id) {
    existant = etat.evenements.find((e) => e.id === id) || null;
    if (!existant) {
      const { data } = await supabase.from('evenements').select(COLONNES).eq('id', id).maybeSingle();
      existant = data || null;
    }
    if (!existant) {
      zone.append(
        h('div', { class: 'carte' },
          h('p', {}, 'Cet événement n’existe plus (il a peut-être été supprimé sur l’autre téléphone).'),
          h('a', { class: 'bouton large', href: '#/calendrier' }, '‹ Retour au calendrier'))
      );
      return;
    }
  }
  const attentes = [];
  if (!etat.membres.length) attentes.push(chargerMembres(supabase));
  if (!etat.enfants.length) attentes.push(chargerEnfants(supabase));
  try { await Promise.all(attentes); } catch (e) { console.warn('Calendrier : membres ou enfants indisponibles', e); }

  const depart = existant || {
    titre: '', categorie: 'divers', pour_qui: null, enfants_ids: [],
    journee_entiere: true, date_debut: dateTouchee || aujourdhui(), date_fin: dateTouchee || aujourdhui(),
    heure_debut: null, heure_fin: null, lieu: '', notes: '',
    repetition: null, repetition_fin: null, annee_naissance: null, rappel: null,
  };

  // Valeurs en cours de saisie
  let cat = categorie(depart.categorie).id;
  let pourQui = depart.pour_qui;
  let enfantsChoisis = [...(depart.enfants_ids || [])];
  let journee = !!depart.journee_entiere;
  let dateDebut = depart.date_debut;
  let dateFin = depart.date_fin || depart.date_debut;
  let heureDebut = heureCourte(depart.heure_debut);
  let heureFin = heureCourte(depart.heure_fin);
  let rep = depart.repetition || '';
  let repFin = depart.repetition_fin;
  let rappel = depart.rappel || '';
  let modifie = false;
  // Réglages que la personne a touchés elle-même (les choix
  // proposés d'office par la catégorie ne les écrasent plus).
  let journeeTouchee = !!existant;
  let repTouchee = !!existant;
  let rappelTouche = !!existant;

  // ---------- Titre -------------------------------------------
  const champTitre = h('input', {
    type: 'text', id: 'evenement-titre', maxlength: 120, autocomplete: 'off',
    autocapitalize: 'sentences', enterkeyhint: 'done', placeholder: 'Ex. : Dentiste, anniversaire de Mamie…',
  });
  champTitre.value = depart.titre;
  champTitre.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); champTitre.blur(); } });

  // ---------- Catégorie ---------------------------------------
  const choixCategorie = h('select', { id: 'evenement-categorie' },
    CATEGORIES.map((c) => h('option', { value: c.id }, `${c.icone} ${c.nom}`)));
  choixCategorie.value = cat;
  choixCategorie.addEventListener('change', () => {
    cat = choixCategorie.value;
    const c = categorie(cat);
    // Choix proposés d'office (seulement si la personne n'y a pas touché).
    if (!journeeTouchee) {
      journee = !c.heure;
      if (!journee && !heureDebut) heureDebut = prochaineHeurePleine();
    }
    if (!repTouchee) rep = cat === 'anniversaire' ? 'annee' : '';
    ajusterRappel();
    dessinerTout();
  });

  // ---------- Pour qui ----------------------------------------
  const zonePersonnes = h('div', { class: 'cal-segments', role: 'group', 'aria-label': 'Pour qui' });
  function dessinerPersonnes() {
    vider(zonePersonnes);
    const choix = [...personnes(moi).map((m) => m.user_id), null];
    zonePersonnes.style.setProperty('--colonnes', String(choix.length));
    for (const idPersonne of choix) {
      const actif = (pourQui || null) === idPersonne;
      zonePersonnes.append(h('button', {
        type: 'button',
        class: `cal-segment${actif ? ' actif' : ''}`,
        'aria-pressed': actif ? 'true' : 'false',
        onclick: () => { pourQui = idPersonne; modifie = true; dessinerPersonnes(); dessinerRappel(); },
      }, nomPersonne(idPersonne, moi)));
    }
  }

  // ---------- Concerne (enfants) ------------------------------
  const blocEnfants = h('div', { class: 'cal-bloc-enfants' });
  function dessinerEnfants() {
    vider(blocEnfants);
    if (!categorie(cat).enfants || !etat.enfants.length) return;
    blocEnfants.append(
      h('label', {}, 'Concerne (facultatif)'),
      h('div', { class: 'cal-enfants', role: 'group', 'aria-label': 'Concerne' },
        etat.enfants.map((e) => {
          const actif = enfantsChoisis.includes(e.id);
          return h('button', {
            type: 'button',
            class: `cal-enfant${actif ? ' actif' : ''}`,
            'aria-pressed': actif ? 'true' : 'false',
            onclick: () => {
              enfantsChoisis = actif ? enfantsChoisis.filter((x) => x !== e.id) : [...enfantsChoisis, e.id];
              modifie = true;
              dessinerEnfants();
            },
          }, e.prenom);
        }))
    );
  }

  // ---------- Quand -------------------------------------------
  const caseJournee = h('input', { type: 'checkbox', id: 'evenement-journee' });
  const champDateDebut = h('input', { type: 'date', id: 'evenement-debut', class: 'cal-champ-date', 'aria-label': 'Date de début' });
  const champDateFin = h('input', { type: 'date', id: 'evenement-fin', class: 'cal-champ-date', 'aria-label': 'Date de fin' });
  const champHeureDebut = h('input', { type: 'time', id: 'evenement-heure-debut', class: 'cal-champ-heure', 'aria-label': 'Heure de début' });
  const champHeureFin = h('input', { type: 'time', id: 'evenement-heure-fin', class: 'cal-champ-heure', 'aria-label': 'Heure de fin (facultative)' });
  const aideQuand = h('div', { class: 'cal-aide-quand' });
  const grilleQuand = h('div', { class: 'cal-quand' },
    h('span', { class: 'cal-quand-nom' }, 'Début'), champDateDebut, champHeureDebut,
    h('span', { class: 'cal-quand-nom' }, 'Fin'), champDateFin, champHeureFin);

  for (const champ of [champDateDebut, champDateFin]) {
    champ.addEventListener('click', () => {
      // Sur ordinateur, ouvre le calendrier d'un clic.
      try { if (champ.showPicker) champ.showPicker(); } catch (e) { /* sans importance */ }
    });
  }

  caseJournee.addEventListener('change', () => {
    journee = caseJournee.checked;
    journeeTouchee = true;
    if (!journee && !heureDebut) heureDebut = prochaineHeurePleine();
    ajusterRappel();
    dessinerQuand();
  });

  champDateDebut.addEventListener('change', () => {
    if (!dateValide(champDateDebut.value)) return;
    // La fin suit le début (même durée), comme dans Apple Calendrier.
    const duree = Math.max(0, ecartJours(dateDebut, dateFin));
    dateDebut = champDateDebut.value;
    dateFin = ajouterJours(dateDebut, duree);
    dessinerQuand();
    dessinerRepetition();
  });
  champDateFin.addEventListener('change', () => {
    if (!dateValide(champDateFin.value)) return;
    dateFin = champDateFin.value < dateDebut ? dateDebut : champDateFin.value;
    if (champDateFin.value < dateDebut) message('La fin ne peut pas être avant le début.');
    dessinerQuand();
  });
  champHeureDebut.addEventListener('change', () => {
    if (!heureValide(champHeureDebut.value)) { champHeureDebut.value = heureDebut; return; }
    // L'heure de fin suit (même durée) si elle est remplie.
    if (heureFin && heureDebut && dateFin === dateDebut) {
      const duree = enMinutes(heureFin) - enMinutes(heureDebut);
      const fin = enMinutes(champHeureDebut.value) + duree;
      heureFin = duree > 0 && fin < 24 * 60 ? depuisMinutes(fin) : '';
    }
    heureDebut = champHeureDebut.value;
    dessinerQuand();
  });
  champHeureFin.addEventListener('change', () => {
    heureFin = heureValide(champHeureFin.value) ? champHeureFin.value : '';
    dessinerQuand();
  });

  function dessinerQuand() {
    caseJournee.checked = journee;
    champDateDebut.value = dateDebut;
    champDateFin.value = dateFin;
    champHeureDebut.value = heureDebut;
    champHeureFin.value = heureFin;
    grilleQuand.classList.toggle('journee', journee);
    champHeureDebut.hidden = journee;
    champHeureFin.hidden = journee;

    vider(aideQuand);
    const nbJours = ecartJours(dateDebut, dateFin) + 1;
    const morceaux = [];
    if (nbJours > 1) morceaux.push(h('span', {}, `${nbJours} jours`));
    if (!journee && !heureFin) morceaux.push(h('span', {}, 'Heure de fin facultative'));
    if (!journee && heureFin) {
      morceaux.push(h('button', {
        type: 'button', class: 'cal-lien',
        onclick: () => { heureFin = ''; modifie = true; dessinerQuand(); },
      }, 'Retirer l’heure de fin'));
    }
    morceaux.forEach((m, i) => {
      if (i) aideQuand.append(h('span', { class: 'cal-aide-point', 'aria-hidden': 'true' }, '·'));
      aideQuand.append(m);
    });
  }

  // ---------- Répéter -----------------------------------------
  const choixRepetition = h('select', { id: 'evenement-repetition' },
    REPETITIONS.map((r) => h('option', { value: r.id }, r.nom)));
  const zoneRepetition = h('div', { class: 'cal-repetition' });
  choixRepetition.addEventListener('change', () => {
    rep = choixRepetition.value;
    repTouchee = true;
    dessinerRepetition();
  });

  const puceSansFin = h('button', {
    type: 'button', class: 'cal-puce',
    onclick: () => { repFin = null; modifie = true; dessinerRepetition(); },
  }, 'Sans fin');
  const texteJusquau = h('span', {});
  const champJusquau = h('input', { type: 'date', class: 'cal-champ-cache', 'aria-label': 'Répéter jusqu’au' });
  const puceJusquau = h('label', { class: 'cal-puce cal-puce-date' }, texteJusquau, champJusquau);
  champJusquau.addEventListener('click', () => {
    try { if (champJusquau.showPicker) champJusquau.showPicker(); } catch (e) { /* sans importance */ }
  });
  champJusquau.addEventListener('change', () => {
    if (!dateValide(champJusquau.value)) return;
    if (champJusquau.value < dateDebut) {
      message('La répétition doit s’arrêter après le premier jour.');
      champJusquau.value = repFin || '';
      return;
    }
    repFin = champJusquau.value;
    modifie = true;
    dessinerRepetition();
  });

  // Année de naissance (anniversaires)
  const champAnnee = h('input', {
    type: 'text', id: 'evenement-annee', inputmode: 'numeric', maxlength: 4,
    autocomplete: 'off', placeholder: 'Ex. : 1990',
  });
  champAnnee.value = depart.annee_naissance ? String(depart.annee_naissance) : '';
  const texteAge = h('span', { class: 'cal-age' });
  champAnnee.addEventListener('input', () => {
    champAnnee.value = champAnnee.value.replace(/\D/g, '').slice(0, 4);
    dessinerAge();
  });
  const blocAnnee = h('div', { class: 'cal-bloc-annee' },
    h('label', { for: 'evenement-annee' }, 'Année de naissance (facultatif)'),
    h('div', { class: 'cal-ligne-annee' }, champAnnee, texteAge));

  /** L'âge à la prochaine fois (ou ce jour-là si c'est aujourd'hui). */
  function dessinerAge() {
    const annee = Number(champAnnee.value);
    texteAge.textContent = '';
    if (champAnnee.value.length !== 4 || !dateValide(dateDebut)) return;
    const ev = { date_debut: dateDebut, date_fin: dateDebut, repetition: rep || null, repetition_fin: repFin };
    const prochaine = occurrences(ev, aujourdhui(), ajouterJours(aujourdhui(), 400))[0];
    const quand = prochaine ? prochaine.debut : dateDebut;
    const age = Number(quand.slice(0, 4)) - annee;
    if (annee > Number(dateDebut.slice(0, 4))) texteAge.textContent = 'Année après la date choisie';
    else if (age > 0) texteAge.textContent = `→ ${ageTexte(age)} le ${dateCourte(quand)}`;
  }

  const aideRepetition = h('p', { class: 'cal-aide' });
  const boutonArreter = h('button', { type: 'button', class: 'bouton discret large cal-arreter' });

  function dessinerRepetition() {
    choixRepetition.value = rep;
    vider(zoneRepetition);
    if (rep) {
      aideRepetition.textContent = phraseRepetition(rep, dateDebut);
      const autre = !!repFin;
      puceSansFin.classList.toggle('actif', !autre);
      puceSansFin.setAttribute('aria-pressed', autre ? 'false' : 'true');
      puceJusquau.classList.toggle('actif', autre);
      texteJusquau.textContent = autre ? `Jusqu’au ${dateCourte(repFin)}` : '📅 Jusqu’au…';
      champJusquau.value = repFin || '';
      zoneRepetition.append(
        aideRepetition,
        h('div', { class: 'cal-puces-fin' }, puceSansFin, puceJusquau));
    }
    // Arrêter un événement répété à partir de la fois touchée.
    if (existant && existant.repetition && dateTouchee && dateTouchee > existant.date_debut) {
      const d = lireDate(dateTouchee);
      const annee = d.getFullYear() !== new Date().getFullYear() ? ` ${d.getFullYear()}` : '';
      boutonArreter.textContent = `⏹ Arrêter à partir du ${d.getDate() === 1 ? '1er' : d.getDate()} ${MOIS[d.getMonth()]}${annee}`;
      zoneRepetition.append(boutonArreter);
    }
    if (cat === 'anniversaire') zoneRepetition.append(blocAnnee);
    dessinerAge();
  }

  boutonArreter.addEventListener('click', async () => {
    if (modifie && !confirm('Tes autres modifications ne seront pas enregistrées. Continuer ?')) return;
    if (!confirm(`Arrêter « ${existant.titre} » à partir du ${dateCourte(dateTouchee)} ?\n\n` +
      'Les fois précédentes restent dans le calendrier ; celle-ci et les suivantes disparaissent.')) return;
    const veille = ajouterJours(dateTouchee, -1);
    const { data, error } = await supabase.from('evenements')
      .update({ repetition_fin: veille }).eq('id', existant.id).select(COLONNES).single();
    if (error) return message(`Impossible d’enregistrer : ${error.message}`, 'erreur');
    memoriser(data);
    modifie = false;
    message(`Répétition arrêtée à partir du ${dateCourte(dateTouchee)}`, 'succes');
    quitter();
  });

  // ---------- Rappel (alerte envoyée avant l'événement) --------
  //  Une journée entière n'a pas d'heure : seule « La veille au soir »
  //  est possible. Le rappel est envoyé aux personnes concernées
  //  (voir 05d-alertes-reglages.sql).
  const RAPPELS_AVEC_HEURE = [
    { id: '', nom: 'Aucun' },
    { id: '15min', nom: '15 minutes avant' },
    { id: '1h', nom: '1 heure avant' },
    { id: 'veille', nom: 'La veille au soir' },
  ];
  const RAPPELS_JOURNEE = RAPPELS_AVEC_HEURE.filter((r) => r.id === '' || r.id === 'veille');

  const choixRappel = h('select', { id: 'evenement-rappel' });
  const aideRappel = h('p', { class: 'cal-aide' });
  choixRappel.addEventListener('change', () => {
    rappel = choixRappel.value;
    rappelTouche = true;
    dessinerRappel();
  });

  /** Rappel proposé d'office (seulement si la personne n'y a pas touché) :
   *  1 heure avant pour les catégories « avec heure » (rendez-vous, sortie). */
  function ajusterRappel() {
    if (!rappelTouche) rappel = !journee && categorie(cat).heure ? '1h' : '';
    dessinerRappel();
  }

  function destinatairesRappel() {
    if (!pourQui) return etat.membres.length > 2 ? 'tout le monde' : 'vous deux';
    return pourQui === moi ? 'toi' : nomPersonne(pourQui, moi);
  }

  function dessinerRappel() {
    // Une journée entière n'a pas de « 15 minutes avant » : retour à « Aucun ».
    if (journee && (rappel === '15min' || rappel === '1h')) rappel = '';
    const choix = journee ? RAPPELS_JOURNEE : RAPPELS_AVEC_HEURE;
    vider(choixRappel);
    for (const r of choix) choixRappel.append(h('option', { value: r.id }, r.nom));
    choixRappel.value = rappel;
    aideRappel.textContent = rappel
      ? `Alerte envoyée à : ${destinatairesRappel()}. Les alertes doivent être activées (Mon compte › 🔔 Alertes).`
      : '';
    aideRappel.hidden = !rappel;
  }

  // ---------- Lieu + notes ------------------------------------
  const champLieu = h('input', {
    type: 'text', id: 'evenement-lieu', maxlength: 200, autocomplete: 'off',
    autocapitalize: 'sentences', enterkeyhint: 'done', placeholder: 'Adresse, cabinet, salle…',
  });
  champLieu.value = depart.lieu || '';
  champLieu.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') { ev.preventDefault(); champLieu.blur(); }
    if (ev.key === 'Escape') fermerPropositions();
  });

  // Propositions : d'abord les lieux déjà utilisés, puis les adresses (Photon).
  const zonePropositions = h('div', { class: 'cal-propositions', hidden: true });
  const noteLieu = h('p', { class: 'petit cal-note-lieu' },
    'Les lieux déjà utilisés viennent de tes événements. Les adresses viennent d’un service extérieur (à partir de 3 lettres).');
  let minuteurAdresses = null;
  let requeteAdresses = null;
  let numeroRecherche = 0;

  function fermerPropositions() {
    zonePropositions.hidden = true;
    clearTimeout(minuteurAdresses);
    if (requeteAdresses) requeteAdresses.abort();
    numeroRecherche += 1;
  }

  /** Lieux déjà utilisés dans les événements chargés (le plus récent d'abord). */
  function lieuxUtilises(texte) {
    const vus = new Set();
    const liste = [];
    const tries = [...etat.evenements].sort((a, b) => String(b.cree_le || '').localeCompare(String(a.cree_le || '')));
    for (const e of tries) {
      const lieu = (e.lieu || '').trim();
      if (!lieu || vus.has(lieu.toLowerCase())) continue;
      vus.add(lieu.toLowerCase());
      if (texte && !lieu.toLowerCase().includes(texte.toLowerCase())) continue;
      liste.push(lieu);
    }
    return liste.slice(0, 4);
  }

  function choisirLieu(valeur) {
    champLieu.value = valeur;
    modifie = true;
    fermerPropositions();
  }

  function dessinerPropositions(texte, adresses, attribution) {
    vider(zonePropositions);
    const dejaUtilises = lieuxUtilises(texte);
    const ligneChoix = (icone, titre, detail, valeur) => h('button', {
      type: 'button', class: 'cal-proposition',
      // pointerdown : le champ ne perd pas le focus avant le choix
      onpointerdown: (e) => e.preventDefault(),
      onclick: () => choisirLieu(valeur),
    }, h('span', { class: 'cal-proposition-icone', 'aria-hidden': 'true' }, icone),
    h('span', { class: 'cal-proposition-texte' },
      h('span', { class: 'cal-proposition-titre' }, titre),
      detail ? h('span', { class: 'cal-proposition-detail' }, detail) : null));
    if (dejaUtilises.length) {
      zonePropositions.append(h('div', { class: 'cal-proposition-section' }, 'Déjà utilisés'),
        ...dejaUtilises.map((lieu) => {
          const [nom, ...reste] = lieu.split(' · ');
          return ligneChoix('🕘', nom, reste.join(' · '), lieu);
        }));
    }
    if (adresses.length) {
      zonePropositions.append(h('div', { class: 'cal-proposition-section' }, 'Adresses'),
        ...adresses.map((a) => ligneChoix('📍', a.titre, a.detail, a.valeur)));
    }
    if (attribution) zonePropositions.append(h('div', { class: 'cal-proposition-attribution' }, 'Adresses © OpenStreetMap'));
    zonePropositions.hidden = !dejaUtilises.length && !adresses.length;
  }

  async function chercherAdresses(texte) {
    const numero = ++numeroRecherche;
    if (requeteAdresses) requeteAdresses.abort();
    requeteAdresses = new AbortController();
    try {
      const url = `${ADRESSES_URL}?q=${encodeURIComponent(texte)}&limit=10&lang=fr&lat=${ADRESSES_CENTRE.lat}&lon=${ADRESSES_CENTRE.lon}`;
      const reponse = await fetch(url, { signal: requeteAdresses.signal });
      if (!reponse.ok) throw new Error(`HTTP ${reponse.status}`);
      const donnees = await reponse.json();
      if (numero !== numeroRecherche || document.activeElement !== champLieu) return;
      const vus = new Set();
      const adresses = (donnees.features || []).map(lireAdresse).filter((a) => {
        if (!a || vus.has(a.valeur)) return false;
        vus.add(a.valeur);
        return true;
      });
      // La Belgique d'abord (l'ordre de Photon est gardé dans chaque groupe).
      adresses.sort((a, b) => (b.pays === 'BE') - (a.pays === 'BE'));
      dessinerPropositions(texte, adresses.slice(0, 5), true);
    } catch (e) {
      // Service indisponible ou hors connexion : les lieux déjà utilisés restent proposés.
      if (e.name !== 'AbortError') console.warn('Calendrier : recherche d’adresses indisponible', e);
    }
  }

  function majPropositions() {
    const texte = champLieu.value.trim();
    clearTimeout(minuteurAdresses);
    dessinerPropositions(texte, [], false);
    if (texte.length >= ADRESSES_MIN_LETTRES) {
      minuteurAdresses = setTimeout(() => chercherAdresses(texte), 300);
    } else {
      if (requeteAdresses) requeteAdresses.abort();
      numeroRecherche += 1;
    }
  }
  champLieu.addEventListener('input', majPropositions);
  champLieu.addEventListener('focus', majPropositions);
  champLieu.addEventListener('blur', () => setTimeout(fermerPropositions, 150));

  const champNotes = h('textarea', { id: 'evenement-notes', rows: 2, maxlength: 2000, placeholder: 'Précisions, documents à prendre…' });
  champNotes.value = depart.notes || '';
  const ajusterNotes = () => {
    champNotes.style.height = 'auto';
    champNotes.style.height = `${champNotes.scrollHeight + 2}px`;
  };
  champNotes.addEventListener('input', ajusterNotes);
  requestAnimationFrame(ajusterNotes);

  function dessinerTout() {
    choixCategorie.value = cat;
    dessinerEnfants();
    dessinerQuand();
    dessinerRepetition();
    dessinerRappel();
  }

  // ---------- Enregistrer / annuler ---------------------------
  const boutonEnregistrer = h('button', { type: 'button', class: 'bouton principal' }, existant ? 'Enregistrer' : 'Ajouter');
  const boutonAnnuler = h('button', { type: 'button', class: 'bouton' }, 'Annuler');
  // Événement existant : on revient à son aperçu ; sinon à l'agenda.
  const versApercu = () => aller(`calendrier/${existant.id}${dateTouchee ? `/${dateTouchee}` : ''}`, true);
  const quitter = () => (existant ? versApercu() : aller('calendrier', true));

  boutonAnnuler.addEventListener('click', () => {
    if (modifie && !confirm('Abandonner les modifications ?')) return;
    quitter();
  });

  boutonEnregistrer.addEventListener('click', async () => {
    const titre = champTitre.value.trim();
    if (!titre) {
      message('Écris le nom de l’événement.', 'erreur');
      champTitre.focus();
      return;
    }
    if (!journee && !heureValide(heureDebut)) return message('Choisis l’heure de début.', 'erreur');
    if (!journee && heureFin && dateFin === dateDebut && enMinutes(heureFin) <= enMinutes(heureDebut)) {
      return message('L’heure de fin doit être après l’heure de début.', 'erreur');
    }
    if (rep && repFin && repFin < dateDebut) {
      return message('La répétition doit s’arrêter après le premier jour.', 'erreur');
    }
    let annee = null;
    if (cat === 'anniversaire' && champAnnee.value) {
      annee = Number(champAnnee.value);
      if (champAnnee.value.length !== 4 || annee < 1900 || annee > Number(dateDebut.slice(0, 4))) {
        return message('Année de naissance : 4 chiffres, au plus tard l’année de la date choisie.', 'erreur');
      }
    }
    const donnees = {
      titre,
      categorie: cat,
      pour_qui: pourQui || null,
      enfants_ids: categorie(cat).enfants ? enfantsChoisis.filter((x) => etat.enfants.some((e) => e.id === x)) : [],
      journee_entiere: journee,
      date_debut: dateDebut,
      date_fin: dateFin,
      heure_debut: journee ? null : heureDebut,
      heure_fin: journee || !heureFin ? null : heureFin,
      lieu: champLieu.value.trim(),
      notes: champNotes.value.trim(),
      repetition: rep || null,
      repetition_fin: rep ? repFin : null,
      annee_naissance: annee,
      rappel: rappel || null,
    };

    boutonEnregistrer.disabled = true;
    boutonEnregistrer.textContent = 'Enregistrement…';
    const requete = existant
      ? supabase.from('evenements').update(donnees).eq('id', existant.id)
      : supabase.from('evenements').insert(donnees);
    const { data, error } = await requete.select(COLONNES).single();
    if (error) {
      boutonEnregistrer.disabled = false;
      boutonEnregistrer.textContent = existant ? 'Enregistrer' : 'Ajouter';
      return message(`Impossible d’enregistrer : ${error.message}`, 'erreur');
    }
    memoriser(data);
    modifie = false;
    // Nouvel événement en dehors des jours affichés : l'agenda y va.
    // (Formulaire ouvert directement, sans passer par l'agenda : on part d'aujourd'hui.)
    if (!etat.jour) { etat.jour = aujourdhui(); etat.repere = etat.jour; }
    if (!existant && (data.date_debut < etat.jour || data.date_debut > ajouterJours(etat.jour, etat.semaines * 7 - 1))) {
      etat.jour = data.date_debut;
      etat.repere = data.date_debut;
      etat.semaines = SEMAINES_AFFICHEES;
      etat.defilement = 0;
    }
    message(existant ? 'Événement enregistré ✅' : 'Événement ajouté ✅', 'succes');
    quitter();
  });

  async function supprimerEvenement() {
    const texte = existant.repetition
      ? `Supprimer « ${existant.titre} » ?\n\nCet événement se répète (${repetition(existant.repetition).court}) : toutes les fois seront supprimées.`
      : `Supprimer « ${existant.titre} » ?`;
    if (!confirm(texte)) return;
    const { error } = await supabase.from('evenements').delete().eq('id', existant.id);
    if (error) return message(error.message, 'erreur');
    etat.evenements = etat.evenements.filter((e) => e.id !== existant.id);
    message(`« ${existant.titre} » supprimé`, 'succes');
    aller('calendrier', true);
  }

  // ---------- Mise en page ------------------------------------
  const formulaire = h('div', { class: 'cal-formulaire' },
    h('a', {
      class: 'cal-retour',
      href: existant ? `#/calendrier/${existant.id}${dateTouchee ? `/${dateTouchee}` : ''}` : '#/calendrier',
    }, existant ? '‹ Aperçu' : '‹ Calendrier'),
    h('h2', { class: 'cal-formulaire-titre' }, existant ? 'Modifier l’événement' : 'Nouvel événement'),
    existant && existant.repetition
      ? h('p', { class: 'cal-info-serie' },
          `↻ Cet événement se répète (${repetition(existant.repetition).court}) : les dates ci-dessous sont celles de la première fois, et les modifications valent pour toutes les fois.`)
      : null,

    h('section', { class: 'carte cal-carte cal-champs' },
      h('label', { for: 'evenement-titre' }, 'Titre'),
      champTitre,
      h('label', { for: 'evenement-categorie' }, 'Catégorie'),
      choixCategorie,
      h('label', {}, 'Pour qui'),
      zonePersonnes,
      blocEnfants
    ),

    h('section', { class: 'carte cal-carte cal-champs' },
      h('label', { class: 'cal-case-option', for: 'evenement-journee' }, caseJournee, h('span', {}, 'Journée entière')),
      grilleQuand,
      aideQuand
    ),

    h('section', { class: 'carte cal-carte cal-champs' },
      h('label', { for: 'evenement-repetition' }, 'Répéter'),
      choixRepetition,
      zoneRepetition
    ),

    h('section', { class: 'carte cal-carte cal-champs' },
      h('label', { for: 'evenement-rappel' }, 'Rappel'),
      choixRappel,
      aideRappel
    ),

    h('section', { class: 'carte cal-carte cal-champs' },
      h('label', { for: 'evenement-lieu' }, 'Lieu'),
      champLieu,
      zonePropositions,
      noteLieu,
      h('label', { for: 'evenement-notes' }, 'Notes'),
      champNotes
    ),

    existant
      ? h('button', { type: 'button', class: 'bouton discret large cal-supprimer', onclick: supprimerEvenement }, '🗑️ Supprimer l’événement')
      : null,

    h('div', { class: 'cal-barre-bas' }, boutonAnnuler, boutonEnregistrer)
  );
  formulaire.addEventListener('input', () => { modifie = true; });
  formulaire.addEventListener('change', () => { modifie = true; });

  dessinerPersonnes();
  dessinerTout();
  zone.append(formulaire);
  if (!existant) champTitre.focus();
}
