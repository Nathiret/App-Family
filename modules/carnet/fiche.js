// =============================================================
//  CARNET DE MAISON — LA FICHE D'UN ÉQUIPEMENT
// =============================================================
//  - Photo, garantie, marque, n° de série (à copier), achat, notes.
//  - Fichiers reliés : ce sont des fichiers d'Infos pratiques.
//    « + Ajouter un fichier » : en envoyer un nouveau, ou choisir
//    parmi ceux qui sont déjà dans Infos pratiques. « Détacher »
//    enlève seulement le lien : le fichier n'est pas effacé.
//  - « On ne l'a plus » : range l'équipement dans les anciens.
//  - « Supprimer » : pour une erreur.
//  Ouvert par module.js (adresses #/carnet/<id>…).
// =============================================================

import { h, vider } from '../../core/ui.js';
import { ligneGlissable, fermerLigneOuverte } from '../../core/glisser.js';
import { aller, enteteFiche, titreSection, avecPoints, copier, correspond } from '../infos/commun.js';
import {
  CATEGORIES as CATEGORIES_FICHIERS, categorie as categorieFichier, afficherFichierRelie, lireDocuments, oublierDocuments,
  demanderLiens, dateLongue, aujourdhui, genreTexte, poids, trier, texteRecherche,
} from '../infos/fichiers.js';
import {
  COLONNES, nbsp, categorie, garantie, etat, memoriser, noterNettoyage, ecouter, remplirVignettes,
} from './module.js';

const STOCKAGE = 'documents';


// -------------------------------------------------------------
//  Lire un équipement
// -------------------------------------------------------------
export async function lireEquipement(supabase, id, relire = false) {
  const connu = etat.equipements.find((e) => e.id === id);
  if (connu && !relire) return connu;
  const { data, error } = await supabase.from('equipements').select(COLONNES).eq('id', id).maybeSingle();
  if (error) throw error;
  if (data) memoriser(data);
  else etat.equipements = etat.equipements.filter((e) => e.id !== id);
  return data || null;
}

export function introuvable(zone) {
  zone.append(h('div', { class: 'carte' },
    h('p', {}, 'Cet équipement n’existe plus (il a peut-être été supprimé sur l’autre téléphone).'),
    h('a', { class: 'bouton large', href: '#/carnet' }, '‹ Retour aux équipements')));
}


// -------------------------------------------------------------
//  « On ne l'a plus » et « Supprimer »
// -------------------------------------------------------------
/** Entretiens pas encore faits (la base les supprime dans les deux cas). */
async function phraseEntretiens(supabase, e) {
  const { data, error } = await supabase.from('taches').select('id, titre, echeance')
    .eq('equipement_id', e.id).eq('fait', false).order('echeance');
  if (error) throw error;
  if (!data.length) return '';
  const lignes = data.map((t) => `• ${t.titre}${t.echeance ? ` (${dateLongue(t.echeance)})` : ''}`);
  return `\n\n${data.length > 1 ? 'Ces entretiens à faire seront supprimés' : 'Cet entretien à faire sera supprimé'} des Tâches${nbsp}:\n${lignes.join('\n')}`;
}

async function retirerEquipement({ supabase, message }, e) {
  try {
    const entretiens = await phraseEntretiens(supabase, e);
    if (!confirm(`Ranger «${nbsp}${e.nom}${nbsp}» dans les anciens équipements${nbsp}?\nSa fiche et ses fichiers sont gardés.${entretiens}`)) return false;
    const { data, error } = await supabase.from('equipements')
      .update({ retire_le: aujourdhui() }).eq('id', e.id).select(COLONNES).single();
    if (error) throw error;
    memoriser(data);
    message(`«${nbsp}${e.nom}${nbsp}» rangé dans les anciens équipements`, 'succes');
    return true;
  } catch (err) {
    message(`Impossible d’enregistrer : ${err.message}`, 'erreur');
    return false;
  }
}

async function remettreEquipement({ supabase, message }, e) {
  const { data, error } = await supabase.from('equipements')
    .update({ retire_le: null }).eq('id', e.id).select(COLONNES).single();
  if (error) { message(`Impossible d’enregistrer : ${error.message}`, 'erreur'); return false; }
  memoriser(data);
  message(`«${nbsp}${e.nom}${nbsp}» est de retour dans la liste`, 'succes');
  return true;
}

/** Suppression définitive (avec confirmation). Renvoie vrai si c'est fait. */
export async function supprimerEquipement({ supabase, message }, e) {
  try {
    const entretiens = await phraseEntretiens(supabase, e);
    const conseil = e.retire_le ? '' : `\n\nSi tu ne l’as plus, choisis plutôt «${nbsp}On ne l’a plus${nbsp}» sur sa fiche.`;
    if (!confirm(`Supprimer définitivement «${nbsp}${e.nom}${nbsp}»${nbsp}?\nSa fiche et sa photo seront effacées. Ses fichiers restent dans Infos pratiques.${entretiens}${conseil}`)) return false;
    const { error } = await supabase.from('equipements').delete().eq('id', e.id);
    if (error) throw error;
  } catch (err) {
    message(`Impossible de supprimer : ${err.message}`, 'erreur');
    return false;
  }
  effacerPhotos(supabase, [e.photo, e.vignette]);
  etat.equipements = etat.equipements.filter((x) => x.id !== e.id);
  oublierDocuments();
  message(`«${nbsp}${e.nom}${nbsp}» supprimé`, 'succes');
  return true;
}

/** Efface des photos du stockage (sans bloquer l'écran). */
export async function effacerPhotos(supabase, chemins) {
  const liste = chemins.filter(Boolean);
  if (!liste.length) return;
  const { error } = await supabase.storage.from(STOCKAGE).remove(liste);
  if (error) console.warn('Carnet de maison : ancienne photo non effacée', error);
}


// =============================================================
//  ÉCRAN — LA FICHE
// =============================================================
export async function afficherFiche(zone, contexte, id) {
  const { supabase, message } = contexte;
  const adresse = location.hash;
  let e = await lireEquipement(supabase, id);
  if (location.hash !== adresse) return;   // on a changé d'écran pendant la lecture
  if (!e) return introuvable(zone);

  const page = h('div', {});
  const zoneFichiers = h('section', { class: 'ip-section carnet-fichiers' });
  let fichiers = null;         // null = pas encore lus
  let choixOuvert = false;     // « Nouveau fichier | Choisir… » visible ?
  let photoAffichee = null;    // { chemin, element } : évite de recharger la photo
  zone.append(page);

  // ---------- Photo en entier ---------------------------------
  function blocPhoto() {
    if (!e.photo) return null;
    if (photoAffichee && photoAffichee.chemin === e.photo) return photoAffichee.element;
    const chemin = e.photo;
    const carte = h('div', { class: 'carte ip-apercu ip-apercu-photo' },
      h('span', { class: 'ip-apercu-attente', 'aria-hidden': 'true' }, categorie(e.categorie).icone));
    photoAffichee = { chemin, element: carte };
    demanderLiens(supabase, [chemin]).then((urls) => {
      if (!urls[chemin]) return;
      const image = h('img', { class: 'ip-apercu-image', alt: `Photo : ${e.nom}`, decoding: 'async' });
      image.addEventListener('load', () => carte.replaceChildren(image));
      image.src = urls[chemin];
    }).catch((err) => console.warn('Carnet de maison : photo indisponible', err));
    return carte;
  }

  // ---------- Détails -----------------------------------------
  const ligne = (nom, valeur, droite = null) => h('div', { class: 'ip-detail-ligne' },
    h('div', { class: 'ip-detail-lien' },
      h('span', { class: 'ip-detail-nom' }, nom),
      h('span', { class: 'ip-detail-valeur' }, valeur)),
    droite);

  function detailsEquipement() {
    const lignes = [];
    const g = garantie(e.fin_garantie);
    if (g) {
      lignes.push(ligne(g.etat === 'finie' ? 'Garantie finie depuis le' : 'Garantie jusqu’au', dateLongue(e.fin_garantie),
        h('span', { class: `carnet-garantie ${g.etat}` }, g.etat === 'finie' ? 'Finie' : g.reste)));
    }
    if (e.marque || e.modele) {
      const nom = e.marque && e.modele ? 'Marque et modèle' : e.marque ? 'Marque' : 'Modèle';
      lignes.push(ligne(nom, [e.marque, e.modele].filter(Boolean).join(' · ')));
    }
    if (e.numero_serie) {
      lignes.push(ligne('N° de série', e.numero_serie, h('button', {
        type: 'button', class: 'ip-mini-bouton', 'aria-label': 'Copier le numéro de série',
        onclick: async () => {
          if (await copier(e.numero_serie)) message('Numéro de série copié', 'succes');
          else message('Impossible de copier.', 'erreur');
        },
      }, 'Copier')));
    }
    if (e.date_achat || e.magasin) {
      lignes.push(ligne('Achat', avecPoints([e.date_achat ? dateLongue(e.date_achat) : null, e.magasin || null]).join('')));
    }
    if (e.notes) {
      lignes.push(h('div', { class: 'ip-detail-bloc' },
        h('span', { class: 'ip-detail-nom' }, '📝 Notes'),
        h('span', { class: 'ip-detail-valeur ip-texte-long' }, e.notes)));
    }
    return lignes.length
      ? h('section', { class: 'carte ip-details-carte' }, lignes)
      : h('p', { class: 'petit centre carnet-sans-detail' }, `Touche «${nbsp}Modifier${nbsp}» pour ajouter la marque, l’achat ou la garantie.`);
  }

  function dessiner() {
    if (!page.isConnected) return;
    const cat = categorie(e.categorie);
    // (h('div') ignore les « null » : un append direct les écrirait.)
    page.replaceChildren(h('div', {},
      enteteFiche('Équipements', 'carnet', `carnet/${e.id}/modifier`),
      h('div', { class: 'ip-fiche-entete' },
        h('span', { class: 'ip-grand-rond', 'aria-hidden': 'true' }, cat.icone),
        h('div', { class: 'ip-fiche-titres' },
          h('h2', { class: 'ip-fiche-titre' }, e.nom),
          h('div', { class: 'carnet-pilules' },
            h('span', { class: 'ip-pilule' }, `${cat.icone} ${cat.nom}`),
            e.piece ? h('span', { class: 'ip-pilule' }, `📍 ${e.piece}`) : null))),
      e.retire_le
        ? h('div', { class: 'carte carnet-retire' },
          h('span', {}, `📦 On ne l’a plus depuis le ${dateLongue(e.retire_le)}`),
          h('button', {
            type: 'button', class: 'ip-mini-bouton',
            onclick: async () => { if (await remettreEquipement(contexte, e)) actualiser(); },
          }, 'Remettre'))
        : null,
      blocPhoto(),
      detailsEquipement(),
      zoneFichiers,
      h('div', { class: 'carnet-fin' },
        e.retire_le ? null : h('button', {
          type: 'button', class: 'bouton large',
          onclick: async () => { if (await retirerEquipement(contexte, e)) aller('carnet', true); },
        }, '📦 On ne l’a plus'),
        h('button', {
          type: 'button', class: 'bouton discret large ip-supprimer',
          onclick: async () => { if (await supprimerEquipement(contexte, e)) aller('carnet', true); },
        }, '🗑️ Supprimer l’équipement'))));
    dessinerFichiers();
  }

  // ---------- Fichiers reliés ---------------------------------
  function dessinerFichiers() {
    fermerLigneOuverte();
    vider(zoneFichiers);
    zoneFichiers.append(titreSection('Fichiers', Array.isArray(fichiers) ? fichiers.length : 0));
    if (fichiers === null) {
      zoneFichiers.append(h('p', { class: 'petit centre' }, 'Chargement…'));
    } else if (fichiers === 'erreur') {
      zoneFichiers.append(h('p', { class: 'petit centre' }, 'Impossible de lire les fichiers. Vérifie ta connexion.'));
    } else if (fichiers.length) {
      const aRemplir = [];
      zoneFichiers.append(h('ul', { class: 'glisse-liste' }, fichiers.map((d) => ligneGlissable({
        classe: 'ip-ligne',
        contenu: [
          ...contenuDocument(d, aRemplir),
          h('span', { class: 'ip-fleche', 'aria-hidden': 'true' }, '›'),
        ],
        actions: [{ texte: 'Détacher', onclick: () => detacher(d) }],
        onAppui: () => aller(`carnet/${e.id}/fichiers/${d.id}`),
      }))));
      remplirVignettes(supabase, aRemplir);
    } else {
      zoneFichiers.append(h('p', { class: 'petit carnet-aucun-fichier' }, 'Notice, facture, rapport de contrôle, schéma… rien pour l’instant.'));
    }
    zoneFichiers.append(choixOuvert
      ? h('div', { class: 'carnet-choix' },
        h('button', { type: 'button', class: 'bouton', onclick: () => aller(`carnet/${e.id}/fichiers/nouveau`) },
          h('span', { 'aria-hidden': 'true' }, '📎'), 'Nouveau fichier'),
        h('button', { type: 'button', class: 'bouton', onclick: () => aller(`carnet/${e.id}/fichiers/choisir`) },
          h('span', { 'aria-hidden': 'true' }, '📇'), 'Choisir dans Infos pratiques'))
      : h('button', {
        type: 'button', class: 'bouton large carnet-ajouter',
        onclick: () => { choixOuvert = true; dessinerFichiers(); },
      }, '+ Ajouter un fichier'));
  }

  async function detacher(d) {
    const { error } = await supabase.from('documents').update({ equipement_id: null }).eq('id', d.id);
    if (error) return message(`Impossible de détacher : ${error.message}`, 'erreur');
    if (Array.isArray(fichiers)) fichiers = fichiers.filter((x) => x.id !== d.id);
    oublierDocuments();
    dessinerFichiers();
    message(`«${nbsp}${d.titre}${nbsp}» détaché (il reste dans Infos pratiques)`, 'succes');
  }

  async function lireFichiers() {
    try {
      fichiers = (await lireDocuments(supabase, id)).sort(trier);
    } catch (err) {
      console.warn('Carnet de maison : fichiers indisponibles', err);
      if (!Array.isArray(fichiers)) fichiers = 'erreur';
    }
    if (page.isConnected) dessinerFichiers();
  }

  // ---------- Synchro en direct -------------------------------
  let signature = JSON.stringify(e);
  async function actualiser() {
    try {
      const recent = await lireEquipement(supabase, id, true);
      if (!page.isConnected) return;
      if (!recent) { page.replaceChildren(); introuvable(page); return; }
      e = recent;
      if (JSON.stringify(e) !== signature) { signature = JSON.stringify(e); dessiner(); }
      await lireFichiers();
    } catch (err) {
      console.error('Carnet de maison : rechargement impossible', err);
    }
  }
  noterNettoyage(ecouter(supabase, 'carnet-fiche', ['equipements', 'documents'], actualiser));

  dessiner();
  lireFichiers();
}

/** Vignette + titre + détails d'un fichier (liste de la fiche et choix). */
function contenuDocument(d, aRemplir, etiquette = null) {
  const rond = h('span', { class: `ip-rond ip-vignette${d.type === 'pdf' ? ' ip-vignette-pdf' : ''}`, 'aria-hidden': 'true' },
    d.type === 'pdf' ? h('span', { class: 'ip-vignette-genre' }, 'PDF') : categorieFichier(d.categorie).icone);
  if (d.vignette) aRemplir.push({ chemin: d.vignette, rond });
  return [
    rond,
    h('span', { class: 'ip-texte' },
      h('span', { class: 'ip-nom' }, d.titre),
      h('span', { class: 'ip-details' },
        avecPoints([d.date_document ? dateLongue(d.date_document) : null, genreTexte(d), poids(d.taille)])),
      etiquette ? h('span', { class: 'ip-details ip-relie' }, etiquette) : null),
  ];
}


// =============================================================
//  ÉCRANS D'UN FICHIER (mêmes écrans que dans Infos pratiques)
// =============================================================
export async function afficherFichier(zone, contexte, id, premier, second) {
  const adresse = location.hash;
  const e = await lireEquipement(contexte.supabase, id);
  if (location.hash !== adresse) return;
  if (!e) return introuvable(zone);
  if (premier === 'choisir') return afficherChoix(zone, contexte, e);
  // Catégorie proposée pour un nouveau fichier.
  const categorieProposee = categorie(e.categorie).id === 'voiture' ? 'voiture' : 'factures';
  return afficherFichierRelie(zone, contexte, { id: e.id, nom: e.nom, categorieFichier: categorieProposee }, premier, second);
}


// =============================================================
//  ÉCRAN — CHOISIR DANS INFOS PRATIQUES
// =============================================================
async function afficherChoix(zone, contexte, e) {
  const { supabase, message } = contexte;
  const choisis = new Set();
  let documents = [];
  let recherche = '';
  let enCours = false;

  const champ = h('input', {
    type: 'search', class: 'ip-recherche carnet-recherche', autocomplete: 'off', enterkeyhint: 'search',
    placeholder: 'Rechercher un document…', 'aria-label': 'Rechercher un document…', hidden: true,
  });
  champ.addEventListener('input', () => { recherche = champ.value; dessiner(); });
  champ.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); champ.blur(); } });
  const zoneListe = h('div', { class: 'ip-liste' }, h('p', { class: 'chargement' }, 'Chargement…'));
  const boutonAnnuler = h('button', { type: 'button', class: 'bouton', onclick: () => { if (!enCours) aller(`carnet/${e.id}`, true); } }, 'Annuler');
  const boutonRelier = h('button', { type: 'button', class: 'bouton principal', disabled: true, onclick: relier }, 'Relier');
  zone.append(h('div', { class: 'ip-formulaire' },
    h('a', {
      class: 'ip-retour', href: `#/carnet/${e.id}`,
      onclick: (ev) => { ev.preventDefault(); boutonAnnuler.click(); },
    }, `‹ ${e.nom}`),
    h('h2', { class: 'ip-formulaire-titre' }, 'Choisir dans Infos pratiques'),
    champ, zoneListe,
    h('div', { class: 'ip-barre-bas' }, boutonAnnuler, boutonRelier)));

  const estRelie = (d) => Boolean(d.equipement_id || d.intervention_id);
  const lienActuel = (d) => (d.equipement ? `🔧 ${d.equipement.nom}` : '🔧 Une intervention');

  function majBouton() {
    const n = choisis.size;
    boutonRelier.disabled = !n;
    boutonRelier.textContent = n > 1 ? `Relier ${n} fichiers` : n ? 'Relier 1 fichier' : 'Relier';
  }

  function dessiner() {
    vider(zoneListe);
    if (!documents.length) {
      zoneListe.append(h('div', { class: 'carte ip-vide' },
        h('p', { class: 'ip-vide-titre' }, 'Aucun autre fichier dans Infos pratiques'),
        h('p', { class: 'petit' }, `Reviens à la fiche et choisis «${nbsp}Nouveau fichier${nbsp}» pour en ajouter un.`)));
      return;
    }
    const visibles = documents.filter((d) => correspond(texteRecherche(d), recherche)).sort(trier);
    if (!visibles.length) {
      zoneListe.append(h('p', { class: 'vide ip-aucun' }, `Aucun document ne correspond à «${nbsp}${recherche.trim()}${nbsp}».`));
      return;
    }
    const aRemplir = [];
    const section = (titre, liste) => {
      if (!liste.length) return;
      zoneListe.append(h('section', { class: 'ip-section' },
        titreSection(titre, liste.length),
        h('ul', { class: 'glisse-liste' }, liste.map((d) => ligneChoix(d, aRemplir)))));
    };
    for (const cat of CATEGORIES_FICHIERS) {
      section(`${cat.icone} ${cat.nom}`, visibles.filter((d) => !estRelie(d) && categorieFichier(d.categorie).id === cat.id));
    }
    section('Déjà reliés ailleurs', visibles.filter(estRelie));
    remplirVignettes(supabase, aRemplir);
  }

  function ligneChoix(d, aRemplir) {
    const bouton = h('button', {
      type: 'button', class: 'glisse-avant', role: 'checkbox', 'aria-checked': choisis.has(d.id) ? 'true' : 'false',
      onclick: () => {
        if (enCours) return;
        if (choisis.has(d.id)) choisis.delete(d.id);
        else {
          if (estRelie(d) && !confirm(`«${nbsp}${d.titre}${nbsp}» est déjà relié à ${lienActuel(d)}.\nUn fichier n’a qu’un seul lien${nbsp}: le relier plutôt à «${nbsp}${e.nom}${nbsp}»${nbsp}?`)) return;
          choisis.add(d.id);
        }
        bouton.setAttribute('aria-checked', choisis.has(d.id) ? 'true' : 'false');
        majBouton();
      },
    }, contenuDocument(d, aRemplir, estRelie(d) ? lienActuel(d) : null),
    h('span', { class: 'carnet-coche', 'aria-hidden': 'true' }));
    return h('li', { class: 'glisse-ligne ip-ligne' }, bouton);
  }

  async function relier() {
    if (enCours || !choisis.size) return;
    enCours = true;
    boutonRelier.disabled = true;
    boutonAnnuler.disabled = true;
    boutonRelier.textContent = 'Enregistrement…';
    const { error } = await supabase.from('documents')
      .update({ equipement_id: e.id, intervention_id: null }).in('id', [...choisis]);
    if (error) {
      enCours = false;
      boutonAnnuler.disabled = false;
      majBouton();
      message(`Impossible de relier : ${error.message}`, 'erreur');
      return;
    }
    oublierDocuments();
    message(choisis.size > 1 ? `${choisis.size} fichiers reliés ✅` : 'Fichier relié ✅', 'succes');
    aller(`carnet/${e.id}`, true);
  }

  try {
    documents = (await lireDocuments(supabase)).filter((d) => d.equipement_id !== e.id);
    champ.hidden = !documents.length;
    dessiner();
  } catch (err) {
    zoneListe.replaceChildren(h('p', { class: 'vide' }, 'Impossible de charger les documents. Vérifie ta connexion.'));
    message(err.message, 'erreur');
  }
}
