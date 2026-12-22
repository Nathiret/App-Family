// =============================================================
//  MODULE « CARNET DE MAISON »
// =============================================================
//  Les équipements de la maison (chaudière, lave-linge, tableau
//  électrique, voiture…) avec leur garantie, une photo et leurs
//  fichiers (notice, facture, rapport de contrôle…).
//
//  Fichiers du module :
//  - module.js     : réglages, liste des équipements (ce fichier) ;
//  - fiche.js      : fiche d'un équipement, prochains entretiens,
//                    « On ne l'a plus », suppression ;
//  - formulaire.js : ajouter / modifier un équipement ;
//  - entretiens.js : entretiens à venir (« Entretien dans 12 j ») ;
//  - historique.js : onglet Historique (interventions et
//                    entretiens faits, totaux) ;
//  - intervention.js : fiche et formulaire d'une intervention ;
//  - fichiers-relies.js : fichiers d'un équipement ou d'une
//                    intervention.
//  Un entretien est une tâche du module Tâches, reliée à un
//  équipement : c'est là qu'on le coche.
//
//  Base de données : tables « equipements » et « interventions »
//  (script supabase/14-carnet-maison.sql). Les photos et les
//  fichiers vont dans le stockage privé « documents » : les
//  fichiers se retrouvent aussi dans Infos pratiques › Fichiers,
//  avec l'étiquette « 🔧 … ».
//  Rangé sous « Maison et Infos » (modules/registre.js, GROUPES).
//
//  Les textes affichés sont écrits directement ici : pour en
//  changer un, cherche la phrase et modifie-la.
// =============================================================

import { h, vider } from '../../core/ui.js';
import { ligneGlissable, fermerLigneOuverte } from '../../core/glisser.js';
import {
  chargerStyle as chargerStyleInfos, aller, correspond, barreRecherche, titreSection, avecPoints,
} from '../infos/commun.js';
import { demanderLiens, dateLongue, aujourdhui } from '../infos/fichiers.js';
import { joursEntre, lireEntretiens, delaiEntretien } from './entretiens.js';


// -------------------------------------------------------------
//  RÉGLAGES
// -------------------------------------------------------------
//  CATEGORIES : tu peux changer le NOM, l'ICÔNE et l'ordre des
//  lignes. Ne change PAS l'« id » d'une catégorie existante (ses
//  équipements passeraient dans « Divers »). Pour en ajouter une :
//  copie une ligne et donne-lui un nouvel id (minuscules, sans
//  espace ni accent, tirets permis).
// -------------------------------------------------------------
export const CATEGORIES = [
  { id: 'chauffage',      icone: '🔥', nom: 'Chauffage' },
  { id: 'electricite',    icone: '⚡', nom: 'Électricité' },
  { id: 'plomberie',      icone: '💧', nom: 'Plomberie' },
  { id: 'electromenager', icone: '🍳', nom: 'Électroménager' },
  { id: 'multimedia',     icone: '📺', nom: 'Multimédia' },
  { id: 'voiture',        icone: '🚗', nom: 'Voiture' },
  { id: 'jardin',         icone: '🌿', nom: 'Jardin' },
  { id: 'divers',         icone: '📦', nom: 'Divers' },
];

// « Garantie bientôt finie » : nombre de jours avant la fin.
const JOURS_GARANTIE_BIENTOT = 60;

export const COLONNES = 'id, nom, categorie, piece, marque, modele, numero_serie, date_achat, fin_garantie, '
  + 'magasin, notes, photo, vignette, retire_le, cree_le';


// -------------------------------------------------------------
//  Petits outils (utilisés aussi par fiche.js et formulaire.js)
// -------------------------------------------------------------
export const nbsp = '\u00a0';
export const categorie = (id) => CATEGORIES.find((c) => c.id === id) || CATEGORIES[CATEGORIES.length - 1];
const trierParNom = (a, b) => a.nom.localeCompare(b.nom, 'fr', { sensitivity: 'base', numeric: true });

function moisEntre(debut, fin) {
  const [a1, m1, j1] = debut.split('-').map(Number);
  const [a2, m2, j2] = fin.split('-').map(Number);
  return (a2 - a1) * 12 + (m2 - m1) - (j2 < j1 ? 1 : 0);
}

/**
 * État de la garantie, ou null s'il n'y en a pas :
 * { etat: 'finie' | 'bientot' | 'ok', reste: 'encore 14 mois', texte: 'Garantie jusqu'au …' }
 */
export function garantie(fin) {
  if (!fin) return null;
  const auj = aujourdhui();
  const jours = joursEntre(auj, fin);
  if (jours < 0) return { etat: 'finie', reste: `depuis le ${dateLongue(fin)}`, texte: 'Garantie finie' };
  const bientot = jours <= JOURS_GARANTIE_BIENTOT;
  let reste;
  if (jours === 0) reste = 'dernier jour aujourd’hui';
  else if (bientot) reste = `encore ${jours}${nbsp}jour${jours > 1 ? 's' : ''}`;
  else reste = `encore ${Math.max(2, moisEntre(auj, fin))}${nbsp}mois`;
  return { etat: bientot ? 'bientot' : 'ok', reste, texte: `Garantie jusqu’au ${dateLongue(fin)}` };
}

function texteRecherche(e) {
  return [e.nom, e.marque, e.modele, e.piece, e.numero_serie, categorie(e.categorie).nom].join(' ');
}

/** Onglets « Équipements | Historique ». */
export function barreOnglets(actif) {
  const onglets = [{ id: 'equipements', nom: 'Équipements', adresse: 'carnet' }, { id: 'historique', nom: 'Historique', adresse: 'carnet/historique' }];
  return h('div', { class: 'ip-onglets carnet-onglets', role: 'tablist', 'aria-label': 'Carnet de maison' },
    onglets.map((o) => h('button', {
      type: 'button', role: 'tab', class: `ip-onglet${o.id === actif ? ' actif' : ''}`,
      'aria-selected': o.id === actif ? 'true' : 'false',
      onclick: () => { if (o.id !== actif) aller(o.adresse, true); },
    }, o.nom)));
}

/** Remplace les icônes par les vignettes des photos : [{ chemin, rond }]. */
export async function remplirVignettes(supabase, aRemplir) {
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
    console.warn('Carnet de maison : vignettes indisponibles', e);
  }
}

function chargerStyle() {
  chargerStyleInfos();   // dessins communs avec Infos pratiques (classes ip-…)
  if (document.querySelector('link[data-module="carnet"]')) return;
  document.head.append(h('link', { rel: 'stylesheet', href: 'modules/carnet/style.css', 'data-module': 'carnet' }));
}


// -------------------------------------------------------------
//  Données gardées en mémoire entre deux écrans
// -------------------------------------------------------------
export const etat = {
  equipements: [],
  charge: false,
  entretiens: [],          // entretiens à faire (tâches reliées), le plus proche d'abord
  recherche: '',
  filtre: 'tout',          // 'tout' ou un id de catégorie
  anciensOuverts: false,   // section « Anciens équipements » dépliée ?
  defilement: 0,
};
let nettoyagePrecedent = null;
/** Chaque écran donne sa fonction de nettoyage (synchro à fermer en partant). */
export function noterNettoyage(nettoyer) {
  function unefois() {
    window.removeEventListener('hashchange', unefois);
    if (nettoyagePrecedent === unefois) nettoyagePrecedent = null;
    nettoyer();
  }
  window.addEventListener('hashchange', unefois);
  nettoyagePrecedent = unefois;
}

export async function chargerEquipements(supabase) {
  const { data, error } = await supabase.from('equipements').select(COLONNES).order('nom');
  if (error) throw error;
  etat.equipements = data;
  etat.charge = true;
}
export function memoriser(ligne) {
  const i = etat.equipements.findIndex((e) => e.id === ligne.id);
  if (i >= 0) etat.equipements[i] = ligne;
  else etat.equipements.push(ligne);
}

/** Écoute des tables en direct ; renvoie la fonction qui arrête tout. */
export function ecouter(supabase, nom, tables, recharger) {
  let minuteur = null;
  const bientot = () => { clearTimeout(minuteur); minuteur = setTimeout(recharger, 300); };
  let canal = supabase.channel(nom);
  for (const table of tables) canal = canal.on('postgres_changes', { event: '*', schema: 'public', table }, bientot);
  canal.subscribe((etatCanal) => {
    if (etatCanal === 'CHANNEL_ERROR' || etatCanal === 'TIMED_OUT') {
      console.warn('Carnet de maison : synchro en direct indisponible', etatCanal);
    }
  });
  const auRetour = () => { if (document.visibilityState === 'visible') bientot(); };
  document.addEventListener('visibilitychange', auRetour);
  return () => {
    clearTimeout(minuteur);
    supabase.removeChannel(canal);
    document.removeEventListener('visibilitychange', auRetour);
  };
}


export default {
  id: 'carnet',
  nom: 'Carnet de maison',
  icone: '🔧',
  icone_svg: 'icones/modules/travaux.svg',
  ordre: 7,

  // Adresses : #/carnet, #/carnet/nouveau, #/carnet/<id>,
  // #/carnet/<id>/modifier, #/carnet/<id>/fichiers/…
  // #/carnet/historique, #/carnet/historique/… (voir intervention.js)
  async afficher(zone, contexte) {
    chargerStyle();
    if (nettoyagePrecedent) nettoyagePrecedent();
    const [, premier, second, troisieme, quatrieme, cinquieme] = location.hash.replace(/^#\/?/, '').split('/');
    if (!premier) return afficherListe(zone, contexte);
    if (premier === 'historique') {
      if (!second) {
        const { afficherHistorique } = await import('./historique.js');
        return afficherHistorique(zone, contexte);
      }
      const inter = await import('./intervention.js');
      if (second === 'nouveau') return inter.afficherFormulaire(zone, contexte, { equipement: troisieme });
      if (second === 'completer') return inter.afficherFormulaire(zone, contexte, { idTache: troisieme });
      if (troisieme === 'modifier') return inter.afficherFormulaire(zone, contexte, { id: second });
      if (troisieme === 'fichiers' && quatrieme) return inter.afficherFichier(zone, contexte, second, quatrieme, cinquieme);
      return inter.afficherFiche(zone, contexte, second);
    }
    if (premier === 'nouveau' || second === 'modifier') {
      const { afficherFormulaire } = await import('./formulaire.js');
      return afficherFormulaire(zone, contexte, premier === 'nouveau' ? null : premier);
    }
    const fiche = await import('./fiche.js');
    if (second === 'fichiers' && troisieme) return fiche.afficherFichier(zone, contexte, premier, troisieme, quatrieme);
    return fiche.afficherFiche(zone, contexte, premier);
  },
};


// =============================================================
//  LA LISTE DES ÉQUIPEMENTS
// =============================================================
async function afficherListe(zone, contexte) {
  const { supabase, message } = contexte;

  const recherche = barreRecherche({
    placeholder: 'Rechercher un équipement…',
    valeur: etat.recherche,
    etiquettePlus: 'Ajouter un équipement',
    onRecherche: (v) => { etat.recherche = v; dessiner(); },
    onPlus: () => { etat.defilement = window.scrollY; aller('carnet/nouveau'); },
  });
  const zoneFiltres = h('div', { class: 'ip-puces', role: 'group', 'aria-label': 'Catégories' });
  const zoneListe = h('div', { class: 'ip-liste' });
  const zoneBas = h('div', {});
  zone.append(barreOnglets('equipements'), recherche.element, zoneFiltres, zoneListe, zoneBas);

  function dessiner() {
    if (!zoneListe.isConnected) return;
    fermerLigneOuverte();
    const actuels = etat.equipements.filter((e) => !e.retire_le);
    const anciens = etat.equipements.filter((e) => e.retire_le);

    // Filtres : seulement les catégories présentes (dès 2).
    const presentes = CATEGORIES.filter((c) => actuels.some((e) => categorie(e.categorie).id === c.id));
    if (etat.filtre !== 'tout' && !presentes.some((c) => c.id === etat.filtre)) etat.filtre = 'tout';
    if (presentes.length < 2) etat.filtre = 'tout';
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
    const cherche = etat.recherche.trim();
    const garder = (e) => (etat.filtre === 'tout' || categorie(e.categorie).id === etat.filtre)
      && correspond(texteRecherche(e), cherche);
    const visibles = actuels.filter(garder);
    const anciensVisibles = anciens.filter(garder);
    const aRemplir = [];

    if (!actuels.length && !cherche) {
      zoneListe.append(h('div', { class: 'carte ip-vide' },
        h('p', { class: 'ip-vide-titre' }, anciens.length ? 'Aucun équipement actuel' : 'Aucun équipement pour l’instant'),
        h('p', { class: 'petit' }, 'Touche + pour ajouter la chaudière, le lave-linge, le tableau électrique, la voiture…')));
    } else if (!visibles.length && !anciensVisibles.length) {
      zoneListe.append(h('p', { class: 'vide ip-aucun' }, `Aucun équipement ne correspond à «${nbsp}${cherche}${nbsp}».`));
    }

    // Garanties qui finissent bientôt, tout en haut (la plus proche d'abord).
    const estBientot = (e) => { const g = garantie(e.fin_garantie); return Boolean(g) && g.etat === 'bientot'; };
    const bientot = visibles.filter(estBientot).sort((a, b) => a.fin_garantie.localeCompare(b.fin_garantie) || trierParNom(a, b));
    if (bientot.length) {
      zoneListe.append(h('section', { class: 'ip-section' },
        titreSection('⏳ Garantie bientôt finie', bientot.length),
        h('ul', { class: 'glisse-liste' }, bientot.map((e) => ligneEquipement(e, aRemplir, 'garantie')))));
    }
    for (const cat of CATEGORIES) {
      const liste = visibles.filter((e) => !estBientot(e) && categorie(e.categorie).id === cat.id).sort(trierParNom);
      if (!liste.length) continue;
      zoneListe.append(h('section', { class: 'ip-section' },
        titreSection(`${cat.icone} ${cat.nom}`, liste.length),
        h('ul', { class: 'glisse-liste' }, liste.map((e) => ligneEquipement(e, aRemplir)))));
    }

    // Anciens équipements : repliés (dépliés d'office pendant une recherche).
    if (anciensVisibles.length) {
      const ouvert = etat.anciensOuverts || Boolean(cherche);
      anciensVisibles.sort((a, b) => b.retire_le.localeCompare(a.retire_le) || trierParNom(a, b));
      zoneListe.append(h('section', { class: 'ip-section' },
        h('button', {
          type: 'button', class: 'carnet-anciens', 'aria-expanded': ouvert ? 'true' : 'false', disabled: Boolean(cherche),
          onclick: () => { etat.anciensOuverts = !etat.anciensOuverts; dessiner(); },
        }, h('span', { class: 'carnet-anciens-fleche', 'aria-hidden': 'true' }, '›'),
        titreSection('Anciens équipements', anciensVisibles.length)),
        ouvert ? h('ul', { class: 'glisse-liste' }, anciensVisibles.map((e) => ligneEquipement(e, aRemplir, 'ancien'))) : null));
    }

    if (visibles.length) {
      zoneBas.append(h('p', { class: 'petit centre ip-astuce' },
        'Astuce : touche un équipement pour voir sa fiche, et fais glisser la ligne vers la gauche pour modifier ou supprimer.'));
    }
    remplirVignettes(supabase, aRemplir);
  }

  // ---------- Une ligne ---------------------------------------
  function ligneEquipement(e, aRemplir, genre = '') {
    const rond = h('span', { class: 'ip-rond ip-vignette', 'aria-hidden': 'true' }, categorie(e.categorie).icone);
    if (e.vignette) aRemplir.push({ chemin: e.vignette, rond });
    const details = avecPoints([
      genre === 'garantie' ? h('span', { class: 'carnet-bientot' }, garantie(e.fin_garantie).reste) : null,
      genre === 'ancien' ? `Plus là depuis le ${dateLongue(e.retire_le)}` : null,
      e.piece || null,
      e.marque || null,
    ]);
    // « Entretien dans 12 j » : le prochain entretien daté.
    const prochain = etat.entretiens.find((t) => t.equipement_id === e.id && t.echeance);
    const delai = prochain && !e.retire_le ? delaiEntretien(prochain.echeance) : null;
    const li = ligneGlissable({
      classe: `ip-ligne${genre === 'ancien' ? ' carnet-ancien' : ''}`,
      contenu: [
        rond,
        h('span', { class: 'ip-texte' },
          h('span', { class: 'ip-nom' }, e.nom),
          details.length ? h('span', { class: 'ip-details' }, details) : null,
          delai ? h('span', { class: `ip-details carnet-entretien ${delai.etat}` }, delai.court) : null),
        h('span', { class: 'ip-fleche', 'aria-hidden': 'true' }, '›'),
      ],
      actions: [
        { texte: 'Modifier', onclick: () => { etat.defilement = window.scrollY; aller(`carnet/${e.id}/modifier`); } },
        {
          texte: 'Supprimer',
          classe: 'supprimer',
          onclick: async () => {
            const { supprimerEquipement } = await import('./fiche.js');
            if (await supprimerEquipement(contexte, e)) dessiner();
          },
        },
      ],
      onAppui: () => { etat.defilement = window.scrollY; aller(`carnet/${e.id}`); },
    });
    const bouton = li.querySelector('.glisse-avant');
    if (bouton) bouton.setAttribute('aria-label', `${e.nom}. Touche pour voir la fiche.`);
    return li;
  }

  // ---------- Chargement et synchro en direct -----------------
  // (Sans les entretiens, la liste s'affiche quand même.)
  async function chargerTout() {
    await Promise.all([
      chargerEquipements(supabase),
      lireEntretiens(supabase).then((liste) => { etat.entretiens = liste; })
        .catch((e) => console.warn('Carnet de maison : entretiens indisponibles', e)),
    ]);
  }
  async function recharger() {
    try {
      await chargerTout();
      dessiner();
    } catch (e) {
      console.error('Carnet de maison : rechargement impossible', e);
    }
  }
  noterNettoyage(ecouter(supabase, 'carnet-equipements', ['equipements', 'taches'], recharger));

  const revenir = etat.defilement;
  etat.defilement = 0;
  if (etat.charge) {
    dessiner();
    requestAnimationFrame(() => window.scrollTo(0, revenir));
    recharger();
    return;
  }
  zoneListe.append(h('p', { class: 'chargement' }, 'Chargement…'));
  try {
    await chargerTout();
    dessiner();
  } catch (e) {
    vider(zoneListe);
    zoneListe.append(h('p', { class: 'vide' }, 'Impossible de charger les équipements. Vérifie ta connexion.'));
    message(e.message, 'erreur');
  }
}
