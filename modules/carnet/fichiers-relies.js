// =============================================================
//  CARNET DE MAISON — FICHIERS RELIÉS
// =============================================================
//  Section « Fichiers » d'une fiche (équipement ou intervention)
//  et écran « Choisir dans Infos pratiques ».
//  Ce sont des fichiers d'Infos pratiques : « + Ajouter un
//  fichier » en envoie un nouveau ou en choisit un déjà rangé.
//  « Détacher » enlève seulement le lien : le fichier reste.
//
//  « lien » décrit la fiche : { id, nom, colonne: 'equipement_id'
//  ou 'intervention_id', adresse: 'carnet/…', categorieFichier }.
//  Un fichier n'a qu'un seul lien.
// =============================================================

import { h, vider } from '../../core/ui.js';
import { ligneGlissable, fermerLigneOuverte } from '../../core/glisser.js';
import { aller, titreSection, avecPoints, correspond } from '../infos/commun.js';
import {
  CATEGORIES as CATEGORIES_FICHIERS, categorie as categorieFichier, lireDocuments, oublierDocuments, lienCarnet,
  dateLongue, genreTexte, poids, trier, texteRecherche,
} from '../infos/fichiers.js';
import { nbsp, remplirVignettes } from './module.js';


// =============================================================
//  SECTION « FICHIERS » D'UNE FICHE
// =============================================================
/** Renvoie { element, lire } : lire() (re)charge les fichiers reliés. */
export function sectionFichiers({ supabase, message }, lien, aide) {
  const element = h('section', { class: 'ip-section carnet-fichiers' });
  let fichiers = null;         // null = pas encore lus
  let choixOuvert = false;     // « Nouveau fichier | Choisir… » visible ?

  function dessiner() {
    fermerLigneOuverte();
    vider(element);
    element.append(titreSection('Fichiers', Array.isArray(fichiers) ? fichiers.length : 0));
    if (fichiers === null) {
      element.append(h('p', { class: 'petit centre' }, 'Chargement…'));
    } else if (fichiers === 'erreur') {
      element.append(h('p', { class: 'petit centre' }, 'Impossible de lire les fichiers. Vérifie ta connexion.'));
    } else if (fichiers.length) {
      const aRemplir = [];
      element.append(h('ul', { class: 'glisse-liste' }, fichiers.map((d) => ligneGlissable({
        classe: 'ip-ligne',
        contenu: [
          ...contenuDocument(d, aRemplir),
          h('span', { class: 'ip-fleche', 'aria-hidden': 'true' }, '›'),
        ],
        actions: [{ texte: 'Détacher', onclick: () => detacher(d) }],
        onAppui: () => aller(`${lien.adresse}/fichiers/${d.id}`),
      }))));
      requestAnimationFrame(() => remplirVignettes(supabase, aRemplir));
    } else {
      element.append(h('p', { class: 'petit carnet-aucun-fichier' }, aide));
    }
    element.append(choixOuvert
      ? h('div', { class: 'carnet-choix' },
        h('button', { type: 'button', class: 'bouton', onclick: () => aller(`${lien.adresse}/fichiers/nouveau`) },
          h('span', { 'aria-hidden': 'true' }, '📎'), 'Nouveau fichier'),
        h('button', { type: 'button', class: 'bouton', onclick: () => aller(`${lien.adresse}/fichiers/choisir`) },
          h('span', { 'aria-hidden': 'true' }, '📇'), 'Choisir dans Infos pratiques'))
      : h('button', {
        type: 'button', class: 'bouton large carnet-ajouter',
        onclick: () => { choixOuvert = true; dessiner(); },
      }, '+ Ajouter un fichier'));
  }

  async function detacher(d) {
    const { error } = await supabase.from('documents').update({ [lien.colonne]: null }).eq('id', d.id);
    if (error) return message(`Impossible de détacher : ${error.message}`, 'erreur');
    if (Array.isArray(fichiers)) fichiers = fichiers.filter((x) => x.id !== d.id);
    oublierDocuments();
    dessiner();
    message(`«${nbsp}${d.titre}${nbsp}» détaché (il reste dans Infos pratiques)`, 'succes');
  }

  async function lire() {
    try {
      fichiers = (await lireDocuments(supabase, lien.id, lien.colonne)).sort(trier);
    } catch (err) {
      console.warn('Carnet de maison : fichiers indisponibles', err);
      if (!Array.isArray(fichiers)) fichiers = 'erreur';
    }
    dessiner();
  }

  dessiner();
  return { element, lire };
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
//  ÉCRAN — CHOISIR DANS INFOS PRATIQUES
// =============================================================
export async function afficherChoix(zone, contexte, lien) {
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
  const boutonAnnuler = h('button', { type: 'button', class: 'bouton', onclick: () => { if (!enCours) aller(lien.adresse, true); } }, 'Annuler');
  const boutonRelier = h('button', { type: 'button', class: 'bouton principal', disabled: true, onclick: relier }, 'Relier');
  zone.append(h('div', { class: 'ip-formulaire' },
    h('a', {
      class: 'ip-retour', href: `#/${lien.adresse}`,
      onclick: (ev) => { ev.preventDefault(); boutonAnnuler.click(); },
    }, `‹ ${lien.nom}`),
    h('h2', { class: 'ip-formulaire-titre' }, 'Choisir dans Infos pratiques'),
    champ, zoneListe,
    h('div', { class: 'ip-barre-bas' }, boutonAnnuler, boutonRelier)));

  const estRelie = (d) => Boolean(d.equipement_id || d.intervention_id);
  const lienActuel = (d) => { const l = lienCarnet(d); return l ? `🔧 ${l.nom}` : '🔧 Carnet de maison'; };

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
          if (estRelie(d) && !confirm(`«${nbsp}${d.titre}${nbsp}» est déjà relié à ${lienActuel(d)}.\nUn fichier n’a qu’un seul lien${nbsp}: le relier plutôt à «${nbsp}${lien.nom}${nbsp}»${nbsp}?`)) return;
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
      .update({ equipement_id: null, intervention_id: null, [lien.colonne]: lien.id }).in('id', [...choisis]);
    if (error) {
      enCours = false;
      boutonAnnuler.disabled = false;
      majBouton();
      message(`Impossible de relier : ${error.message}`, 'erreur');
      return;
    }
    oublierDocuments();
    message(choisis.size > 1 ? `${choisis.size} fichiers reliés ✅` : 'Fichier relié ✅', 'succes');
    aller(lien.adresse, true);
  }

  try {
    documents = (await lireDocuments(supabase)).filter((d) => d[lien.colonne] !== lien.id);
    champ.hidden = !documents.length;
    dessiner();
  } catch (err) {
    zoneListe.replaceChildren(h('p', { class: 'vide' }, 'Impossible de charger les documents. Vérifie ta connexion.'));
    message(err.message, 'erreur');
  }
}
