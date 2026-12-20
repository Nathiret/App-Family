// =============================================================
//  MODULE « REPAS »
// =============================================================
//  - Planning de la semaine, du lundi au dimanche, midi et soir
//  - Plusieurs plats par créneau : une recette de la bibliothèque
//    ou un simple texte (sans ingrédients)
//  - Nombre de personnes par repas (ingrédients adaptés)
//  - Restes : sur un repas du soir, des portions en plus pour le
//    lendemain midi (affichées automatiquement le lendemain)
//  - « Copier la semaine précédente »
//  - Mise à jour en direct sur les deux téléphones
//
//  Écrans, selon l'adresse :
//    #/repas                          le planning
//    #/repas/ajouter/<date>/<midi|soir> choisir un plat à ajouter
//    #/repas/changer/<id>             remplacer le plat d'un repas
//    #/repas/courses/<lundi>          vérifier puis envoyer les
//                                     ingrédients de la semaine aux courses
//    #/repas/courses/recette/<id>/<n> idem pour une seule recette
//                                     (bouton de la fiche recette)
//
//  Base de données : table « repas_planifies »
//  (script supabase/03-recettes-repas.sql). L'envoi aux courses
//  écrit dans « articles_courses » (module Courses).
//  Les recettes viennent du module Recettes.
//
//  Les textes affichés sont écrits directement ici : pour en
//  changer un, cherche la phrase dans ce fichier et modifie-la.
// =============================================================

import { h, vider, compteur } from '../../core/ui.js';
import { ligneGlissable, fermerLigneOuverte } from '../../core/glisser.js';
import {
  chargerRecettes, CATEGORIES, PERSONNES_PAR_DEFAUT,
  cheminVignette, lienConnu, liensPhotos, oublierLien, texteQuantite,
} from '../recettes/module.js';
import { RAYONS } from '../courses/module.js';


// -------------------------------------------------------------
//  RÉGLAGES
// -------------------------------------------------------------
// Masquer les midis du lundi au vendredi (true = masqués,
// false = toujours affichés). Un midi masqué apparaît quand même
// s'il contient un plat ou des restes, et le bouton « + Midi »
// du jour permet d'en ajouter un.
const MASQUER_MIDIS_SEMAINE = true;

const RESTES_MAX = 20;                 // portions de restes au maximum
const PERSONNES_MAX = 50;              // personnes par repas au maximum
const RAPIDE_MAX_MINUTES = 30;         // filtre « Rapides » : temps total maximum

// Noms affichés des jours et des créneaux.
const JOURS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
const CRENEAUX = [
  { id: 'midi', nom: 'Midi' },
  { id: 'soir', nom: 'Soir' },
];
const ICONE_SANS_RECETTE = '🍽️';       // icône d'un plat écrit sans recette
const ICONE_RESTES = '↺';              // icône de la ligne « Restes »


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
const lundiDe = (texte) => ajouterJours(texte, -indexJour(texte));
const dateValide = (texte) => /^\d{4}-\d{2}-\d{2}$/.test(texte || '') && !Number.isNaN(lireDate(texte).getTime());

const nomJour = (texte) => JOURS[indexJour(texte)];
const nomCreneau = (id) => (CRENEAUX.find((c) => c.id === id) || CRENEAUX[0]).nom;
/** « 30 nov. » */
const dateCourte = (texte) => lireDate(texte).toLocaleDateString('fr-BE', { day: 'numeric', month: 'short' });
/** « Lundi 30 novembre » */
const dateLongue = (texte) => `${nomJour(texte)} ${lireDate(texte).toLocaleDateString('fr-BE', { day: 'numeric', month: 'long' })}`;

/** « Cette semaine », « Semaine prochaine », « Dans 3 semaines »… */
function texteSemaine(lundi) {
  const ecart = Math.round((lireDate(lundi) - lireDate(lundiDe(aujourdhui()))) / (7 * 24 * 3600 * 1000));
  if (ecart === 0) return 'Cette semaine';
  if (ecart === 1) return 'Semaine prochaine';
  if (ecart === -1) return 'Semaine dernière';
  return ecart > 1 ? `Dans ${ecart} semaines` : `Il y a ${-ecart} semaines`;
}


// -------------------------------------------------------------
//  Petits outils
// -------------------------------------------------------------
const COLONNES = 'id, jour, creneau, position, recette_id, titre, personnes, restes, envoye_courses, cree_le';

const simplifier = (texte) =>
  String(texte || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const categorie = (id) => CATEGORIES.find((c) => c.id === id) || CATEGORIES[0];
const pluriel = (n, un, plusieurs) => `${n} ${n > 1 ? plusieurs : un}`;

function tempsTotal(r) {
  if (r.temps_preparation === null && r.temps_cuisson === null) return null;
  return (r.temps_preparation || 0) + (r.temps_cuisson || 0);
}
function formaterDuree(minutes) {
  if (minutes < 60) return `${minutes} min`;
  const heures = Math.floor(minutes / 60);
  const reste = minutes % 60;
  return reste ? `${heures} h ${deux(reste)}` : `${heures} h`;
}

// Ordre des plats dans un créneau : position, puis date d'ajout.
const trierPlats = (a, b) => (a.position - b.position) || String(a.cree_le).localeCompare(String(b.cree_le));

// ---------- Vignettes photo des recettes --------------------
//  Même photo que dans la liste des recettes (petite version).
//  Les liens manquants sont demandés tous ensemble, juste après
//  l'affichage (une seule requête).
let vignettesEnAttente = [];

/** Petite case carrée : photo de la recette, sinon son icône. */
function vignette(r, classe) {
  const icone = r ? categorie(r.categorie).icone : ICONE_SANS_RECETTE;
  const caseVignette = h('span', { class: classe, 'aria-hidden': 'true' });
  if (!r || !r.photo) {
    caseVignette.append(icone);
    return caseVignette;
  }
  const chemin = cheminVignette(r.photo);
  const image = h('img', { alt: '', decoding: 'async' });
  image.addEventListener('error', () => { oublierLien(chemin); image.replaceWith(icone); });
  const deja = lienConnu(chemin);
  if (deja) image.src = deja;
  else vignettesEnAttente.push({ chemin, image, icone });
  caseVignette.append(image);
  return caseVignette;
}

async function chargerVignettes(supabase) {
  const enAttente = vignettesEnAttente;
  vignettesEnAttente = [];
  if (!enAttente.length) return;
  try {
    const liens = await liensPhotos(supabase, enAttente.map((v) => v.chemin));
    for (const v of enAttente) {
      if (liens[v.chemin]) v.image.src = liens[v.chemin];
      else v.image.replaceWith(v.icone);
    }
  } catch (e) {
    console.warn('Repas : vignettes indisponibles', e);
    for (const v of enAttente) v.image.replaceWith(v.icone);
  }
}

function chargerStyle() {
  if (document.querySelector('link[data-module="repas"]')) return;
  document.head.append(h('link', { rel: 'stylesheet', href: 'modules/repas/style.css', 'data-module': 'repas' }));
}

function aller(chemin, remplacer = false) {
  if (remplacer) location.replace(`#/${chemin}`);
  else location.hash = `#/${chemin}`;
}


// -------------------------------------------------------------
//  Données gardées en mémoire entre deux écrans
// -------------------------------------------------------------
const etat = {
  lundi: null,          // lundi de la semaine affichée
  chargeDe: null,       // lundi de la semaine dont les repas sont en mémoire
  repas: [],            // repas de la semaine affichée ET de la semaine d'avant
  jourCible: null,      // jour à montrer au prochain affichage du planning
  filtreChoix: 'toutes',
};
let recettes = [];                  // bibliothèque (pour les icônes et les ingrédients)
let nettoyagePrecedent = null;

const recette = (id) => (id ? recettes.find((r) => r.id === id) || null : null);

/** Charge les repas de la semaine « lundi » et de la semaine d'avant
 *  (pour les restes du dimanche soir et la copie de semaine). */
async function chargerRepas(supabase, lundi) {
  const { data, error } = await supabase.from('repas_planifies')
    .select(COLONNES)
    .gte('jour', ajouterJours(lundi, -7))
    .lte('jour', ajouterJours(lundi, 6));
  if (error) throw error;
  etat.repas = data;
  etat.chargeDe = lundi;
}

async function chargerBibliotheque(supabase) {
  try {
    recettes = await chargerRecettes(supabase);
  } catch (e) {
    console.warn('Repas : recettes indisponibles', e);
  }
}

const platsDu = (jour, creneau) =>
  etat.repas.filter((r) => r.jour === jour && r.creneau === creneau).sort(trierPlats);

/** Repas du soir de la veille qui prévoient des restes pour ce midi. */
const restesPour = (jour) =>
  etat.repas.filter((r) => r.jour === ajouterJours(jour, -1) && r.creneau === 'soir' && r.restes > 0).sort(trierPlats);

const repasDeLaSemaine = (lundi) => etat.repas.filter((r) => r.jour >= lundi && r.jour <= ajouterJours(lundi, 6));
const repasSemainePrecedente = (lundi) => etat.repas.filter((r) => r.jour >= ajouterJours(lundi, -7) && r.jour < lundi);

/** Le repas a-t-il des ingrédients à envoyer (recette avec ingrédients) ? */
const aDesIngredients = (p) => {
  const r = recette(p.recette_id);
  return !!(r && r.ingredients.length);
};

/** Repas de la semaine pas encore envoyés aux courses (les jours
 *  déjà passés sont laissés de côté). */
const repasAEnvoyer = (lundi) =>
  repasDeLaSemaine(lundi)
    .filter((p) => !p.envoye_courses && p.jour >= aujourdhui() && aDesIngredients(p))
    .sort((a, b) => a.jour.localeCompare(b.jour) || a.creneau.localeCompare(b.creneau) || trierPlats(a, b));

function memoriserRepas(ligne) {
  const i = etat.repas.findIndex((r) => r.id === ligne.id);
  if (i >= 0) etat.repas[i] = ligne;
  else if (etat.chargeDe && ligne.jour >= ajouterJours(etat.chargeDe, -7) && ligne.jour <= ajouterJours(etat.chargeDe, 6)) {
    etat.repas.push(ligne);
  }
}


export default {
  id: 'repas',
  nom: 'Repas',
  icone: '🍽️',
  icone_svg: 'icones/modules/repas.svg',   // icône dessinée (en-tête de l'écran)
  ordre: 3,

  async afficher(zone, contexte) {
    chargerStyle();
    if (nettoyagePrecedent) nettoyagePrecedent();
    const [, premier, second, troisieme] = location.hash.replace(/^#\/?/, '').split('/');
    if (premier === 'ajouter' && dateValide(second) && CRENEAUX.some((c) => c.id === troisieme)) {
      return afficherChoix(zone, contexte, { jour: second, creneau: troisieme });
    }
    if (premier === 'changer' && second) {
      return afficherChoix(zone, contexte, { id: second });
    }
    if (premier === 'courses' && dateValide(second)) {
      return afficherEnvoi(zone, contexte, { lundi: lundiDe(second) });
    }
    if (premier === 'courses' && second === 'recette' && troisieme) {
      const n = parseInt(location.hash.split('/')[5], 10);
      return afficherEnvoi(zone, contexte, { recetteId: troisieme, personnes: n >= 1 && n <= PERSONNES_MAX ? n : null });
    }
    if (premier) aller('repas', true);
    return afficherPlanning(zone, contexte);
  },
};


// =============================================================
//  ÉCRAN 1 — LE PLANNING DE LA SEMAINE
// =============================================================
async function afficherPlanning(zone, contexte) {
  const { supabase, message, allerA } = contexte;

  if (!etat.lundi) {
    etat.lundi = lundiDe(aujourdhui());
    etat.jourCible = aujourdhui();
  }

  // ---------- Barre de la semaine : ‹  30 nov. – 6 déc.  › ----
  const texteDates = h('span', { class: 'repas-semaine-dates' });
  const texteRelatif = h('span', { class: 'repas-semaine-sous' });
  const centre = h('button', { type: 'button', class: 'repas-semaine-centre' }, texteDates, texteRelatif);
  const barreSemaine = h('div', { class: 'repas-semaine' },
    h('button', {
      type: 'button', class: 'repas-fleche precedente', 'aria-label': 'Semaine précédente',
      onclick: () => changerSemaine(-1),
    }),
    centre,
    h('button', {
      type: 'button', class: 'repas-fleche suivante', 'aria-label': 'Semaine suivante',
      onclick: () => changerSemaine(1),
    })
  );
  centre.addEventListener('click', () => {
    if (etat.lundi === lundiDe(aujourdhui())) return;
    etat.lundi = lundiDe(aujourdhui());
    etat.jourCible = aujourdhui();
    rechargerSemaine();
  });

  const zoneHaut = h('div', { class: 'repas-haut' });
  const zoneJours = h('div', { class: 'repas-jours' });
  const zoneBas = h('div', { class: 'repas-bas' });
  zone.append(barreSemaine, zoneHaut, zoneJours, zoneBas);

  function dessinerBarre() {
    const lundi = etat.lundi;
    const dimanche = ajouterJours(lundi, 6);
    texteDates.textContent = `${dateCourte(lundi)} – ${dateCourte(dimanche)}`;
    const actuelle = lundi === lundiDe(aujourdhui());
    vider(texteRelatif);
    texteRelatif.append(texteSemaine(lundi));
    if (!actuelle) texteRelatif.append(h('span', { class: 'repas-semaine-retour' }, ' · Aujourd’hui ↺'));
    centre.disabled = actuelle;
    centre.setAttribute('aria-label', actuelle
      ? `Semaine du ${dateCourte(lundi)} au ${dateCourte(dimanche)}`
      : `Semaine du ${dateCourte(lundi)} au ${dateCourte(dimanche)}. Revenir à cette semaine`);
  }

  // ---------- Dessin complet ----------------------------------
  function dessiner() {
    if (!zoneJours.isConnected) return;
    zoneJours.classList.remove('charge');
    dessinerBarre();
    const lundi = etat.lundi;
    const cetteSemaine = repasDeLaSemaine(lundi);
    const precedente = repasSemainePrecedente(lundi);

    // Semaine vide : on propose tout de suite de copier la précédente.
    vider(zoneHaut);
    if (!cetteSemaine.length && precedente.length) {
      zoneHaut.append(
        h('div', { class: 'carte repas-carte-vide' },
          h('p', {}, `Rien de prévu pour l’instant. La semaine précédente compte ${pluriel(precedente.length, 'plat', 'plats')}.`),
          boutonCopier(true)
        )
      );
    }

    const aEnvoyer = repasAEnvoyer(lundi);
    if (aEnvoyer.length) {
      zoneHaut.append(
        h('a', { class: 'repas-envoyer', href: `#/repas/courses/${lundi}` },
          h('span', { class: 'repas-envoyer-icone', 'aria-hidden': 'true' }, '🛒'),
          h('span', { class: 'repas-envoyer-texte' },
            h('span', { class: 'repas-titre' }, 'Ajouter aux courses'),
            h('span', { class: 'repas-details' }, `Ingrédients de ${pluriel(aEnvoyer.length, 'repas', 'repas')} à envoyer`)
          ),
          h('span', { class: 'repas-envoyer-fleche', 'aria-hidden': 'true' })
        )
      );
    }

    vider(zoneJours);
    for (let i = 0; i < 7; i += 1) zoneJours.append(sectionJour(ajouterJours(lundi, i), i));

    vider(zoneBas);
    if (cetteSemaine.length && precedente.length) zoneBas.append(boutonCopier(false));
    chargerVignettes(supabase);
    zoneBas.append(
      h('p', { class: 'petit centre repas-astuce' },
        'Astuce : appuie sur un plat pour le modifier, fais-le glisser vers la gauche pour le retirer.')
    );
  }

  function sectionJour(jour, index) {
    const auj = aujourdhui();
    const weekEnd = index >= 5;
    const restes = restesPour(jour);
    const midi = platsDu(jour, 'midi');
    const soir = platsDu(jour, 'soir');
    const midiVisible = !MASQUER_MIDIS_SEMAINE || weekEnd || midi.length > 0 || restes.length > 0;

    const classes = ['repas-jour'];
    if (jour === auj) classes.push('aujourdhui');
    else if (jour < auj) classes.push('passe');

    return h('section', { class: classes.join(' '), 'data-jour': jour },
      h('div', { class: 'repas-jour-entete' },
        h('h3', { class: 'repas-jour-titre' },
          dateLongue(jour),
          jour === auj ? h('span', { class: 'repas-badge' }, 'Aujourd’hui') : null
        ),
        midiVisible ? null : h('button', {
          type: 'button', class: 'repas-ajout-midi',
          'aria-label': `Ajouter un plat le ${dateLongue(jour)} à midi`,
          onclick: () => aller(`repas/ajouter/${jour}/midi`),
        }, '+ Midi')
      ),
      h('div', { class: 'repas-carte' },
        midiVisible ? blocCreneau(jour, 'midi', midi, restes) : null,
        blocCreneau(jour, 'soir', soir, [])
      )
    );
  }

  function blocCreneau(jour, creneau, plats, restes) {
    const ajouter = () => aller(`repas/ajouter/${jour}/${creneau}`);
    const libelle = `${dateLongue(jour)} ${nomCreneau(creneau).toLowerCase()}`;
    const lignes = [...restes.map(ligneRestes), ...plats.map(lignePlat)];
    return h('div', { class: 'repas-creneau' },
      h('div', { class: 'repas-creneau-nom' }, nomCreneau(creneau)),
      lignes.length
        ? h('ul', { class: 'glisse-liste repas-plats' }, lignes)
        : h('button', { type: 'button', class: 'repas-vide', 'aria-label': `Ajouter un plat (${libelle})`, onclick: ajouter }),
      h('button', { type: 'button', class: 'repas-plus', 'aria-label': `Ajouter un plat (${libelle})`, onclick: ajouter })
    );
  }

  function lignePlat(p) {
    const r = recette(p.recette_id);
    const details = [
      p.recette_id ? `${p.personnes} pers.` : null,
      p.restes > 0 ? `+${p.restes} pour demain midi` : null,
      p.envoye_courses && aDesIngredients(p) ? '🛒 envoyé' : null,
    ].filter(Boolean).join(' · ');
    return ligneGlissable({
      classe: 'repas-ligne',
      contenu: [
        vignette(r, 'repas-vignette'),
        h('span', { class: 'repas-texte' },
          h('span', { class: 'repas-titre' }, p.titre),
          details ? h('span', { class: 'repas-details' }, details) : null
        ),
      ],
      actions: [
        { texte: 'Retirer', classe: 'supprimer', onclick: () => supprimer(p) },
      ],
      onAppui: () => ouvrirPanneau(p),
    });
  }

  function ligneRestes(source) {
    return ligneGlissable({
      classe: 'repas-ligne repas-ligne-restes',
      contenu: [
        h('span', { class: 'repas-vignette repas-vignette-restes', 'aria-hidden': 'true' }, ICONE_RESTES),
        h('span', { class: 'repas-texte' },
          h('span', { class: 'repas-titre' }, `Restes : ${source.titre}`),
          h('span', { class: 'repas-details' }, pluriel(source.restes, 'portion', 'portions'))
        ),
      ],
      actions: [
        { texte: 'Pas de restes', onclick: () => enregistrer(source, { restes: 0 }) },
      ],
      onAppui: () => ouvrirPanneau(source),
    });
  }

  function boutonCopier(principal) {
    const bouton = h('button', {
      type: 'button',
      class: `bouton large repas-copier${principal ? ' principal' : ''}`,
    }, '⧉ Copier la semaine précédente');
    bouton.addEventListener('click', async () => {
      bouton.disabled = true;
      try { await copierSemainePrecedente(); } finally { bouton.disabled = false; }
    });
    return bouton;
  }

  // ---------- Défilement vers un jour -------------------------
  function montrerJourCible() {
    const jour = etat.jourCible;
    etat.jourCible = null;
    if (!jour) return;
    requestAnimationFrame(() => {
      const section = zoneJours.querySelector(`[data-jour="${jour}"]`);
      if (!section) return;
      const entete = document.querySelector('.entete');
      const marge = (entete ? entete.offsetHeight : 0) + 8;
      const y = section.getBoundingClientRect().top + window.scrollY - marge;
      window.scrollTo(0, Math.max(0, y));
    });
  }

  // ---------- Actions -----------------------------------------
  async function changerSemaine(n) {
    etat.lundi = ajouterJours(etat.lundi, 7 * n);
    etat.jourCible = null;
    await rechargerSemaine();
    window.scrollTo(0, 0);
  }

  async function rechargerSemaine() {
    fermerLigneOuverte();
    dessinerBarre();
    zoneJours.classList.add('charge');
    try {
      await chargerRepas(supabase, etat.lundi);
      dessiner();
      montrerJourCible();
    } catch (e) {
      zoneJours.classList.remove('charge');
      message('Impossible de charger le planning. Vérifie ta connexion.', 'erreur');
      console.error(e);
    }
  }

  async function supprimer(p) {
    etat.repas = etat.repas.filter((r) => r.id !== p.id);
    dessiner();
    const { error } = await supabase.from('repas_planifies').delete().eq('id', p.id);
    if (error) {
      message(error.message, 'erreur');
      return rechargerBientot();
    }
    message(`« ${p.titre} » retiré du planning`, 'succes');
  }

  /** Enregistre des changements sur un repas (affichage immédiat). */
  async function enregistrer(p, changements) {
    const donnees = { ...changements };
    // Les ingrédients changent → le repas devra être renvoyé aux courses.
    if (p.recette_id && ('personnes' in donnees || 'restes' in donnees)) donnees.envoye_courses = false;
    const actuel = etat.repas.find((r) => r.id === p.id);
    if (actuel) Object.assign(actuel, donnees);
    dessiner();
    const { error } = await supabase.from('repas_planifies').update(donnees).eq('id', p.id);
    if (error) {
      message(error.message, 'erreur');
      rechargerBientot();
    }
  }

  async function copierSemainePrecedente() {
    const lundi = etat.lundi;
    const precedents = repasSemainePrecedente(lundi);
    if (!precedents.length) return message('La semaine précédente est vide.');
    const actuels = repasDeLaSemaine(lundi);
    if (actuels.length && !confirm(
      `Cette semaine contient déjà ${pluriel(actuels.length, 'plat', 'plats')}.\n\n` +
      `Ajouter quand même les ${pluriel(precedents.length, 'plat', 'plats')} de la semaine précédente ?`)) return;

    // Les plats copiés se placent après ceux déjà prévus dans chaque créneau.
    const suivante = new Map();
    for (const r of actuels) {
      const k = `${r.jour}|${r.creneau}`;
      suivante.set(k, Math.max(suivante.get(k) ?? 0, r.position + 1));
    }
    const lignes = [...precedents].sort((a, b) => a.jour.localeCompare(b.jour) || trierPlats(a, b)).map((r) => {
      const jour = ajouterJours(r.jour, 7);
      const k = `${jour}|${r.creneau}`;
      const position = suivante.get(k) ?? 0;
      suivante.set(k, position + 1);
      return {
        jour,
        creneau: r.creneau,
        position,
        recette_id: r.recette_id,
        titre: r.titre,
        personnes: r.personnes,
        restes: r.restes,
        envoye_courses: false,
      };
    });
    const { data, error } = await supabase.from('repas_planifies').insert(lignes).select(COLONNES);
    if (error) return message(error.message, 'erreur');
    if (etat.lundi === lundi) {
      for (const ligne of data) memoriserRepas(ligne);
      dessiner();
    }
    message(`${pluriel(data.length, 'plat copié', 'plats copiés')} ✅`, 'succes');
  }

  // ---------- Panneau « Modifier ce repas » -------------------
  let panneauOuvert = null;

  function ouvrirPanneau(p) {
    fermerLigneOuverte();
    if (panneauOuvert) panneauOuvert(false);
    const r = recette(p.recette_id);
    let personnes = p.personnes;
    let restes = p.restes;

    const reglagePersonnes = p.recette_id ? compteur({
      valeur: p.personnes, min: 1, max: PERSONNES_MAX, etiquette: 'de personnes',
      onChange: (v) => { personnes = v; },
    }) : null;
    const reglageRestes = p.creneau === 'soir' ? compteur({
      valeur: p.restes, min: 0, max: RESTES_MAX, etiquette: 'de portions de restes',
      onChange: (v) => { restes = v; },
    }) : null;

    const haut = h('div', { class: 'repas-panneau-haut' },
      h('div', { class: 'repas-panneau-poignee', 'aria-hidden': 'true' }),
      h('h3', { class: 'repas-panneau-titre' }, p.titre),
      h('p', { class: 'petit repas-panneau-date' }, `${dateLongue(p.jour)} · ${nomCreneau(p.creneau)}`)
    );
    const voile = h('div', { class: 'repas-voile', onclick: () => fermer(true) });
    const panneau = h('div', { class: 'repas-panneau', role: 'dialog', 'aria-modal': 'true', 'aria-label': `Modifier : ${p.titre}` },
      haut,
      reglagePersonnes
        ? h('div', { class: 'repas-reglage' },
            h('span', { class: 'repas-reglage-texte' }, 'Personnes'),
            reglagePersonnes.el)
        : null,
      reglageRestes
        ? h('div', { class: 'repas-reglage' },
            h('span', { class: 'repas-reglage-texte' },
              'Restes pour demain midi',
              h('span', { class: 'repas-reglage-aide' }, 'portions en plus')),
            reglageRestes.el)
        : null,
      h('div', { class: 'repas-panneau-boutons' },
        r ? h('button', {
          type: 'button', class: 'bouton',
          onclick: () => { fermer(true); allerA(`recettes/${r.id}/repas`); },
        }, '📖 Voir la recette') : null,
        h('button', {
          type: 'button', class: 'bouton',
          onclick: () => { fermer(true); aller(`repas/changer/${p.id}`); },
        }, '⇄ Changer de plat')
      ),
      h('button', { type: 'button', class: 'bouton principal large repas-panneau-ok', onclick: () => fermer(true) }, 'OK'),
      h('button', {
        type: 'button', class: 'bouton discret large repas-panneau-retirer',
        onclick: () => { fermer(false); supprimer(p); },
      }, '🗑️ Retirer du planning')
    );

    function fermer(garder) {
      if (panneauOuvert !== fermer) return;
      panneauOuvert = null;
      document.removeEventListener('keydown', echap);
      panneau.classList.remove('ouvert');
      voile.classList.remove('ouvert');
      setTimeout(() => { panneau.remove(); voile.remove(); }, 250);
      if (!garder) return;
      const changements = {};
      if (personnes !== p.personnes) changements.personnes = personnes;
      if (restes !== p.restes) changements.restes = restes;
      if (Object.keys(changements).length) enregistrer(p, changements);
    }
    const echap = (ev) => { if (ev.key === 'Escape') fermer(true); };
    document.addEventListener('keydown', echap);

    // Glisser le haut du panneau vers le bas = le fermer.
    let departY = null;
    let decalage = 0;
    haut.addEventListener('pointerdown', (ev) => {
      departY = ev.clientY;
      decalage = 0;
      try { haut.setPointerCapture(ev.pointerId); } catch (e) { /* sans importance */ }
      panneau.classList.add('glisse');
    });
    haut.addEventListener('pointermove', (ev) => {
      if (departY === null) return;
      decalage = Math.max(0, ev.clientY - departY);
      panneau.style.transform = `translateY(${decalage}px)`;
    });
    const finGlisse = () => {
      if (departY === null) return;
      departY = null;
      panneau.classList.remove('glisse');
      panneau.style.transform = '';
      if (decalage > 80) fermer(true);
    };
    haut.addEventListener('pointerup', finGlisse);
    haut.addEventListener('pointercancel', finGlisse);

    document.body.append(voile, panneau);
    panneauOuvert = fermer;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      voile.classList.add('ouvert');
      panneau.classList.add('ouvert');
    }));
  }

  // ---------- Chargement et synchro en direct -----------------
  let minuteur = null;
  function rechargerBientot() {
    clearTimeout(minuteur);
    minuteur = setTimeout(async () => {
      try {
        await chargerRepas(supabase, etat.lundi);
        dessiner();
      } catch (e) {
        console.error('Repas : rechargement impossible', e);
      }
    }, 300);
  }

  if (etat.chargeDe === etat.lundi) {
    // Déjà en mémoire (retour depuis un autre écran) : affichage
    // immédiat, puis mise à jour en arrière-plan.
    dessiner();
    montrerJourCible();
    Promise.all([chargerRepas(supabase, etat.lundi), chargerBibliotheque(supabase)])
      .then(dessiner)
      .catch((e) => console.error('Repas : rechargement impossible', e));
  } else {
    dessinerBarre();
    zoneJours.append(h('p', { class: 'chargement' }, 'Chargement…'));
    try {
      await Promise.all([chargerRepas(supabase, etat.lundi), chargerBibliotheque(supabase)]);
      dessiner();
      montrerJourCible();
    } catch (e) {
      vider(zoneJours);
      zoneJours.append(h('p', { class: 'vide' }, 'Impossible de charger le planning. Vérifie ta connexion.'));
      message(e.message, 'erreur');
    }
  }

  const canal = supabase
    .channel('repas-planning')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'repas_planifies' }, rechargerBientot)
    .subscribe((etatCanal) => {
      if (etatCanal === 'CHANNEL_ERROR' || etatCanal === 'TIMED_OUT') {
        console.warn('Repas : synchro en direct indisponible', etatCanal);
      }
    });

  // Retour au premier plan (iPhone) : on recharge, et si le jour a
  // changé pendant la nuit, la semaine en cours est remise à jour.
  const auRetour = () => {
    if (document.visibilityState !== 'visible') return;
    chargerBibliotheque(supabase).then(rechargerBientot);
  };
  document.addEventListener('visibilitychange', auRetour);

  function nettoyer() {
    supabase.removeChannel(canal);
    document.removeEventListener('visibilitychange', auRetour);
    window.removeEventListener('hashchange', nettoyer);
    clearTimeout(minuteur);
    if (panneauOuvert) panneauOuvert(false);
    nettoyagePrecedent = null;
  }
  window.addEventListener('hashchange', nettoyer);
  nettoyagePrecedent = nettoyer;
}


// =============================================================
//  ÉCRAN 2 — CHOISIR UN PLAT (ajouter ou changer)
// =============================================================
async function afficherChoix(zone, contexte, cible) {
  const { supabase, message } = contexte;

  // Repas à changer (si on vient de « Changer de plat »)
  let aChanger = null;
  if (cible.id) {
    aChanger = etat.repas.find((r) => r.id === cible.id) || null;
    if (!aChanger) {
      const { data } = await supabase.from('repas_planifies').select(COLONNES).eq('id', cible.id).maybeSingle();
      aChanger = data || null;
    }
    if (!aChanger) {
      message('Ce repas n’existe plus (il a peut-être été retiré sur l’autre téléphone).');
      return aller('repas', true);
    }
  }
  const jour = aChanger ? aChanger.jour : cible.jour;
  const creneau = aChanger ? aChanger.creneau : cible.creneau;

  const champ = h('input', {
    type: 'search', maxlength: 100, autocomplete: 'off', autocapitalize: 'sentences', enterkeyhint: 'done',
    placeholder: 'Chercher une recette ou écrire un plat', 'aria-label': 'Chercher une recette ou écrire un plat',
  });
  const zoneLibre = h('div', { class: 'repas-libre' });
  const zoneFiltres = h('div', { class: 'repas-puces' });
  const zoneListe = h('div', { class: 'repas-choix' }, h('p', { class: 'chargement' }, 'Chargement…'));

  zone.append(
    h('a', { class: 'repas-retour', href: '#/repas' }, '‹ Planning'),
    h('h2', { class: 'repas-choix-titre' }, aChanger ? 'Changer de plat' : 'Ajouter un plat'),
    h('p', { class: 'petit repas-choix-quand' },
      `${dateLongue(jour)} · ${nomCreneau(creneau)}`,
      aChanger ? ` · actuellement « ${aChanger.titre} »` : ''),
    champ,
    zoneLibre,
    zoneFiltres,
    zoneListe
  );

  let enCours = false;
  async function choisir(recetteChoisie, texteLibre) {
    if (enCours) return;
    enCours = true;
    const titre = (recetteChoisie ? recetteChoisie.titre : texteLibre).trim().slice(0, 100);
    const donnees = { recette_id: recetteChoisie ? recetteChoisie.id : null, titre };
    let requete;
    if (aChanger) {
      donnees.envoye_courses = false;
      requete = supabase.from('repas_planifies').update(donnees).eq('id', aChanger.id);
    } else {
      // Le nouveau plat se place après ceux déjà prévus dans ce créneau.
      let position = 0;
      if (etat.chargeDe && lundiDe(jour) === etat.chargeDe) {
        const plats = platsDu(jour, creneau);
        position = plats.length ? Math.max(...plats.map((p) => p.position)) + 1 : 0;
      } else {
        const { data: dernier } = await supabase.from('repas_planifies').select('position')
          .eq('jour', jour).eq('creneau', creneau).order('position', { ascending: false }).limit(1);
        position = dernier && dernier.length ? dernier[0].position + 1 : 0;
      }
      Object.assign(donnees, { jour, creneau, position, personnes: PERSONNES_PAR_DEFAUT });
      requete = supabase.from('repas_planifies').insert(donnees);
    }
    const { data, error } = await requete.select(COLONNES).single();
    if (error) {
      enCours = false;
      return message(error.message, 'erreur');
    }
    memoriserRepas(data);
    etat.lundi = lundiDe(jour);
    etat.jourCible = jour;
    message(aChanger
      ? `Remplacé par « ${titre} » ✅`
      : `« ${titre} » ajouté ${nomJour(jour).toLowerCase()} ${nomCreneau(creneau).toLowerCase()} ✅`, 'succes');
    aller('repas', true);
  }

  // ---------- Texte libre -------------------------------------
  function recetteExacte() {
    const t = simplifier(champ.value);
    return t ? recettes.find((r) => simplifier(r.titre) === t) || null : null;
  }

  function dessinerLibre() {
    vider(zoneLibre);
    const texte = champ.value.trim();
    if (!texte || recetteExacte()) return;
    zoneLibre.append(
      h('button', { type: 'button', class: 'repas-libre-bouton', onclick: () => choisir(null, texte) },
        h('span', { class: 'repas-icone', 'aria-hidden': 'true' }, '✏️'),
        h('span', { class: 'repas-libre-texte' },
          h('span', { class: 'repas-titre' }, `${aChanger ? 'Remplacer par' : 'Ajouter'} « ${texte} »`),
          h('span', { class: 'repas-details' }, 'sans recette (pas d’ingrédients)'))
      )
    );
  }

  champ.addEventListener('input', () => { dessinerLibre(); dessinerListe(); });
  champ.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter') return;
    ev.preventDefault();
    const texte = champ.value.trim();
    if (!texte) return;
    const exacte = recetteExacte();
    choisir(exacte, exacte ? null : texte);
  });

  // ---------- Filtres -----------------------------------------
  function dessinerFiltres() {
    const ancienDefilement = zoneFiltres.scrollLeft;
    vider(zoneFiltres);
    if (!recettes.length) return;
    const presentes = new Set(recettes.map((r) => categorie(r.categorie).id));
    const choix = [
      { id: 'toutes', texte: `Toutes (${recettes.length})` },
      { id: 'favoris', texte: '★ Favoris' },
      { id: 'rapides', texte: '⏱ Rapides' },
      ...CATEGORIES.filter((c) => presentes.has(c.id)).map((c) => ({ id: c.id, texte: `${c.icone} ${c.nom}` })),
    ];
    if (!choix.some((c) => c.id === etat.filtreChoix)) etat.filtreChoix = 'toutes';
    zoneFiltres.append(...choix.map((c) =>
      h('button', {
        type: 'button',
        class: `repas-puce${c.id === etat.filtreChoix ? ' actif' : ''}`,
        'aria-pressed': c.id === etat.filtreChoix ? 'true' : 'false',
        onclick: () => { etat.filtreChoix = c.id; dessinerFiltres(); dessinerListe(); },
      }, c.texte)
    ));
    zoneFiltres.scrollLeft = ancienDefilement;
  }

  // ---------- Liste des recettes ------------------------------
  function ligneChoix(r) {
    const temps = tempsTotal(r);
    const details = [temps !== null ? `⏱ ${formaterDuree(temps)}` : null, `${r.personnes} pers.`]
      .filter(Boolean).join(' · ');
    const actuelle = aChanger && aChanger.recette_id === r.id;
    return h('li', {},
      h('button', {
        type: 'button', class: `repas-choix-ligne${actuelle ? ' actuelle' : ''}`,
        onclick: () => choisir(r, null),
      },
        vignette(r, 'repas-choix-icone'),
        h('span', { class: 'repas-texte' },
          h('span', { class: 'repas-titre' }, r.titre),
          h('span', { class: 'repas-details' }, details)
        ),
        actuelle ? h('span', { class: 'repas-choix-actuel' }, 'actuel') : null,
        r.favori ? h('span', { class: 'repas-etoile', title: 'Favori' }, '★') : null
      )
    );
  }

  function dessinerListe() {
    vider(zoneListe);
    dessinerListeSansVignettes();
    chargerVignettes(supabase);
  }

  function dessinerListeSansVignettes() {
    if (!recettes.length) {
      zoneListe.append(
        h('p', { class: 'vide repas-choix-vide' },
          'Aucune recette dans la bibliothèque. Écris le nom du plat ci-dessus, ou ',
          h('a', { href: '#/recettes/nouvelle' }, 'ajoute une recette'), '.')
      );
      return;
    }
    const recherche = simplifier(champ.value);
    let liste = recettes;
    if (recherche) {
      liste = liste.filter((r) =>
        simplifier(r.titre).includes(recherche) ||
        r.ingredients.some((i) => simplifier(i.nom).includes(recherche)));
    }
    const filtre = etat.filtreChoix;
    if (filtre === 'favoris') liste = liste.filter((r) => r.favori);
    else if (filtre === 'rapides') liste = liste.filter((r) => tempsTotal(r) !== null && tempsTotal(r) <= RAPIDE_MAX_MINUTES);
    else if (filtre !== 'toutes') liste = liste.filter((r) => categorie(r.categorie).id === filtre);

    if (!liste.length) {
      zoneListe.append(h('p', { class: 'vide repas-choix-vide' },
        recherche ? 'Aucune recette ne correspond.' : 'Aucune recette dans ce filtre.'));
      return;
    }
    const parCategorie = !CATEGORIES.some((c) => c.id === filtre);
    if (!parCategorie) {
      zoneListe.append(h('ul', { class: 'repas-choix-liste' }, liste.map(ligneChoix)));
      return;
    }
    for (const c of CATEGORIES) {
      const duGroupe = liste.filter((r) => categorie(r.categorie).id === c.id);
      if (!duGroupe.length) continue;
      zoneListe.append(
        h('section', { class: 'repas-groupe' },
          h('h3', { class: 'repas-groupe-titre' }, `${c.icone} ${c.nom}`),
          h('ul', { class: 'repas-choix-liste' }, duGroupe.map(ligneChoix))
        )
      );
    }
  }

  if (recettes.length) {
    dessinerFiltres();
    dessinerListe();
    chargerBibliotheque(supabase).then(() => {
      if (zoneListe.isConnected) { dessinerFiltres(); dessinerListe(); dessinerLibre(); }
    });
  } else {
    await chargerBibliotheque(supabase);
    dessinerFiltres();
    dessinerListe();
  }
}


// =============================================================
//  ÉCRAN 3 — ENVOYER LES INGRÉDIENTS AUX COURSES
// =============================================================
//  - Tous les ingrédients des repas pas encore envoyés, adaptés
//    au nombre de personnes (+ les restes), cochés par défaut.
//  - On décoche ce qu'on a déjà (sel, huile…).
//  - Les mêmes ingrédients sont additionnés (500 g + 300 g = 800 g ;
//    les g et kg, ml, cl et l s'additionnent entre eux).
//  - Ceux déjà dans la liste de courses sont signalés et sautés.
//  - Le rayon est celui retenu par les courses si l'article est
//    connu, sinon celui de l'ingrédient.
//  - Ensuite, les repas sont marqués « envoyés ».
// =============================================================

// Unités qui s'additionnent entre elles : [unité de base, multiplicateur]
const FAMILLES_UNITES = {
  g: ['g', 1], kg: ['g', 1000],
  ml: ['ml', 1], cl: ['ml', 10], l: ['ml', 1000],
};
// Ce qui s'achète à la pièce est arrondi au-dessus pour les courses
// (« ¾ oignon » → « 1 oignon », « 1½ boîte » → « 2 boîtes »).
const UNITES_A_LA_PIECE = ['', 'piece', 'boite', 'sachet', 'gousse', 'tranche'];
const cleArticle = (texte) => String(texte || '').trim().toLowerCase();   // même règle que le module Courses
const rayonValide = (id) => (RAYONS.some((r) => r.id === id) ? id : 'divers');
const COURT = ['Lun.', 'Mar.', 'Mer.', 'Jeu.', 'Ven.', 'Sam.', 'Dim.'];

/** Additionne les ingrédients de plusieurs repas.
 *  repas : [{ recette, facteur }] */
function additionner(liste) {
  const articles = new Map();
  for (const { recette: r, facteur } of liste) {
    for (const i of r.ingredients) {
      const famille = FAMILLES_UNITES[i.unite];
      const base = famille ? famille[0] : i.unite;
      const k = `${cleArticle(i.nom)}|${base}`;
      let a = articles.get(k);
      if (!a) {
        a = { cle: k, nom: i.nom.trim(), nomCle: cleArticle(i.nom), base, total: 0, unites: new Set(), rayon: i.rayon, sources: [] };
        articles.set(k, a);
      }
      a.unites.add(i.unite);
      if (i.quantite !== null && i.quantite !== undefined) a.total += i.quantite * facteur * (famille ? famille[1] : 1);
      if (!a.sources.includes(r.titre)) a.sources.push(r.titre);
    }
  }
  for (const a of articles.values()) {
    if (a.total > 0) {
      let unite = a.base;
      let quantite = a.total;
      const famille = FAMILLES_UNITES[a.base];
      if (famille && a.unites.size === 1) {
        // Une seule unité utilisée (ex. que des cl) : on la garde.
        unite = [...a.unites][0];
        quantite = a.total / FAMILLES_UNITES[unite][1];
      } else if (a.base === 'g' && a.total >= 1000) { unite = 'kg'; quantite = a.total / 1000; }
      else if (a.base === 'ml' && a.total >= 1000) { unite = 'l'; quantite = a.total / 1000; }
      if (UNITES_A_LA_PIECE.includes(unite)) quantite = Math.ceil(quantite - 0.01);
      a.quantite = texteQuantite({ quantite, unite });
    } else {
      a.quantite = texteQuantite({ quantite: null, unite: a.base });   // ex. « pincée » ou rien
    }
  }
  return [...articles.values()];
}

async function afficherEnvoi(zone, contexte, cible) {
  const { supabase, message } = contexte;
  await chargerBibliotheque(supabase);

  // ---------- Quels repas ? -----------------------------------
  let inclus = [];          // repas envoyés (marqués « envoyés » à la fin)
  let lignesRepas = [];     // { texte, recette, facteur }
  let retour = '#/repas';
  let sousTitre = '';

  if (cible.recetteId) {
    const r = recette(cible.recetteId);
    if (!r) {
      message('Cette recette n’existe plus.', 'erreur');
      return aller('recettes', true);
    }
    const personnes = cible.personnes || r.personnes;
    retour = `#/recettes/${r.id}`;
    sousTitre = `${r.titre} · ${pluriel(personnes, 'personne', 'personnes')}`;
    lignesRepas = [{ texte: r.titre, recette: r, facteur: personnes / r.personnes }];
  } else {
    if (etat.chargeDe !== cible.lundi) {
      try { await chargerRepas(supabase, cible.lundi); } catch (e) { message(e.message, 'erreur'); return aller('repas', true); }
    }
    etat.lundi = cible.lundi;
    inclus = repasAEnvoyer(cible.lundi);
    sousTitre = `Semaine du ${dateCourte(cible.lundi)} au ${dateCourte(ajouterJours(cible.lundi, 6))}`;
    lignesRepas = inclus.map((p) => {
      const r = recette(p.recette_id);
      const pers = [`${p.personnes} pers.`, p.restes > 0 ? `+${p.restes} restes` : null].filter(Boolean).join(' ');
      return {
        texte: `${COURT[indexJour(p.jour)]} ${nomCreneau(p.creneau).toLowerCase()} · ${p.titre} · ${pers}`,
        recette: r,
        facteur: (p.personnes + p.restes) / r.personnes,
      };
    });
  }

  zone.append(
    h('a', { class: 'repas-retour', href: retour }, cible.recetteId ? '‹ Recette' : '‹ Planning'),
    h('h2', { class: 'repas-choix-titre' }, 'Ajouter aux courses'),
    h('p', { class: 'petit repas-choix-quand' }, sousTitre)
  );

  if (!lignesRepas.length) {
    zone.append(
      h('div', { class: 'carte' },
        h('p', {}, 'Tous les repas de cette semaine sont déjà envoyés aux courses ✅'),
        h('a', { class: 'bouton large', href: '#/repas' }, 'Retour au planning'))
    );
    return;
  }

  // ---------- Liste de courses actuelle et mémoire des achats ----
  const zoneListe = h('div', { class: 'repas-envoi' }, h('p', { class: 'chargement' }, 'Chargement…'));
  const boutonEnvoyer = h('button', { type: 'button', class: 'bouton principal' });
  const boutonAnnuler = h('a', { class: 'bouton', href: retour }, 'Annuler');
  const boutonTout = h('button', { type: 'button', class: 'repas-tout' });

  if (!cible.recetteId) {
    zone.append(
      h('details', { class: 'carte repas-envoi-repas' },
        h('summary', {}, `${pluriel(lignesRepas.length, 'repas', 'repas')} concerné${lignesRepas.length > 1 ? 's' : ''}`),
        h('ul', {}, lignesRepas.map((l) => h('li', {}, l.texte)))
      )
    );
  }
  zone.append(
    h('div', { class: 'repas-envoi-aide' },
      h('p', { class: 'petit' }, 'Décoche ce que tu as déjà.'),
      boutonTout
    ),
    zoneListe,
    h('div', { class: 'repas-barre-bas' }, boutonAnnuler, boutonEnvoyer)
  );

  let articles = [];
  async function lireCourses() {
    const [rListe, rFrequents] = await Promise.all([
      supabase.from('articles_courses').select('nom, coche'),
      supabase.from('articles_frequents').select('nom_cle, rayon').limit(1000),
    ]);
    if (rListe.error) throw rListe.error;
    if (rFrequents.error) throw rFrequents.error;
    return {
      dejaLa: new Set(rListe.data.filter((a) => !a.coche).map((a) => cleArticle(a.nom))),
      rayons: new Map(rFrequents.data.map((f) => [f.nom_cle, f.rayon])),
    };
  }
  try {
    const { dejaLa, rayons } = await lireCourses();
    articles = additionner(lignesRepas).map((a) => ({
      ...a,
      rayon: rayonValide(rayons.get(a.nomCle) || a.rayon),
      deja: dejaLa.has(a.nomCle),
      coche: !dejaLa.has(a.nomCle),
    }));
  } catch (e) {
    vider(zoneListe);
    zoneListe.append(h('p', { class: 'vide' }, 'Impossible de lire la liste de courses. Vérifie ta connexion.'));
    message(e.message, 'erreur');
    return;
  }

  // ---------- Affichage ---------------------------------------
  const aCocher = () => articles.filter((a) => !a.deja);

  function dessinerBoutons() {
    const n = articles.filter((a) => a.coche).length;
    boutonEnvoyer.textContent = n
      ? `Ajouter ${pluriel(n, 'article', 'articles')}`
      : (cible.recetteId ? 'Rien à ajouter' : 'Marquer comme envoyés');
    boutonEnvoyer.disabled = !n && !!cible.recetteId;
    const toutCoche = aCocher().every((a) => a.coche);
    boutonTout.textContent = toutCoche ? 'Tout décocher' : 'Tout cocher';
    boutonTout.hidden = !aCocher().length;
  }
  boutonTout.addEventListener('click', () => {
    const toutCoche = aCocher().every((a) => a.coche);
    for (const a of aCocher()) a.coche = !toutCoche;
    dessiner();
  });

  function ligneArticle(a) {
    return h('li', { class: `repas-article${a.coche ? ' coche' : ''}${a.deja ? ' deja' : ''}` },
      h('button', {
        type: 'button', class: 'repas-article-bouton', role: 'checkbox',
        'aria-checked': a.coche ? 'true' : 'false', disabled: a.deja,
        onclick: () => { a.coche = !a.coche; dessiner(); },
      },
        h('span', { class: 'repas-case', 'aria-hidden': 'true' }, a.coche ? '✓' : ''),
        h('span', { class: 'repas-texte' },
          h('span', { class: 'repas-article-nom' }, a.nom),
          h('span', { class: 'repas-details' }, a.deja ? 'déjà sur la liste de courses' : a.sources.join(', '))
        ),
        a.quantite ? h('span', { class: 'repas-article-qte' }, a.quantite) : null
      )
    );
  }

  function dessiner() {
    vider(zoneListe);
    const trier = (x, y) => x.nom.localeCompare(y.nom, 'fr', { sensitivity: 'base' });
    for (const rayon of RAYONS) {
      const duRayon = articles.filter((a) => !a.deja && a.rayon === rayon.id).sort(trier);
      if (!duRayon.length) continue;
      zoneListe.append(
        h('section', { class: 'repas-groupe' },
          h('h3', { class: 'repas-groupe-titre' }, `${rayon.icone} ${rayon.nom}`),
          h('ul', { class: 'repas-articles' }, duRayon.map(ligneArticle))
        )
      );
    }
    const deja = articles.filter((a) => a.deja).sort(trier);
    if (deja.length) {
      zoneListe.append(
        h('section', { class: 'repas-groupe' },
          h('h3', { class: 'repas-groupe-titre' }, `✅ Déjà sur la liste (${deja.length})`),
          h('ul', { class: 'repas-articles' }, deja.map(ligneArticle))
        )
      );
    }
    dessinerBoutons();
  }
  dessiner();

  // ---------- Envoi -------------------------------------------
  boutonEnvoyer.addEventListener('click', async () => {
    boutonEnvoyer.disabled = true;
    boutonEnvoyer.textContent = 'Envoi…';
    try {
      // On relit la liste juste avant (l'autre téléphone a pu ajouter un article).
      const { dejaLa } = await lireCourses();
      const aAjouter = articles.filter((a) => a.coche && !dejaLa.has(a.nomCle));
      if (aAjouter.length) {
        const { error } = await supabase.from('articles_courses').insert(
          aAjouter.map((a) => ({ nom: a.nom, quantite: a.quantite || null, rayon: a.rayon })));
        if (error) throw error;
      }
      if (inclus.length) {
        const ids = inclus.map((p) => p.id);
        const { error } = await supabase.from('repas_planifies').update({ envoye_courses: true }).in('id', ids);
        if (error) throw error;
        for (const p of etat.repas) if (ids.includes(p.id)) p.envoye_courses = true;
      }
      const sautes = articles.filter((a) => a.coche).length - aAjouter.length;
      message(aAjouter.length
        ? `${pluriel(aAjouter.length, 'article ajouté', 'articles ajoutés')} aux courses ✅${sautes ? ` (${sautes} déjà sur la liste)` : ''}`
        : 'Repas marqués comme envoyés ✅', 'succes');
      if (cible.recetteId) location.replace(retour);
      else aller('repas', true);
    } catch (e) {
      message(e.message, 'erreur');
      dessinerBoutons();
    }
  });
}
