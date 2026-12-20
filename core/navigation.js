// =============================================================
//  NAVIGATION ET CHARGEMENT DES MODULES
// =============================================================
//  - Lit la liste du registre (/modules/registre.js)
//  - Charge chaque module ; si un module a une erreur, il est
//    simplement ignoré et les autres continuent de fonctionner.
//  - Construit le menu (avec les groupes du registre : ex. Budget
//    commun en retrait sous Maison et Infos) et affiche le bon
//    écran selon l'adresse (ex. …/#/accueil).
//  - Compte, sur ce téléphone, les ouvertures de chaque section
//    (core/usage.js : contours du tableau de bord).
// =============================================================

import { MODULES_ACTIFS, GROUPES } from '../modules/registre.js';
import { h, vider } from './ui.js';
import { noterVisite } from './usage.js';

let modules = [];
let fermerMenuActuel = () => {};

export async function chargerModules() {
  const charges = await Promise.all(
    MODULES_ACTIFS.map(async (dossier) => {
      try {
        const m = (await import(`../modules/${dossier}/module.js`)).default;
        if (!m || !m.id || typeof m.afficher !== 'function') {
          throw new Error('description incomplète (id, nom, afficher)');
        }
        return m;
      } catch (e) {
        console.error(`Module « ${dossier} » ignoré :`, e);
        return null;
      }
    })
  );
  modules = charges.filter(Boolean).sort((a, b) => (a.ordre ?? 99) - (b.ordre ?? 99));
  // Groupe de chaque module (seulement si le groupe lui-même est actif).
  for (const m of modules) {
    const groupe = (GROUPES || {})[m.id];
    m.groupe = groupe && modules.some((x) => x.id === groupe) ? groupe : null;
  }
  return modules;
}

export function listeModules() {
  return modules;
}

export function allerA(idModule) {
  location.hash = `#/${idModule}`;
}

function moduleDepuisAdresse() {
  const id = location.hash.replace(/^#\/?/, '').split('/')[0];
  return modules.find((m) => m.id === id) || modules[0];
}

/**
 * Dessin de l'icône d'un module, à la taille demandée :
 * « icone_dessin() » s'il en fournit un (ex. le calendrier, avec le
 * jour du mois), sinon son fichier « icone_svg ».
 */
export function dessinModule(m, taille) {
  if (typeof m.icone_dessin === 'function') {
    const el = m.icone_dessin();
    el.setAttribute('width', taille);
    el.setAttribute('height', taille);
    return el;
  }
  return h('img', { src: m.icone_svg, alt: '', width: taille, height: taille });
}
const aUneIcone = (m) => Boolean(m.icone_svg || typeof m.icone_dessin === 'function');

// Titre de l'en-tête : petite bulle avec l'icône dessinée du module
// (s'il en a une) + son nom.
function afficherTitre(zoneTitre, m) {
  vider(zoneTitre);
  if (aUneIcone(m)) {
    zoneTitre.append(h('span', { class: 'titre-bulle', 'aria-hidden': 'true' }, dessinModule(m, 24)));
  }
  zoneTitre.append(h('span', {}, m.nom));
}

export function construireMenu(zoneMenu, fermerMenu) {
  fermerMenuActuel = fermerMenu;
  vider(zoneMenu);
  const lien = (m, enfant) => h('a', {
    href: `#/${m.id}`, class: `menu-lien${enfant ? ' menu-enfant' : ''}`, 'data-id': m.id, onclick: fermerMenu,
  },
  h('span', { class: 'menu-icone', 'aria-hidden': 'true' },
    aUneIcone(m) ? dessinModule(m, enfant ? 26 : 30) : (m.icone || '•')),
  h('span', {}, m.nom));

  // Le tableau de bord et Mon compte ont leur place à part (haut et bas du menu).
  for (const m of modules) {
    // (Un module avec « menu: false », ex. Notifications, n'y figure pas.)
    if (m.id === 'accueil' || m.id === 'compte' || m.groupe || m.menu === false) continue;
    zoneMenu.append(lien(m, false));
    // Les modules du groupe, en retrait juste en dessous.
    for (const enfant of modules.filter((x) => x.groupe === m.id)) zoneMenu.append(lien(enfant, true));
  }
}

export function demarrerNavigation({ zoneEcran, zoneTitre, zoneMenu, zoneEntete, contexte }) {
  let precedent = null;

  function marquerActif(m) {
    for (const l of zoneMenu.closest('.tiroir').querySelectorAll('[data-id]')) {
      l.classList.toggle('actif', Boolean(m) && l.dataset.id === m.id);
    }
  }

  async function afficher() {
    const m = moduleDepuisAdresse();
    if (!m) {
      vider(zoneEcran);
      zoneEcran.append(h('p', { class: 'vide' }, 'Aucun module actif.'));
      return;
    }
    // Une ouverture est comptée quand on arrive dans la section
    // (pas à chaque sous-page de la même section).
    if (m.id !== precedent) noterVisite(m.id);
    precedent = m.id;

    afficherTitre(zoneTitre, m);
    // Le style des pages peut s'adapter au module affiché (ex. fond du tableau de bord).
    document.documentElement.dataset.module = m.id;
    // Sur le tableau de bord, pas de bouton « maison » (on y est déjà).
    zoneEntete.classList.toggle('entete-accueil', m.id === 'accueil');
    marquerActif(m);
    vider(zoneEcran);
    try {
      await m.afficher(zoneEcran, contexte);
    } catch (e) {
      console.error(e);
      vider(zoneEcran);
      zoneEcran.append(
        h('div', { class: 'carte erreur' },
          h('p', {}, 'Cette section a rencontré un problème.'),
          h('p', { class: 'petit' }, e.message || String(e))
        )
      );
    }
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', afficher);

  // Au retour au premier plan (par ex. le lendemain), l'icône du
  // calendrier doit montrer le bon jour : on redessine titre et menu.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    const m = moduleDepuisAdresse();
    if (m) afficherTitre(zoneTitre, m);
    construireMenu(zoneMenu, fermerMenuActuel);
    marquerActif(m);
  });
  afficher();
}
