// =============================================================
//  MODULE « RECETTES »
// =============================================================
//  - Bibliothèque de recettes : ajouter, modifier, supprimer
//  - Fiche recette : photo, ingrédients adaptés au nombre de
//    personnes, étapes numérotées, notes, favori
//  - Photo facultative (appareil photo ou galerie), réduite
//    automatiquement puis rangée dans le stockage PRIVÉ
//  - Recherche (titre ou ingrédient) et filtres (favoris,
//    rapides, catégories)
//
//  Trois écrans, selon l'adresse :
//    #/recettes               la liste
//    #/recettes/nouvelle      ajouter une recette
//    #/recettes/<id>          la fiche d'une recette
//    #/recettes/<id>/modifier modifier une recette
//
//  Base de données : table « recettes » et stockage
//  « photos-recettes » (script supabase/03-recettes-repas.sql).
//  Les rayons des ingrédients viennent du module Courses.
//
//  Les textes affichés sont écrits directement ici : pour en
//  changer un, cherche la phrase dans ce fichier et modifie-la.
// =============================================================

import { h, vider, compteur } from '../../core/ui.js';
import { ligneGlissable } from '../../core/glisser.js';
import { RAYONS } from '../courses/module.js';


// -------------------------------------------------------------
//  CATÉGORIES DE RECETTES
// -------------------------------------------------------------
//  - Tu peux changer librement le NOM, l'ICÔNE et l'ordre.
//  - Ne change PAS l'« id » d'une catégorie existante : les
//    recettes déjà enregistrées avec cet id iraient dans la
//    première catégorie de la liste.
//  - Pour ajouter une catégorie : copie une ligne et donne-lui
//    un nouvel id (minuscules, sans espace ni accent).
// -------------------------------------------------------------
export const CATEGORIES = [
  { id: 'plat',           icone: '🍲', nom: 'Plat' },
  { id: 'soupe',          icone: '🥣', nom: 'Soupe' },
  { id: 'entree',         icone: '🥗', nom: 'Entrée' },
  { id: 'accompagnement', icone: '🥔', nom: 'Accompagnement' },
  { id: 'dessert',        icone: '🍰', nom: 'Dessert' },
  { id: 'petit-dej',      icone: '🥐', nom: 'Petit-déj et goûter' },
  { id: 'apero',          icone: '🫒', nom: 'Apéro' },
  { id: 'enfants',        icone: '🧸', nom: 'Enfants' },
];


// -------------------------------------------------------------
//  UNITÉS DES INGRÉDIENTS
// -------------------------------------------------------------
//  un / plusieurs : ce qui s'affiche après la quantité
//  (« 1 gousse », « 3 gousses »).
//  Même règle que les catégories : ne change pas un « id ».
// -------------------------------------------------------------
export const UNITES = [
  { id: '',        un: '',        plusieurs: '',        choix: '—' },   // sans unité (ex. 3 œufs)
  { id: 'g',       un: 'g',       plusieurs: 'g' },
  { id: 'kg',      un: 'kg',      plusieurs: 'kg' },
  { id: 'ml',      un: 'ml',      plusieurs: 'ml' },
  { id: 'cl',      un: 'cl',      plusieurs: 'cl' },
  { id: 'l',       un: 'l',       plusieurs: 'l' },
  { id: 'cs',      un: 'c. à s.', plusieurs: 'c. à s.' },             // cuillère à soupe
  { id: 'cc',      un: 'c. à c.', plusieurs: 'c. à c.' },             // cuillère à café
  { id: 'piece',   un: 'pièce',   plusieurs: 'pièces' },
  { id: 'gousse',  un: 'gousse',  plusieurs: 'gousses' },
  { id: 'tranche', un: 'tranche', plusieurs: 'tranches' },
  { id: 'boite',   un: 'boîte',   plusieurs: 'boîtes' },
  { id: 'sachet',  un: 'sachet',  plusieurs: 'sachets' },
  { id: 'pincee',  un: 'pincée',  plusieurs: 'pincées' },
];


// -------------------------------------------------------------
//  RÉGLAGES
// -------------------------------------------------------------
export const PERSONNES_PAR_DEFAUT = 2;   // nombre de personnes d'une nouvelle recette
const RAPIDE_MAX_MINUTES = 30;           // filtre « Rapides » : temps total maximum
const NB_SUGGESTIONS = 12;               // suggestions d'ingrédients (sur une ligne qui défile)

// Photos
const PHOTOS = 'photos-recettes';        // nom du stockage dans Supabase (ne pas changer)
const PHOTO_TAILLE = 1280;               // plus grand côté de la photo, en pixels
const PHOTO_QUALITE = 0.8;               // qualité JPEG (0 à 1)
const VIGNETTE_TAILLE = 160;             // plus petit côté de la vignette de la liste, en pixels


// -------------------------------------------------------------
//  Petits outils (certains servent aussi au module Repas)
// -------------------------------------------------------------
const COLONNES = 'id, titre, categorie, personnes, temps_preparation, temps_cuisson, ingredients, etapes, notes, favori, photo, modifie_le';

// Texte simplifié pour comparer / rechercher (minuscules, sans accents).
const simplifier = (texte) =>
  String(texte || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

const categorie = (id) => CATEGORIES.find((c) => c.id === id) || CATEGORIES[0];
const unite = (id) => UNITES.find((u) => u.id === id) || UNITES[0];
const rayonValide = (id) => (RAYONS.some((r) => r.id === id) ? id : 'divers');
const trierParTitre = (a, b) => a.titre.localeCompare(b.titre, 'fr', { sensitivity: 'base' });

/** Lit une quantité tapée : « 2 », « 1,5 », « 1/2 », « 1 1/2 », « ½ ». */
function lireQuantite(texte) {
  const t = String(texte ?? '').trim()
    .replace(/½/g, ' 1/2').replace(/¼/g, ' 1/4').replace(/¾/g, ' 3/4')
    .replace(',', '.').trim();
  if (!t) return null;
  const m = t.match(/^(\d+(?:\.\d+)?)?\s*(?:(\d+)\/(\d+))?$/);
  if (!m || (!m[1] && !m[2])) return NaN;
  let n = m[1] ? parseFloat(m[1]) : 0;
  if (m[2]) {
    const diviseur = parseInt(m[3], 10);
    if (!diviseur) return NaN;
    n += parseInt(m[2], 10) / diviseur;
  }
  return n > 0 && n < 100000 ? Math.round(n * 1000) / 1000 : NaN;
}

/** Lit un nombre de minutes (vide = non renseigné). */
function lireMinutes(texte) {
  const t = String(texte ?? '').trim();
  if (!t) return null;
  if (!/^\d{1,4}$/.test(t)) return NaN;
  return parseInt(t, 10);
}

const FRACTIONS = [[0.25, '¼'], [1 / 3, '⅓'], [0.5, '½'], [2 / 3, '⅔'], [0.75, '¾']];

/** Affiche un nombre joliment selon l'unité (« 375 », « 1,5 », « 1½ »). */
function formaterNombre(n, idUnite) {
  if (n === null || n === undefined || !isFinite(n)) return '';
  if (idUnite === 'g' || idUnite === 'ml') {
    if (n >= 100) return String(Math.round(n / 5) * 5);
    if (n >= 10) return String(Math.round(n));
    return n.toLocaleString('fr-BE', { maximumFractionDigits: 1 });
  }
  if (idUnite === 'kg' || idUnite === 'l' || idUnite === 'cl') {
    return n.toLocaleString('fr-BE', { maximumFractionDigits: 2 });
  }
  // Autres unités : entiers et fractions simples (½, ¼…)
  const entier = Math.floor(n + 0.02);
  const reste = n - entier;
  if (reste < 0.05) {
    return entier > 0 ? String(entier) : n.toLocaleString('fr-BE', { maximumFractionDigits: 2 });
  }
  const fraction = FRACTIONS.find(([valeur]) => Math.abs(reste - valeur) < 0.05);
  if (fraction) return `${entier || ''}${fraction[1]}`;
  if (reste > 0.95) return String(entier + 1);
  return n.toLocaleString('fr-BE', { maximumFractionDigits: 1 });
}

/**
 * Texte de la quantité d'un ingrédient (« 500 g », « 3 gousses »,
 * « 2 »), multipliée par « facteur » (ex. 2 pour deux fois plus
 * de personnes). Renvoie '' s'il n'y a ni quantité ni unité.
 */
export function texteQuantite(ingredient, facteur = 1) {
  const u = unite(ingredient.unite);
  if (ingredient.quantite === null || ingredient.quantite === undefined) return u.un;
  const n = ingredient.quantite * facteur;
  const nombre = formaterNombre(n, u.id);
  const mot = n >= 2 ? u.plusieurs : u.un;
  return mot ? `${nombre} ${mot}` : nombre;
}

/** Durée lisible : « 45 min », « 1 h », « 1 h 15 ». */
function formaterDuree(minutes) {
  if (minutes < 60) return `${minutes} min`;
  const heures = Math.floor(minutes / 60);
  const reste = minutes % 60;
  return reste ? `${heures} h ${String(reste).padStart(2, '0')}` : `${heures} h`;
}

function tempsTotal(r) {
  if (r.temps_preparation === null && r.temps_cuisson === null) return null;
  return (r.temps_preparation || 0) + (r.temps_cuisson || 0);
}

/** Une ligne = une étape (on retire une numérotation tapée à la main). */
function listeEtapes(texte) {
  return String(texte || '')
    .split('\n')
    .map((l) => l.trim().replace(/^(\d+\s*[.)-]|[-•*])\s*/, '').trim())
    .filter(Boolean);
}

/** Remet une recette lue dans la base en ordre (au cas où). */
function nettoyer(r) {
  const ingredients = Array.isArray(r.ingredients) ? r.ingredients : [];
  return {
    ...r,
    ingredients: ingredients
      .filter((i) => i && typeof i.nom === 'string' && i.nom.trim())
      .map((i) => ({
        nom: i.nom.trim(),
        quantite: typeof i.quantite === 'number' && i.quantite > 0 ? i.quantite : null,
        unite: unite(i.unite).id,
        rayon: rayonValide(i.rayon),
      })),
  };
}

// Charge le style propre à ce module (modules/recettes/style.css), une seule fois.
function chargerStyle() {
  if (document.querySelector('link[data-module="recettes"]')) return;
  document.head.append(h('link', { rel: 'stylesheet', href: 'modules/recettes/style.css', 'data-module': 'recettes' }));
}

function aller(chemin, remplacer = false) {
  if (remplacer) location.replace(`#/${chemin}`);
  else location.hash = `#/${chemin}`;
}


// -------------------------------------------------------------
//  Photos : réduction, envoi, liens temporaires
//  (les vignettes servent aussi au module Repas)
// -------------------------------------------------------------
//  Chaque photo existe en deux tailles dans le stockage :
//    <foyer>/<numéro>.jpg           (fiche, ~150 Ko)
//    <foyer>/<numéro>-vignette.jpg  (liste, ~10 Ko)
//  Le stockage est privé : pour afficher une photo, l'app
//  demande un lien temporaire (valable 7 jours), gardé sur le
//  téléphone pour ne pas retélécharger la photo à chaque fois.
// -------------------------------------------------------------
export const cheminVignette = (chemin) => chemin.replace(/\.jpg$/, '-vignette.jpg');

function lireImage(fichier) {
  return new Promise((ok, ko) => {
    const url = URL.createObjectURL(fichier);
    const image = new Image();
    image.onload = () => { URL.revokeObjectURL(url); ok(image); };
    image.onerror = () => { URL.revokeObjectURL(url); ko(new Error('Cette image ne peut pas être lue.')); };
    image.src = url;
  });
}

function versJpeg(image, echelle) {
  const largeur = Math.max(1, Math.round(image.naturalWidth * echelle));
  const hauteur = Math.max(1, Math.round(image.naturalHeight * echelle));
  const toile = document.createElement('canvas');
  toile.width = largeur;
  toile.height = hauteur;
  toile.getContext('2d').drawImage(image, 0, 0, largeur, hauteur);
  return new Promise((ok, ko) => toile.toBlob(
    (b) => (b ? ok(b) : ko(new Error('La photo n’a pas pu être préparée.'))), 'image/jpeg', PHOTO_QUALITE));
}

/** Réduit la photo choisie : une version « fiche » et une vignette. */
async function preparerPhoto(fichier) {
  const image = await lireImage(fichier);
  const grand = Math.max(image.naturalWidth, image.naturalHeight);
  const petit = Math.min(image.naturalWidth, image.naturalHeight);
  const photo = await versJpeg(image, Math.min(1, PHOTO_TAILLE / grand));
  const vignette = await versJpeg(image, Math.min(1, VIGNETTE_TAILLE / petit));
  return { photo, vignette, apercu: URL.createObjectURL(photo) };
}

const CLE_LIENS = 'recettes-liens-photos';
const DUREE_LIEN = 7 * 24 * 3600;                 // validité d'un lien (secondes)
const MARGE_LIEN = 24 * 3600 * 1000;              // on le renouvelle un jour avant
let liens = (() => {
  try { return JSON.parse(localStorage.getItem(CLE_LIENS)) || {}; } catch (e) { return {}; }
})();

function enregistrerLiens() {
  const maintenant = Date.now();
  for (const [chemin, l] of Object.entries(liens)) if (!l || l.expire < maintenant) delete liens[chemin];
  try { localStorage.setItem(CLE_LIENS, JSON.stringify(liens)); } catch (e) { /* sans importance */ }
}

/** Lien déjà connu et encore valable (ou null). */
export function lienConnu(chemin) {
  const l = liens[chemin];
  return l && l.expire > Date.now() ? l.url : null;
}

/** Renvoie les liens temporaires des photos demandées { chemin: lien }. */
export async function liensPhotos(supabase, chemins) {
  const manquants = [...new Set(chemins)].filter((c) => !lienConnu(c));
  if (manquants.length) {
    const { data, error } = await supabase.storage.from(PHOTOS).createSignedUrls(manquants, DUREE_LIEN);
    if (error) throw error;
    const expire = Date.now() + DUREE_LIEN * 1000 - MARGE_LIEN;
    for (const d of data || []) if (d && d.signedUrl && !d.error) liens[d.path] = { url: d.signedUrl, expire };
    enregistrerLiens();
  }
  return Object.fromEntries(chemins.map((c) => [c, lienConnu(c)]));
}

export function oublierLien(chemin) {
  delete liens[chemin];
  enregistrerLiens();
}

/** Supprime les fichiers d'une photo (photo + vignette). */
async function supprimerFichiersPhoto(supabase, chemin) {
  if (!chemin) return;
  const { error } = await supabase.storage.from(PHOTOS).remove([chemin, cheminVignette(chemin)]);
  if (error) console.warn('Recettes : photo non supprimée', error);
  oublierLien(chemin);
  oublierLien(cheminVignette(chemin));
}

/** Image qui se remplit dès que son lien est connu ; si elle ne
 *  s'affiche pas, on montre « remplacement » à la place. */
function imagePhoto(supabase, chemin, classe, remplacement) {
  const image = h('img', { class: classe, alt: '', decoding: 'async' });
  image.addEventListener('error', () => {
    oublierLien(chemin);
    image.replaceWith(remplacement);
  });
  const deja = lienConnu(chemin);
  if (deja) image.src = deja;
  else {
    liensPhotos(supabase, [chemin])
      .then((l) => { if (l[chemin]) image.src = l[chemin]; else image.replaceWith(remplacement); })
      .catch(() => image.replaceWith(remplacement));
  }
  return image;
}


// -------------------------------------------------------------
//  Données gardées en mémoire entre deux écrans
//  (la liste s'affiche tout de suite au retour, puis se met à jour)
// -------------------------------------------------------------
let recettes = null;                       // toutes les recettes du foyer
const etatListe = { recherche: '', filtre: 'toutes', defilement: 0 };
let nettoyagePrecedent = null;

/** Charge toutes les recettes (sert aussi au module Repas). */
export async function chargerRecettes(supabase) {
  const { data, error } = await supabase.from('recettes').select(COLONNES);
  if (error) throw error;
  recettes = data.map(nettoyer).sort(trierParTitre);
  return recettes;
}

async function trouverRecette(supabase, id) {
  const connue = recettes && recettes.find((r) => r.id === id);
  if (connue) return connue;
  const { data, error } = await supabase.from('recettes').select(COLONNES).eq('id', id).maybeSingle();
  if (error) throw error;
  return data ? nettoyer(data) : null;
}

function memoriser(recette) {
  if (!recettes) return;
  const i = recettes.findIndex((r) => r.id === recette.id);
  if (i >= 0) recettes[i] = recette;
  else recettes.push(recette);
  recettes.sort(trierParTitre);
}

async function supprimerRecette(contexte, recette) {
  const { supabase, message } = contexte;
  if (!confirm(`Supprimer la recette « ${recette.titre} » ?\n\nLes repas déjà prévus avec elle restent au planning.`)) return false;
  const { error } = await supabase.from('recettes').delete().eq('id', recette.id);
  if (error) { message(error.message, 'erreur'); return false; }
  if (recettes) recettes = recettes.filter((r) => r.id !== recette.id);
  if (recette.photo) supprimerFichiersPhoto(supabase, recette.photo);
  message(`« ${recette.titre} » supprimée`, 'succes');
  return true;
}

function introuvable(zone) {
  zone.append(
    h('div', { class: 'carte' },
      h('p', {}, "Cette recette n'existe plus (elle a peut-être été supprimée sur l'autre téléphone)."),
      h('a', { class: 'bouton large', href: '#/recettes' }, 'Retour aux recettes')
    )
  );
}


export default {
  id: 'recettes',
  nom: 'Recettes',
  icone: '📖',
  icone_svg: 'icones/modules/recettes.svg',   // icône dessinée (en-tête de l'écran)
  ordre: 4,

  async afficher(zone, contexte) {
    chargerStyle();
    if (nettoyagePrecedent) nettoyagePrecedent();
    const [, premier, second] = location.hash.replace(/^#\/?/, '').split('/');
    if (!premier) return afficherListe(zone, contexte);
    if (premier === 'nouvelle') return afficherFormulaire(zone, contexte, null);
    if (second === 'modifier') return afficherFormulaire(zone, contexte, premier);
    // « #/recettes/<id>/repas » : fiche ouverte depuis le planning des repas.
    return afficherFiche(zone, contexte, premier, second === 'repas');
  },
};


// =============================================================
//  ÉCRAN 1 — LA LISTE
// =============================================================
async function afficherListe(zone, contexte) {
  const { supabase, message } = contexte;

  const champRecherche = h('input', {
    type: 'search', value: etatListe.recherche, autocomplete: 'off', enterkeyhint: 'search',
    placeholder: 'Rechercher (titre, ingrédient)', 'aria-label': 'Rechercher une recette',
  });
  const zoneFiltres = h('div', { class: 'recettes-puces' });
  const zoneListe = h('div', { class: 'recettes-liste' });

  zone.append(
    h('div', { class: 'recettes-haut' },
      champRecherche,
      h('a', { class: 'bouton principal recettes-ajouter', href: '#/recettes/nouvelle', 'aria-label': 'Nouvelle recette' }, '+')
    ),
    zoneFiltres,
    zoneListe
  );

  champRecherche.addEventListener('input', () => {
    etatListe.recherche = champRecherche.value;
    dessinerListe();
  });

  function memoriserDefilement() { etatListe.defilement = window.scrollY; }

  // ---------- Filtres (une ligne qui défile) ------------------
  function dessinerFiltres() {
    const ancienDefilement = zoneFiltres.scrollLeft;
    vider(zoneFiltres);
    const presentes = new Set(recettes.map((r) => categorie(r.categorie).id));
    const choix = [
      { id: 'toutes', texte: `Toutes (${recettes.length})` },
      { id: 'favoris', texte: '★ Favoris' },
      { id: 'rapides', texte: '⏱ Rapides' },
      ...CATEGORIES.filter((c) => presentes.has(c.id)).map((c) => ({ id: c.id, texte: `${c.icone} ${c.nom}` })),
    ];
    if (!choix.some((c) => c.id === etatListe.filtre)) etatListe.filtre = 'toutes';
    zoneFiltres.append(...choix.map((c) =>
      h('button', {
        type: 'button',
        class: `recettes-puce${c.id === etatListe.filtre ? ' actif' : ''}`,
        'aria-pressed': c.id === etatListe.filtre ? 'true' : 'false',
        onclick: () => {
          etatListe.filtre = c.id;
          dessinerFiltres();
          dessinerListe();
        },
      }, c.texte)
    ));
    zoneFiltres.scrollLeft = ancienDefilement;
  }

  // ---------- La liste ----------------------------------------
  function dessinerListe() {
    vider(zoneListe);
    if (!recettes.length) {
      zoneListe.append(h('p', { class: 'vide' }, 'Aucune recette pour l’instant. Appuie sur « + » pour ajouter la première 📖'));
      return;
    }

    const recherche = simplifier(etatListe.recherche);
    let liste = recettes;
    if (recherche) {
      liste = liste.filter((r) =>
        simplifier(r.titre).includes(recherche) ||
        r.ingredients.some((i) => simplifier(i.nom).includes(recherche)));
    }
    const filtre = etatListe.filtre;
    if (filtre === 'favoris') liste = liste.filter((r) => r.favori);
    else if (filtre === 'rapides') liste = liste.filter((r) => tempsTotal(r) !== null && tempsTotal(r) <= RAPIDE_MAX_MINUTES);
    else if (filtre !== 'toutes') liste = liste.filter((r) => categorie(r.categorie).id === filtre);

    if (!liste.length) {
      zoneListe.append(h('p', { class: 'vide' }, 'Aucune recette ne correspond.'));
      return;
    }

    // Groupée par catégorie, sauf si on filtre déjà sur une catégorie.
    const parCategorie = !CATEGORIES.some((c) => c.id === filtre);
    if (!parCategorie) {
      zoneListe.append(h('ul', { class: 'glisse-liste' }, liste.map(ligneRecette)));
    } else {
      for (const c of CATEGORIES) {
        const duGroupe = liste.filter((r) => categorie(r.categorie).id === c.id);
        if (!duGroupe.length) continue;
        zoneListe.append(
          h('section', { class: 'recettes-groupe' },
            h('h3', { class: 'recettes-groupe-titre' }, `${c.icone} ${c.nom}`),
            h('ul', { class: 'glisse-liste' }, duGroupe.map(ligneRecette))
          )
        );
      }
    }
    zoneListe.append(
      h('p', { class: 'petit centre recettes-astuce' },
        'Astuce : fais glisser une recette vers la gauche pour la modifier ou la supprimer.')
    );
    chargerVignettes();
  }

  // Les vignettes sans lien connu sont demandées toutes ensemble
  // (une seule requête), juste après l'affichage de la liste.
  let vignettesEnAttente = [];
  function imageVignette(r) {
    const chemin = cheminVignette(r.photo);
    const image = h('img', { alt: '', decoding: 'async' });
    image.addEventListener('error', () => {
      oublierLien(chemin);
      image.replaceWith(categorie(r.categorie).icone);
    });
    const deja = lienConnu(chemin);
    if (deja) image.src = deja;
    else vignettesEnAttente.push({ chemin, image, icone: categorie(r.categorie).icone });
    return image;
  }
  async function chargerVignettes() {
    const enAttente = vignettesEnAttente;
    vignettesEnAttente = [];
    if (!enAttente.length) return;
    try {
      const l = await liensPhotos(supabase, enAttente.map((v) => v.chemin));
      for (const v of enAttente) {
        if (l[v.chemin]) v.image.src = l[v.chemin];
        else v.image.replaceWith(v.icone);
      }
    } catch (e) {
      console.warn('Recettes : vignettes indisponibles', e);
      for (const v of enAttente) v.image.replaceWith(v.icone);
    }
  }

  function ligneRecette(r) {
    const temps = tempsTotal(r);
    const details = [temps !== null ? `⏱ ${formaterDuree(temps)}` : null, `${r.personnes} pers.`]
      .filter(Boolean).join(' · ');
    return ligneGlissable({
      classe: 'recettes-ligne',
      contenu: [
        h('span', { class: 'recettes-vignette', 'aria-hidden': 'true' },
          r.photo
            ? imageVignette(r)
            : categorie(r.categorie).icone),
        h('span', { class: 'recettes-ligne-texte' },
          h('span', { class: 'recettes-ligne-titre' }, r.titre),
          h('span', { class: 'recettes-ligne-details' }, details)
        ),
        r.favori ? h('span', { class: 'recettes-etoile', title: 'Favori' }, '★') : null,
      ],
      actions: [
        { texte: 'Modifier', onclick: () => { memoriserDefilement(); aller(`recettes/${r.id}/modifier`); } },
        {
          texte: 'Supprimer', classe: 'supprimer',
          onclick: async () => { if (await supprimerRecette(contexte, r)) { dessinerFiltres(); dessinerListe(); } },
        },
      ],
      onAppui: () => { memoriserDefilement(); aller(`recettes/${r.id}`); },
    });
  }

  function dessiner() {
    dessinerFiltres();
    dessinerListe();
  }

  async function recharger() {
    await chargerRecettes(supabase);
    if (zoneListe.isConnected) dessiner();
  }

  // ---------- Affichage ---------------------------------------
  if (recettes) {
    // Déjà en mémoire : on affiche tout de suite, on revient à la
    // même position, puis on met à jour en arrière-plan.
    dessiner();
    const position = etatListe.defilement;
    requestAnimationFrame(() => window.scrollTo(0, position));
    recharger().catch((e) => console.error('Recettes : rechargement impossible', e));
  } else {
    zoneListe.append(h('p', { class: 'chargement' }, 'Chargement…'));
    try {
      await recharger();
    } catch (e) {
      vider(zoneListe);
      zoneListe.append(h('p', { class: 'vide' }, 'Impossible de charger les recettes. Vérifie ta connexion.'));
      message(e.message, 'erreur');
    }
  }
  etatListe.defilement = 0;

  // Quand l'app revient au premier plan (iPhone), on recharge
  // (les recettes ajoutées sur l'autre téléphone apparaissent).
  const auRetour = () => {
    if (document.visibilityState === 'visible') recharger().catch((e) => console.error(e));
  };
  document.addEventListener('visibilitychange', auRetour);
  function nettoyer() {
    document.removeEventListener('visibilitychange', auRetour);
    window.removeEventListener('hashchange', nettoyer);
    nettoyagePrecedent = null;
  }
  window.addEventListener('hashchange', nettoyer);
  nettoyagePrecedent = nettoyer;
}


// =============================================================
//  ÉCRAN 2 — LA FICHE D'UNE RECETTE
// =============================================================
async function afficherFiche(zone, contexte, id, depuisRepas = false) {
  const { supabase, message } = contexte;
  const recette = await trouverRecette(supabase, id);
  if (!recette) return introuvable(zone);
  const cat = categorie(recette.categorie);

  // ---------- Favori ------------------------------------------
  const boutonFavori = h('button', { type: 'button', class: 'recettes-favori' });
  function dessinerFavori() {
    boutonFavori.textContent = recette.favori ? '★' : '☆';
    boutonFavori.classList.toggle('actif', recette.favori);
    boutonFavori.setAttribute('aria-label', recette.favori ? 'Retirer des favoris' : 'Ajouter aux favoris');
  }
  boutonFavori.addEventListener('click', async () => {
    recette.favori = !recette.favori;
    dessinerFavori();
    const { error } = await supabase.from('recettes').update({ favori: recette.favori }).eq('id', recette.id);
    if (error) {
      recette.favori = !recette.favori;
      dessinerFavori();
      return message(error.message, 'erreur');
    }
    memoriser(recette);
    message(recette.favori ? 'Ajoutée aux favoris ★' : 'Retirée des favoris', 'succes');
  });
  dessinerFavori();

  // ---------- Infos -------------------------------------------
  const infos = [`${cat.icone} ${cat.nom}`];
  if (recette.temps_preparation !== null) infos.push(`🔪 Préparation ${formaterDuree(recette.temps_preparation)}`);
  if (recette.temps_cuisson !== null) infos.push(`🔥 Cuisson ${formaterDuree(recette.temps_cuisson)}`);
  if (recette.temps_preparation !== null && recette.temps_cuisson !== null) {
    infos.push(`⏱ Total ${formaterDuree(tempsTotal(recette))}`);
  }

  // ---------- Ingrédients (adaptés au nombre de personnes) ----
  const listeIngredients = h('ul', { class: 'recettes-ingredients' });
  const reglagePersonnes = compteur({
    valeur: recette.personnes, min: 1, max: 50, etiquette: 'de personnes',
    onChange: () => dessinerIngredients(),
  });
  function dessinerIngredients() {
    vider(listeIngredients);
    const facteur = reglagePersonnes.valeur / recette.personnes;
    listeIngredients.append(...recette.ingredients.map((i) =>
      h('li', {},
        h('span', { class: 'recettes-ingredient-qte' }, texteQuantite(i, facteur)),
        h('span', {}, i.nom)
      )
    ));
  }
  dessinerIngredients();

  const etapes = listeEtapes(recette.etapes);

  zone.append(...[
    depuisRepas
      ? h('a', { class: 'recettes-retour', href: '#/repas' }, '‹ Planning des repas')
      : h('a', { class: 'recettes-retour', href: '#/recettes' }, '‹ Toutes les recettes'),
    recette.photo ? imagePhoto(supabase, recette.photo, 'recettes-photo', '') : null,
    h('div', { class: 'recettes-fiche-titre' },
      h('h2', {}, recette.titre),
      boutonFavori
    ),
    h('div', { class: 'recettes-infos' }, infos.map((t) => h('span', { class: 'recettes-info' }, t))),

    h('section', { class: 'carte recettes-carte' },
      h('div', { class: 'recettes-carte-entete' },
        h('h3', {}, 'Ingrédients'),
        h('div', { class: 'recettes-pour' }, h('span', { class: 'petit' }, 'pour'), reglagePersonnes.el, h('span', { class: 'petit' }, 'pers.'))
      ),
      recette.ingredients.length
        ? listeIngredients
        : h('p', { class: 'petit' }, 'Aucun ingrédient renseigné.'),
      // Envoie les ingrédients (pour le nombre de personnes choisi) vers
      // la liste de courses, via l'écran de vérification du module Repas.
      recette.ingredients.length
        ? h('button', {
            type: 'button', class: 'bouton recettes-courses',
            onclick: () => aller(`repas/courses/recette/${recette.id}/${reglagePersonnes.valeur}`),
          }, '🛒 Ajouter aux courses')
        : null
    ),

    h('section', { class: 'carte recettes-carte' },
      h('h3', {}, 'Préparation'),
      etapes.length
        ? h('ol', { class: 'recettes-etapes' }, etapes.map((e) => h('li', {}, e)))
        : h('p', { class: 'petit' }, 'Aucune étape renseignée.')
    ),

    recette.notes
      ? h('section', { class: 'carte recettes-carte' },
          h('h3', {}, 'Notes'),
          h('p', { class: 'recettes-notes' }, recette.notes))
      : null,

    h('a', { class: 'bouton principal large', href: `#/recettes/${recette.id}/modifier` }, 'Modifier la recette'),
    h('button', {
      type: 'button', class: 'bouton discret large',
      onclick: async () => { if (await supprimerRecette(contexte, recette)) aller('recettes', true); },
    }, '🗑️ Supprimer la recette'),
  ].filter(Boolean));
}


// =============================================================
//  ÉCRAN 3 — AJOUTER / MODIFIER UNE RECETTE
// =============================================================
async function afficherFormulaire(zone, contexte, id) {
  const { supabase, message } = contexte;
  const existante = id ? await trouverRecette(supabase, id) : null;
  if (id && !existante) return introuvable(zone);

  // Copie de travail (la recette d'origine ne change qu'à l'enregistrement)
  const ingredients = existante ? existante.ingredients.map((i) => ({ ...i })) : [];
  let modifie = false;

  // ---------- Champs principaux -------------------------------
  const champTitre = h('input', {
    type: 'text', id: 'recette-titre', maxlength: 100, autocomplete: 'off',
    autocapitalize: 'sentences', enterkeyhint: 'next', placeholder: 'Ex. : Lasagnes, soupe de potiron…',
  });
  champTitre.value = existante ? existante.titre : '';

  const choixCategorie = h('select', { id: 'recette-categorie' },
    CATEGORIES.map((c) => h('option', { value: c.id }, `${c.icone} ${c.nom}`)));
  choixCategorie.value = existante ? categorie(existante.categorie).id : CATEGORIES[0].id;

  const reglagePersonnes = compteur({
    valeur: existante ? existante.personnes : PERSONNES_PAR_DEFAUT, min: 1, max: 50,
    etiquette: 'de personnes', onChange: () => { modifie = true; },
  });

  const champMinutes = (idChamp, valeur) => {
    const champ = h('input', {
      type: 'text', id: idChamp, inputmode: 'numeric', pattern: '[0-9]*', maxlength: 4,
      autocomplete: 'off', placeholder: 'min',
    });
    champ.value = valeur === null || valeur === undefined ? '' : String(valeur);
    return champ;
  };
  const champPreparation = champMinutes('recette-preparation', existante && existante.temps_preparation);
  const champCuisson = champMinutes('recette-cuisson', existante && existante.temps_cuisson);

  const caseFavori = h('input', { type: 'checkbox', id: 'recette-favori' });
  caseFavori.checked = existante ? existante.favori : false;

  const champEtapes = h('textarea', {
    id: 'recette-etapes', rows: 5, maxlength: 10000,
    placeholder: 'Une ligne par étape :\nFaire revenir les oignons.\nAjouter la sauce tomate.',
  });
  champEtapes.value = existante ? existante.etapes : '';
  const champNotes = h('textarea', {
    id: 'recette-notes', rows: 2, maxlength: 5000, placeholder: 'Astuces, variantes, source…',
  });
  champNotes.value = existante ? existante.notes : '';

  // Les zones de texte grandissent avec leur contenu.
  for (const zoneTexte of [champEtapes, champNotes]) {
    const ajuster = () => {
      zoneTexte.style.height = 'auto';
      zoneTexte.style.height = `${zoneTexte.scrollHeight + 2}px`;
    };
    zoneTexte.addEventListener('input', ajuster);
    requestAnimationFrame(ajuster);
  }

  // ---------- Photo -------------------------------------------
  let photoEnregistree = existante ? existante.photo : null;   // photo actuelle (chemin)
  let nouvellePhoto = null;                                     // photo choisie, pas encore envoyée
  const choixFichier = h('input', { type: 'file', accept: 'image/*', class: 'recettes-fichier' });
  const zonePhoto = h('div', { class: 'recettes-photo-zone' });

  function dessinerPhoto(enPreparation = false) {
    vider(zonePhoto);
    if (enPreparation) {
      zonePhoto.append(h('div', { class: 'recettes-photo-vide' }, 'Préparation de la photo…'));
      return;
    }
    const aUnePhoto = nouvellePhoto || photoEnregistree;
    if (!aUnePhoto) {
      zonePhoto.append(
        h('button', { type: 'button', class: 'recettes-photo-vide', onclick: () => choixFichier.click() },
          '📷 Ajouter une photo')
      );
      return;
    }
    const apercu = nouvellePhoto
      ? h('img', { class: 'recettes-photo-apercu', alt: '', src: nouvellePhoto.apercu })
      : imagePhoto(supabase, photoEnregistree, 'recettes-photo-apercu',
          h('div', { class: 'recettes-photo-vide' }, 'Photo indisponible'));
    zonePhoto.append(
      apercu,
      h('div', { class: 'recettes-boutons-ingr' },
        h('button', { type: 'button', class: 'bouton recettes-bouton-ingr', onclick: () => choixFichier.click() },
          '📷 Changer'),
        h('button', {
          type: 'button', class: 'bouton discret recettes-bouton-ingr',
          onclick: () => {
            if (!confirm('Retirer la photo de cette recette ?')) return;
            if (nouvellePhoto) URL.revokeObjectURL(nouvellePhoto.apercu);
            nouvellePhoto = null;
            photoEnregistree = null;
            modifie = true;
            dessinerPhoto();
          },
        }, 'Retirer')
      )
    );
  }

  choixFichier.addEventListener('change', async () => {
    const fichier = choixFichier.files && choixFichier.files[0];
    choixFichier.value = '';            // permet de rechoisir la même photo
    if (!fichier) return;
    dessinerPhoto(true);
    try {
      const preparee = await preparerPhoto(fichier);
      if (nouvellePhoto) URL.revokeObjectURL(nouvellePhoto.apercu);
      nouvellePhoto = preparee;
      modifie = true;
    } catch (e) {
      message(e.message, 'erreur');
    }
    dessinerPhoto();
  });
  dessinerPhoto();

  // ---------- Ingrédients -------------------------------------
  const titreIngredients = h('h3', {}, 'Ingrédients');
  const listeIngredients = h('ul', { class: 'glisse-liste recettes-ingr-liste' });
  const champIngredient = h('input', {
    type: 'text', id: 'recette-ingredient', maxlength: 80, autocomplete: 'off',
    autocapitalize: 'sentences', enterkeyhint: 'done', placeholder: 'Ex. : pâtes, oignon, crème…',
  });
  const champQuantite = h('input', {
    type: 'text', id: 'recette-quantite', inputmode: 'decimal', maxlength: 10,
    autocomplete: 'off', enterkeyhint: 'done', placeholder: '2, ½',
  });
  const choixUnite = h('select', { id: 'recette-unite', 'aria-label': 'Unité' },
    UNITES.map((u) => h('option', { value: u.id }, u.choix || u.un)));
  const choixRayon = h('select', { id: 'recette-rayon', 'aria-label': 'Rayon' },
    RAYONS.map((r) => h('option', { value: r.id }, `${r.icone} ${r.nom}`)));
  choixRayon.value = 'divers';
  const zoneSuggestions = h('div', { class: 'recettes-suggestions' });
  const boutonIngredient = h('button', { type: 'button', class: 'bouton recettes-bouton-ingr' }, '+ Ajouter l’ingrédient');
  const boutonAnnulerIngredient = h('button', { type: 'button', class: 'bouton discret recettes-bouton-ingr' }, 'Annuler');
  const zoneBoutonsIngredient = h('div', { class: 'recettes-boutons-ingr' }, boutonIngredient);

  let indexEnEdition = null;      // ingrédient en cours de modification
  let rayonChoisiALaMain = false;

  // Ingrédients connus (mémoire des courses + autres recettes) :
  // servent aux suggestions et à retrouver le bon rayon.
  const connus = new Map();
  function apprendre(nom, rayon) {
    const k = simplifier(nom);
    if (k && !connus.has(k)) connus.set(k, { nom: nom.trim(), rayon: rayonValide(rayon) });
  }
  (async () => {
    try {
      const { data } = await supabase.from('articles_frequents')
        .select('nom, rayon').order('nb_achats', { ascending: false }).limit(300);
      for (const f of data || []) apprendre(f.nom, f.rayon);
      if (!recettes) await chargerRecettes(supabase);
      for (const r of recettes || []) for (const i of r.ingredients) apprendre(i.nom, i.rayon);
    } catch (e) {
      console.warn('Recettes : suggestions indisponibles', e);
    }
  })();

  function dessinerIngredients() {
    titreIngredients.textContent = ingredients.length ? `Ingrédients (${ingredients.length})` : 'Ingrédients';
    vider(listeIngredients);
    listeIngredients.hidden = !ingredients.length;
    listeIngredients.append(...ingredients.map((i, index) => {
      const rayon = RAYONS.find((r) => r.id === i.rayon);
      return ligneGlissable({
        classe: `recettes-ingr${index === indexEnEdition ? ' en-edition' : ''}`,
        contenu: [
          h('span', { class: 'recettes-ingredient-qte' }, texteQuantite(i)),
          h('span', { class: 'recettes-ingr-nom' }, i.nom),
          h('span', { class: 'recettes-ingr-rayon', title: rayon ? rayon.nom : '' }, rayon ? rayon.icone : ''),
        ],
        actions: [
          { texte: 'Modifier', onclick: () => editerIngredient(index) },
          { texte: 'Supprimer', classe: 'supprimer', onclick: () => supprimerIngredient(index) },
        ],
        onAppui: () => editerIngredient(index),
      });
    }));
  }

  function viderChampsIngredient() {
    champIngredient.value = '';
    champQuantite.value = '';
    choixUnite.value = '';
    choixRayon.value = 'divers';
    rayonChoisiALaMain = false;
    indexEnEdition = null;
    boutonIngredient.textContent = '+ Ajouter l’ingrédient';
    zoneBoutonsIngredient.replaceChildren(boutonIngredient);
    dessinerSuggestions();
  }

  function editerIngredient(index) {
    const i = ingredients[index];
    indexEnEdition = index;
    champIngredient.value = i.nom;
    champQuantite.value = i.quantite === null ? '' : String(i.quantite).replace('.', ',');
    choixUnite.value = i.unite;
    choixRayon.value = i.rayon;
    rayonChoisiALaMain = true;
    boutonIngredient.textContent = 'Enregistrer l’ingrédient';
    zoneBoutonsIngredient.replaceChildren(boutonAnnulerIngredient, boutonIngredient);
    dessinerIngredients();
    dessinerSuggestions();
    champIngredient.scrollIntoView({ block: 'center', behavior: 'smooth' });
    champIngredient.focus({ preventScroll: true });
  }

  function supprimerIngredient(index) {
    const [retire] = ingredients.splice(index, 1);
    modifie = true;
    if (indexEnEdition === index) viderChampsIngredient();
    else if (indexEnEdition !== null && indexEnEdition > index) indexEnEdition -= 1;
    dessinerIngredients();
    message(`« ${retire.nom} » retiré`);
  }

  /** Ajoute (ou enregistre) l'ingrédient en cours. Renvoie faux si incomplet. */
  function validerIngredient() {
    const nom = champIngredient.value.trim();
    if (!nom) {
      message("Écris d'abord le nom de l'ingrédient.", 'erreur');
      return false;
    }
    const quantite = lireQuantite(champQuantite.value);
    if (Number.isNaN(quantite)) {
      message('Quantité non comprise : écris un nombre, ex. 2, 1,5 ou 1/2.', 'erreur');
      champQuantite.focus();
      return false;
    }
    const ingredient = { nom, quantite, unite: choixUnite.value, rayon: rayonValide(choixRayon.value) };
    if (indexEnEdition !== null) ingredients[indexEnEdition] = ingredient;
    else ingredients.push(ingredient);
    apprendre(nom, ingredient.rayon);
    modifie = true;
    viderChampsIngredient();
    dessinerIngredients();
    return true;
  }

  boutonIngredient.addEventListener('click', () => { if (validerIngredient()) champIngredient.focus(); });
  boutonAnnulerIngredient.addEventListener('click', () => { viderChampsIngredient(); dessinerIngredients(); });
  for (const champ of [champIngredient, champQuantite]) {
    champ.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter') return;
      ev.preventDefault();
      if (validerIngredient()) champIngredient.focus();
    });
  }

  champIngredient.addEventListener('input', () => {
    dessinerSuggestions();
    if (!rayonChoisiALaMain) {
      const connu = connus.get(simplifier(champIngredient.value));
      choixRayon.value = connu ? connu.rayon : 'divers';
    }
  });
  choixRayon.addEventListener('change', () => { rayonChoisiALaMain = true; });

  function dessinerSuggestions() {
    vider(zoneSuggestions);
    const texte = simplifier(champIngredient.value);
    if (!texte || indexEnEdition !== null) return;
    const dejaLa = new Set(ingredients.map((i) => simplifier(i.nom)));
    const choix = [...connus.entries()]
      .filter(([k]) => k.includes(texte) && k !== texte && !dejaLa.has(k))
      .sort(([a], [b]) => Number(b.startsWith(texte)) - Number(a.startsWith(texte)))
      .slice(0, NB_SUGGESTIONS);
    if (!choix.length) return;
    zoneSuggestions.append(
      h('div', { class: 'recettes-puces recettes-puces-ingr' },
        choix.map(([, c]) =>
          h('button', {
            type: 'button', class: 'recettes-puce',
            onclick: () => {
              champIngredient.value = c.nom;
              if (!rayonChoisiALaMain) choixRayon.value = c.rayon;
              dessinerSuggestions();
              champQuantite.focus();
            },
          }, c.nom)
        )
      )
    );
  }

  dessinerIngredients();

  // ---------- Enregistrer / annuler ---------------------------
  const boutonEnregistrer = h('button', { type: 'button', class: 'bouton principal' }, 'Enregistrer');
  const boutonAnnuler = h('button', { type: 'button', class: 'bouton' }, 'Annuler');

  function quitter() {
    if (existante) aller(`recettes/${existante.id}`, true);
    else aller('recettes', true);
  }

  boutonAnnuler.addEventListener('click', () => {
    if (modifie && !confirm('Abandonner les modifications ?')) return;
    quitter();
  });

  boutonEnregistrer.addEventListener('click', async () => {
    // Un ingrédient tapé mais pas encore ajouté ? On l'ajoute.
    if (champIngredient.value.trim() && !validerIngredient()) return;

    const titre = champTitre.value.trim();
    if (!titre) {
      message('Donne un titre à la recette.', 'erreur');
      champTitre.focus();
      return;
    }
    const tempsPreparation = lireMinutes(champPreparation.value);
    const tempsCuisson = lireMinutes(champCuisson.value);
    if (Number.isNaN(tempsPreparation) || Number.isNaN(tempsCuisson)) {
      message('Les temps s’écrivent en minutes, avec des chiffres (ex. 20).', 'erreur');
      return;
    }

    const donnees = {
      titre,
      categorie: choixCategorie.value,
      personnes: reglagePersonnes.valeur,
      temps_preparation: tempsPreparation,
      temps_cuisson: tempsCuisson,
      ingredients,
      etapes: champEtapes.value.trim(),
      notes: champNotes.value.trim(),
      favori: caseFavori.checked,
    };

    boutonEnregistrer.disabled = true;
    boutonEnregistrer.textContent = 'Enregistrement…';
    function echec(texte) {
      boutonEnregistrer.disabled = false;
      boutonEnregistrer.textContent = 'Enregistrer';
      message(texte, 'erreur');
    }

    // 1) Nouvelle photo : on l'envoie d'abord dans le stockage.
    let cheminEnvoye = null;
    if (nouvellePhoto) {
      boutonEnregistrer.textContent = 'Envoi de la photo…';
      cheminEnvoye = `${contexte.membre.foyer_id}/${crypto.randomUUID()}.jpg`;
      const options = { contentType: 'image/jpeg', cacheControl: '31536000', upsert: false };
      const stockage = supabase.storage.from(PHOTOS);
      const envoi = await stockage.upload(cheminEnvoye, nouvellePhoto.photo, options);
      const envoiVignette = envoi.error ? null : await stockage.upload(cheminVignette(cheminEnvoye), nouvellePhoto.vignette, options);
      if (envoi.error || envoiVignette.error) {
        if (!envoi.error) stockage.remove([cheminEnvoye]);
        return echec(`La photo n’a pas pu être envoyée : ${(envoi.error || envoiVignette.error).message}`);
      }
      donnees.photo = cheminEnvoye;
      boutonEnregistrer.textContent = 'Enregistrement…';
    } else {
      donnees.photo = photoEnregistree;
    }

    // 2) La recette elle-même.
    const requete = existante
      ? supabase.from('recettes').update(donnees).eq('id', existante.id)
      : supabase.from('recettes').insert(donnees);
    const { data, error } = await requete.select(COLONNES).single();
    if (error) {
      if (cheminEnvoye) supprimerFichiersPhoto(supabase, cheminEnvoye);
      return echec(error.message);
    }
    const enregistree = nettoyer(data);

    // 3) L'ancienne photo (remplacée ou retirée) est effacée.
    const anciennePhoto = existante && existante.photo;
    if (anciennePhoto && anciennePhoto !== enregistree.photo) supprimerFichiersPhoto(supabase, anciennePhoto);
    if (nouvellePhoto) URL.revokeObjectURL(nouvellePhoto.apercu);
    memoriser(enregistree);
    modifie = false;
    message(existante ? 'Recette enregistrée ✅' : 'Recette ajoutée ✅', 'succes');
    aller(`recettes/${enregistree.id}`, true);
  });

  // ---------- Mise en page ------------------------------------
  const formulaire = h('div', { class: 'recettes-formulaire' },
    h('h2', { class: 'recettes-formulaire-titre' }, existante ? 'Modifier la recette' : 'Nouvelle recette'),

    h('section', { class: 'carte recettes-carte recettes-champs' },
      zonePhoto,
      choixFichier,
      h('label', { for: 'recette-titre' }, 'Titre'),
      champTitre,
      h('div', { class: 'recettes-ligne-champs recettes-ligne-cat' },
        h('div', {}, h('label', { for: 'recette-categorie' }, 'Catégorie'), choixCategorie),
        h('div', {}, h('label', {}, 'Personnes'), reglagePersonnes.el)
      ),
      h('div', { class: 'recettes-ligne-champs recettes-ligne-temps' },
        h('div', {}, h('label', { for: 'recette-preparation' }, 'Préparation (min)'), champPreparation),
        h('div', {}, h('label', { for: 'recette-cuisson' }, 'Cuisson (min)'), champCuisson)
      ),
      h('label', { class: 'recettes-case', for: 'recette-favori' }, caseFavori, h('span', {}, '★ Recette favorite'))
    ),

    h('section', { class: 'carte recettes-carte recettes-champs' },
      titreIngredients,
      listeIngredients,
      h('div', { class: 'recettes-ajout-ingr' },
        h('label', { for: 'recette-ingredient' }, 'Ingrédient'),
        champIngredient,
        zoneSuggestions,
        h('div', { class: 'recettes-ligne-champs recettes-ligne-ingr' },
          h('div', {}, h('label', { for: 'recette-quantite' }, 'Quantité'), champQuantite),
          h('div', {}, h('label', { for: 'recette-unite' }, 'Unité'), choixUnite),
          h('div', {}, h('label', { for: 'recette-rayon' }, 'Rayon'), choixRayon)
        ),
        zoneBoutonsIngredient
      )
    ),

    h('section', { class: 'carte recettes-carte recettes-champs' },
      h('label', { for: 'recette-etapes' }, 'Étapes'),
      champEtapes,
      h('label', { for: 'recette-notes' }, 'Notes'),
      champNotes
    ),

    h('div', { class: 'recettes-barre-bas' }, boutonAnnuler, boutonEnregistrer)
  );

  // Toute saisie = modification (pour la question « abandonner ? »)
  formulaire.addEventListener('input', (ev) => {
    if (ev.target !== champIngredient && ev.target !== champQuantite) modifie = true;
  });
  formulaire.addEventListener('change', (ev) => {
    if (ev.target !== choixUnite && ev.target !== choixRayon) modifie = true;
  });

  zone.append(formulaire);
  if (!existante) champTitre.focus();
}
