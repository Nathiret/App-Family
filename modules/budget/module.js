// =============================================================
//  MODULE « BUDGET »
// =============================================================
//  - Dépenses et revenus : montant, catégorie, date, payé par,
//    « Concerne : … » (enfants) et note facultative
//  - Vue du mois : Revenus − Dépenses = Reste
//  - Barres par catégorie, avec plafond facultatif (orange à
//    80 %, rouge au-delà) ; toucher une catégorie = ne voir qu'elle
//  - Filtre « 👶 Enfants » : total par enfant
//  - Liste par jour : toucher = modifier ; glisser à gauche =
//    Modifier / Supprimer
//  - Mise à jour en direct sur les deux téléphones
//
//  Écrans, selon l'adresse :
//    #/budget            le mois
//    #/budget/nouvelle   ajouter une dépense ou un revenu
//    #/budget/<id>       modifier une dépense ou un revenu
//    #/budget/plafonds   régler les plafonds par catégorie
//
//  Base de données : tables « depenses » et « plafonds_budget »
//  (script supabase/06-budget.sql). Les récurrents (loyer,
//  abonnements, salaire…) arrivent à l'étape 6.3.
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
// enregistré dans la base) ; le nom, le nom court (affiché sous
// l'icône dans la saisie) et l'icône peuvent changer.
// Ajouter une catégorie = ajouter une ligne ici (rien à faire
// dans la base). L'id : minuscules, chiffres et tirets.
export const CATEGORIES_DEPENSES = [
  { id: 'courses', icone: '🛒', nom: 'Courses' },
  { id: 'logement', icone: '🏠', nom: 'Logement' },
  { id: 'energie', icone: '⚡', nom: 'Énergie et eau', court: 'Énergie, eau' },
  { id: 'telecom', icone: '📱', nom: 'Télécom et abonnements', court: 'Télécom, abos' },
  { id: 'assurances', icone: '🛡️', nom: 'Assurances' },
  { id: 'transport', icone: '🚗', nom: 'Voiture et transports', court: 'Voiture, transports' },
  { id: 'sante', icone: '🩺', nom: 'Santé' },
  { id: 'enfants', icone: '🧸', nom: 'Enfants' },
  { id: 'vetements', icone: '👕', nom: 'Vêtements' },
  { id: 'sorties', icone: '🍽️', nom: 'Restos et sorties', court: 'Restos, sorties' },
  { id: 'loisirs', icone: '🏖️', nom: 'Vacances et loisirs', court: 'Vacances, loisirs' },
  { id: 'cadeaux', icone: '🎁', nom: 'Cadeaux' },
  { id: 'maison', icone: '🔧', nom: 'Maison et travaux', court: 'Maison, travaux' },
  { id: 'impots', icone: '📄', nom: 'Impôts et administratif', court: 'Impôts, admin.' },
  { id: 'epargne', icone: '🐷', nom: 'Épargne' },
  { id: 'divers', icone: '📦', nom: 'Divers' },
];
export const CATEGORIES_REVENUS = [
  { id: 'salaire', icone: '💼', nom: 'Salaire' },
  { id: 'allocations', icone: '👶', nom: 'Allocations familiales', court: 'Allocations' },
  { id: 'remboursements', icone: '↩️', nom: 'Remboursements' },
  { id: 'autres-revenus', icone: '💶', nom: 'Autres revenus' },
];

// Texte pour « payé par » vide.
const TEXTE_COMMUN = 'Compte commun';

// Plafond : la barre passe à l'orange à partir de 80 %.
const PLAFOND_ALERTE = 0.8;

// Nombre de catégories montrées dans « Dépenses par catégorie »
// avant le bouton « Voir les … autres » (celles qui approchent de
// leur plafond sont toujours montrées).
const CATEGORIES_VISIBLES = 5;

// Les catégories les plus utilisées sur les 92 derniers jours
// sont proposées en premier dans la saisie.
const JOURS_CATEGORIES_FREQUENTES = 92;

// Montant le plus grand accepté (6 chiffres avant la virgule).
const CHIFFRES_MAX = 6;
const MONTANT_MAX_CENTIMES = 99999999;   // 999 999,99 €

const NOTE_MAX = 500;

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet',
  'août', 'septembre', 'octobre', 'novembre', 'décembre'];


// -------------------------------------------------------------
//  Dates (toujours à l'heure de l'iPhone, jamais en UTC)
// -------------------------------------------------------------
const deux = (n) => String(n).padStart(2, '0');

/** Date → texte « 2026-12-19 » (format de la base). */
function versTexte(d) {
  return `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`;
}
/** Texte « 2026-12-19 » → date (à midi, pour éviter les soucis d'heure d'été). */
function lireDate(texte) {
  const [a, m, j] = texte.split('-').map(Number);
  return new Date(a, m - 1, j, 12);
}
function ajouterJours(texte, n) {
  const d = lireDate(texte);
  d.setDate(d.getDate() + n);
  return versTexte(d);
}
const aujourdhui = () => versTexte(new Date());
const dateValide = (texte) => /^\d{4}-\d{2}-\d{2}$/.test(texte || '') && !Number.isNaN(lireDate(texte).getTime());

// Les mois s'écrivent « 2026-12 ».
const moisDe = (texte) => texte.slice(0, 7);
const moisActuel = () => moisDe(aujourdhui());
function ajouterMois(mois, n) {
  const [a, m] = mois.split('-').map(Number);
  const d = new Date(a, m - 1 + n, 1, 12);
  return `${d.getFullYear()}-${deux(d.getMonth() + 1)}`;
}
const premierJour = (mois) => `${mois}-01`;
function dernierJour(mois) {
  const [a, m] = mois.split('-').map(Number);
  return versTexte(new Date(a, m, 0, 12));
}
function ecartMois(de, a) {
  const [y1, m1] = de.split('-').map(Number);
  const [y2, m2] = a.split('-').map(Number);
  return (y2 - y1) * 12 + (m2 - m1);
}
const majuscule = (texte) => texte.charAt(0).toUpperCase() + texte.slice(1);

/** « Décembre 2026 » */
function nomMois(mois) {
  const [a, m] = mois.split('-').map(Number);
  return `${majuscule(MOIS[m - 1])} ${a}`;
}
/** « décembre » (avec l'année si ce n'est pas cette année) */
function nomMoisCourt(mois) {
  const [a, m] = mois.split('-').map(Number);
  return a === new Date().getFullYear() ? MOIS[m - 1] : `${MOIS[m - 1]} ${a}`;
}
/** « Ce mois-ci », « Le mois dernier », « Dans 3 mois »… */
function texteMoisRelatif(mois) {
  const n = ecartMois(moisActuel(), mois);
  if (n === 0) return 'Ce mois-ci';
  if (n === -1) return 'Le mois dernier';
  if (n === 1) return 'Le mois prochain';
  return n < 0 ? `Il y a ${-n} mois` : `Dans ${n} mois`;
}

/** « jeu. 10 déc. » (avec l'année si ce n'est pas cette année). */
function dateCourte(texte) {
  const d = lireDate(texte);
  const options = { weekday: 'short', day: 'numeric', month: 'short' };
  if (d.getFullYear() !== new Date().getFullYear()) options.year = 'numeric';
  return d.toLocaleDateString('fr-BE', options);
}
/** Titre d'un jour de la liste : « Aujourd'hui · samedi 19 décembre » */
function titreJour(texte) {
  const long = lireDate(texte).toLocaleDateString('fr-BE', { weekday: 'long', day: 'numeric', month: 'long' });
  const auj = aujourdhui();
  if (texte === auj) return `Aujourd’hui · ${long}`;
  if (texte === ajouterJours(auj, -1)) return `Hier · ${long}`;
  if (texte === ajouterJours(auj, 1)) return `Demain · ${long}`;
  return majuscule(long);
}


// -------------------------------------------------------------
//  Montants (calculés en centimes pour éviter les erreurs
//  d'arrondi : 0,10 + 0,20 = 0,30 exactement)
// -------------------------------------------------------------
const FORMAT_EUROS = new Intl.NumberFormat('fr-BE', {
  style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2,
});
const FORMAT_EUROS_ROND = new Intl.NumberFormat('fr-BE', {
  style: 'currency', currency: 'EUR', minimumFractionDigits: 0, maximumFractionDigits: 0,
});
const enCentimes = (montant) => Math.round(Number(montant) * 100);

/** 123456 → « 1 234,56 € » ; négatif → « −1 234,56 € ». */
function euros(centimes, signe = '') {
  const texte = FORMAT_EUROS.format(Math.abs(centimes) / 100);
  if (centimes < 0) return `−${texte}`;
  return `${signe}${texte}`;
}
/** Sans les centimes quand le montant est rond : « 300 € ». */
function eurosCourt(centimes) {
  return centimes % 100 === 0 ? FORMAT_EUROS_ROND.format(centimes / 100) : euros(centimes);
}
/** « 300 », « 250,5 », « 1 250,50 € » → centimes (NaN si illisible). */
function lireMontant(texte) {
  const propre = String(texte || '').replace(/[\s\u00a0\u202f€]/g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(propre)) return NaN;
  return Math.round(parseFloat(propre) * 100);
}
/** Centimes → texte du champ plafond : « 300 », « 250,50 ». */
function texteChamp(centimes) {
  return centimes % 100 === 0 ? String(centimes / 100) : (centimes / 100).toFixed(2).replace('.', ',');
}
const somme = (lignes) => lignes.reduce((t, l) => t + enCentimes(l.montant), 0);


// -------------------------------------------------------------
//  Petits outils
// -------------------------------------------------------------
const COLONNES = 'id, sens, montant, categorie, jour, paye_par, note, enfants_ids, charge_id, echeance, ignoree, cree_par, cree_le';

const pluriel = (n, un, plusieurs) => `${n} ${n > 1 ? plusieurs : un}`;
const categoriesDe = (sens) => (sens === 'revenu' ? CATEGORIES_REVENUS : CATEGORIES_DEPENSES);
function categorie(id) {
  return CATEGORIES_DEPENSES.find((c) => c.id === id)
    || CATEGORIES_REVENUS.find((c) => c.id === id)
    || { id, icone: '📦', nom: id || 'Sans catégorie' };
}
const nomCourt = (c) => c.court || c.nom;

// Ordre de la liste : jour le plus récent d'abord, puis dernier ajout.
const trierLignes = (a, b) =>
  String(b.jour).localeCompare(String(a.jour)) || String(b.cree_le).localeCompare(String(a.cree_le));

function chargerStyle() {
  if (document.querySelector('link[data-module="budget"]')) return;
  document.head.append(h('link', { rel: 'stylesheet', href: 'modules/budget/style.css', 'data-module': 'budget' }));
}

function aller(chemin, remplacer = false) {
  if (remplacer) location.replace(`#/${chemin}`);
  else location.hash = `#/${chemin}`;
}

// « Payé par » de la dernière saisie, gardé sur ce téléphone
// (un pour les dépenses, un pour les revenus).
function lirePayeur(sens) {
  try {
    const v = localStorage.getItem(`budget-paye-par-${sens}`);
    return v && etat.membres.some((m) => m.user_id === v) ? v : null;
  } catch (e) { return null; }
}
function ecrirePayeur(sens, id) {
  try { localStorage.setItem(`budget-paye-par-${sens}`, id || 'commun'); } catch (e) { /* sans importance */ }
}


// -------------------------------------------------------------
//  Données gardées en mémoire entre deux écrans
// -------------------------------------------------------------
const etat = {
  mois: null,             // mois affiché, ex. '2026-12'
  moisCharge: null,       // mois dont les lignes sont en mémoire
  lignes: [],             // dépenses et revenus du mois (sans les « pas ce mois-ci »)
  plafonds: [],           // [{ id, categorie, montant }]
  membres: [],            // [{ user_id, prenom_affiche }]
  enfants: [],            // [{ id, prenom }]
  frequences: {},         // { 'depense:courses': 12, … } (92 derniers jours)
  filtreCategorie: null,  // id de catégorie, ou null
  filtreEnfants: false,   // seulement les dépenses des enfants ?
  toutesCategories: false, // toutes les catégories dépliées ?
  defilement: 0,          // position de défilement du mois
  brouillon: null,        // pré-remplissage de la saisie
};
let nettoyagePrecedent = null;

/** Crée les échéances des prélèvements automatiques arrivées (base). */
async function mettreAJourEcheances(supabase) {
  try {
    const { data, error } = await supabase.rpc('budget_mettre_a_jour');
    if (error) throw error;
    return Number(data) || 0;
  } catch (e) {
    console.warn('Budget : échéances automatiques non mises à jour', e);
    return 0;
  }
}

async function chargerMois(supabase, mois) {
  const { data, error } = await supabase.from('depenses')
    .select(COLONNES)
    .gte('jour', premierJour(mois))
    .lte('jour', dernierJour(mois))
    .eq('ignoree', false);
  if (error) throw error;
  if (mois !== etat.mois) return;   // un autre mois a été demandé entre-temps
  etat.lignes = data.sort(trierLignes);
  etat.moisCharge = mois;
}

async function chargerPlafonds(supabase) {
  const { data, error } = await supabase.from('plafonds_budget').select('id, categorie, montant');
  if (error) throw error;
  etat.plafonds = data;
}

async function chargerMembres(supabase) {
  const { data, error } = await supabase.from('membres').select('user_id, prenom_affiche');
  if (error) throw error;
  etat.membres = data;
}

async function chargerEnfants(supabase) {
  try {
    const { data, error } = await supabase.from('enfants').select('id, prenom, ordre').order('ordre');
    if (error) throw error;
    etat.enfants = data;
  } catch (e) {
    console.warn('Budget : enfants indisponibles', e);
    etat.enfants = [];
  }
}

async function chargerFrequences(supabase) {
  try {
    const { data, error } = await supabase.from('depenses')
      .select('sens, categorie')
      .gte('jour', ajouterJours(aujourdhui(), -JOURS_CATEGORIES_FREQUENTES))
      .eq('ignoree', false);
    if (error) throw error;
    const f = {};
    for (const l of data) f[`${l.sens}:${l.categorie}`] = (f[`${l.sens}:${l.categorie}`] || 0) + 1;
    etat.frequences = f;
  } catch (e) {
    console.warn('Budget : catégories fréquentes indisponibles', e);
  }
}

/** Catégories d'un sens, les plus utilisées d'abord. */
function categoriesTriees(sens) {
  const liste = categoriesDe(sens);
  const nb = (c) => etat.frequences[`${sens}:${c.id}`] || 0;
  return liste.map((c, i) => ({ c, i })).sort((a, b) => (nb(b.c) - nb(a.c)) || (a.i - b.i)).map((x) => x.c);
}

/** Garde une ligne en mémoire (ou l'en retire si elle a changé de mois). */
function memoriser(ligne) {
  etat.lignes = etat.lignes.filter((l) => l.id !== ligne.id);
  if (!ligne.ignoree && moisDe(ligne.jour) === etat.moisCharge) {
    etat.lignes.push(ligne);
    etat.lignes.sort(trierLignes);
  }
}

/** Les personnes, la personne connectée en premier. */
function personnes(moi) {
  return [...etat.membres].sort((a, b) => (b.user_id === moi) - (a.user_id === moi));
}
function nomPayeur(id, moi) {
  if (!id) return TEXTE_COMMUN;
  const m = etat.membres.find((x) => x.user_id === id);
  if (m && m.prenom_affiche) return m.prenom_affiche;
  return id === moi ? 'Moi' : 'Autre membre';
}
function prenomEnfant(id) {
  const e = etat.enfants.find((x) => x.id === id);
  return e ? e.prenom : null;
}
/** « Margot et Apolline » */
function listeNoms(noms) {
  if (noms.length <= 1) return noms.join('');
  return `${noms.slice(0, -1).join(', ')} et ${noms[noms.length - 1]}`;
}


export default {
  id: 'budget',
  nom: 'Budget',
  icone: '💶',
  ordre: 7,

  async afficher(zone, contexte) {
    chargerStyle();
    if (nettoyagePrecedent) nettoyagePrecedent();
    const [, premier] = location.hash.replace(/^#\/?/, '').split('/');
    if (premier === 'nouvelle') return afficherSaisie(zone, contexte, null);
    if (premier === 'plafonds') return afficherPlafonds(zone, contexte);
    if (premier) return afficherSaisie(zone, contexte, premier);
    return afficherMois(zone, contexte);
  },
};


// =============================================================
//  ÉCRAN 1 — LE MOIS
// =============================================================
async function afficherMois(zone, contexte) {
  const { supabase, message } = contexte;
  const moi = contexte.utilisateur.id;
  if (!etat.mois) etat.mois = moisActuel();

  // ---------- Barre du mois : ‹  Décembre 2026  › -------------
  const texteNom = h('span', { class: 'budget-mois-nom' });
  const texteSous = h('span', { class: 'budget-mois-sous' });
  const centre = h('button', { type: 'button', class: 'budget-mois-centre' }, texteNom, texteSous);
  centre.addEventListener('click', () => {
    if (etat.mois !== moisActuel()) changerMois(moisActuel());
  });
  const barre = h('div', { class: 'budget-mois' },
    h('button', {
      type: 'button', class: 'budget-fleche precedente', 'aria-label': 'Mois précédent',
      onclick: () => changerMois(ajouterMois(etat.mois, -1)),
    }),
    centre,
    h('button', {
      type: 'button', class: 'budget-fleche suivante', 'aria-label': 'Mois suivant',
      onclick: () => changerMois(ajouterMois(etat.mois, 1)),
    })
  );

  const zoneTotaux = h('div', {});
  const zoneFiltres = h('div', { class: 'budget-puces', role: 'group', 'aria-label': 'Filtres' });
  const zoneCategories = h('div', {});
  const zoneListe = h('div', { class: 'budget-liste' });
  const zoneBas = h('div', {});
  const contenu = h('div', { class: 'budget-contenu' }, zoneTotaux, zoneFiltres, zoneCategories, zoneListe, zoneBas);

  // Bouton rond « + » en bas à droite (toujours à portée du pouce)
  const boutonPlus = h('button', {
    type: 'button', class: 'budget-plus', 'aria-label': 'Ajouter une dépense ou un revenu',
    onclick: () => ouvrirNouvelle(),
  });

  zone.append(h('div', { class: 'budget-page' }, barre, contenu, boutonPlus));

  function dessinerBarre() {
    texteNom.textContent = nomMois(etat.mois);
    vider(texteSous);
    texteSous.append(texteMoisRelatif(etat.mois));
    const actuel = etat.mois === moisActuel();
    if (!actuel) texteSous.append(h('span', { class: 'budget-mois-retour' }, ' · Ce mois-ci ↺'));
    centre.disabled = actuel;
    centre.setAttribute('aria-label', actuel ? nomMois(etat.mois) : `${nomMois(etat.mois)}. Revenir à ce mois-ci`);
  }

  // ---------- Dessin complet ----------------------------------
  function dessiner() {
    if (!zoneListe.isConnected) return;
    fermerLigneOuverte();
    dessinerBarre();
    const pret = etat.moisCharge === etat.mois;
    contenu.classList.toggle('charge', !pret);
    if (!pret) return;

    if (!etat.enfants.length) etat.filtreEnfants = false;
    const toutes = etat.lignes;
    const base = etat.filtreEnfants
      ? toutes.filter((l) => l.sens === 'depense' && l.enfants_ids && l.enfants_ids.length)
      : toutes;
    const visibles = etat.filtreCategorie ? base.filter((l) => l.categorie === etat.filtreCategorie) : base;

    dessinerTotaux(toutes, base);
    dessinerFiltres();
    dessinerCategories(base);
    dessinerListe(toutes, visibles);

    vider(zoneBas);
    if (toutes.length) {
      zoneBas.append(h('p', { class: 'petit centre budget-astuce' },
        'Astuce : touche une catégorie pour ne voir qu’elle, et fais glisser une ligne vers la gauche pour la modifier ou la supprimer.'));
    }
  }

  // ---------- Carte Revenus · Dépenses · Reste ----------------
  function dessinerTotaux(toutes, base) {
    vider(zoneTotaux);
    const bloc = (titre, valeur, classe = '') =>
      h('div', { class: `budget-total ${classe}`.trim() },
        h('span', { class: 'budget-total-titre' }, titre),
        h('span', { class: 'budget-total-valeur' }, valeur));

    if (etat.filtreEnfants) {
      // Total par enfant (une dépense pour les deux compte pour chacun).
      const blocs = etat.enfants.map((e) =>
        bloc(e.prenom, euros(somme(base.filter((l) => l.enfants_ids.includes(e.id))))));
      blocs.push(bloc('Total', euros(somme(base)), 'total-enfants'));
      zoneTotaux.append(
        h('section', { class: 'carte budget-totaux enfants' },
          h('p', { class: 'budget-totaux-titre' }, `👶 Dépenses des enfants en ${nomMoisCourt(etat.mois)}`),
          h('div', { class: 'budget-totaux-grille' }, blocs))
      );
      zoneTotaux.lastChild.querySelector('.budget-totaux-grille')
        .style.setProperty('--colonnes', String(Math.min(blocs.length, 3)));
      return;
    }

    const revenus = somme(toutes.filter((l) => l.sens === 'revenu'));
    const depenses = somme(toutes.filter((l) => l.sens === 'depense'));
    const reste = revenus - depenses;
    zoneTotaux.append(
      h('section', { class: 'carte budget-totaux' },
        h('div', { class: 'budget-totaux-grille' },
          bloc('Revenus', euros(revenus), 'revenus'),
          bloc('Dépenses', euros(depenses), 'depenses'),
          bloc('Reste', euros(reste), reste < 0 ? 'reste negatif' : 'reste positif')))
    );
  }

  // ---------- Filtres : Tout · 👶 Enfants · catégorie ✕ --------
  function dessinerFiltres() {
    vider(zoneFiltres);
    if (!etat.enfants.length && !etat.filtreCategorie) return;
    const puce = (contenuPuce, actif, action, classe = '') => h('button', {
      type: 'button',
      class: `budget-puce${actif ? ' actif' : ''} ${classe}`.trim(),
      'aria-pressed': actif ? 'true' : 'false',
      onclick: action,
    }, contenuPuce);
    zoneFiltres.append(puce('Tout', !etat.filtreEnfants && !etat.filtreCategorie, () => {
      etat.filtreEnfants = false;
      etat.filtreCategorie = null;
      dessiner();
    }));
    if (etat.enfants.length) {
      zoneFiltres.append(puce('👶 Enfants', etat.filtreEnfants, () => {
        etat.filtreEnfants = !etat.filtreEnfants;
        dessiner();
      }));
    }
    if (etat.filtreCategorie) {
      const c = categorie(etat.filtreCategorie);
      const p = puce([`${c.icone} ${c.nom}`, h('span', { class: 'budget-puce-croix', 'aria-hidden': 'true' })], true, () => {
        etat.filtreCategorie = null;
        dessiner();
      }, 'avec-croix');
      p.setAttribute('aria-label', `${c.nom} : retirer ce filtre`);
      zoneFiltres.append(p);
    }
  }

  // ---------- Barres par catégorie ----------------------------
  function dessinerCategories(base) {
    vider(zoneCategories);
    const totaux = new Map();
    for (const l of base) {
      if (l.sens !== 'depense') continue;
      totaux.set(l.categorie, (totaux.get(l.categorie) || 0) + enCentimes(l.montant));
    }
    // Plafonds (pas dans la vue « Enfants » : ils valent pour tout le foyer).
    const plafonds = new Map();
    if (!etat.filtreEnfants) {
      for (const p of etat.plafonds) {
        if (CATEGORIES_DEPENSES.some((c) => c.id === p.categorie)) plafonds.set(p.categorie, enCentimes(p.montant));
      }
    }
    const ordre = (id) => {
      const i = CATEGORIES_DEPENSES.findIndex((c) => c.id === id);
      return i < 0 ? 99 : i;
    };
    const ids = [...new Set([...totaux.keys(), ...plafonds.keys()])]
      .sort((a, b) => ((totaux.get(b) || 0) - (totaux.get(a) || 0)) || (ordre(a) - ordre(b)));

    if (!ids.length) {
      if (!etat.filtreEnfants) {
        zoneCategories.append(h('a', { class: 'budget-lien-seul', href: '#/budget/plafonds' },
          '🎯 Régler les plafonds par catégorie'));
      }
      return;
    }
    const plusGrand = Math.max(1, ...totaux.values());

    // Les plus grosses d'abord ; les autres derrière « Voir les … autres »
    // (sauf celles qui approchent de leur plafond et celle du filtre).
    const aSurveiller = (id) => plafonds.get(id) && (totaux.get(id) || 0) >= plafonds.get(id) * PLAFOND_ALERTE;
    const montrees = etat.toutesCategories ? ids
      : ids.filter((id, i) => i < CATEGORIES_VISIBLES || aSurveiller(id) || id === etat.filtreCategorie);
    const cachees = ids.length - montrees.length;

    const lignes = montrees.map((id) => {
      const c = categorie(id);
      const total = totaux.get(id) || 0;
      const plafond = plafonds.get(id) || 0;
      const actif = etat.filtreCategorie === id;

      let jauge;
      if (plafond) {
        const ratio = total / plafond;
        const niveau = ratio > 1 ? 'depasse' : (ratio >= PLAFOND_ALERTE ? 'alerte' : 'ok');
        const remplissage = h('span', { class: 'budget-jauge-remplie' });
        remplissage.style.width = `${Math.min(100, ratio * 100)}%`;
        jauge = h('span', { class: `budget-jauge-ligne ${niveau}` },
          h('span', { class: 'budget-jauge' }, remplissage),
          h('span', { class: 'budget-jauge-texte' }, `${Math.round(ratio * 100)} % de ${eurosCourt(plafond)}`));
      } else {
        const remplissage = h('span', { class: 'budget-jauge-remplie' });
        remplissage.style.width = `${Math.max(2, (total / plusGrand) * 100)}%`;
        jauge = h('span', { class: 'budget-jauge-ligne sans-plafond' },
          h('span', { class: 'budget-jauge' }, remplissage));
      }

      return h('li', {},
        h('button', {
          type: 'button',
          class: `budget-cat${actif ? ' actif' : ''}`,
          'aria-pressed': actif ? 'true' : 'false',
          onclick: () => choisirCategorie(id),
        },
          h('span', { class: 'budget-cat-icone', 'aria-hidden': 'true' }, c.icone),
          h('span', { class: 'budget-cat-corps' },
            h('span', { class: 'budget-cat-haut' },
              h('span', { class: 'budget-cat-nom' }, c.nom),
              h('span', { class: 'budget-cat-montant' }, euros(total))),
            jauge)
        ));
    });

    zoneCategories.append(
      h('section', { class: 'carte budget-categories' },
        h('div', { class: 'budget-carte-entete' },
          h('h3', {}, etat.filtreEnfants ? 'Dépenses des enfants par catégorie' : 'Dépenses par catégorie'),
          etat.filtreEnfants ? null : h('a', { class: 'budget-lien-plafonds', href: '#/budget/plafonds' }, 'Plafonds')),
        h('ul', { class: 'budget-cat-liste' }, lignes),
        cachees || (etat.toutesCategories && ids.length > CATEGORIES_VISIBLES)
          ? h('button', {
              type: 'button',
              class: 'budget-cat-plus',
              onclick: () => { etat.toutesCategories = !etat.toutesCategories; dessiner(); },
            }, cachees
              ? `Voir ${cachees > 1 ? `les ${cachees} autres catégories` : 'l’autre catégorie'}`
              : 'Moins de catégories')
          : null)
    );
  }

  function choisirCategorie(id) {
    etat.filtreCategorie = etat.filtreCategorie === id ? null : id;
    dessiner();
    // Si la liste est hors de l'écran, on la rapproche.
    if (etat.filtreCategorie) {
      const haut = zoneListe.getBoundingClientRect().top;
      if (haut > window.innerHeight - 140) {
        window.scrollBy({ top: haut - window.innerHeight * 0.4, behavior: 'smooth' });
      }
    }
  }

  // ---------- Liste par jour ----------------------------------
  function dessinerListe(toutes, visibles) {
    vider(zoneListe);
    if (!toutes.length) {
      zoneListe.append(
        h('div', { class: 'carte budget-vide' },
          h('p', { class: 'budget-vide-titre' }, `Rien en ${nomMoisCourt(etat.mois)} pour l’instant`),
          h('p', { class: 'petit' }, 'Touche le bouton + pour ajouter une dépense ou un revenu.'))
      );
      return;
    }
    if (etat.filtreCategorie) {
      const c = categorie(etat.filtreCategorie);
      const sens = CATEGORIES_REVENUS.some((x) => x.id === c.id) ? 'revenu' : 'depense';
      zoneListe.append(h('p', { class: 'budget-resume-filtre' },
        `${c.icone} ${c.nom} · `,
        sens === 'revenu' ? pluriel(visibles.length, 'revenu', 'revenus') : pluriel(visibles.length, 'dépense', 'dépenses'),
        ` · ${euros(somme(visibles))}`));
    }
    if (!visibles.length) {
      zoneListe.append(h('p', { class: 'vide budget-vide-filtre' },
        etat.filtreEnfants && !etat.filtreCategorie
          ? `Aucune dépense étiquetée « Concerne » en ${nomMoisCourt(etat.mois)}.`
          : 'Rien avec ce filtre ce mois-ci.'));
      return;
    }

    const jours = [];
    for (const l of visibles) {
      if (!jours.length || jours[jours.length - 1].jour !== l.jour) jours.push({ jour: l.jour, lignes: [] });
      jours[jours.length - 1].lignes.push(l);
    }
    for (const j of jours) {
      const dep = somme(j.lignes.filter((l) => l.sens === 'depense'));
      const rev = somme(j.lignes.filter((l) => l.sens === 'revenu'));
      const totalJour = dep
        ? h('span', { class: 'budget-jour-total' }, euros(dep))
        : h('span', { class: 'budget-jour-total revenu' }, euros(rev, '+'));
      zoneListe.append(
        h('section', { class: `budget-jour${j.jour === aujourdhui() ? ' aujourdhui' : ''}` },
          h('h3', { class: 'budget-jour-titre' }, h('span', {}, titreJour(j.jour)), totalJour),
          h('ul', { class: 'glisse-liste' }, j.lignes.map(ligne)))
      );
    }
  }

  function ligne(l) {
    const c = categorie(l.categorie);
    const titre = l.note || c.nom;
    const details = [];
    if (l.note) details.push(nomCourt(c));
    // « Compte commun » n'est pas écrit (c'est le cas habituel) :
    // seul un prénom s'affiche.
    if (l.paye_par) details.push(nomPayeur(l.paye_par, moi));
    const enfants = (l.enfants_ids || []).map(prenomEnfant).filter(Boolean);
    if (enfants.length) details.push(`👶 ${listeNoms(enfants)}`);
    if (l.charge_id) details.push(l.cree_par ? '↻ récurrent' : '↻ automatique');
    const revenu = l.sens === 'revenu';
    const montant = euros(enCentimes(l.montant), revenu ? '+' : '');

    const actions = [{ texte: 'Modifier', onclick: () => ouvrir(l) }];
    if (l.charge_id) actions.push({ texte: 'Pas ce mois-ci', classe: 'supprimer', onclick: () => pasCeMoisCi(l) });
    else actions.push({ texte: 'Supprimer', classe: 'supprimer', onclick: () => supprimer(l) });

    const li = ligneGlissable({
      classe: `budget-ligne${revenu ? ' revenu' : ''}`,
      contenu: [
        h('span', { class: 'budget-ligne-icone', 'aria-hidden': 'true' }, c.icone),
        h('span', { class: 'budget-ligne-texte' },
          h('span', { class: 'budget-ligne-titre' }, titre),
          details.length ? h('span', { class: 'budget-ligne-details' }, details.join(' · ')) : null),
        h('span', { class: 'budget-ligne-montant' }, montant),
      ],
      actions,
      onAppui: () => ouvrir(l),
    });
    const bouton = li.querySelector('.glisse-avant');
    if (bouton) bouton.setAttribute('aria-label', `${titre}, ${montant}. ${l.paye_par ? '' : `${TEXTE_COMMUN}, `}${details.join(', ')}`);
    return li;
  }

  // ---------- Actions -----------------------------------------
  function ouvrir(l) {
    etat.defilement = window.scrollY;
    aller(`budget/${l.id}`);
  }

  function ouvrirNouvelle() {
    // Date proposée : aujourd'hui si on regarde ce mois-ci ; sinon
    // le dernier jour d'un mois passé ou le 1er d'un mois à venir.
    const auj = aujourdhui();
    let jour = auj;
    if (etat.mois < moisDe(auj)) jour = dernierJour(etat.mois);
    else if (etat.mois > moisDe(auj)) jour = premierJour(etat.mois);
    const filtre = etat.filtreCategorie;
    etat.brouillon = {
      jour,
      categorie: filtre,
      sens: CATEGORIES_REVENUS.some((c) => c.id === filtre) ? 'revenu' : 'depense',
    };
    etat.defilement = window.scrollY;
    aller('budget/nouvelle');
  }

  async function supprimer(l) {
    const c = categorie(l.categorie);
    const quoi = l.sens === 'revenu' ? 'ce revenu' : 'cette dépense';
    const precision = l.note ? `« ${l.note} »` : c.nom;
    if (!confirm(`Supprimer ${quoi} de ${euros(enCentimes(l.montant))} (${precision}) ?`)) return;
    etat.lignes = etat.lignes.filter((x) => x.id !== l.id);
    dessiner();
    const { error } = await supabase.from('depenses').delete().eq('id', l.id);
    if (error) {
      message(`Impossible de supprimer : ${error.message}`, 'erreur');
      return rechargerBientot();
    }
    message(l.sens === 'revenu' ? 'Revenu supprimé' : 'Dépense supprimée', 'succes');
  }

  async function pasCeMoisCi(l) {
    const titre = l.note || categorie(l.categorie).nom;
    if (!confirm(`« ${titre} » ne comptera pas en ${nomMoisCourt(moisDe(l.jour))}.\n\nCette échéance ne sera pas recréée automatiquement.`)) return;
    etat.lignes = etat.lignes.filter((x) => x.id !== l.id);
    dessiner();
    const { error } = await supabase.from('depenses').update({ ignoree: true }).eq('id', l.id);
    if (error) {
      message(`Impossible d’enregistrer : ${error.message}`, 'erreur');
      return rechargerBientot();
    }
    message(`« ${titre} » retiré de ${nomMoisCourt(moisDe(l.jour))}`, 'succes');
  }

  async function changerMois(mois) {
    etat.mois = mois;
    dessiner();
    try {
      await chargerMois(supabase, mois);
    } catch (e) {
      message(`Impossible de charger ce mois : ${e.message}`, 'erreur');
      return;
    }
    dessiner();
  }

  // ---------- Chargement et synchro en direct -----------------
  async function toutCharger(avecEcheances) {
    if (avecEcheances) await mettreAJourEcheances(supabase);
    await Promise.all([chargerMois(supabase, etat.mois), chargerPlafonds(supabase),
      chargerMembres(supabase), chargerEnfants(supabase)]);
  }

  let minuteur = null;
  function rechargerBientot(avecEcheances = false) {
    clearTimeout(minuteur);
    minuteur = setTimeout(async () => {
      try {
        await toutCharger(avecEcheances);
        dessiner();
      } catch (e) {
        console.error('Budget : rechargement impossible', e);
      }
    }, 300);
  }

  const revenir = etat.defilement;
  etat.defilement = 0;
  if (etat.moisCharge === etat.mois) {
    // Déjà en mémoire (retour de la saisie) : affichage immédiat,
    // puis mise à jour en arrière-plan.
    dessiner();
    requestAnimationFrame(() => window.scrollTo(0, revenir));
    toutCharger(true).then(dessiner).catch((e) => console.error('Budget : rechargement impossible', e));
  } else {
    dessinerBarre();
    zoneListe.append(h('p', { class: 'chargement' }, 'Chargement…'));
    try {
      await toutCharger(true);
      dessiner();
    } catch (e) {
      vider(zoneListe);
      zoneListe.append(h('p', { class: 'vide' }, 'Impossible de charger le budget. Vérifie ta connexion.'));
      message(e.message, 'erreur');
    }
  }
  chargerFrequences(supabase);

  const canal = supabase
    .channel('budget-mois')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'depenses' }, () => rechargerBientot())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'plafonds_budget' }, () => rechargerBientot())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'charges_recurrentes' }, () => rechargerBientot(true))
    .subscribe((etatCanal) => {
      if (etatCanal === 'CHANNEL_ERROR' || etatCanal === 'TIMED_OUT') {
        console.warn('Budget : synchro en direct indisponible', etatCanal);
      }
    });

  // Retour au premier plan (iPhone) : on recharge, et les
  // prélèvements arrivés pendant la nuit sont ajoutés.
  const auRetour = () => {
    if (document.visibilityState === 'visible') rechargerBientot(true);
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
//  ÉCRAN 2 — AJOUTER / MODIFIER UNE DÉPENSE OU UN REVENU
// =============================================================
//  Deux temps : 1) le montant sur un pavé numérique ;
//  2) la catégorie, la date, payé par, concerne, la note.
//  Pour modifier, on arrive directement au 2e temps (toucher le
//  montant ramène au pavé).
// =============================================================
async function afficherSaisie(zone, contexte, id) {
  const { supabase, message } = contexte;
  const moi = contexte.utilisateur.id;

  // La ligne à modifier (en mémoire, sinon dans la base).
  let existante = null;
  if (id) {
    existante = etat.lignes.find((l) => l.id === id) || null;
    if (!existante) {
      const { data } = await supabase.from('depenses').select(COLONNES).eq('id', id).maybeSingle();
      existante = data || null;
    }
    if (!existante) {
      zone.append(
        h('div', { class: 'carte' },
          h('p', {}, 'Cette ligne n’existe plus (elle a peut-être été supprimée sur l’autre téléphone).'),
          h('a', { class: 'bouton large budget-bouton-lien', href: '#/budget' }, '‹ Retour au budget'))
      );
      return;
    }
  }
  try {
    const attentes = [];
    if (!etat.membres.length) attentes.push(chargerMembres(supabase));
    if (!etat.enfants.length) attentes.push(chargerEnfants(supabase));
    await Promise.all(attentes);
  } catch (e) {
    console.warn('Budget : membres indisponibles', e);
  }
  if (!Object.keys(etat.frequences).length) chargerFrequences(supabase).then(() => { if (etape === 'details') dessinerCategoriesSaisie(); });

  const brouillon = existante ? null : (etat.brouillon || {});
  etat.brouillon = null;
  const estEcheance = !!(existante && existante.charge_id);

  // Valeurs en cours de saisie
  let sens = existante ? existante.sens : (brouillon.sens || 'depense');
  let saisie = existante ? versSaisie(enCentimes(existante.montant)) : '';
  let cat = existante
    ? existante.categorie
    : (categoriesDe(sens).some((c) => c.id === brouillon.categorie) ? brouillon.categorie : null);
  let jour = existante ? existante.jour : (dateValide(brouillon.jour) ? brouillon.jour : aujourdhui());
  let payeur = existante ? existante.paye_par : lirePayeur(sens);
  let enfants = existante ? [...(existante.enfants_ids || [])] : [];
  let etape = existante ? 'details' : 'montant';
  let montantVu = !!existante;   // le 2e temps a déjà été affiché
  let modifie = false;

  /** Centimes → texte du pavé (« 45,20 », « 300 »). */
  function versSaisie(centimes) {
    return centimes % 100 === 0 ? String(centimes / 100) : (centimes / 100).toFixed(2).replace('.', ',');
  }
  const centimesSaisis = () => (saisie ? Math.round(parseFloat(saisie.replace(',', '.')) * 100) : 0);
  /** « 1234,5 » → « 1 234,5 » (espaces fines entre les milliers). */
  function texteSaisie() {
    const [entier, decimales] = saisie.split(',');
    const groupes = entier.replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f');
    return decimales === undefined ? groupes : `${groupes},${decimales}`;
  }

  // ---------- En-tête : retour, titre, Dépense | Revenu -------
  const titre = h('h2', { class: 'budget-saisie-titre' });
  const boutonDepense = h('button', { type: 'button', class: 'budget-sens', onclick: () => changerSens('depense') }, 'Dépense');
  const boutonRevenu = h('button', { type: 'button', class: 'budget-sens', onclick: () => changerSens('revenu') }, 'Revenu');
  const choixSens = h('div', { class: 'budget-sens-choix', role: 'group', 'aria-label': 'Dépense ou revenu' },
    boutonDepense, boutonRevenu);

  function dessinerEntete() {
    titre.textContent = existante
      ? (sens === 'revenu' ? 'Modifier le revenu' : 'Modifier la dépense')
      : (sens === 'revenu' ? 'Nouveau revenu' : 'Nouvelle dépense');
    for (const [b, s] of [[boutonDepense, 'depense'], [boutonRevenu, 'revenu']]) {
      b.classList.toggle('actif', sens === s);
      b.setAttribute('aria-pressed', sens === s ? 'true' : 'false');
    }
  }

  function changerSens(nouveau) {
    if (sens === nouveau) return;
    sens = nouveau;
    modifie = true;
    if (!categoriesDe(sens).some((c) => c.id === cat)) cat = null;
    if (sens === 'revenu') enfants = [];
    if (!existante) payeur = lirePayeur(sens);
    dessinerEntete();
    dessinerEtape();
  }

  // ---------- 1er temps : le montant --------------------------
  const affichage = h('div', { class: 'budget-montant-affiche', 'aria-live': 'polite' });
  const toucheEffacer = h('button', { type: 'button', class: 'budget-touche effacer', 'aria-label': 'Effacer' });
  const pave = h('div', { class: 'budget-pave' },
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', ','].map((t) =>
      h('button', { type: 'button', class: `budget-touche${t === ',' ? ' virgule' : ''}`, onclick: () => taper(t) }, t)),
    h('button', { type: 'button', class: 'budget-touche', onclick: () => taper('0') }, '0'),
    toucheEffacer);

  // Effacer : un appui = un chiffre ; appui long = tout effacer.
  let appuiLong = null;
  let effaceTout = false;
  toucheEffacer.addEventListener('pointerdown', () => {
    effaceTout = false;
    clearTimeout(appuiLong);
    appuiLong = setTimeout(() => {
      effaceTout = true;
      if (saisie) { saisie = ''; modifie = true; dessinerMontant(); }
    }, 550);
  });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) {
    toucheEffacer.addEventListener(ev, () => clearTimeout(appuiLong));
  }
  toucheEffacer.addEventListener('click', () => {
    if (effaceTout) { effaceTout = false; return; }
    taper('⌫');
  });

  function refuser() {
    affichage.classList.remove('refus');
    void affichage.offsetWidth;   // relance l'animation
    affichage.classList.add('refus');
  }

  function taper(t) {
    let s = saisie;
    if (t === '⌫') {
      s = s.slice(0, -1);
    } else if (t === ',') {
      if (s.includes(',')) return refuser();
      s = `${s || '0'},`;
    } else {
      const [entier, decimales] = s.split(',');
      if (decimales !== undefined) {
        if (decimales.length >= 2) return refuser();
        s += t;
      } else if (entier === '0' || entier === '') {
        s = t === '0' && entier === '0' ? '0' : t;
      } else {
        if (entier.length >= CHIFFRES_MAX) return refuser();
        s += t;
      }
    }
    saisie = s;
    modifie = true;
    dessinerMontant();
  }

  function dessinerMontant() {
    vider(affichage);
    const vide = !saisie;
    affichage.classList.toggle('vide', vide);
    affichage.classList.toggle('revenu', sens === 'revenu');
    affichage.append(
      h('span', { class: 'budget-montant-chiffres' }, `${sens === 'revenu' && !vide ? '+' : ''}${vide ? '0' : texteSaisie()}`),
      h('span', { class: 'budget-montant-euro' }, '\u00a0€'));
    affichage.setAttribute('aria-label', vide ? 'Montant : aucun' : `Montant : ${texteSaisie()} euros`);
  }

  function validerMontant() {
    const c = centimesSaisis();
    if (c <= 0) {
      refuser();
      message('Tape un montant.');
      return;
    }
    if (c > MONTANT_MAX_CENTIMES) {
      refuser();
      message('Ce montant est trop grand.', 'erreur');
      return;
    }
    etape = 'details';
    montantVu = true;
    dessinerEtape();
    window.scrollTo(0, 0);
  }

  // Clavier d'ordinateur : chiffres, virgule ou point, retour
  // arrière, Entrée.
  const auClavier = (ev) => {
    if (etape !== 'montant' || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    const cible = ev.target;
    if (cible && ['INPUT', 'TEXTAREA', 'SELECT'].includes(cible.tagName)) return;
    if (/^[0-9]$/.test(ev.key)) taper(ev.key);
    else if (ev.key === ',' || ev.key === '.') taper(',');
    else if (ev.key === 'Backspace') taper('⌫');
    else if (ev.key === 'Enter') validerMontant();
    else return;
    ev.preventDefault();
  };
  document.addEventListener('keydown', auClavier);

  // ---------- 2e temps : catégorie, date, payé par… -----------
  const boutonMontant = h('button', { type: 'button', class: 'budget-montant-resume' });
  boutonMontant.addEventListener('click', () => { etape = 'montant'; dessinerEtape(); });

  const grille = h('div', { class: 'budget-grille', role: 'group', 'aria-label': 'Catégorie' });
  function dessinerCategoriesSaisie() {
    vider(grille);
    for (const c of categoriesTriees(sens)) {
      const actif = cat === c.id;
      grille.append(h('button', {
        type: 'button',
        class: `budget-grille-choix${actif ? ' actif' : ''}`,
        'aria-pressed': actif ? 'true' : 'false',
        'aria-label': c.nom,
        onclick: () => {
          cat = c.id;
          modifie = true;
          grille.classList.remove('a-choisir');
          dessinerCategoriesSaisie();
        },
      },
        h('span', { class: 'budget-grille-icone', 'aria-hidden': 'true' }, c.icone),
        h('span', { class: 'budget-grille-nom' }, nomCourt(c))));
    }
    // Catégorie inconnue (retirée de la liste) : gardée telle quelle.
    if (cat && !categoriesDe(sens).some((c) => c.id === cat)) {
      const c = categorie(cat);
      grille.append(h('button', { type: 'button', class: 'budget-grille-choix actif', 'aria-pressed': 'true' },
        h('span', { class: 'budget-grille-icone', 'aria-hidden': 'true' }, c.icone),
        h('span', { class: 'budget-grille-nom' }, nomCourt(c))));
    }
  }

  // Date : Aujourd'hui · Hier · 📅 Autre date
  const puceDate = (texte, valeur) => h('button', { type: 'button', class: 'budget-puce', onclick: () => choisirDate(valeur()) }, texte);
  const puceAujourdhui = puceDate('Aujourd’hui', () => aujourdhui());
  const puceHier = puceDate('Hier', () => ajouterJours(aujourdhui(), -1));
  const texteAutre = h('span', {}, '📅 Autre date');
  const champDate = h('input', { type: 'date', class: 'budget-champ-date', 'aria-label': 'Choisir une date' });
  const puceAutre = h('label', { class: 'budget-puce budget-puce-date' }, texteAutre, champDate);
  champDate.addEventListener('click', () => {
    try { if (champDate.showPicker) champDate.showPicker(); } catch (e) { /* sans importance */ }
  });
  champDate.addEventListener('change', () => {
    if (dateValide(champDate.value)) choisirDate(champDate.value);
  });
  function choisirDate(valeur) {
    jour = valeur;
    modifie = true;
    dessinerDate();
  }
  function dessinerDate() {
    const auj = aujourdhui();
    const hier = ajouterJours(auj, -1);
    const autre = jour !== auj && jour !== hier;
    puceAujourdhui.classList.toggle('actif', jour === auj);
    puceHier.classList.toggle('actif', jour === hier);
    puceAutre.classList.toggle('actif', autre);
    puceAujourdhui.setAttribute('aria-pressed', jour === auj ? 'true' : 'false');
    puceHier.setAttribute('aria-pressed', jour === hier ? 'true' : 'false');
    texteAutre.textContent = autre ? `📅 ${majuscule(dateCourte(jour))}` : '📅 Autre date';
    champDate.value = jour;
  }

  // Payé par (ou reçu par) : Compte commun · moi · l'autre
  const titrePayeur = h('label', {});
  const zonePayeur = h('div', { class: 'budget-segments', role: 'group' });
  function dessinerPayeur() {
    titrePayeur.textContent = sens === 'revenu' ? 'Reçu par' : 'Payé par';
    zonePayeur.setAttribute('aria-label', titrePayeur.textContent);
    vider(zonePayeur);
    const choix = [null, ...personnes(moi).map((m) => m.user_id)];
    zonePayeur.style.setProperty('--colonnes', String(choix.length));
    for (const idPersonne of choix) {
      const actif = (payeur || null) === idPersonne;
      zonePayeur.append(h('button', {
        type: 'button',
        class: `budget-segment${actif ? ' actif' : ''}`,
        'aria-pressed': actif ? 'true' : 'false',
        onclick: () => { payeur = idPersonne; modifie = true; dessinerPayeur(); },
      }, nomPayeur(idPersonne, moi)));
    }
  }

  // Concerne : Margot · Apolline (dépenses seulement)
  const zoneConcerne = h('div', {});
  function dessinerConcerne() {
    vider(zoneConcerne);
    if (sens !== 'depense' || !etat.enfants.length) return;
    zoneConcerne.append(
      h('label', {}, 'Concerne', h('span', { class: 'budget-facultatif' }, ' (facultatif)')),
      h('div', { class: 'budget-enfants', role: 'group', 'aria-label': 'Concerne' },
        etat.enfants.map((e) => {
          const actif = enfants.includes(e.id);
          return h('button', {
            type: 'button',
            class: `budget-puce${actif ? ' actif' : ''}`,
            'aria-pressed': actif ? 'true' : 'false',
            onclick: () => {
              enfants = actif ? enfants.filter((x) => x !== e.id) : [...enfants, e.id];
              modifie = true;
              dessinerConcerne();
            },
          }, `👶 ${e.prenom}`);
        }))
    );
  }

  // Note
  const champNote = h('input', {
    type: 'text', id: 'budget-note', maxlength: NOTE_MAX, autocomplete: 'off',
    autocapitalize: 'sentences', enterkeyhint: 'done', placeholder: 'Ex. : Delhaize, pharmacie…',
  });
  champNote.value = existante ? existante.note || '' : '';
  champNote.addEventListener('input', () => { modifie = true; });
  champNote.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); champNote.blur(); } });

  // ---------- Barre du bas ------------------------------------
  const boutonAnnuler = h('button', { type: 'button', class: 'bouton', onclick: () => annuler() }, 'Annuler');
  const boutonPrincipal = h('button', { type: 'button', class: 'bouton principal' });
  boutonPrincipal.addEventListener('click', () => {
    if (etape === 'montant') validerMontant();
    else enregistrer();
  });

  // ---------- Mise en page ------------------------------------
  const zoneEtape = h('div', {});
  const retour = h('button', { type: 'button', class: 'budget-retour', onclick: () => annuler() }, '‹ Budget');
  const formulaire = h('div', { class: 'budget-saisie' },
    retour,
    h('div', { class: 'budget-saisie-haut' }, titre, estEcheance ? null : choixSens),
    zoneEtape,
    h('div', { class: 'budget-barre-bas' }, boutonAnnuler, boutonPrincipal));

  function dessinerEtape() {
    vider(zoneEtape);
    formulaire.classList.toggle('etape-montant', etape === 'montant');
    if (etape === 'montant') {
      dessinerMontant();
      zoneEtape.append(affichage, pave);
      boutonPrincipal.textContent = montantVu ? 'OK' : 'Suivant';
      return;
    }
    // Résumé du montant (toucher = revenir au pavé)
    vider(boutonMontant);
    boutonMontant.classList.toggle('revenu', sens === 'revenu');
    boutonMontant.append(
      h('span', { class: 'budget-montant-resume-valeur' }, euros(centimesSaisis(), sens === 'revenu' ? '+' : '')),
      h('span', { class: 'budget-montant-resume-modifier' }, 'Modifier'));
    boutonMontant.setAttribute('aria-label', `Montant ${euros(centimesSaisis())}. Modifier`);

    const infoEcheance = estEcheance
      ? h('p', { class: 'budget-info-echeance' },
          `↻ Échéance du ${dateCourte(existante.echeance)} d’un récurrent${existante.cree_par ? '' : ' (ajoutée automatiquement)'}.`)
      : null;

    dessinerCategoriesSaisie();
    dessinerDate();
    dessinerPayeur();
    dessinerConcerne();

    // (passer par h() : un « null » ajouté directement s'afficherait)
    zoneEtape.append(h('div', {},
      boutonMontant,
      infoEcheance,
      h('section', { class: 'carte budget-carte budget-champs' },
        h('label', {}, 'Catégorie'),
        grille),
      h('section', { class: 'carte budget-carte budget-champs' },
        h('label', {}, 'Date'),
        h('div', { class: 'budget-dates' }, puceAujourdhui, puceHier, puceAutre),
        titrePayeur,
        zonePayeur,
        zoneConcerne,
        h('label', { for: 'budget-note' }, 'Note', h('span', { class: 'budget-facultatif' }, ' (facultatif)')),
        champNote),
      existante
        ? h('button', { type: 'button', class: 'bouton discret large budget-supprimer', onclick: supprimerLigne },
            estEcheance ? '⏭️ Pas ce mois-ci' : (sens === 'revenu' ? '🗑️ Supprimer le revenu' : '🗑️ Supprimer la dépense'))
        : null
    ));
    boutonPrincipal.textContent = existante ? 'Enregistrer' : 'Ajouter';
  }

  // ---------- Enregistrer / annuler / supprimer ---------------
  const quitter = () => aller('budget', true);

  function annuler() {
    if (modifie && !confirm('Abandonner les modifications ?')) return;
    quitter();
  }

  async function enregistrer() {
    const c = centimesSaisis();
    if (c <= 0 || c > MONTANT_MAX_CENTIMES) {
      etape = 'montant';
      dessinerEtape();
      refuser();
      return message(c <= 0 ? 'Tape un montant.' : 'Ce montant est trop grand.', 'erreur');
    }
    if (!cat) {
      grille.classList.remove('a-choisir');
      void grille.offsetWidth;
      grille.classList.add('a-choisir');
      grille.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return message('Choisis une catégorie.', 'erreur');
    }
    const donnees = {
      montant: c / 100,
      categorie: cat,
      jour,
      paye_par: payeur || null,
      note: champNote.value.trim(),
      enfants_ids: sens === 'depense' ? enfants : [],
    };
    if (!estEcheance) donnees.sens = sens;

    boutonPrincipal.disabled = true;
    boutonPrincipal.textContent = 'Enregistrement…';
    const requete = existante
      ? supabase.from('depenses').update(donnees).eq('id', existante.id)
      : supabase.from('depenses').insert(donnees);
    const { data, error } = await requete.select(COLONNES).single();
    if (error) {
      boutonPrincipal.disabled = false;
      boutonPrincipal.textContent = existante ? 'Enregistrer' : 'Ajouter';
      return message(`Impossible d’enregistrer : ${error.message}`, 'erreur');
    }
    if (!existante) {
      ecrirePayeur(sens, payeur);
      const cle = `${sens}:${cat}`;
      etat.frequences[cle] = (etat.frequences[cle] || 0) + 1;
    }
    memoriser(data);
    // La ligne est dans un autre mois : on y va pour la voir.
    if (moisDe(data.jour) !== etat.mois) {
      etat.mois = moisDe(data.jour);
      etat.defilement = 0;
    }
    modifie = false;
    const quoi = data.sens === 'revenu' ? 'Revenu' : 'Dépense';
    message(existante ? `${quoi} enregistré${data.sens === 'revenu' ? '' : 'e'} ✅`
      : `${quoi} ajouté${data.sens === 'revenu' ? '' : 'e'} ✅ ${euros(c)}`, 'succes');
    quitter();
  }

  async function supprimerLigne() {
    const c = categorie(existante.categorie);
    if (estEcheance) {
      const t = existante.note || c.nom;
      if (!confirm(`« ${t} » ne comptera pas en ${nomMoisCourt(moisDe(existante.jour))}.\n\nCette échéance ne sera pas recréée automatiquement.`)) return;
      const { error } = await supabase.from('depenses').update({ ignoree: true }).eq('id', existante.id);
      if (error) return message(error.message, 'erreur');
      etat.lignes = etat.lignes.filter((l) => l.id !== existante.id);
      message(`« ${t} » retiré de ${nomMoisCourt(moisDe(existante.jour))}`, 'succes');
      return quitter();
    }
    const quoi = existante.sens === 'revenu' ? 'ce revenu' : 'cette dépense';
    const precision = existante.note ? `« ${existante.note} »` : c.nom;
    if (!confirm(`Supprimer ${quoi} de ${euros(enCentimes(existante.montant))} (${precision}) ?`)) return;
    const { error } = await supabase.from('depenses').delete().eq('id', existante.id);
    if (error) return message(error.message, 'erreur');
    etat.lignes = etat.lignes.filter((l) => l.id !== existante.id);
    message(existante.sens === 'revenu' ? 'Revenu supprimé' : 'Dépense supprimée', 'succes');
    quitter();
  }

  function nettoyer() {
    document.removeEventListener('keydown', auClavier);
    window.removeEventListener('hashchange', nettoyer);
    clearTimeout(appuiLong);
    nettoyagePrecedent = null;
  }
  window.addEventListener('hashchange', nettoyer);
  nettoyagePrecedent = nettoyer;

  dessinerEntete();
  dessinerEtape();
  zone.append(formulaire);
}


// =============================================================
//  ÉCRAN 3 — PLAFONDS PAR CATÉGORIE
// =============================================================
//  Un plafond par mois et par catégorie de dépense, enregistré
//  dès qu'on quitte le champ. Champ vidé = plus de plafond.
// =============================================================
async function afficherPlafonds(zone, contexte) {
  const { supabase, message } = contexte;

  const liste = h('ul', { class: 'budget-plafonds' });
  zone.append(
    h('div', { class: 'budget-plafonds-page' },
      h('a', { class: 'budget-retour', href: '#/budget' }, '‹ Budget'),
      h('h2', { class: 'budget-saisie-titre' }, 'Plafonds par catégorie'),
      h('p', { class: 'petit budget-plafonds-aide' },
        'Un plafond par mois. La barre passe à l’orange à 80 %, puis au rouge au-delà du plafond. Laisse vide pour ne pas suivre une catégorie.'),
      h('section', { class: 'carte budget-carte budget-plafonds-carte' }, liste))
  );
  liste.append(h('li', { class: 'chargement' }, 'Chargement…'));
  try {
    await chargerPlafonds(supabase);
  } catch (e) {
    vider(liste);
    liste.append(h('li', { class: 'vide' }, 'Impossible de charger les plafonds. Vérifie ta connexion.'));
    message(e.message, 'erreur');
    return;
  }

  // Dépensé dans le mois affiché (si déjà en mémoire), pour aider à choisir.
  const depense = new Map();
  if (etat.moisCharge) {
    for (const l of etat.lignes) {
      if (l.sens === 'depense') depense.set(l.categorie, (depense.get(l.categorie) || 0) + enCentimes(l.montant));
    }
  }

  vider(liste);
  for (const c of CATEGORIES_DEPENSES) {
    const champ = h('input', {
      type: 'text', inputmode: 'decimal', enterkeyhint: 'done', autocomplete: 'off',
      class: 'budget-plafond-champ', placeholder: 'Aucun', 'aria-label': `Plafond ${c.nom}`,
    });
    const actuel = () => etat.plafonds.find((p) => p.categorie === c.id) || null;
    const remettre = () => {
      const p = actuel();
      champ.value = p ? texteChamp(enCentimes(p.montant)) : '';
    };
    remettre();
    champ.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); champ.blur(); } });
    champ.addEventListener('change', () => enregistrerPlafond(c, champ, actuel, remettre));

    const deja = depense.get(c.id) || 0;
    liste.append(h('li', { class: 'budget-plafond' },
      h('span', { class: 'budget-cat-icone', 'aria-hidden': 'true' }, c.icone),
      h('span', { class: 'budget-plafond-texte' },
        h('span', { class: 'budget-plafond-nom' }, c.nom),
        deja ? h('span', { class: 'budget-plafond-deja' }, `${majuscule(nomMoisCourt(etat.moisCharge))} : ${euros(deja)}`) : null),
      h('label', { class: 'budget-plafond-saisie' }, champ, h('span', { class: 'budget-plafond-euro' }, '€'))));
  }

  async function enregistrerPlafond(c, champ, actuel, remettre) {
    const texte = champ.value.trim();
    const existant = actuel();
    if (!texte) {
      if (!existant) return;
      const { error } = await supabase.from('plafonds_budget').delete().eq('id', existant.id);
      if (error) { remettre(); return message(`Impossible d’enregistrer : ${error.message}`, 'erreur'); }
      etat.plafonds = etat.plafonds.filter((p) => p.id !== existant.id);
      return message(`Plus de plafond pour ${c.nom}`, 'succes');
    }
    const v = lireMontant(texte);
    if (!(v > 0) || v > MONTANT_MAX_CENTIMES) {
      remettre();
      return message('Montant non valable (ex. : 300 ou 250,50).', 'erreur');
    }
    if (existant && enCentimes(existant.montant) === v) { remettre(); return; }
    const { data, error } = await supabase.from('plafonds_budget')
      .upsert({ categorie: c.id, montant: v / 100 }, { onConflict: 'foyer_id,categorie' })
      .select('id, categorie, montant').single();
    if (error) { remettre(); return message(`Impossible d’enregistrer : ${error.message}`, 'erreur'); }
    etat.plafonds = [...etat.plafonds.filter((p) => p.categorie !== c.id), data];
    remettre();
    message(`${c.icone} ${c.nom} : ${eurosCourt(v)} par mois ✅`, 'succes');
  }
}
