// =============================================================
//  INFOS PRATIQUES — ONGLET « FICHIERS » (PDF et photos)
// =============================================================
//  - Ajouter : un PDF (10 Mo max) ou une photo (réduite dans le
//    téléphone avant l'envoi, comme celles des recettes).
//    Plusieurs pages : plusieurs photos (choisies ensemble ou
//    ajoutées avec « + Page ») sont réduites puis réunies en UN
//    seul PDF, fabriqué dans le téléphone (aucune bibliothèque).
//  - Fiche : aperçu, bouton « Ouvrir » (visionneuse de l'iPhone,
//    avec son bouton de partage), date, notes.
//  - Le fichier lui-même ne se modifie jamais : seuls le titre,
//    la catégorie, la date et les notes changent. Pour remplacer
//    un fichier : supprimer le document puis ajouter le nouveau.
//  - Espace utilisé (documents + photos des recettes) en bas de
//    la liste : le plan gratuit de Supabase donne 1 Go en tout.
//
//  Le stockage est PRIVÉ : pour ouvrir un fichier, l'app demande
//  un lien temporaire (5 minutes), gardé seulement en mémoire
//  le temps de l'écran (jamais enregistré sur le téléphone).
//
//  Base de données : table « documents » + stockage privé
//  « documents » (script supabase/13-infos-pratiques.sql).
//  Ouvert par module.js (adresses #/infos/fichiers…), et par le
//  Carnet de maison pour les fichiers d'un équipement ou d'une
//  intervention (adresses #/carnet/…/fichiers/…, fonction
//  afficherFichierRelie). Un fichier relié porte l'étiquette
//  « 🔧 … » (nom de l'équipement ou titre de l'intervention).
// =============================================================

import { h, vider } from '../../core/ui.js';
import { ligneGlissable, fermerLigneOuverte } from '../../core/glisser.js';
import {
  aller, barreOnglets, noterOnglet, correspond, barreRecherche, enteteFiche, titreSection,
  texteGrandissant, pucesCategories, avecPoints, RAPPEL_SECURITE,
} from './commun.js';


// -------------------------------------------------------------
//  RÉGLAGES
// -------------------------------------------------------------
//  CATEGORIES (des fichiers) : tu peux changer le NOM, l'ICÔNE
//  et l'ordre des lignes. Ne change PAS l'« id » d'une catégorie
//  existante (ses documents passeraient dans « Divers »).
// -------------------------------------------------------------
export const CATEGORIES = [
  { id: 'assurances', icone: '🛡️', nom: 'Assurances' },
  { id: 'contrats',   icone: '📜', nom: 'Contrats' },
  { id: 'maison',     icone: '🏠', nom: 'Maison' },
  { id: 'voiture',    icone: '🚗', nom: 'Voiture' },
  { id: 'enfants',    icone: '👶', nom: 'Enfants' },
  { id: 'factures',   icone: '🧾', nom: 'Factures et garanties' },
  { id: 'divers',     icone: '📦', nom: 'Divers' },
];

// Photos : plus grand côté et qualité JPEG (0 à 1). 2000 px
// garde un contrat ou un ticket lisible (~0,5 à 1 Mo).
const PHOTO_TAILLE = 2000;
const PHOTO_QUALITE = 0.85;
const VIGNETTE_TAILLE = 160;              // plus petit côté de la vignette (liste)

// Plusieurs photos → un PDF : nombre de pages maximum et largeur
// de la page dans le PDF (595 points = largeur d'une feuille A4 ;
// la hauteur suit la photo).
const PAGES_MAX = 20;
const PAGE_LARGEUR_PDF = 595.28;

// Poids maximum d'un fichier (= réglage du stockage dans la base).
const TAILLE_MAX = 10 * 1024 * 1024;      // 10 Mo

// Espace du plan gratuit de Supabase (tous les fichiers du projet).
const ESPACE_MAX = 1024 * 1024 * 1024;    // 1 Go
const ESPACE_ALERTE = 0.8;                // orange à partir de 80 %

// Durée d'un lien temporaire (secondes) et renouvellement avant la fin.
const DUREE_LIEN = 5 * 60;
const RENOUVELER_APRES = 4 * 60 * 1000;   // millisecondes

const STOCKAGE = 'documents';
const COLONNES = 'id, titre, categorie, chemin, vignette, type, taille, date_document, notes, cree_le, '
  + 'equipement_id, intervention_id, equipement:equipement_id ( id, nom ), intervention:intervention_id ( id, titre )';
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];


// -------------------------------------------------------------
//  Petits outils
// -------------------------------------------------------------
export const categorie = (id) => CATEGORIES.find((c) => c.id === id) || CATEGORIES[CATEGORIES.length - 1];
const nbsp = '\u00a0';

/** Poids lisible : « 340 Ko », « 1,2 Mo », « 0,95 Go ». */
export function poids(octets) {
  const n = Number(octets) || 0;
  const nombre = (v, decimales) => v.toLocaleString('fr-BE', { maximumFractionDigits: decimales });
  if (n < 1024 * 1024) return `${nombre(Math.max(1, Math.round(n / 1024)), 0)}${nbsp}Ko`;
  if (n < 1024 * 1024 * 1024) {
    const mo = n / (1024 * 1024);
    return `${nombre(mo < 100 ? Math.round(mo * 10) / 10 : Math.round(mo), 1)}${nbsp}Mo`;
  }
  return `${nombre(Math.round((n / (1024 * 1024 * 1024)) * 100) / 100, 2)}${nbsp}Go`;
}

/** « 2026-03-12 » → « 12 mars 2026 » (sans passer par l'heure). */
export function dateLongue(texte) {
  if (!texte) return '';
  const [a, m, j] = String(texte).slice(0, 10).split('-').map(Number);
  return `${j === 1 ? '1er' : j}${nbsp}${MOIS[m - 1]} ${a}`;
}
/** « 2026-03-12 » → « 12/03/26 » (pour une petite puce). */
export function dateCourte(texte) {
  const [a, m, j] = String(texte).slice(0, 10).split('-');
  return `${j}/${m}/${a.slice(2)}`;
}
export function aujourdhui() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
/** Date d'ajout (horodatage) → « 21 déc. 2026 » en heure locale. */
function dateAjout(horodatage) {
  const d = new Date(horodatage);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('fr-BE', { day: 'numeric', month: 'short', year: 'numeric' });
}

export const genreTexte = (d) => (d.type === 'pdf' ? 'PDF' : 'Photo');

/** À quoi le fichier est relié dans le Carnet de maison : { nom, adresse }, ou null. */
export function lienCarnet(d) {
  if (d.equipement) return { nom: d.equipement.nom, adresse: `carnet/${d.equipement.id}` };
  if (d.intervention) return { nom: d.intervention.titre, adresse: `carnet/historique/${d.intervention.id}` };
  return null;
}

export function texteRecherche(d) {
  const lien = lienCarnet(d);
  return [d.titre, d.notes, categorie(d.categorie).nom, genreTexte(d), dateLongue(d.date_document),
    lien ? lien.nom : ''].join(' ');
}

/** Tri dans une section : date du document la plus récente d'abord,
 *  les documents sans date à la fin, puis les derniers ajoutés. */
export function trier(a, b) {
  if (a.date_document && b.date_document && a.date_document !== b.date_document) {
    return a.date_document < b.date_document ? 1 : -1;
  }
  if (Boolean(a.date_document) !== Boolean(b.date_document)) return a.date_document ? -1 : 1;
  return String(b.cree_le).localeCompare(String(a.cree_le));
}

/** Titre proposé d'après le nom du fichier (rien pour « IMG_1234 »). */
function titreDepuisNom(nom) {
  const base = String(nom || '').replace(/\.[a-z0-9]{2,5}$/i, '');
  if (/^(img|image|photo|pxl|dsc|scan|screenshot|capture)[\s_-]*[\d_-]*$/i.test(base)) return '';
  if (/^[\d\s_-]*$/.test(base)) return '';
  return base.replace(/_+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
}


// -------------------------------------------------------------
//  Liens temporaires (gardés en mémoire seulement)
// -------------------------------------------------------------
const liens = new Map();   // chemin → { url, cree }
const lienValable = (chemin) => {
  const l = liens.get(chemin);
  return l && Date.now() - l.cree < RENOUVELER_APRES ? l.url : null;
};

export async function demanderLiens(supabase, chemins) {
  const manquants = [...new Set(chemins.filter(Boolean))].filter((c) => !lienValable(c));
  if (manquants.length) {
    const { data, error } = await supabase.storage.from(STOCKAGE).createSignedUrls(manquants, DUREE_LIEN);
    if (error) throw error;
    const cree = Date.now();
    for (const d of data || []) if (d && d.signedUrl && !d.error) liens.set(d.path, { url: d.signedUrl, cree });
  }
  return Object.fromEntries(chemins.map((c) => [c, lienValable(c)]));
}
async function demanderLien(supabase, chemin, forcer = false) {
  if (forcer) liens.delete(chemin);
  const deja = lienValable(chemin);
  if (deja) return deja;
  const { data, error } = await supabase.storage.from(STOCKAGE).createSignedUrl(chemin, DUREE_LIEN);
  if (error) throw error;
  liens.set(chemin, { url: data.signedUrl, cree: Date.now() });
  return data.signedUrl;
}


// -------------------------------------------------------------
//  Préparation du fichier choisi
// -------------------------------------------------------------
function lireImage(fichier) {
  return new Promise((ok, ko) => {
    const url = URL.createObjectURL(fichier);
    const image = new Image();
    image.onload = () => { URL.revokeObjectURL(url); ok(image); };
    image.onerror = () => { URL.revokeObjectURL(url); ko(new Error('Cette image ne peut pas être lue. Essaie une autre photo.')); };
    image.src = url;
  });
}
function versJpeg(image, echelle, qualite) {
  const largeur = Math.max(1, Math.round(image.naturalWidth * echelle));
  const hauteur = Math.max(1, Math.round(image.naturalHeight * echelle));
  const toile = document.createElement('canvas');
  toile.width = largeur;
  toile.height = hauteur;
  const ctx = toile.getContext('2d');
  ctx.fillStyle = '#fff';              // fond blanc (image transparente)
  ctx.fillRect(0, 0, largeur, hauteur);
  ctx.drawImage(image, 0, 0, largeur, hauteur);
  return new Promise((ok, ko) => toile.toBlob(
    (b) => (b ? ok(b) : ko(new Error('La photo n’a pas pu être préparée.'))), 'image/jpeg', qualite));
}
async function estUnPdf(fichier) {
  try {
    const debut = new Uint8Array(await fichier.slice(0, 1024).arrayBuffer());
    const texte = String.fromCharCode(...debut);
    return texte.includes('%PDF-');
  } catch (e) {
    return false;
  }
}

const estPdf = (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name || '');
const estImage = (f) => (f.type || '').startsWith('image/') || /\.(jpe?g|png|heic|heif|webp|gif)$/i.test(f.name || '');

/** Vérifie un PDF choisi. Renvoie { fichier, taille, nom } ou lance une erreur lisible. */
async function lirePdf(fichier) {
  if (!(await estUnPdf(fichier))) throw new Error('Ce fichier n’est pas un vrai PDF.');
  if (fichier.size > TAILLE_MAX) {
    throw new Error(`Ce PDF pèse ${poids(fichier.size)} : le maximum est 10${nbsp}Mo. Astuce : prends plutôt les pages en photo ici, elles seront réduites et réunies en un seul PDF.`);
  }
  return { fichier, taille: fichier.size, nom: fichier.name || '' };
}

/** Réduit une photo : une « page » (2000 px, ou la taille demandée) + une vignette. */
export async function preparerPhoto(fichier, { cote = PHOTO_TAILLE, qualite = PHOTO_QUALITE, refus = 'Seuls les PDF et les photos sont acceptés.' } = {}) {
  if (!estImage(fichier)) throw new Error(refus);
  const img = await lireImage(fichier);
  const grand = Math.max(img.naturalWidth, img.naturalHeight);
  const petit = Math.min(img.naturalWidth, img.naturalHeight);
  const echelle = Math.min(1, cote / grand);
  const photo = await versJpeg(img, echelle, qualite);
  const vignette = await versJpeg(img, Math.min(1, VIGNETTE_TAILLE / petit), 0.8);
  if (photo.size > TAILLE_MAX) throw new Error('Cette photo reste trop lourde, même réduite.');
  return {
    fichier: photo,
    vignette,
    apercu: URL.createObjectURL(vignette),
    largeur: Math.max(1, Math.round(img.naturalWidth * echelle)),
    hauteur: Math.max(1, Math.round(img.naturalHeight * echelle)),
    taille: photo.size,
    nom: fichier.name || '',
  };
}

/**
 * Réunit des photos JPEG en un seul PDF (une photo par page).
 * Un PDF accepte une photo JPEG telle quelle : rien n'est recompressé.
 */
export async function construirePdf(pages) {
  const enc = new TextEncoder();
  const morceaux = [];
  const positions = [];
  let longueur = 0;
  const ecrire = (x) => {
    const octets = typeof x === 'string' ? enc.encode(x) : x;
    morceaux.push(octets);
    longueur += octets.length;
  };
  const nombre = (v) => String(Math.round(v * 100) / 100);
  const total = 2 + pages.length * 3;   // catalogue, pages, puis 3 objets par page

  ecrire('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n');
  positions[1] = longueur;
  ecrire('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  positions[2] = longueur;
  const enfants = pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
  ecrire(`2 0 obj\n<< /Type /Pages /Kids [${enfants}] /Count ${pages.length} >>\nendobj\n`);

  for (let i = 0; i < pages.length; i += 1) {
    const p = pages[i];
    const nPage = 3 + i * 3;
    const nContenu = nPage + 1;
    const nImage = nPage + 2;
    const l = PAGE_LARGEUR_PDF;
    const ht = (PAGE_LARGEUR_PDF * p.hauteur) / p.largeur;
    const dessin = `q ${nombre(l)} 0 0 ${nombre(ht)} 0 0 cm /Im0 Do Q`;
    const jpeg = new Uint8Array(await p.fichier.arrayBuffer());

    positions[nPage] = longueur;
    ecrire(`${nPage} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${nombre(l)} ${nombre(ht)}] `
      + `/Resources << /XObject << /Im0 ${nImage} 0 R >> >> /Contents ${nContenu} 0 R >>\nendobj\n`);
    positions[nContenu] = longueur;
    ecrire(`${nContenu} 0 obj\n<< /Length ${dessin.length} >>\nstream\n${dessin}\nendstream\nendobj\n`);
    positions[nImage] = longueur;
    ecrire(`${nImage} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${p.largeur} /Height ${p.hauteur} `
      + `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`);
    ecrire(jpeg);
    ecrire('\nendstream\nendobj\n');
  }

  const debutTable = longueur;
  let table = `xref\n0 ${total + 1}\n0000000000 65535 f \n`;
  for (let n = 1; n <= total; n += 1) table += `${String(positions[n]).padStart(10, '0')} 00000 n \n`;
  ecrire(table);
  ecrire(`trailer\n<< /Size ${total + 1} /Root 1 0 R >>\nstartxref\n${debutTable}\n%%EOF\n`);
  return new Blob(morceaux, { type: 'application/pdf' });
}

/** Vérifie qu'il reste de la place pour « ajout » octets. Renvoie un message si c'est plein, sinon null. */
export async function manqueDePlace(supabase, ajout) {
  try {
    const espace = await lireEspace(supabase);
    if (espace.total + ajout <= ESPACE_MAX) return null;
    return `Plus assez de place : ${poids(espace.total)} utilisés sur 1${nbsp}Go. Supprime d’anciens documents pour en ajouter.`;
  } catch (e) {
    console.warn('Fichiers : espace utilisé indisponible', e);   // on tente quand même
    return null;
  }
}

async function lireEspace(supabase) {
  const { data, error } = await supabase.rpc('documents_espace_utilise');
  if (error) throw error;
  const documents = Number(data && data.documents) || 0;
  const photos = Number(data && data.photos) || 0;
  return { documents, photos, total: documents + photos };
}


// -------------------------------------------------------------
//  Données gardées en mémoire entre deux écrans
// -------------------------------------------------------------
const etat = {
  documents: [],
  charge: false,
  espace: null,
  recherche: '',
  filtre: 'tout',     // 'tout' ou un id de catégorie
  defilement: 0,
};
let nettoyagePrecedent = null;

/**
 * Lit tous les documents, ou seulement ceux d'un équipement ou d'une
 * intervention (colonne « equipement_id » ou « intervention_id »).
 */
export async function lireDocuments(supabase, idLien = null, colonne = 'equipement_id') {
  let requete = supabase.from('documents').select(COLONNES);
  if (idLien) requete = requete.eq(colonne, idLien);
  const { data, error } = await requete;
  if (error) throw error;
  return data;
}
/** À appeler quand un lien ou un nom d'équipement a changé ailleurs : la liste sera relue. */
export function oublierDocuments() {
  etat.documents = [];
  etat.charge = false;
  etat.espace = null;
}

async function chargerDocuments(supabase) {
  etat.documents = await lireDocuments(supabase);
  etat.charge = true;
}
function memoriser(ligne) {
  const i = etat.documents.findIndex((x) => x.id === ligne.id);
  if (i >= 0) etat.documents[i] = ligne;
  else etat.documents.push(ligne);
}


// D'où l'on vient : adresse des écrans d'un fichier et texte du
// bouton retour « ‹ … ». Depuis le Carnet de maison, un nouveau
// fichier est relié tout de suite à l'équipement ou à l'intervention.
const LIEU_INFOS = { base: 'infos/fichiers', retour: 'infos/fichiers', texteRetour: 'Fichiers', lien: null };

export async function afficherFichiers(zone, contexte, premier, second) {
  if (!premier) {
    if (nettoyagePrecedent) nettoyagePrecedent();
    noterOnglet('fichiers');
    return afficherListe(zone, contexte);
  }
  noterOnglet('fichiers');
  return afficherUnFichier(zone, contexte, LIEU_INFOS, premier, second);
}

/**
 * Mêmes écrans, ouverts depuis le Carnet de maison. « lien » décrit la
 * fiche d'où l'on vient : { id, nom, colonne: 'equipement_id' ou
 * 'intervention_id', adresse: 'carnet/…', categorieFichier }.
 */
export function afficherFichierRelie(zone, contexte, lien, premier, second) {
  return afficherUnFichier(zone, contexte, {
    base: `${lien.adresse}/fichiers`, retour: lien.adresse, texteRetour: lien.nom, lien,
  }, premier, second);
}

async function afficherUnFichier(zone, contexte, lieu, premier, second) {
  if (nettoyagePrecedent) nettoyagePrecedent();
  if (premier === 'nouveau') return afficherFormulaire(zone, contexte, null, lieu);
  if (second === 'modifier') return afficherFormulaire(zone, contexte, premier, lieu);
  return afficherFiche(zone, contexte, premier, lieu);
}


/** Supprime le fichier (et sa vignette) PUIS la ligne. Renvoie vrai si c'est fait. */
async function supprimerDocument(supabase, message, d) {
  if (!confirm(`Supprimer «${nbsp}${d.titre}${nbsp}» ?\nLe fichier sera effacé définitivement.`)) return false;
  const chemins = [d.chemin, d.vignette].filter(Boolean);
  const { error: erreurFichier } = await supabase.storage.from(STOCKAGE).remove(chemins);
  if (erreurFichier) {
    message(`Le fichier n’a pas pu être effacé : ${erreurFichier.message}`, 'erreur');
    return false;
  }
  const { error } = await supabase.from('documents').delete().eq('id', d.id);
  if (error) {
    message(`Impossible de supprimer : ${error.message}`, 'erreur');
    return false;
  }
  chemins.forEach((c) => liens.delete(c));
  etat.documents = etat.documents.filter((x) => x.id !== d.id);
  etat.espace = null;
  message(`«${nbsp}${d.titre}${nbsp}» supprimé`, 'succes');
  return true;
}


// =============================================================
//  ÉCRAN 1 — LA LISTE
// =============================================================
async function afficherListe(zone, contexte) {
  const { supabase, message } = contexte;

  const recherche = barreRecherche({
    placeholder: 'Rechercher un document…',
    valeur: etat.recherche,
    etiquettePlus: 'Ajouter un document',
    onRecherche: (v) => { etat.recherche = v; dessiner(); },
    onPlus: () => { etat.defilement = window.scrollY; aller('infos/fichiers/nouveau'); },
  });
  const zoneFiltres = h('div', { class: 'ip-puces', role: 'group', 'aria-label': 'Catégories' });
  const zoneListe = h('div', { class: 'ip-liste' });
  const zoneBas = h('div', {});
  const zoneEspace = h('div', {});
  zone.append(barreOnglets('fichiers'), recherche.element, zoneFiltres, zoneListe, zoneBas, zoneEspace);

  function dessiner() {
    if (!zoneListe.isConnected) return;
    fermerLigneOuverte();

    // Filtres : seulement les catégories qui ont des documents (dès 2).
    const presentes = CATEGORIES.filter((c) => etat.documents.some((x) => categorie(x.categorie).id === c.id));
    if (etat.filtre !== 'tout' && !presentes.some((c) => c.id === etat.filtre)) etat.filtre = 'tout';
    vider(zoneFiltres);
    if (presentes.length > 1) {
      for (const c of [{ id: 'tout', nom: 'Tout' }, ...presentes.map((x) => ({ id: x.id, nom: `${x.icone} ${x.nom}` }))]) {
        zoneFiltres.append(h('button', {
          type: 'button',
          class: `ip-puce${c.id === etat.filtre ? ' actif' : ''}`,
          'aria-pressed': c.id === etat.filtre ? 'true' : 'false',
          onclick: () => { etat.filtre = c.id; dessiner(); },
        }, c.nom));
      }
    }

    vider(zoneListe);
    vider(zoneBas);
    dessinerEspace();
    if (!etat.documents.length) {
      zoneListe.append(h('div', { class: 'carte ip-vide' },
        h('p', { class: 'ip-vide-titre' }, 'Aucun document pour l’instant'),
        h('p', { class: 'petit' }, 'Touche + pour ajouter un contrat, une facture, une photo de garantie…')));
      return;
    }

    const visibles = etat.documents
      .filter((d) => etat.filtre === 'tout' || categorie(d.categorie).id === etat.filtre)
      .filter((d) => correspond(texteRecherche(d), etat.recherche));
    if (!visibles.length) {
      zoneListe.append(h('p', { class: 'vide ip-aucun' }, etat.recherche.trim()
        ? `Aucun document ne correspond à «${nbsp}${etat.recherche.trim()}${nbsp}».`
        : 'Aucun document dans cette catégorie.'));
      return;
    }

    const aRemplir = [];
    for (const cat of CATEGORIES) {
      const liste = visibles.filter((d) => categorie(d.categorie).id === cat.id).sort(trier);
      if (!liste.length) continue;
      zoneListe.append(h('section', { class: 'ip-section' },
        titreSection(`${cat.icone} ${cat.nom}`, liste.length),
        h('ul', { class: 'glisse-liste' }, liste.map((d) => ligneDocument(d, aRemplir)))));
    }
    zoneBas.append(h('p', { class: 'petit centre ip-astuce' },
      'Astuce : touche un document pour le voir, et fais glisser la ligne vers la gauche pour modifier ou supprimer.'));
    remplirVignettes(aRemplir);
  }

  // ---------- Vignettes des photos (liens temporaires) ---------
  async function remplirVignettes(aRemplir) {
    if (!aRemplir.length) return;
    try {
      const urls = await demanderLiens(supabase, aRemplir.map((x) => x.chemin));
      for (const { chemin, rond } of aRemplir) {
        if (!urls[chemin] || !rond.isConnected) continue;
        const img = h('img', { class: 'ip-vignette-image', alt: '', decoding: 'async' });
        img.addEventListener('load', () => { rond.classList.add('avec-image'); rond.replaceChildren(img); });
        img.src = urls[chemin];
      }
    } catch (e) {
      console.warn('Fichiers : vignettes indisponibles', e);
    }
  }

  // ---------- Une ligne ---------------------------------------
  function ligneDocument(d, aRemplir) {
    const cat = categorie(d.categorie);
    const details = avecPoints([
      d.date_document ? dateLongue(d.date_document) : null,
      genreTexte(d),
      poids(d.taille),
      d.notes ? '📝' : null,
    ]);
    // Étiquette « 🔧 Chaudière » : fichier relié à un équipement ou à une intervention.
    const lien = lienCarnet(d);
    const etiquette = lien ? h('span', { class: 'ip-details ip-relie' }, `🔧 ${lien.nom}`) : null;
    const rond = h('span', { class: `ip-rond ip-vignette${d.type === 'pdf' ? ' ip-vignette-pdf' : ''}`, 'aria-hidden': 'true' },
      d.type === 'pdf' ? h('span', { class: 'ip-vignette-genre' }, 'PDF') : cat.icone);
    if (d.vignette) aRemplir.push({ chemin: d.vignette, rond });

    const li = ligneGlissable({
      classe: 'ip-ligne',
      contenu: [
        rond,
        h('span', { class: 'ip-texte' },
          h('span', { class: 'ip-nom' }, d.titre),
          h('span', { class: 'ip-details' }, details),
          etiquette),
        h('span', { class: 'ip-fleche', 'aria-hidden': 'true' }, '›'),
      ],
      actions: [
        { texte: 'Modifier', onclick: () => { etat.defilement = window.scrollY; aller(`infos/fichiers/${d.id}/modifier`); } },
        { texte: 'Supprimer', classe: 'supprimer', onclick: async () => { if (await supprimerDocument(supabase, message, d)) { dessiner(); majEspace(); } } },
      ],
      onAppui: () => { etat.defilement = window.scrollY; aller(`infos/fichiers/${d.id}`); },
    });
    const bouton = li.querySelector('.glisse-avant');
    if (bouton) bouton.setAttribute('aria-label', `${d.titre}, ${genreTexte(d)}. Touche pour voir le document.`);
    return li;
  }

  // ---------- Espace utilisé ----------------------------------
  function dessinerEspace() {
    vider(zoneEspace);
    if (!etat.espace) return;
    zoneEspace.append(carteEspace(etat.espace));
  }
  async function majEspace() {
    try {
      etat.espace = await lireEspace(supabase);
      if (zoneEspace.isConnected) dessinerEspace();
    } catch (e) {
      console.warn('Fichiers : espace utilisé indisponible', e);
    }
  }

  // ---------- Chargement et synchro en direct -----------------
  let minuteur = null;
  function rechargerBientot() {
    clearTimeout(minuteur);
    minuteur = setTimeout(async () => {
      try {
        await chargerDocuments(supabase);
        dessiner();
        majEspace();
      } catch (e) {
        console.error('Fichiers : rechargement impossible', e);
      }
    }, 300);
  }

  const revenir = etat.defilement;
  etat.defilement = 0;
  if (etat.charge) {
    dessiner();
    requestAnimationFrame(() => window.scrollTo(0, revenir));
    chargerDocuments(supabase).then(dessiner).catch((e) => console.error('Fichiers : rechargement impossible', e));
  } else {
    zoneListe.append(h('p', { class: 'chargement' }, 'Chargement…'));
    try {
      await chargerDocuments(supabase);
      dessiner();
    } catch (e) {
      vider(zoneListe);
      zoneListe.append(h('p', { class: 'vide' }, 'Impossible de charger les documents. Vérifie ta connexion.'));
      message(e.message, 'erreur');
    }
  }
  majEspace();

  const canal = supabase
    .channel('infos-documents')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'documents' }, rechargerBientot)
    .subscribe((etatCanal) => {
      if (etatCanal === 'CHANNEL_ERROR' || etatCanal === 'TIMED_OUT') {
        console.warn('Fichiers : synchro en direct indisponible', etatCanal);
      }
    });
  const auRetour = () => { if (document.visibilityState === 'visible') rechargerBientot(); };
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

/** Carte « Espace utilisé : 48 Mo sur 1 Go ». */
function carteEspace(espace) {
  const part = espace.total / ESPACE_MAX;
  const niveau = part >= 1 ? 'plein' : part >= ESPACE_ALERTE ? 'alerte' : '';
  const barre = h('span', { class: 'ip-espace-rempli' });
  barre.style.width = `${Math.min(100, Math.max(espace.total > 0 ? 1.5 : 0, part * 100))}%`;
  return h('section', { class: `carte ip-espace ${niveau}`.trim() },
    h('div', { class: 'ip-espace-haut' },
      h('span', { class: 'ip-espace-titre' }, 'Espace utilisé'),
      h('span', { class: 'ip-espace-valeur' }, `${poids(espace.total)} sur 1${nbsp}Go`)),
    h('div', {
      class: 'ip-espace-barre', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100',
      'aria-valuenow': String(Math.round(Math.min(1, part) * 100)), 'aria-label': 'Espace utilisé',
    }, barre),
    h('p', { class: 'petit ip-espace-detail' },
      h('span', { class: 'ip-insecable' }, `Documents ${poids(espace.documents)}`), ' · ',
      h('span', { class: 'ip-insecable' }, `Recettes ${poids(espace.photos)}`)),
    niveau === 'plein'
      ? h('p', { class: 'ip-espace-message' }, 'L’espace gratuit est plein : supprime d’anciens documents ou photos pour en ajouter.')
      : niveau === 'alerte'
        ? h('p', { class: 'ip-espace-message' }, 'Bientôt plein : pense à supprimer les documents qui ne servent plus.')
        : null);
}


// =============================================================
//  ÉCRAN 2 — LA FICHE D'UN DOCUMENT (lecture)
// =============================================================
async function lireDocument(supabase, id) {
  let d = etat.documents.find((x) => x.id === id) || null;
  if (!d) {
    const { data } = await supabase.from('documents').select(COLONNES).eq('id', id).maybeSingle();
    d = data || null;
  }
  return d;
}

function introuvable(zone, lieu) {
  zone.append(h('div', { class: 'carte' },
    h('p', {}, 'Ce document n’existe plus (il a peut-être été supprimé sur l’autre téléphone).'),
    h('a', { class: 'bouton large', href: `#/${lieu.retour}` }, lieu.lien ? '‹ Retour à la fiche' : '‹ Retour aux fichiers')));
}

async function afficherFiche(zone, contexte, id, lieu) {
  const { supabase } = contexte;
  const d = await lireDocument(supabase, id);
  if (!d) return introuvable(zone, lieu);
  const cat = categorie(d.categorie);
  const photo = d.type === 'image';

  // ---------- Aperçu ------------------------------------------
  let image = null;
  const apercu = photo
    ? h('div', { class: 'carte ip-apercu ip-apercu-photo' },
      h('span', { class: 'ip-apercu-attente', 'aria-hidden': 'true' }, cat.icone))
    : h('div', { class: 'carte ip-apercu ip-apercu-pdf', 'aria-hidden': 'true' },
      h('span', { class: 'ip-apercu-feuille' }, h('span', { class: 'ip-apercu-genre' }, 'PDF')));

  // ---------- Bouton « Ouvrir » (vrai lien, préparé d'avance) --
  // L'iPhone n'ouvre un lien que s'il existe AU MOMENT du toucher :
  // le lien temporaire est donc demandé dès l'affichage de la fiche,
  // puis renouvelé toutes les 4 minutes et au retour dans l'app.
  const texteOuvrir = photo ? '🖼️ Ouvrir la photo' : '📄 Ouvrir le PDF';
  const boutonOuvrir = h('a', {
    class: 'bouton principal large ip-ouvrir inactif', target: '_blank', rel: 'noopener', 'aria-disabled': 'true',
  }, 'Préparation…');
  boutonOuvrir.addEventListener('click', (ev) => {
    if (!boutonOuvrir.getAttribute('href')) ev.preventDefault();
  });
  const aideOuvrir = h('p', { class: 'petit centre ip-aide-ouvrir' },
    `S’ouvre dans la visionneuse de l’iPhone : son bouton de partage permet de l’envoyer par e-mail ou WhatsApp.`);

  let preparation = null;
  let prepareLe = 0;
  async function preparerLien(forcer = false) {
    if (preparation) return preparation;
    preparation = (async () => {
      try {
        const url = await demanderLien(supabase, d.chemin, forcer);
        if (!boutonOuvrir.isConnected) return;
        prepareLe = Date.now();
        boutonOuvrir.setAttribute('href', url);
        boutonOuvrir.classList.remove('inactif');
        boutonOuvrir.removeAttribute('aria-disabled');
        boutonOuvrir.textContent = texteOuvrir;
        if (photo && !image) {
          image = h('img', { class: 'ip-apercu-image', alt: d.titre, decoding: 'async' });
          image.addEventListener('load', () => apercu.replaceChildren(h('a', {
            class: 'ip-apercu-lien', href: url, target: '_blank', rel: 'noopener', 'aria-label': texteOuvrir,
          }, image)));
          image.src = url;
        } else if (photo && image) {
          const lien = apercu.querySelector('.ip-apercu-lien');
          if (lien) lien.setAttribute('href', url);
        }
      } catch (e) {
        console.warn('Fichiers : lien impossible', e);
        if (!boutonOuvrir.isConnected) return;
        boutonOuvrir.removeAttribute('href');
        boutonOuvrir.classList.add('inactif');
        boutonOuvrir.setAttribute('aria-disabled', 'true');
        boutonOuvrir.textContent = 'Fichier indisponible';
        aideOuvrir.textContent = navigator.onLine === false
          ? 'Pas de connexion : réessaie quand le téléphone sera en ligne.'
          : 'Le fichier est introuvable ou la connexion a échoué. Reviens sur cette page pour réessayer, ou supprime ce document.';
      } finally {
        preparation = null;
      }
    })();
    return preparation;
  }

  // ---------- Détails -----------------------------------------
  const lignes = [
    h('div', { class: 'ip-detail-ligne' },
      h('div', { class: 'ip-detail-lien' },
        h('span', { class: 'ip-detail-nom' }, 'Date du document'),
        h('span', { class: 'ip-detail-valeur' }, d.date_document ? dateLongue(d.date_document) : 'Sans date'))),
    h('div', { class: 'ip-detail-ligne' },
      h('div', { class: 'ip-detail-lien' },
        h('span', { class: 'ip-detail-nom' }, 'Fichier'),
        h('span', { class: 'ip-detail-valeur' }, `${genreTexte(d)} · ${poids(d.taille)} · ajouté le ${dateAjout(d.cree_le)}`))),
  ];
  // Fichier relié à un équipement ou à une intervention (l'étiquette ouvre sa fiche).
  const lien = lienCarnet(d);
  if (lien && !lieu.lien) {
    const ouvrable = (contexte.modules || []).some((m) => m.id === 'carnet');
    lignes.push(h('div', { class: 'ip-detail-ligne' },
      h(ouvrable ? 'a' : 'div', { class: 'ip-detail-lien', href: ouvrable ? `#/${lien.adresse}` : null },
        h('span', { class: 'ip-detail-nom' }, 'Carnet de maison'),
        h('span', { class: `ip-detail-valeur${ouvrable ? ' ip-detail-tel' : ''}` }, `🔧 ${lien.nom}`)),
      ouvrable ? h('span', { class: 'ip-fleche', 'aria-hidden': 'true' }, '›') : null));
  }
  if (d.notes) {
    lignes.push(h('div', { class: 'ip-detail-bloc' },
      h('span', { class: 'ip-detail-nom' }, '📝 Notes'),
      h('span', { class: 'ip-detail-valeur ip-texte-long' }, d.notes)));
  }

  zone.append(h('div', {},
    enteteFiche(lieu.texteRetour, lieu.retour, `${lieu.base}/${d.id}/modifier`),
    h('div', { class: 'ip-fiche-entete' },
      h('span', { class: 'ip-grand-rond', 'aria-hidden': 'true' }, cat.icone),
      h('div', { class: 'ip-fiche-titres' },
        h('h2', { class: 'ip-fiche-titre' }, d.titre),
        h('span', { class: 'ip-pilule' }, `${cat.icone} ${cat.nom}`))),
    apercu,
    boutonOuvrir,
    aideOuvrir,
    h('section', { class: 'carte ip-details-carte' }, lignes)));

  // ---------- Lien préparé, renouvelé, nettoyé ----------------
  preparerLien();
  const minuteur = setInterval(() => preparerLien(true), RENOUVELER_APRES);
  const auRetour = () => {
    if (document.visibilityState === 'visible' && Date.now() - prepareLe >= RENOUVELER_APRES) {
      boutonOuvrir.removeAttribute('href');
      boutonOuvrir.classList.add('inactif');
      boutonOuvrir.textContent = 'Préparation…';
      preparerLien(true);
    }
  };
  document.addEventListener('visibilitychange', auRetour);
  function nettoyer() {
    clearInterval(minuteur);
    document.removeEventListener('visibilitychange', auRetour);
    window.removeEventListener('hashchange', nettoyer);
    nettoyagePrecedent = null;
  }
  window.addEventListener('hashchange', nettoyer);
  nettoyagePrecedent = nettoyer;
}


// =============================================================
//  ÉCRAN 3 — AJOUTER / MODIFIER UN DOCUMENT
// =============================================================
async function afficherFormulaire(zone, contexte, id, lieu) {
  const { supabase, message, membre } = contexte;

  let existant = null;
  if (id) {
    existant = await lireDocument(supabase, id);
    if (!existant) return introuvable(zone, lieu);
  }
  const depart = existant || {
    titre: '', categorie: lieu.lien ? lieu.lien.categorieFichier : etat.filtre !== 'tout' ? etat.filtre : 'divers', date_document: null, notes: '',
  };
  let choixCategorie = categorie(depart.categorie).id;
  let dateDocument = depart.date_document || null;
  let pdfChoisi = null;        // PDF choisi tel quel (nouveau document)
  let pages = [];              // ou photos : 1 = une photo, 2 et plus = un PDF
  let titreTouche = Boolean(existant);
  let modifie = false;

  // ---------- Fichier (nouveau document seulement) ------------
  // « remplacer » : premier choix ou « Changer » ; « ajouter » : « + Page ».
  let modeChoix = 'remplacer';
  const choixFichier = h('input', {
    type: 'file', accept: 'application/pdf,.pdf,image/*', multiple: true,
    class: 'ip-fichier-cache', tabindex: '-1', 'aria-hidden': 'true',
  });
  const zoneFichier = h('div', { class: 'ip-zone-fichier' });
  const ouvrirChoix = (mode) => { modeChoix = mode; choixFichier.click(); };
  const poidsPages = () => pages.reduce((t, p) => t + p.taille, 0);
  const oublierPages = () => { pages.forEach((p) => URL.revokeObjectURL(p.apercu)); pages = []; };

  function dessinerZoneFichier(enCours = '') {
    vider(zoneFichier);
    if (enCours) {
      zoneFichier.append(h('div', { class: 'ip-choisir ip-choisir-attente' },
        h('span', { class: 'ip-choisir-icone', 'aria-hidden': 'true' }, '⏳'),
        h('span', { class: 'ip-choisir-texte' }, h('span', { class: 'ip-choisir-titre' }, enCours))));
      return;
    }

    // 1) Rien de choisi
    if (!pdfChoisi && !pages.length) {
      zoneFichier.append(
        h('button', { type: 'button', class: 'ip-choisir', onclick: () => ouvrirChoix('remplacer') },
          h('span', { class: 'ip-choisir-icone', 'aria-hidden': 'true' }, '📎'),
          h('span', { class: 'ip-choisir-texte' },
            h('span', { class: 'ip-choisir-titre' }, 'Choisir le fichier'),
            h('span', { class: 'ip-choisir-detail' }, `Photo ou PDF (10${nbsp}Mo max)`))),
        h('p', { class: 'petit ip-note' },
          'Plusieurs pages ? Choisis plusieurs photos d’un coup, ou ajoute-les une par une avec «\u00a0+ Page\u00a0» : elles seront réunies en un seul PDF.'));
      return;
    }

    // 2) Un PDF choisi tel quel
    if (pdfChoisi) {
      zoneFichier.append(h('div', { class: 'ip-choisi' },
        h('span', { class: 'ip-choisi-pdf', 'aria-hidden': 'true' }, 'PDF'),
        h('span', { class: 'ip-choisir-texte' },
          h('span', { class: 'ip-choisir-titre' }, pdfChoisi.nom || 'Document PDF'),
          h('span', { class: 'ip-choisir-detail' }, `PDF · ${poids(pdfChoisi.taille)}`)),
        h('button', { type: 'button', class: 'ip-mini-bouton', onclick: () => ouvrirChoix('remplacer') }, 'Changer')));
      return;
    }

    // 3) Une ou plusieurs photos (pages)
    const tuiles = pages.map((p, i) => h('div', { class: 'ip-page' },
      h('img', { class: 'ip-page-image', src: p.apercu, alt: `Page ${i + 1}` }),
      pages.length > 1 ? h('span', { class: 'ip-page-numero', 'aria-hidden': 'true' }, String(i + 1)) : null,
      h('button', {
        type: 'button', class: 'ip-page-retirer', 'aria-label': `Retirer la page ${i + 1}`,
        onclick: () => {
          URL.revokeObjectURL(p.apercu);
          pages = pages.filter((x) => x !== p);
          modifie = true;
          dessinerZoneFichier();
        },
      })));
    if (pages.length < PAGES_MAX) {
      tuiles.push(h('button', { type: 'button', class: 'ip-page ip-page-ajout', onclick: () => ouvrirChoix('ajouter') },
        h('span', { class: 'ip-page-plus', 'aria-hidden': 'true' }), h('span', {}, 'Page')));
    }
    const resume = pages.length === 1
      ? `1 photo · ${poids(poidsPages())}`
      : `${pages.length} pages → un seul PDF · ${poids(poidsPages())}`;
    zoneFichier.append(
      h('div', { class: 'ip-pages' }, tuiles),
      h('p', { class: 'petit ip-note ip-pages-resume' }, resume,
        pages.length === 1 ? ' · «\u00a0+ Page\u00a0» pour en faire un PDF de plusieurs pages' : null));
  }

  choixFichier.addEventListener('change', async () => {
    const fichiers = [...(choixFichier.files || [])];
    choixFichier.value = '';
    if (!fichiers.length) return;
    const ajout = modeChoix === 'ajouter';
    const lesPdf = fichiers.filter(estPdf);

    // Un PDF se choisit seul, jamais avec des photos.
    if (lesPdf.length) {
      if (ajout || fichiers.length > 1) {
        message('Un PDF se choisit seul : il ne peut pas être mélangé à des photos.', 'erreur');
        return;
      }
      dessinerZoneFichier('Préparation du fichier…');
      try {
        const pdf = await lirePdf(fichiers[0]);
        oublierPages();
        pdfChoisi = pdf;
        modifie = true;
        zoneFichier.classList.remove('ip-champ-erreur');
        if (!titreTouche || !champTitre.value.trim()) {
          champTitre.value = titreDepuisNom(pdf.nom);
          titreTouche = false;
        }
      } catch (e) {
        message(e.message, 'erreur');
      }
      dessinerZoneFichier();
      return;
    }

    // Des photos : ajoutées aux pages (ou à la place de ce qu'il y avait).
    let nouvelles = ajout ? pages.slice() : [];
    const place = PAGES_MAX - nouvelles.length;
    const aTraiter = fichiers.slice(0, Math.max(0, place));
    let refus = fichiers.length > aTraiter.length ? `${PAGES_MAX} pages au maximum : les autres photos n’ont pas été ajoutées.` : '';
    for (let i = 0; i < aTraiter.length; i += 1) {
      dessinerZoneFichier(aTraiter.length > 1 ? `Préparation des photos… (${i + 1}/${aTraiter.length})` : 'Préparation de la photo…');
      try {
        const page = await preparerPhoto(aTraiter[i]);
        const total = nouvelles.reduce((t, p) => t + p.taille, 0) + page.taille;
        if (nouvelles.length >= 1 && total > TAILLE_MAX) {
          URL.revokeObjectURL(page.apercu);
          refus = `Le document atteindrait ${poids(total)} (maximum 10${nbsp}Mo) : fais-en deux documents.`;
          break;
        }
        nouvelles.push(page);
      } catch (e) {
        refus = e.message;
      }
    }
    if (!ajout) {
      oublierPages();
      if (nouvelles.length) pdfChoisi = null;
    }
    if (nouvelles.length || !ajout) {
      pages = nouvelles;
      if (pages.length) {
        modifie = true;
        zoneFichier.classList.remove('ip-champ-erreur');
        if (!titreTouche && pages.length === 1) champTitre.value = titreDepuisNom(pages[0].nom);
      }
    }
    dessinerZoneFichier();
    if (refus) message(refus, 'erreur');
    else if (pages.length && !champTitre.value.trim() && !ajout) champTitre.focus();
  });

  /** Ce qui sera envoyé : le PDF choisi, la photo seule, ou un PDF fabriqué. */
  async function fichierAEnvoyer() {
    if (pdfChoisi) return { type: 'pdf', fichier: pdfChoisi.fichier, taille: pdfChoisi.taille, vignette: null };
    if (pages.length === 1) return { type: 'image', fichier: pages[0].fichier, taille: pages[0].taille, vignette: pages[0].vignette };
    const pdf = await construirePdf(pages);
    if (pdf.size > TAILLE_MAX) throw new Error(`Le PDF pèserait ${poids(pdf.size)} (maximum 10${nbsp}Mo) : retire une page ou fais-en deux documents.`);
    return { type: 'pdf', fichier: pdf, taille: pdf.size, vignette: null };
  }

  // ---------- Titre -------------------------------------------
  const champTitre = h('input', {
    type: 'text', id: 'document-titre', maxlength: 120, autocomplete: 'off',
    autocapitalize: 'sentences', enterkeyhint: 'done', placeholder: 'Ex. : Contrat d’assurance habitation',
  });
  champTitre.value = depart.titre;
  champTitre.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); champTitre.blur(); } });
  champTitre.addEventListener('input', () => { titreTouche = true; champTitre.classList.remove('ip-champ-erreur'); });

  const zoneCategories = pucesCategories(CATEGORIES, choixCategorie, (v) => { choixCategorie = v; modifie = true; });

  // ---------- Date du document --------------------------------
  const champDate = h('input', { type: 'date', class: 'ip-date-cachee', min: '1900-01-01', max: '2100-12-31', 'aria-label': 'Autre date' });
  const zoneDates = h('div', { class: 'ip-dates', role: 'group', 'aria-label': 'Date du document' });
  function dessinerDates() {
    const auj = aujourdhui();
    const autre = dateDocument && dateDocument !== auj;
    const puce = (texte, actif, attributs = {}) => h('button', {
      type: 'button', class: `ip-puce ip-puce-grille${actif ? ' actif' : ''}`, 'aria-pressed': actif ? 'true' : 'false', ...attributs,
    }, texte);
    champDate.value = dateDocument || '';
    const etiquetteAutre = h('label', {
      class: `ip-puce ip-puce-grille ip-puce-date${autre ? ' actif' : ''}`,
      'aria-label': autre ? `Date : ${dateLongue(dateDocument)}. Toucher pour changer.` : 'Autre date',
    }, autre ? `📅 ${dateCourte(dateDocument)}` : '📅 Autre', champDate);
    zoneDates.replaceChildren(
      puce('Sans date', !dateDocument, { onclick: () => { dateDocument = null; modifie = true; dessinerDates(); } }),
      puce('Aujourd’hui', dateDocument === auj, { onclick: () => { dateDocument = auj; modifie = true; dessinerDates(); } }),
      etiquetteAutre);
  }
  champDate.addEventListener('click', () => {
    // Ordinateur : ouvrir le calendrier du navigateur.
    if (typeof champDate.showPicker === 'function' && !/iPhone|iPad/.test(navigator.userAgent)) {
      try { champDate.showPicker(); } catch (e) { /* déjà ouvert */ }
    }
  });
  champDate.addEventListener('change', () => {
    if (!champDate.value) return;
    dateDocument = champDate.value;
    modifie = true;
    dessinerDates();
  });
  dessinerDates();

  // ---------- Notes -------------------------------------------
  const champNotes = texteGrandissant({
    id: 'document-notes', rows: 2, maxlength: 2000, placeholder: 'N° de contrat, échéance, remarques…',
  }, depart.notes);

  // ---------- Enregistrer / annuler ---------------------------
  const texteBouton = existant ? 'Enregistrer' : 'Ajouter';
  const boutonEnregistrer = h('button', { type: 'button', class: 'bouton principal' }, texteBouton);
  const boutonAnnuler = h('button', { type: 'button', class: 'bouton' }, 'Annuler');
  const quitter = (idFiche) => (idFiche ? aller(`${lieu.base}/${idFiche}`, true) : aller(lieu.retour, true));
  let enCours = false;

  boutonAnnuler.addEventListener('click', () => {
    if (enCours) return;
    if (modifie && !confirm('Abandonner les modifications ?')) return;
    oublierPages();
    quitter(existant && existant.id);
  });

  function echec(texte) {
    enCours = false;
    boutonEnregistrer.disabled = false;
    boutonAnnuler.disabled = false;
    boutonEnregistrer.textContent = texteBouton;
    message(texte, 'erreur');
  }

  boutonEnregistrer.addEventListener('click', async () => {
    if (enCours) return;
    if (!existant && !pdfChoisi && !pages.length) {
      zoneFichier.classList.add('ip-champ-erreur');
      message('Choisis d’abord le fichier (photo ou PDF).', 'erreur');
      return;
    }
    const titre = champTitre.value.trim();
    if (!titre) {
      message('Donne un titre au document.', 'erreur');
      champTitre.classList.add('ip-champ-erreur');
      champTitre.focus();
      return;
    }
    const donnees = { titre, categorie: choixCategorie, date_document: dateDocument, notes: champNotes.value.trim() };
    enCours = true;
    boutonEnregistrer.disabled = true;
    boutonAnnuler.disabled = true;

    // ----- Modification : seulement le titre, la catégorie, la date et les notes.
    if (existant) {
      boutonEnregistrer.textContent = 'Enregistrement…';
      const { data, error } = await supabase.from('documents').update(donnees).eq('id', existant.id).select(COLONNES).single();
      if (error) return echec(`Impossible d’enregistrer : ${error.message}`);
      memoriser(data);
      modifie = false;
      message('Document enregistré ✅', 'succes');
      return quitter(data.id);
    }

    // ----- Nouveau : 0) le fichier final (PDF fabriqué si plusieurs pages)
    let envoi;
    try {
      boutonEnregistrer.textContent = pages.length > 1 ? 'Préparation du PDF…' : 'Envoi…';
      envoi = await fichierAEnvoyer();
    } catch (e) {
      return echec(e.message);
    }

    // 1) assez de place ?
    boutonEnregistrer.textContent = 'Envoi…';
    const plein = await manqueDePlace(supabase, envoi.taille + (envoi.vignette ? envoi.vignette.size : 0));
    if (plein) return echec(plein);

    // 2) le fichier (et sa vignette) dans le stockage
    const numero = crypto.randomUUID();
    const extension = envoi.type === 'pdf' ? 'pdf' : 'jpg';
    const chemin = `${membre.foyer_id}/${numero}.${extension}`;
    const vignette = envoi.vignette ? `${membre.foyer_id}/${numero}-vignette.jpg` : null;
    const options = { contentType: envoi.type === 'pdf' ? 'application/pdf' : 'image/jpeg', upsert: false };
    const stockage = supabase.storage.from(STOCKAGE);
    boutonEnregistrer.textContent = `Envoi… (${poids(envoi.taille)})`;
    const resultat = await stockage.upload(chemin, envoi.fichier, options);
    if (resultat.error) return echec(`Le fichier n’a pas pu être envoyé : ${resultat.error.message}`);
    if (vignette) {
      const envoiVignette = await stockage.upload(vignette, envoi.vignette, { contentType: 'image/jpeg', upsert: false });
      if (envoiVignette.error) {
        stockage.remove([chemin]);
        return echec(`La photo n’a pas pu être envoyée : ${envoiVignette.error.message}`);
      }
    }

    // 3) la fiche du document
    boutonEnregistrer.textContent = 'Enregistrement…';
    const { data, error } = await supabase.from('documents')
      .insert({
        ...donnees, chemin, vignette, type: envoi.type, taille: envoi.taille,
        ...(lieu.lien ? { [lieu.lien.colonne]: lieu.lien.id } : {}),
      })
      .select(COLONNES).single();
    if (error) {
      stockage.remove([chemin, vignette].filter(Boolean));
      return echec(`Impossible d’enregistrer : ${error.message}`);
    }
    oublierPages();
    memoriser(data);
    etat.espace = null;
    modifie = false;
    message('Document ajouté ✅', 'succes');
    quitter(lieu.lien ? null : data.id);   // depuis le Carnet de maison : retour à la fiche
  });

  async function supprimer() {
    if (await supprimerDocument(supabase, message, existant)) quitter(null);
  }

  // ---------- Mise en page ------------------------------------
  const blocFichier = existant
    ? h('section', { class: 'carte ip-carte' },
      h('div', { class: 'ip-choisi' },
        existant.type === 'pdf'
          ? h('span', { class: 'ip-choisi-pdf', 'aria-hidden': 'true' }, 'PDF')
          : h('span', { class: 'ip-choisi-pdf ip-choisi-photo', 'aria-hidden': 'true' }, '🖼️'),
        h('span', { class: 'ip-choisir-texte' },
          h('span', { class: 'ip-choisir-titre' }, genreTexte(existant)),
          h('span', { class: 'ip-choisir-detail' }, `${poids(existant.taille)} · ajouté le ${dateAjout(existant.cree_le)}`))),
      h('p', { class: 'petit ip-note' }, 'Le fichier ne se change pas : pour le remplacer, supprime ce document puis ajoute le nouveau.'))
    : h('section', { class: 'carte ip-carte' }, zoneFichier, choixFichier);

  const formulaire = h('div', { class: 'ip-formulaire' },
    h('a', {
      class: 'ip-retour',
      href: existant ? `#/${lieu.base}/${existant.id}` : `#/${lieu.retour}`,
      onclick: (ev) => { ev.preventDefault(); boutonAnnuler.click(); },
    }, existant ? '‹ Fiche' : `‹ ${lieu.texteRetour}`),
    h('h2', { class: 'ip-formulaire-titre' }, existant ? 'Modifier le document' : 'Nouveau document'),
    !existant && lieu.lien
      ? h('p', { class: 'petit ip-note ip-note-relie' }, `Il sera relié à 🔧 ${lieu.lien.nom} et rangé aussi dans Infos pratiques › Fichiers.`)
      : null,

    blocFichier,

    h('section', { class: 'carte ip-carte ip-champs' },
      h('label', { for: 'document-titre' }, 'Titre'),
      champTitre,
      h('label', {}, 'Catégorie'),
      zoneCategories,
      h('label', {}, 'Date du document'),
      zoneDates),

    h('section', { class: 'carte ip-carte ip-champs' },
      h('label', { for: 'document-notes' }, 'Notes'),
      champNotes),

    h('p', { class: 'petit ip-rappel' }, `🔒 ${RAPPEL_SECURITE}`),

    existant
      ? h('button', { type: 'button', class: 'bouton discret large ip-supprimer', onclick: supprimer }, '🗑️ Supprimer le document')
      : null,

    h('div', { class: 'ip-barre-bas' }, boutonAnnuler, boutonEnregistrer));
  formulaire.addEventListener('input', (ev) => { if (ev.target !== choixFichier) modifie = true; });

  if (!existant) dessinerZoneFichier();
  zone.append(formulaire);
}
