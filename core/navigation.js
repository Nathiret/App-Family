// =============================================================
//  NAVIGATION ET CHARGEMENT DES MODULES
// =============================================================
//  - Lit la liste du registre (/modules/registre.js)
//  - Charge chaque module ; si un module a une erreur, il est
//    simplement ignoré et les autres continuent de fonctionner.
//  - Construit le menu et affiche le bon écran selon l'adresse
//    (ex. …/#/accueil).
// =============================================================

import { MODULES_ACTIFS } from '../modules/registre.js';
import { h, vider } from './ui.js';

let modules = [];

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

// Titre de l'en-tête : petite bulle avec l'icône dessinée du module
// (champ « icone_svg » de son module.js, s'il en a une) + son nom.
function afficherTitre(zoneTitre, m) {
  vider(zoneTitre);
  if (m.icone_svg) {
    zoneTitre.append(
      h('span', { class: 'titre-bulle', 'aria-hidden': 'true' },
        h('img', { src: m.icone_svg, alt: '', width: 24, height: 24 }))
    );
  }
  zoneTitre.append(h('span', {}, m.nom));
}

export function construireMenu(zoneMenu, fermerMenu) {
  vider(zoneMenu);
  // Le tableau de bord et Mon compte ont leur place à part (haut et bas du menu).
  for (const m of modules) {
    if (m.id === 'accueil' || m.id === 'compte') continue;
    zoneMenu.append(
      h('a', { href: `#/${m.id}`, class: 'menu-lien', 'data-id': m.id, onclick: fermerMenu },
        h('span', { class: 'menu-icone', 'aria-hidden': 'true' },
          m.icone_svg ? h('img', { src: m.icone_svg, alt: '', width: 30, height: 30 }) : (m.icone || '•')),
        h('span', {}, m.nom)
      )
    );
  }
}

export function demarrerNavigation({ zoneEcran, zoneTitre, zoneMenu, zoneEntete, contexte }) {
  async function afficher() {
    const m = moduleDepuisAdresse();
    if (!m) {
      vider(zoneEcran);
      zoneEcran.append(h('p', { class: 'vide' }, 'Aucun module actif.'));
      return;
    }
    afficherTitre(zoneTitre, m);
    // Le style des pages peut s'adapter au module affiché (ex. fond du tableau de bord).
    document.documentElement.dataset.module = m.id;
    // Sur le tableau de bord, pas de bouton « maison » (on y est déjà).
    zoneEntete.classList.toggle('entete-accueil', m.id === 'accueil');
    for (const lien of zoneMenu.closest('.tiroir').querySelectorAll('[data-id]')) {
      lien.classList.toggle('actif', lien.dataset.id === m.id);
    }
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
  afficher();
}
