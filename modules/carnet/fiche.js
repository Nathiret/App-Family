// =============================================================
//  CARNET DE MAISON — LA FICHE D'UN ÉQUIPEMENT
// =============================================================
//  - Photo, garantie, marque, n° de série (à copier), achat, notes.
//  - Prochains entretiens : ce sont des Tâches reliées à
//    l'équipement. « + Ajouter un entretien » ouvre le formulaire
//    des Tâches déjà rempli.
//  - Historique : nombre et coût total ; toucher = onglet
//    Historique, filtré sur cet équipement.
//  - Fichiers reliés : voir fichiers-relies.js.
//  - « On ne l'a plus » : range l'équipement dans les anciens.
//  - « Supprimer » : pour une erreur.
//  Ouvert par module.js (adresses #/carnet/<id>…).
// =============================================================

import { h, vider } from '../../core/ui.js';
import { aller, enteteFiche, titreSection, avecPoints, copier } from '../infos/commun.js';
import {
  afficherFichierRelie, oublierDocuments, demanderLiens, dateLongue, aujourdhui,
} from '../infos/fichiers.js';
import {
  COLONNES, nbsp, categorie, garantie, etat, memoriser, noterNettoyage, ecouter,
} from './module.js';
import { lireEntretiens, delaiEntretien } from './entretiens.js';
import { chargerHistorique, evenements, filtrerHistorique, totalCentimes, euros, nombres } from './historique.js';
import { sectionFichiers, afficherChoix } from './fichiers-relies.js';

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
  const zoneEntretiens = h('section', { class: 'ip-section carnet-entretiens' });
  const zoneHistorique = h('section', {});
  const fichiers = sectionFichiers(contexte, lienEquipement(e), 'Notice, facture, rapport de contrôle, schéma… rien pour l’instant.');
  const avecTaches = (contexte.modules || []).some((m) => m.id === 'taches');
  let entretiens = null;       // null = pas encore lus
  let passe = null;            // interventions et entretiens faits
  let erreurSuivi = false;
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
      zoneEntretiens,
      zoneHistorique,
      fichiers.element,
      h('div', { class: 'carnet-fin' },
        e.retire_le ? null : h('button', {
          type: 'button', class: 'bouton large',
          onclick: async () => { if (await retirerEquipement(contexte, e)) aller('carnet', true); },
        }, '📦 On ne l’a plus'),
        h('button', {
          type: 'button', class: 'bouton discret large ip-supprimer',
          onclick: async () => { if (await supprimerEquipement(contexte, e)) aller('carnet', true); },
        }, '🗑️ Supprimer l’équipement'))));
    dessinerEntretiens();
    dessinerHistorique();
  }

  // ---------- Entretiens à venir ------------------------------
  function dessinerEntretiens() {
    vider(zoneEntretiens);
    if (e.retire_le && !(entretiens || []).length) return;
    const n = (entretiens || []).length;
    zoneEntretiens.append(titreSection(n > 1 ? 'Prochains entretiens' : 'Prochain entretien', n > 1 ? n : 0));
    if (entretiens === null) {
      zoneEntretiens.append(h('p', { class: 'petit centre' }, erreurSuivi ? 'Impossible de lire les entretiens. Vérifie ta connexion.' : 'Chargement…'));
    } else if (n) {
      zoneEntretiens.append(h('ul', { class: 'glisse-liste' }, entretiens.map((t) => {
        const d = delaiEntretien(t.echeance);
        return h('li', { class: 'glisse-ligne ip-ligne' }, h('button', {
          type: 'button', class: 'glisse-avant', onclick: () => aller(`taches/${t.id}/carnet/${e.id}`),
        },
        h('span', { class: 'ip-texte' },
          h('span', { class: 'ip-nom' }, t.titre),
          h('span', { class: 'ip-details' }, t.echeance ? dateLongue(t.echeance) : 'Sans date')),
        d ? h('span', { class: `carnet-garantie ${d.etat}` }, d.delai) : null,
        h('span', { class: 'ip-fleche', 'aria-hidden': 'true' }, '›')));
      })));
    } else {
      zoneEntretiens.append(h('p', { class: 'petit carnet-aucun-fichier' }, 'Révision, détartrage, contrôle… rien de prévu pour l’instant.'));
    }
    if (!e.retire_le && avecTaches) {
      zoneEntretiens.append(h('button', {
        type: 'button', class: 'bouton large carnet-ajouter', onclick: () => aller(`taches/nouvelle/carnet/${e.id}`),
      }, '+ Ajouter un entretien'));
    }
  }

  // ---------- Historique (résumé, ouvre l'onglet filtré) ------
  function dessinerHistorique() {
    vider(zoneHistorique);
    if (!passe) return;
    const total = totalCentimes(passe);
    zoneHistorique.append(
      h('div', { class: 'carte ip-details-carte' }, h('div', { class: 'ip-detail-ligne' },
        h('a', {
          class: 'ip-detail-lien', href: '#/carnet/historique', onclick: () => filtrerHistorique(e.id),
        },
        h('span', { class: 'ip-detail-nom' }, 'Historique'),
        (passe.length ? nombres(passe) : ['Rien pour l’instant']).map((texte) => h('span', { class: 'ip-detail-valeur' }, texte))),
        total === null ? null : h('span', { class: 'carnet-cout' }, euros(total)),
        h('span', { class: 'ip-fleche', 'aria-hidden': 'true' }, '›'))));
  }

  async function lireSuivi() {
    try {
      const [aVenir, faits] = await Promise.all([
        lireEntretiens(supabase, id),
        chargerHistorique(supabase).then(() => evenements().filter((x) => x.equipement_id === id)),
      ]);
      entretiens = aVenir;
      passe = faits;
      erreurSuivi = false;
    } catch (err) {
      console.warn('Carnet de maison : entretiens indisponibles', err);
      erreurSuivi = true;
    }
    if (!page.isConnected) return;
    dessinerEntretiens();
    dessinerHistorique();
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
      await Promise.all([fichiers.lire(), lireSuivi()]);
    } catch (err) {
      console.error('Carnet de maison : rechargement impossible', err);
    }
  }
  noterNettoyage(ecouter(supabase, 'carnet-fiche', ['equipements', 'documents', 'taches', 'interventions'], actualiser));

  dessiner();
  fichiers.lire();
  lireSuivi();
}


// =============================================================
//  ÉCRANS D'UN FICHIER (mêmes écrans que dans Infos pratiques)
// =============================================================
/** Description de l'équipement pour les écrans de fichiers. */
function lienEquipement(e) {
  return {
    id: e.id,
    nom: e.nom,
    colonne: 'equipement_id',
    adresse: `carnet/${e.id}`,
    // Catégorie proposée pour un nouveau fichier.
    categorieFichier: categorie(e.categorie).id === 'voiture' ? 'voiture' : 'factures',
  };
}

export async function afficherFichier(zone, contexte, id, premier, second) {
  const adresse = location.hash;
  const e = await lireEquipement(contexte.supabase, id);
  if (location.hash !== adresse) return;
  if (!e) return introuvable(zone);
  const lien = lienEquipement(e);
  if (premier === 'choisir') return afficherChoix(zone, contexte, lien);
  return afficherFichierRelie(zone, contexte, lien, premier, second);
}
