// =============================================================
//  MODULE « TÂCHES »
// =============================================================
//  - Tâches ponctuelles ou qui reviennent (tous les N jours,
//    semaines ou mois ; jours de la semaine au choix ; à partir
//    de la date prévue ou du jour où c'est fait)
//  - Confiées à une personne ou à « Tous les deux »
//  - Date limite, catégorie, tâche importante, notes
//  - Rappel ⏰ (le jour même, la veille, 2 jours avant ou plus,
//    à une heure précise) : envoyé par les alertes (script
//    supabase/11-rappels-taches.sql)
//  - Deux vues : « Mes tâches » (les miennes + celles à deux)
//    et « Tout le foyer »
//  - Rangées par date : En retard, Aujourd'hui, Demain, Cette
//    semaine, Plus tard, Sans date ; puis « Faites » (7 jours)
//  - Équipement 🔧 : une tâche reliée à un équipement du Carnet
//    de maison est un « entretien » (script 14-carnet-maison.sql)
//  - Mise à jour en direct sur les deux téléphones
//
//  Écrans, selon l'adresse :
//    #/taches            la liste
//    #/taches/nouvelle   ajouter une tâche (tous les réglages)
//    #/taches/<id>       modifier une tâche
//    #/taches/nouvelle/carnet/<équipement>   nouvel entretien, déjà
//    #/taches/<id>/carnet/<équipement>       rempli ; ouverts depuis le
//                        Carnet de maison (retour à la fiche)
//
//  Base de données : table « taches » (script supabase/04-taches.sql).
//  Quand on coche une tâche qui revient, c'est la base qui crée
//  la suivante (aucun doublon possible, même à deux téléphones).
//
//  Les textes affichés sont écrits directement ici : pour en
//  changer un, cherche la phrase dans ce fichier et modifie-la.
// =============================================================

import { h, vider, compteur } from '../../core/ui.js';
import { ligneGlissable, fermerLigneOuverte } from '../../core/glisser.js';


// -------------------------------------------------------------
//  RÉGLAGES
// -------------------------------------------------------------
// Catégories. Ne jamais changer un « id » existant (il est
// enregistré dans la base) ; le nom et l'icône peuvent changer.
export const CATEGORIES = [
  { id: 'maison', icone: '🏠', nom: 'Maison et ménage' },
  { id: 'bricolage', icone: '🔧', nom: 'Bricolage et travaux' },
  { id: 'enfants', icone: '👶', nom: 'Enfants' },
  { id: 'administratif', icone: '📄', nom: 'Administratif' },
  { id: 'voiture', icone: '🚗', nom: 'Voiture' },
  { id: 'jardin', icone: '🌿', nom: 'Jardin' },
  { id: 'divers', icone: '📦', nom: 'Divers' },
];

const JOURS_FAITES_VISIBLES = 7;   // les tâches faites restent visibles 7 jours
const INTERVALLE_MAX = 99;         // « tous les 99 jours » au maximum

// Nouvel entretien (depuis le Carnet de maison) : tous les 12 mois.
// Catégorie : la même que l'équipement si c'est « voiture » ou
// « jardin », sinon Bricolage et travaux.
const ENTRETIEN_MOIS = 12;
const ENTRETIEN_CATEGORIES = { voiture: 'voiture', jardin: 'jardin' };
const ENTRETIEN_CATEGORIE_AUTRE = 'bricolage';

// Texte pour une tâche confiée à tout le monde.
const TEXTE_TOUS = 'Tous les deux';

// Choix « Répéter ».
const REPETITIONS = [
  { id: '', nom: 'Jamais' },
  { id: 'jour', nom: 'Tous les jours', chaque: 'Chaque jour', plusieurs: 'jours', tous: 'Tous les' },
  { id: 'semaine', nom: 'Toutes les semaines', chaque: 'Chaque semaine', plusieurs: 'semaines', tous: 'Toutes les' },
  { id: 'mois', nom: 'Tous les mois', chaque: 'Chaque mois', plusieurs: 'mois', tous: 'Tous les' },
];

/** « Chaque semaine », « Toutes les 2 semaines »… (réglage de fréquence) */
const phraseFrequence = (r, n) => (n === 1 ? r.chaque : `${r.tous} ${n} ${r.plusieurs}`);

// Jours de la semaine (1 = lundi … 7 = dimanche, comme dans la base).
const JOURS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
const JOURS_ABREGES = ['lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.'];
const JOURS_BOUTONS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];

// Choix « Rappel » : nombre de jours avant la date limite.
// « Autre… » règle de RAPPEL_AUTRE_MIN à RAPPEL_AUTRE_MAX jours
// (30 au plus : même limite que la base).
const RAPPELS = [
  { id: 'aucun', nom: 'Aucun', jours: null },
  { id: 'jour-meme', nom: 'Le jour même', jours: 0 },
  { id: 'veille', nom: 'La veille', jours: 1 },
  { id: 'deux-jours', nom: '2 jours avant', jours: 2 },
  { id: 'autre', nom: 'Autre…', jours: null },
];
const RAPPEL_AUTRE_MIN = 3;
const RAPPEL_AUTRE_MAX = 30;
// Heure proposée d'office : le jour même, puis la veille ou avant.
const RAPPEL_HEURE_JOUR_MEME = '09:00';
const RAPPEL_HEURE_AVANT = '20:00';

// Sections de la liste, dans l'ordre.
const SECTIONS = [
  { id: 'retard', nom: 'En retard' },
  { id: 'aujourdhui', nom: 'Aujourd’hui' },
  { id: 'demain', nom: 'Demain' },
  { id: 'semaine', nom: 'Cette semaine' },
  { id: 'plus-tard', nom: 'Plus tard' },
  { id: 'sans-date', nom: 'Sans date' },
];


// -------------------------------------------------------------
//  Dates (toujours à l'heure de l'iPhone, jamais en UTC)
// -------------------------------------------------------------
const deux = (n) => String(n).padStart(2, '0');

/** Date → texte « 2026-11-30 » (format de la base). */
function versTexte(d) {
  return `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`;
}
/** Texte « 2026-11-30 » → date (à midi, pour éviter les soucis d'heure d'été). */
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
const indexJour = (texte) => (lireDate(texte).getDay() + 6) % 7;   // 0 = lundi
const numeroJour = (texte) => indexJour(texte) + 1;                // 1 = lundi … 7 = dimanche
const dateValide = (texte) => /^\d{4}-\d{2}-\d{2}$/.test(texte || '') && !Number.isNaN(lireDate(texte).getTime());

/** Premier jour, à partir de « depuis » (inclus), qui tombe sur un
 *  des jours choisis (1 = lundi … 7 = dimanche). */
function premierJourChoisi(depuis, jours) {
  let d = depuis;
  for (let i = 0; i < 7; i += 1) {
    if (jours.includes(numeroJour(d))) return d;
    d = ajouterJours(d, 1);
  }
  return depuis;
}

/** « jeu. 10 déc. » (avec l'année si ce n'est pas cette année). */
function dateCourte(texte) {
  const d = lireDate(texte);
  const options = { weekday: 'short', day: 'numeric', month: 'short' };
  if (d.getFullYear() !== new Date().getFullYear()) options.year = 'numeric';
  return d.toLocaleDateString('fr-BE', options);
}
/** « aujourd'hui », « demain », « hier », « jeudi », « jeu. 10 déc. » */
function dateRelative(texte) {
  const auj = aujourdhui();
  if (texte === auj) return 'aujourd’hui';
  if (texte === ajouterJours(auj, 1)) return 'demain';
  if (texte === ajouterJours(auj, -1)) return 'hier';
  if (texte > auj && texte <= ajouterJours(auj, 6)) return JOURS[indexJour(texte)].toLowerCase();
  return dateCourte(texte);
}
const majuscule = (texte) => texte.charAt(0).toUpperCase() + texte.slice(1);


// -------------------------------------------------------------
//  Petits outils
// -------------------------------------------------------------
const COLONNES = 'id, titre, notes, categorie, assigne_a, echeance, importante, fait, fait_le, fait_par, ' +
  'repetition, intervalle, jours_semaine, depuis_fait, serie_debut, precedente_id, cree_le, ' +
  'rappel_jours, rappel_heure, equipement_id';

const pluriel = (n, un, plusieurs) => `${n} ${n > 1 ? plusieurs : un}`;
const categorie = (id) => CATEGORIES.find((c) => c.id === id) || null;
const repetition = (id) => REPETITIONS.find((r) => r.id === (id || '')) || REPETITIONS[0];

/** « mar. et ven. » */
function texteJours(jours) {
  const noms = [...jours].sort((a, b) => a - b).map((j) => JOURS_ABREGES[j - 1]);
  if (noms.length <= 1) return noms.join('');
  return `${noms.slice(0, -1).join(', ')} et ${noms[noms.length - 1]}`;
}

/** Texte court de la répétition : « chaque semaine », « tous les 15 jours »… */
function texteRepetition(t) {
  if (!t.repetition) return '';
  const n = t.intervalle || 1;
  const jours = t.repetition === 'semaine' && !t.depuis_fait && t.jours_semaine && t.jours_semaine.length
    ? t.jours_semaine : null;
  if (t.repetition === 'jour') return n === 1 ? 'chaque jour' : `tous les ${n} jours`;
  if (t.repetition === 'mois') return n === 1 ? 'chaque mois' : `tous les ${n} mois`;
  if (jours && jours.length === 7 && n === 1) return 'chaque jour';
  if (jours) return n === 1 ? texteJours(jours) : `toutes les ${n} semaines, ${texteJours(jours)}`;
  return n === 1 ? 'chaque semaine' : `toutes les ${n} semaines`;
}

// Ordre dans une section : importantes d'abord, puis date, puis ajout.
const trierTaches = (a, b) =>
  (Number(b.importante) - Number(a.importante)) ||
  String(a.echeance || '9999').localeCompare(String(b.echeance || '9999')) ||
  String(a.cree_le).localeCompare(String(b.cree_le));

function sectionDe(t) {
  const auj = aujourdhui();
  if (!t.echeance) return 'sans-date';
  if (t.echeance < auj) return 'retard';
  if (t.echeance === auj) return 'aujourdhui';
  if (t.echeance === ajouterJours(auj, 1)) return 'demain';
  if (t.echeance <= ajouterJours(auj, 6 - indexJour(auj))) return 'semaine';
  return 'plus-tard';
}

function chargerStyle() {
  if (document.querySelector('link[data-module="taches"]')) return;
  document.head.append(h('link', { rel: 'stylesheet', href: 'modules/taches/style.css', 'data-module': 'taches' }));
}

function aller(chemin, remplacer = false) {
  if (remplacer) location.replace(`#/${chemin}`);
  else location.hash = `#/${chemin}`;
}

// Préférence de vue gardée sur ce téléphone (« mes » ou « foyer »).
function lireVue() {
  try { return localStorage.getItem('taches-vue') === 'foyer' ? 'foyer' : 'mes'; } catch (e) { return 'mes'; }
}
function ecrireVue(vue) {
  try { localStorage.setItem('taches-vue', vue); } catch (e) { /* sans importance */ }
}


// -------------------------------------------------------------
//  Données gardées en mémoire entre deux écrans
// -------------------------------------------------------------
const etat = {
  vue: lireVue(),        // 'mes' ou 'foyer'
  filtre: 'toutes',      // 'toutes', 'importantes' ou un id de catégorie
  taches: [],            // tâches à faire + faites depuis 7 jours
  charge: false,
  membres: [],           // [{ user_id, prenom_affiche }]
  carnetActif: false,    // module Carnet de maison présent ?
  equipements: [],       // [{ id, nom, categorie, retire_le }] (Carnet de maison)
  faitesOuvertes: false, // section « Faites » dépliée ?
  defilement: 0,         // position de défilement de la liste
  brouillon: null,       // pré-remplissage du formulaire (titre…)
};
let nettoyagePrecedent = null;

async function chargerTaches(supabase) {
  const depuis = new Date(Date.now() - JOURS_FAITES_VISIBLES * 24 * 3600 * 1000).toISOString();
  const [{ data, error }] = await Promise.all([
    supabase.from('taches').select(COLONNES).or(`fait.eq.false,fait_le.gte.${depuis}`),
    chargerEquipements(supabase),
  ]);
  if (error) throw error;
  etat.taches = data;
  etat.charge = true;
}

/** Noms des équipements (« 🔧 Chaudière »). Sans eux, les tâches s'affichent quand même. */
async function chargerEquipements(supabase) {
  if (!etat.carnetActif) return;
  const { data, error } = await supabase.from('equipements').select('id, nom, categorie, retire_le').order('nom');
  if (error) console.warn('Tâches : équipements indisponibles', error);
  else etat.equipements = data;
}
const equipement = (id) => (id && etat.equipements.find((e) => e.id === id)) || null;

async function chargerMembres(supabase) {
  const { data, error } = await supabase.from('membres').select('user_id, prenom_affiche');
  if (error) throw error;
  etat.membres = data;
}

function memoriser(ligne) {
  const i = etat.taches.findIndex((t) => t.id === ligne.id);
  if (i >= 0) etat.taches[i] = ligne;
  else etat.taches.push(ligne);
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


export default {
  id: 'taches',
  nom: 'Tâches',
  icone: '✅',
  icone_svg: 'icones/modules/taches.svg',   // icône dessinée (en-tête de l'écran)
  ordre: 5,

  async afficher(zone, contexte) {
    chargerStyle();
    if (nettoyagePrecedent) nettoyagePrecedent();
    etat.carnetActif = (contexte.modules || []).some((m) => m.id === 'carnet');
    const [, premier, second, troisieme] = location.hash.replace(/^#\/?/, '').split('/');
    const depuisEquipement = etat.carnetActif && second === 'carnet' && troisieme ? troisieme : null;
    if (premier) return afficherFormulaire(zone, contexte, premier === 'nouvelle' ? null : premier, depuisEquipement);
    return afficherListe(zone, contexte);
  },
};


// =============================================================
//  ÉCRAN 1 — LA LISTE
// =============================================================
async function afficherListe(zone, contexte) {
  const { supabase, message } = contexte;
  const moi = contexte.utilisateur.id;
  const enCours = new Set();   // tâches en train d'être cochées

  // ---------- Vues : Mes tâches | Tout le foyer ---------------
  const boutonMes = h('button', { type: 'button', class: 'taches-vue', onclick: () => changerVue('mes') });
  const boutonFoyer = h('button', { type: 'button', class: 'taches-vue', onclick: () => changerVue('foyer') });
  const vues = h('div', { class: 'taches-vues', role: 'group', 'aria-label': 'Vue' }, boutonMes, boutonFoyer);

  // ---------- Ajout rapide ------------------------------------
  const champ = h('input', {
    type: 'text', class: 'taches-champ-rapide', maxlength: 120, autocomplete: 'off',
    autocapitalize: 'sentences', enterkeyhint: 'done', placeholder: 'Ajouter une tâche…',
    'aria-label': 'Nouvelle tâche',
  });
  const boutonPlus = h('button', {
    type: 'button', class: 'bouton principal taches-plus', 'aria-label': 'Nouvelle tâche avec tous les réglages',
    onclick: () => ouvrirNouvelle(),
  });
  const zoneRapide = h('div', { class: 'taches-rapide' });
  const ajout = h('div', { class: 'taches-ajout' }, champ, boutonPlus);

  champ.addEventListener('input', dessinerRapide);
  champ.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      if (champ.value.trim()) ajouterRapide(null);
    }
  });

  const zoneFiltres = h('div', { class: 'taches-puces', role: 'group', 'aria-label': 'Filtres' });
  const zoneListe = h('div', { class: 'taches-liste' });
  const zoneBas = h('div', {});
  zone.append(vues, ajout, zoneRapide, zoneFiltres, zoneListe, zoneBas);

  function dessinerRapide() {
    vider(zoneRapide);
    if (!champ.value.trim()) return;
    const auj = aujourdhui();
    const puce = (texte, action, classe = '') =>
      h('button', { type: 'button', class: `taches-puce taches-puce-rapide ${classe}`.trim(), onclick: action }, texte);
    zoneRapide.append(
      puce('+ Aujourd’hui', () => ajouterRapide(auj)),
      puce('+ Demain', () => ajouterRapide(ajouterJours(auj, 1))),
      puce('+ Sans date', () => ajouterRapide(null)),
      puce('Plus d’options…', () => ouvrirNouvelle(), 'options')
    );
  }

  /** Tâches de la vue choisie (mes tâches = les miennes + celles à deux). */
  const tachesDeLaVue = () =>
    etat.vue === 'mes' ? etat.taches.filter((t) => !t.assigne_a || t.assigne_a === moi) : etat.taches;

  // ---------- Dessin complet ----------------------------------
  function dessiner() {
    if (!zoneListe.isConnected) return;
    fermerLigneOuverte();
    const mes = etat.taches.filter((t) => !t.fait && (!t.assigne_a || t.assigne_a === moi)).length;
    const foyer = etat.taches.filter((t) => !t.fait).length;
    const remplir = (bouton, texte, n, actif) => {
      vider(bouton);
      bouton.append(texte);
      if (n) bouton.append(h('span', { class: 'taches-vue-nombre' }, String(n)));
      bouton.classList.toggle('actif', actif);
      bouton.setAttribute('aria-pressed', actif ? 'true' : 'false');
    };
    remplir(boutonMes, 'Mes tâches', mes, etat.vue === 'mes');
    remplir(boutonFoyer, 'Tout le foyer', foyer, etat.vue === 'foyer');

    const deLaVue = tachesDeLaVue();
    const aFaire = deLaVue.filter((t) => !t.fait);

    // Filtres : seulement ce qui existe dans la vue.
    const choix = [{ id: 'toutes', nom: 'Toutes' }];
    if (aFaire.some((t) => t.importante)) choix.push({ id: 'importantes', nom: '❗ Importantes' });
    for (const c of CATEGORIES) {
      if (deLaVue.some((t) => t.categorie === c.id)) choix.push({ id: c.id, nom: `${c.icone} ${c.nom}` });
    }
    if (!choix.some((c) => c.id === etat.filtre)) etat.filtre = 'toutes';
    vider(zoneFiltres);
    if (choix.length > 1) {
      for (const c of choix) {
        zoneFiltres.append(h('button', {
          type: 'button',
          class: `taches-puce${c.id === etat.filtre ? ' actif' : ''}`,
          'aria-pressed': c.id === etat.filtre ? 'true' : 'false',
          onclick: () => { etat.filtre = c.id; dessiner(); },
        }, c.nom));
      }
    }

    const filtrer = (liste) => {
      if (etat.filtre === 'toutes') return liste;
      if (etat.filtre === 'importantes') return liste.filter((t) => t.importante);
      return liste.filter((t) => t.categorie === etat.filtre);
    };
    const visibles = filtrer(aFaire);
    const faites = filtrer(deLaVue.filter((t) => t.fait))
      .sort((a, b) => String(b.fait_le).localeCompare(String(a.fait_le)));

    vider(zoneListe);
    if (!visibles.length) {
      zoneListe.append(
        etat.filtre === 'toutes'
          ? h('div', { class: 'carte taches-vide' },
              h('p', { class: 'taches-vide-titre' }, 'Rien à faire pour l’instant 🎉'),
              h('p', { class: 'petit' }, 'Écris une tâche ci-dessus pour l’ajouter.'))
          : h('p', { class: 'vide taches-vide-filtre' }, 'Aucune tâche à faire avec ce filtre.')
      );
    }
    for (const s of SECTIONS) {
      const liste = visibles.filter((t) => sectionDe(t) === s.id).sort(trierTaches);
      if (!liste.length) continue;
      zoneListe.append(
        h('section', { class: `taches-section taches-section-${s.id}` },
          h('h3', { class: 'taches-section-titre' }, s.nom, h('span', { class: 'taches-section-nombre' }, String(liste.length))),
          h('ul', { class: 'glisse-liste' }, liste.map((t) => ligneTache(t, s.id)))
        )
      );
    }

    if (faites.length) {
      const details = h('details', { class: 'taches-faites' },
        h('summary', {}, 'Faites', h('span', { class: 'taches-section-nombre' }, String(faites.length))),
        h('ul', { class: 'glisse-liste' }, faites.map((t) => ligneTache(t, 'faites'))),
        h('p', { class: 'petit taches-faites-aide' },
          `Les tâches faites disparaissent de la liste après ${JOURS_FAITES_VISIBLES} jours.`)
      );
      details.open = etat.faitesOuvertes;
      details.addEventListener('toggle', () => { etat.faitesOuvertes = details.open; });
      zoneListe.append(details);
    }

    vider(zoneBas);
    if (etat.taches.length) {
      zoneBas.append(h('p', { class: 'petit centre taches-astuce' },
        'Astuce : touche le rond pour cocher, la tâche pour la modifier, et fais-la glisser vers la gauche pour la reporter ou la supprimer.'));
    }
  }

  function ligneTache(t, section) {
    const details = [];
    if (section === 'faites') {
      const quand = t.fait_le ? dateRelative(versTexte(new Date(t.fait_le))) : '';
      const qui = t.fait_par ? ` par ${nomPersonne(t.fait_par, moi)}` : '';
      details.push(`faite ${quand}${qui}`.trim());
    } else if (t.echeance && !['aujourdhui', 'demain'].includes(section)) {
      details.push(section === 'semaine' ? dateRelative(t.echeance) : majuscule(dateRelative(t.echeance)));
    }
    if (etat.vue === 'foyer' || !t.assigne_a) {
      if (section !== 'faites') details.push(nomPersonne(t.assigne_a, moi));
    }
    const relie = equipement(t.equipement_id);
    if (relie) details.push(`🔧 ${relie.nom}`);
    if (t.repetition) details.push(`↻ ${texteRepetition(t)}`);
    if (t.rappel_jours !== null && t.rappel_jours !== undefined && !t.fait) details.push('⏰');
    if (t.notes) details.push('📝');
    const cat = categorie(t.categorie);

    const zoneCase = h('span', { class: 'taches-case-zone', 'aria-hidden': 'true' }, h('span', { class: 'taches-case' }));
    const actions = [];
    const reporter = !t.fait && (!t.echeance || t.echeance <= aujourdhui());
    if (reporter) actions.push({ texte: 'Demain', onclick: () => reporterADemain(t) });
    actions.push({ texte: 'Supprimer', classe: 'supprimer', onclick: () => supprimer(t) });

    let cible = null;   // endroit touché (le rond ou le reste de la ligne)
    const li = ligneGlissable({
      classe: ['taches-ligne', t.fait ? 'faite' : '', t.importante && !t.fait ? 'importante' : ''].filter(Boolean).join(' '),
      contenu: [
        zoneCase,
        h('span', { class: 'taches-texte' },
          h('span', { class: 'taches-titre' },
            t.importante && !t.fait ? h('span', { class: 'taches-important', 'aria-label': 'Importante' }, '!') : null,
            t.titre),
          details.length || cat
            ? h('span', { class: 'taches-details' },
                cat ? h('span', { class: 'taches-details-icone', 'aria-hidden': 'true' }, cat.icone) : null,
                details.join(' · '))
            : null
        ),
      ],
      actions,
      onAppui: () => {
        if (cible && zoneCase.contains(cible)) basculer(t, li);
        else ouvrir(t);
      },
    });
    li.addEventListener('pointerdown', (ev) => { cible = ev.target; }, true);
    li.addEventListener('keydown', () => { cible = null; }, true);
    const bouton = li.querySelector('.glisse-avant');
    if (bouton) bouton.setAttribute('aria-label', `${t.titre}${t.fait ? ' (faite)' : ''}. Touche le rond pour ${t.fait ? 'la remettre à faire' : 'cocher'}.`);
    return li;
  }

  // ---------- Actions -----------------------------------------
  function changerVue(vue) {
    if (etat.vue === vue) return;
    etat.vue = vue;
    ecrireVue(vue);
    dessiner();
  }

  function ouvrir(t) {
    etat.defilement = window.scrollY;
    aller(`taches/${t.id}`);
  }

  function ouvrirNouvelle() {
    const titre = champ.value.trim();
    etat.brouillon = {
      titre,
      assigne_a: etat.vue === 'mes' ? moi : null,
      categorie: categorie(etat.filtre) ? etat.filtre : null,
      importante: etat.filtre === 'importantes',
    };
    etat.defilement = window.scrollY;
    aller('taches/nouvelle');
  }

  async function ajouterRapide(echeance) {
    const titre = champ.value.trim();
    if (!titre) return;
    const donnees = {
      titre,
      echeance,
      assigne_a: etat.vue === 'mes' ? moi : null,
      categorie: categorie(etat.filtre) ? etat.filtre : null,
      importante: etat.filtre === 'importantes',
    };
    champ.value = '';
    dessinerRapide();
    const { data, error } = await supabase.from('taches').insert(donnees).select(COLONNES).single();
    if (error) {
      champ.value = titre;
      dessinerRapide();
      return message(`La tâche n’a pas pu être ajoutée : ${error.message}`, 'erreur');
    }
    memoriser(data);
    dessiner();
    message(`Tâche ajoutée ✅${echeance ? ` (${dateRelative(echeance)})` : ''}`, 'succes');
  }

  async function basculer(t, li) {
    if (enCours.has(t.id)) return;
    enCours.add(t.id);
    const fait = !t.fait;
    const avant = { fait: t.fait, fait_le: t.fait_le, fait_par: t.fait_par };
    Object.assign(t, { fait, fait_le: fait ? new Date().toISOString() : null, fait_par: fait ? moi : null });
    li.classList.toggle('faite', fait);
    li.classList.toggle('importante', t.importante && !fait);
    const pause = new Promise((r) => setTimeout(r, 450));   // le temps de voir la coche

    const { error } = await supabase.from('taches').update({ fait }).eq('id', t.id);
    await pause;
    enCours.delete(t.id);
    if (error) {
      Object.assign(t, avant);
      dessiner();
      return message(`Impossible d’enregistrer : ${error.message}`, 'erreur');
    }
    dessiner();
    if (!t.repetition) {
      message(fait ? `« ${t.titre} » faite ✅` : `« ${t.titre} » remise à faire`, fait ? 'succes' : 'info');
      return;
    }
    // Tâche qui revient : la base a créé (ou retiré) la suivante.
    try {
      await chargerTaches(supabase);
      dessiner();
    } catch (e) {
      console.error('Tâches : rechargement impossible', e);
    }
    const suivante = etat.taches.find((x) => x.precedente_id === t.id);
    if (fait) {
      message(suivante
        ? `« ${t.titre} » faite ✅ · prochaine fois ${dateRelative(suivante.echeance)}`
        : `« ${t.titre} » faite ✅`, 'succes');
    } else {
      message(`« ${t.titre} » remise à faire`);
    }
  }

  async function reporterADemain(t) {
    const demain = ajouterJours(aujourdhui(), 1);
    const avant = t.echeance;
    t.echeance = demain;
    dessiner();
    const { error } = await supabase.from('taches').update({ echeance: demain }).eq('id', t.id);
    if (error) {
      t.echeance = avant;
      dessiner();
      return message(`Impossible de reporter : ${error.message}`, 'erreur');
    }
    message(`« ${t.titre} » reportée à demain`, 'succes');
  }

  async function supprimer(t) {
    if (t.repetition && !t.fait && !confirm(
      `Supprimer « ${t.titre} » ?\n\nC’est une tâche qui revient (${texteRepetition(t)}) : elle ne reviendra plus.`)) return;
    etat.taches = etat.taches.filter((x) => x.id !== t.id);
    dessiner();
    const { error } = await supabase.from('taches').delete().eq('id', t.id);
    if (error) {
      message(error.message, 'erreur');
      return rechargerBientot();
    }
    message(`« ${t.titre} » supprimée`, 'succes');
  }

  // ---------- Chargement et synchro en direct -----------------
  let minuteur = null;
  function rechargerBientot() {
    clearTimeout(minuteur);
    minuteur = setTimeout(async () => {
      try {
        await chargerTaches(supabase);
        dessiner();
      } catch (e) {
        console.error('Tâches : rechargement impossible', e);
      }
    }, 300);
  }

  const revenir = etat.defilement;
  etat.defilement = 0;
  if (etat.charge) {
    // Déjà en mémoire (retour du formulaire) : affichage immédiat,
    // puis mise à jour en arrière-plan.
    dessiner();
    requestAnimationFrame(() => window.scrollTo(0, revenir));
    Promise.all([chargerTaches(supabase), chargerMembres(supabase)])
      .then(dessiner)
      .catch((e) => console.error('Tâches : rechargement impossible', e));
  } else {
    zoneListe.append(h('p', { class: 'chargement' }, 'Chargement…'));
    try {
      await Promise.all([chargerTaches(supabase), chargerMembres(supabase)]);
      dessiner();
    } catch (e) {
      vider(zoneListe);
      zoneListe.append(h('p', { class: 'vide' }, 'Impossible de charger les tâches. Vérifie ta connexion.'));
      message(e.message, 'erreur');
    }
  }

  const canal = supabase
    .channel('taches-liste')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'taches' }, rechargerBientot)
    .subscribe((etatCanal) => {
      if (etatCanal === 'CHANNEL_ERROR' || etatCanal === 'TIMED_OUT') {
        console.warn('Tâches : synchro en direct indisponible', etatCanal);
      }
    });

  // Retour au premier plan (iPhone) : on recharge (et si le jour a
  // changé pendant la nuit, les sections sont remises à jour).
  const auRetour = () => {
    if (document.visibilityState === 'visible') rechargerBientot();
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
//  ÉCRAN 2 — AJOUTER / MODIFIER UNE TÂCHE
// =============================================================
// « depuisEquipement » : ouvert depuis la fiche de cet équipement
// (Carnet de maison) ; on y revient en quittant le formulaire.
async function afficherFormulaire(zone, contexte, id, depuisEquipement = null) {
  const { supabase, message } = contexte;
  const moi = contexte.utilisateur.id;
  const adresse = location.hash;
  const retour = depuisEquipement ? `carnet/${depuisEquipement}` : 'taches';

  // La tâche à modifier (en mémoire, sinon dans la base).
  let existante = null;
  if (id) {
    existante = etat.taches.find((t) => t.id === id) || null;
    if (!existante) {
      const { data } = await supabase.from('taches').select(COLONNES).eq('id', id).maybeSingle();
      existante = data || null;
    }
    if (!existante) {
      zone.append(
        h('div', { class: 'carte' },
          h('p', {}, 'Cette tâche n’existe plus (elle a peut-être été supprimée sur l’autre téléphone).'),
          h('a', { class: 'bouton large', href: `#/${retour}` }, depuisEquipement ? '‹ Retour à l’équipement' : '‹ Retour aux tâches'))
      );
      return;
    }
  }
  if (!etat.membres.length) {
    try { await chargerMembres(supabase); } catch (e) { console.warn('Tâches : membres indisponibles', e); }
  }
  if (etat.carnetActif && (depuisEquipement || !etat.equipements.length)) await chargerEquipements(supabase);
  if (location.hash !== adresse) return;   // on a changé d'écran pendant la lecture
  const brouillon = existante ? null : (etat.brouillon || {});
  etat.brouillon = null;
  // Nouvel entretien : tout est proposé, sauf la date (à choisir).
  const aEntretenir = existante ? null : equipement(depuisEquipement);
  const entretien = aEntretenir ? {
    titre: `Entretien ${aEntretenir.nom}`,
    categorie: ENTRETIEN_CATEGORIES[aEntretenir.categorie] || ENTRETIEN_CATEGORIE_AUTRE,
    repetition: 'mois',
    intervalle: ENTRETIEN_MOIS,
    equipement_id: aEntretenir.id,
  } : {};
  const depart = existante || {
    titre: brouillon.titre || '', notes: '', categorie: brouillon.categorie || null,
    assigne_a: brouillon.assigne_a === undefined ? moi : brouillon.assigne_a,
    echeance: null, importante: !!brouillon.importante,
    repetition: null, intervalle: 1, jours_semaine: null, depuis_fait: false,
    rappel_jours: null, rappel_heure: null, equipement_id: null,
    ...entretien,
  };

  // Valeurs en cours de saisie
  let echeance = depart.echeance;
  let assigne = depart.assigne_a;
  let rep = depart.repetition || '';
  let intervalle = depart.intervalle || 1;
  let jours = depart.jours_semaine && depart.jours_semaine.length ? [...depart.jours_semaine] : [];
  let joursChoisisALaMain = jours.length > 0;
  let depuisFait = !!depart.depuis_fait;
  // Rappel : null = aucun, sinon nombre de jours avant la date limite.
  let rappelJours = depart.rappel_jours === undefined ? null : depart.rappel_jours;
  let rappelHeure = depart.rappel_heure ? String(depart.rappel_heure).slice(0, 5) : null;
  let rappelAutre = rappelJours !== null && rappelJours >= RAPPEL_AUTRE_MIN;   // « Autre… » choisi
  let heureChoisieALaMain = rappelHeure !== null;
  let modifie = false;

  // ---------- Titre -------------------------------------------
  const champTitre = h('input', {
    type: 'text', id: 'tache-titre', maxlength: 120, autocomplete: 'off',
    autocapitalize: 'sentences', enterkeyhint: 'done', placeholder: 'Ex. : Sortir les poubelles, appeler le pédiatre…',
  });
  champTitre.value = depart.titre;
  champTitre.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); champTitre.blur(); } });

  // ---------- Date limite -------------------------------------
  const puceDate = (texte, valeur) => h('button', {
    type: 'button', class: 'taches-puce',
    onclick: () => choisirDate(valeur()),
  }, texte);
  const puceAujourdhui = puceDate('Aujourd’hui', () => aujourdhui());
  const puceDemain = puceDate('Demain', () => ajouterJours(aujourdhui(), 1));
  const puceSans = puceDate('Sans date', () => null);
  const texteAutre = h('span', {}, '📅 Autre date');
  const champDate = h('input', { type: 'date', class: 'taches-champ-date', 'aria-label': 'Choisir une date' });
  const puceAutre = h('label', { class: 'taches-puce taches-puce-date' }, texteAutre, champDate);
  champDate.addEventListener('click', () => {
    // Sur ordinateur, ouvre le calendrier d'un clic.
    try { if (champDate.showPicker) champDate.showPicker(); } catch (e) { /* sans importance */ }
  });
  champDate.addEventListener('change', () => {
    if (dateValide(champDate.value)) choisirDate(champDate.value);
  });

  const aideDate = h('p', { class: 'taches-aide taches-date-aide', hidden: true }, 'Choisis la date de la prochaine fois.');

  function choisirDate(valeur) {
    if (!valeur && rep) {
      message('Une tâche qui revient a besoin d’une date. Choisis « Jamais » dans « Répéter » pour la retirer.');
      return;
    }
    if (!valeur && rappelJours !== null) {
      rappelJours = null;
      rappelAutre = false;
      message('Rappel retiré : une tâche sans date n’a pas de rappel.');
    }
    modifie = true;
    if (joursActifs() && valeur) {
      if (!joursChoisisALaMain) {
        jours = [numeroJour(valeur)];
      } else if (!jours.includes(numeroJour(valeur))) {
        // La date ne tombe pas sur un jour coché : on passe au
        // premier jour coché qui suit, et on le dit.
        valeur = premierJourChoisi(valeur, jours);
        message(`Prochaine fois : ${dateCourte(valeur)} (premier jour choisi)`);
      }
    }
    echeance = valeur;
    dessinerDate();
    dessinerRepetition();
  }

  /** Toutes les semaines, à des jours précis ? */
  const joursActifs = () => rep === 'semaine' && !depuisFait;

  /** Remet la date sur un jour coché (à partir de « depuis »). */
  function calerSurLesJours(depuis) {
    if (!joursActifs() || !jours.length) return;
    echeance = premierJourChoisi(depuis, jours);
  }

  function dessinerDate() {
    const auj = aujourdhui();
    const demain = ajouterJours(auj, 1);
    const autre = echeance && echeance !== auj && echeance !== demain;
    const sansDate = !echeance && !rep;   // une tâche qui revient attend une date
    puceAujourdhui.classList.toggle('actif', echeance === auj);
    puceDemain.classList.toggle('actif', echeance === demain);
    puceSans.classList.toggle('actif', sansDate);
    aideDate.hidden = Boolean(echeance) || !rep;
    puceAutre.classList.toggle('actif', !!autre);
    texteAutre.textContent = autre ? `📅 ${majuscule(dateCourte(echeance))}` : '📅 Autre date';
    champDate.value = echeance || '';
    for (const [p, actif] of [[puceAujourdhui, echeance === auj], [puceDemain, echeance === demain], [puceSans, sansDate]]) {
      p.setAttribute('aria-pressed', actif ? 'true' : 'false');
    }
    dessinerRappel();   // le rappel dépend de la date
  }

  // ---------- Pour qui ----------------------------------------
  const zonePersonnes = h('div', { class: 'taches-segments', role: 'group', 'aria-label': 'Pour qui' });
  function dessinerPersonnes() {
    vider(zonePersonnes);
    const choix = [...personnes(moi).map((m) => m.user_id), null];
    zonePersonnes.style.setProperty('--colonnes', String(choix.length));
    for (const idPersonne of choix) {
      const actif = (assigne || null) === idPersonne;
      zonePersonnes.append(h('button', {
        type: 'button',
        class: `taches-segment${actif ? ' actif' : ''}`,
        'aria-pressed': actif ? 'true' : 'false',
        onclick: () => { assigne = idPersonne; modifie = true; dessinerPersonnes(); dessinerRappel(); },
      }, nomPersonne(idPersonne, moi)));
    }
  }

  // ---------- Catégorie + importante --------------------------
  const choixCategorie = h('select', { id: 'tache-categorie' },
    h('option', { value: '' }, 'Sans catégorie'),
    CATEGORIES.map((c) => h('option', { value: c.id }, `${c.icone} ${c.nom}`)));
  choixCategorie.value = categorie(depart.categorie) ? depart.categorie : '';

  // ---------- Équipement (Carnet de maison) -------------------
  const choixEquipement = h('select', { id: 'tache-equipement' });
  {
    const relie = depart.equipement_id || '';
    // Les anciens équipements ne sont pas proposés (sauf s'il est déjà relié).
    const proposes = etat.equipements.filter((e) => !e.retire_le || e.id === relie)
      .sort((a, b) => a.nom.localeCompare(b.nom, 'fr', { sensitivity: 'base', numeric: true }));
    choixEquipement.append(h('option', { value: '' }, 'Aucun'));
    // Nom pas encore lu (connexion) : le lien est gardé tel quel.
    if (relie && !proposes.some((e) => e.id === relie)) choixEquipement.append(h('option', { value: relie }, 'Équipement relié'));
    for (const e of proposes) choixEquipement.append(h('option', { value: e.id }, e.nom));
    choixEquipement.value = relie;
  }
  const blocEquipement = etat.carnetActif && choixEquipement.options.length > 1
    ? h('div', { class: 'taches-equipement' }, h('label', { for: 'tache-equipement' }, '🔧 Équipement'), choixEquipement)
    : null;

  const caseImportante = h('input', { type: 'checkbox', id: 'tache-importante' });
  caseImportante.checked = !!depart.importante;
  caseImportante.addEventListener('change', () => dessinerRappel());

  // ---------- Répéter -----------------------------------------
  const choixRepetition = h('select', { id: 'tache-repetition' },
    REPETITIONS.map((r) => h('option', { value: r.id }, r.nom)));
  choixRepetition.value = rep;
  const zoneRepetition = h('div', { class: 'taches-repetition' });

  choixRepetition.addEventListener('change', () => {
    rep = choixRepetition.value;
    if (rep && !echeance) echeance = aujourdhui();   // une tâche qui revient a toujours une date
    if (joursActifs()) {
      if (!joursChoisisALaMain || !jours.length) jours = [numeroJour(echeance)];
      else calerSurLesJours(echeance);
    }
    dessinerDate();
    dessinerRepetition();
  });

  const reglageIntervalle = compteur({
    valeur: intervalle, min: 1, max: INTERVALLE_MAX, etiquette: 'd’intervalle',
    onChange: (v) => { intervalle = v; modifie = true; dessinerRepetition(); },
  });
  const texteFrequence = h('span', { class: 'taches-intervalle-texte' });

  const caseDepuisFait = h('input', { type: 'checkbox', id: 'tache-depuis-fait' });
  caseDepuisFait.checked = depuisFait;
  caseDepuisFait.addEventListener('change', () => {
    depuisFait = caseDepuisFait.checked;
    if (joursActifs()) {
      if (!jours.length) jours = [numeroJour(echeance)];
      calerSurLesJours(echeance);
      dessinerDate();
    }
    dessinerRepetition();
  });
  const ligneDepuisFait = h('label', { class: 'taches-case-option', for: 'tache-depuis-fait' },
    caseDepuisFait,
    h('span', {},
      'Compter à partir du jour où c’est fait',
      h('span', { class: 'taches-aide' }, 'Ex. : changer les draps 15 jours après la dernière fois.'))
  );

  const zoneJours = h('div', { class: 'taches-jours', role: 'group', 'aria-label': 'Jours de la semaine' });

  function dessinerRepetition() {
    vider(zoneRepetition);
    dessinerRappel();   // la phrase du rappel parle de la répétition
    const r = repetition(rep);
    if (!r.id) return;
    texteFrequence.textContent = phraseFrequence(r, intervalle);
    zoneRepetition.append(
      h('div', { class: 'taches-intervalle' }, texteFrequence, reglageIntervalle.el)
    );
    if (r.id === 'semaine' && !depuisFait) {
      vider(zoneJours);
      JOURS_BOUTONS.forEach((lettre, i) => {
        const numero = i + 1;
        const actif = jours.includes(numero);
        zoneJours.append(h('button', {
          type: 'button',
          class: `taches-jour${actif ? ' actif' : ''}`,
          'aria-pressed': actif ? 'true' : 'false',
          'aria-label': JOURS[i],
          onclick: () => {
            if (actif && jours.length === 1) return message('Garde au moins un jour.');
            jours = actif ? jours.filter((j) => j !== numero) : [...jours, numero].sort((a, b) => a - b);
            joursChoisisALaMain = true;
            modifie = true;
            // La date suit les jours : premier jour coché à partir d'aujourd'hui.
            calerSurLesJours(aujourdhui());
            dessinerDate();
            dessinerRepetition();
          },
        }, lettre));
      });
      zoneRepetition.append(zoneJours);
    }
    zoneRepetition.append(ligneDepuisFait);
  }

  // ---------- Rappel ------------------------------------------
  // Un seul rappel par tâche : le jour même, la veille, 2 jours
  // avant ou « Autre… » (3 à 30 jours), à une heure précise.
  // Il suit les tâches qui reviennent (recopié par la base).
  const zonePucesRappel = h('div', { class: 'taches-rappel-puces', role: 'group', 'aria-label': 'Rappel' });
  const zoneRappelReglages = h('div', { class: 'taches-rappel-reglages' });
  const texteAutreJours = h('span', { class: 'taches-intervalle-texte' });
  const reglageRappelAutre = compteur({
    valeur: rappelAutre ? rappelJours : RAPPEL_AUTRE_MIN, min: RAPPEL_AUTRE_MIN, max: RAPPEL_AUTRE_MAX,
    etiquette: 'de jours avant',
    onChange: (v) => { rappelJours = v; modifie = true; dessinerRappel(); },
  });
  const champHeure = h('input', { type: 'time', id: 'tache-rappel-heure', class: 'taches-rappel-heure', step: 60 });
  champHeure.addEventListener('change', () => {
    if (/^\d{2}:\d{2}/.test(champHeure.value)) {
      rappelHeure = champHeure.value.slice(0, 5);
      heureChoisieALaMain = true;
      modifie = true;
    } else {
      champHeure.value = rappelHeure || '';   // heure effacée : on garde la précédente
    }
    // Seulement la phrase et les puces : la case de l'heure n'est pas
    // redessinée (sur iPhone, la roue se fermait toute seule).
    dessinerRappel();
  });
  // Lignes « 4 jours avant » et « À 20:00 » : créées une seule fois,
  // puis montrées ou cachées.
  const ligneAutre = h('div', { class: 'taches-intervalle' }, texteAutreJours, reglageRappelAutre.el);
  const ligneHeure = h('div', { class: 'taches-rappel-ligne-heure' },
    h('label', { class: 'taches-rappel-a', for: 'tache-rappel-heure' }, 'À'), champHeure);
  zoneRappelReglages.append(ligneAutre, ligneHeure);
  const phraseRappel = h('p', { class: 'taches-aide taches-rappel-phrase' });
  const noteVeille = h('p', { class: 'taches-aide taches-rappel-phrase' });
  const carteRappel = h('section', { class: 'carte taches-carte taches-champs taches-carte-rappel' },
    h('label', {}, 'Rappel'),
    zonePucesRappel,
    zoneRappelReglages,
    phraseRappel,
    noteVeille
  );

  function choisirRappel(choix) {
    if (!echeance) return message('Choisis d’abord une date limite.');
    modifie = true;
    if (choix.id === 'aucun') {
      rappelJours = null;
      rappelAutre = false;
    } else if (choix.id === 'autre') {
      rappelAutre = true;
      rappelJours = reglageRappelAutre.valeur;
    } else {
      rappelAutre = false;
      rappelJours = choix.jours;
    }
    // Heure proposée d'office, tant qu'on ne l'a pas changée soi-même.
    if (rappelJours !== null && (!heureChoisieALaMain || !rappelHeure)) {
      rappelHeure = rappelJours === 0 ? RAPPEL_HEURE_JOUR_MEME : RAPPEL_HEURE_AVANT;
    }
    dessinerRappel();
  }

  /** À qui part le rappel : « Nathan », « Nathan et Charlotte ». */
  function destinatairesRappel() {
    if (assigne) return nomPersonne(assigne, moi);
    const noms = personnes(moi).map((m) => nomPersonne(m.user_id, moi));
    if (noms.length <= 1) return noms.join('') || TEXTE_TOUS;
    return `${noms.slice(0, -1).join(', ')} et ${noms[noms.length - 1]}`;
  }

  /** « puis chaque dimanche », « puis à chaque fois »… */
  function suiteRappel() {
    if (!rep) return '';
    const n = intervalle || 1;
    if (rep === 'jour' && n === 1) return ', puis chaque jour';
    if (rep === 'semaine' && !depuisFait && n === 1 && jours.length === 1) {
      const index = (((jours[0] - 1 - rappelJours) % 7) + 7) % 7;
      return `, puis chaque ${JOURS[index].toLowerCase()}`;
    }
    return ', puis à chaque fois';
  }

  function texteRappel() {
    if (!echeance) return 'Choisis une date limite pour ajouter un rappel.';
    if (rappelJours === null) return '';
    const jour = ajouterJours(echeance, -rappelJours);
    const maintenant = new Date();
    const heureNow = `${deux(maintenant.getHours())}:${deux(maintenant.getMinutes())}`;
    const momentPasse = `${jour} ${rappelHeure}` <= `${aujourdhui()} ${heureNow}`;
    if (momentPasse) {
      // Rappel déjà enregistré tel quel : il a eu lieu (ou était coupé).
      const inchange = existante && existante.echeance === echeance
        && existante.rappel_jours === rappelJours
        && String(existante.rappel_heure || '').slice(0, 5) === rappelHeure;
      return (inchange ? 'L’heure de ce rappel est passée.' : 'Ce moment est déjà passé\u00a0: pas de rappel cette fois.') +
        (rep ? ` Il partira les prochaines fois, à ${destinatairesRappel()}.` : '');
    }
    const d = lireDate(jour);
    const options = { weekday: 'long', day: 'numeric', month: 'short' };
    if (d.getFullYear() !== maintenant.getFullYear()) options.year = 'numeric';
    const quand = jour === aujourdhui() ? 'aujourd’hui'
      : jour === ajouterJours(aujourdhui(), 1) ? 'demain'
        : d.toLocaleDateString('fr-BE', options);
    return `Rappel ${quand} à ${rappelHeure}${suiteRappel()}. ` +
      `Envoyé à ${destinatairesRappel()}.`;
  }

  function dessinerRappel() {
    const actif = rappelJours === null ? 'aucun'
      : rappelAutre ? 'autre'
        : (RAPPELS.find((r) => r.jours === rappelJours) || { id: 'autre' }).id;
    carteRappel.classList.toggle('sans-date', !echeance);
    vider(zonePucesRappel);
    for (const choix of RAPPELS) {
      const estActif = !!echeance && choix.id === actif;
      zonePucesRappel.append(h('button', {
        type: 'button',
        class: `taches-puce${estActif ? ' actif' : ''}`,
        'aria-pressed': estActif ? 'true' : 'false',
        'aria-disabled': echeance ? 'false' : 'true',
        onclick: () => choisirRappel(choix),
      }, choix.nom));
    }
    const avecRappel = !!echeance && rappelJours !== null;
    zoneRappelReglages.style.display = avecRappel ? '' : 'none';
    ligneAutre.style.display = avecRappel && rappelAutre ? '' : 'none';
    if (avecRappel && rappelAutre) {
      texteAutreJours.textContent = `${rappelJours} jours avant`;
      reglageRappelAutre.regler(rappelJours);
    }
    // Jamais pendant qu'on fait tourner la roue de l'heure.
    if (avecRappel && document.activeElement !== champHeure && champHeure.value !== (rappelHeure || '')) {
      champHeure.value = rappelHeure || '';
    }
    phraseRappel.textContent = texteRappel();
    noteVeille.textContent = echeance && rappelJours === 1 && caseImportante.checked
      ? 'Pas répétée dans l’alerte «\u00a0veille au soir\u00a0».'
      : '';
  }

  // ---------- Notes -------------------------------------------
  const champNotes = h('textarea', { id: 'tache-notes', rows: 2, maxlength: 2000, placeholder: 'Précisions, numéro à appeler…' });
  champNotes.value = depart.notes || '';
  const ajusterNotes = () => {
    champNotes.style.height = 'auto';
    champNotes.style.height = `${champNotes.scrollHeight + 2}px`;
  };
  champNotes.addEventListener('input', ajusterNotes);
  requestAnimationFrame(ajusterNotes);

  // ---------- Enregistrer / annuler ---------------------------
  const boutonEnregistrer = h('button', { type: 'button', class: 'bouton principal' }, existante ? 'Enregistrer' : 'Ajouter');
  const boutonAnnuler = h('button', { type: 'button', class: 'bouton' }, 'Annuler');
  const quitter = () => aller(retour, true);

  boutonAnnuler.addEventListener('click', () => {
    if (modifie && !confirm('Abandonner les modifications ?')) return;
    quitter();
  });

  boutonEnregistrer.addEventListener('click', async () => {
    const titre = champTitre.value.trim();
    if (!titre) {
      message('Écris ce qu’il faut faire.', 'erreur');
      champTitre.focus();
      return;
    }
    if (rep && !echeance) {
      message('Choisis la date de la prochaine fois.', 'erreur');
      champTitre.closest('.carte').scrollIntoView({ block: 'start' });
      return;
    }
    let date = echeance;
    const joursFinal = rep === 'semaine' && !depuisFait ? [...jours].sort((a, b) => a - b) : null;
    // Toutes les semaines à des jours précis : la date limite
    // tombe sur le premier jour choisi (à partir de la date prévue).
    if (joursFinal && joursFinal.length && date) {
      let essais = 0;
      while (!joursFinal.includes(numeroJour(date)) && essais < 7) { date = ajouterJours(date, 1); essais += 1; }
    }
    const donnees = {
      titre,
      notes: champNotes.value.trim(),
      categorie: choixCategorie.value || null,
      assigne_a: assigne || null,
      echeance: date,
      importante: caseImportante.checked,
      repetition: rep || null,
      intervalle: rep ? intervalle : 1,
      jours_semaine: joursFinal,
      depuis_fait: rep ? depuisFait : false,
      // Rappel : seulement avec une date (la base le refuse sinon).
      rappel_jours: date && rappelJours !== null ? rappelJours : null,
      rappel_heure: date && rappelJours !== null ? rappelHeure : null,
      equipement_id: choixEquipement.value || null,
    };
    // Le départ de la série (le « rythme ») est redonné seulement
    // si la date ou la répétition ont changé.
    const memeJours = (a, b) => JSON.stringify(a || null) === JSON.stringify(b || null);
    const serieChangee = !existante
      || date !== existante.echeance
      || (rep || null) !== (existante.repetition || null)
      || donnees.intervalle !== existante.intervalle
      || !memeJours(joursFinal, existante.jours_semaine)
      || donnees.depuis_fait !== existante.depuis_fait;
    if (serieChangee) donnees.serie_debut = rep ? date : null;

    boutonEnregistrer.disabled = true;
    boutonEnregistrer.textContent = 'Enregistrement…';
    const requete = existante
      ? supabase.from('taches').update(donnees).eq('id', existante.id)
      : supabase.from('taches').insert(donnees);
    const { data, error } = await requete.select(COLONNES).single();
    if (error) {
      boutonEnregistrer.disabled = false;
      boutonEnregistrer.textContent = existante ? 'Enregistrer' : 'Ajouter';
      return message(`Impossible d’enregistrer : ${error.message}`, 'erreur');
    }
    memoriser(data);
    modifie = false;
    message(existante ? 'Tâche enregistrée ✅' : aEntretenir ? 'Entretien ajouté ✅ (aussi dans Tâches)' : 'Tâche ajoutée ✅', 'succes');
    quitter();
  });

  async function supprimerTache() {
    const texte = existante.repetition && !existante.fait
      ? `Supprimer « ${existante.titre} » ?\n\nC’est une tâche qui revient (${texteRepetition(existante)}) : elle ne reviendra plus.`
      : `Supprimer « ${existante.titre} » ?`;
    if (!confirm(texte)) return;
    const { error } = await supabase.from('taches').delete().eq('id', existante.id);
    if (error) return message(error.message, 'erreur');
    etat.taches = etat.taches.filter((t) => t.id !== existante.id);
    message(`« ${existante.titre} » supprimée`, 'succes');
    quitter();
  }

  // ---------- Mise en page ------------------------------------
  const infoFaite = existante && existante.fait
    ? h('p', { class: 'taches-info-faite' },
        `✓ Faite ${existante.fait_le ? dateRelative(versTexte(new Date(existante.fait_le))) : ''}` +
        `${existante.fait_par ? ` par ${nomPersonne(existante.fait_par, moi)}` : ''}`)
    : null;

  const formulaire = h('div', { class: 'taches-formulaire' },
    h('a', { class: 'taches-retour', href: `#/${retour}` },
      depuisEquipement ? `‹ ${(equipement(depuisEquipement) || { nom: 'Équipement' }).nom}` : '‹ Tâches'),
    h('h2', { class: 'taches-formulaire-titre' }, existante ? 'Modifier la tâche' : aEntretenir ? 'Nouvel entretien' : 'Nouvelle tâche'),
    infoFaite,

    h('section', { class: 'carte taches-carte taches-champs' },
      h('label', { for: 'tache-titre' }, 'À faire'),
      champTitre,
      h('label', {}, 'Date limite'),
      h('div', { class: 'taches-dates' }, puceAujourdhui, puceDemain, puceAutre, puceSans),
      aideDate,
      h('label', {}, 'Pour qui'),
      zonePersonnes,
      h('div', { class: 'taches-ligne-champs' },
        h('div', {}, h('label', { for: 'tache-categorie' }, 'Catégorie'), choixCategorie),
        h('label', { class: 'taches-case-importante', for: 'tache-importante' },
          caseImportante, h('span', {}, '❗ Importante'))
      ),
      blocEquipement
    ),

    h('section', { class: 'carte taches-carte taches-champs' },
      h('label', { for: 'tache-repetition' }, 'Répéter'),
      choixRepetition,
      zoneRepetition
    ),

    carteRappel,

    h('section', { class: 'carte taches-carte taches-champs' },
      h('label', { for: 'tache-notes' }, 'Notes'),
      champNotes
    ),

    existante
      ? h('button', { type: 'button', class: 'bouton discret large taches-supprimer', onclick: supprimerTache }, '🗑️ Supprimer la tâche')
      : null,

    h('div', { class: 'taches-barre-bas' }, boutonAnnuler, boutonEnregistrer)
  );
  formulaire.addEventListener('input', () => { modifie = true; });
  formulaire.addEventListener('change', () => { modifie = true; });

  dessinerDate();
  dessinerPersonnes();
  dessinerRepetition();
  zone.append(formulaire);
  if (!existante && !depart.titre) champTitre.focus();
}
