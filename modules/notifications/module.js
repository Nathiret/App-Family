// =============================================================
//  MODULE « NOTIFICATIONS » (refonte R6)
// =============================================================
//  Pas d'écran à lui : il sert seulement d'adresse.
//   - #/notifications        → ouvre le panneau 🔔 (sur le tableau
//                              de bord).
//   - #/notifications/<id>   → adresse utilisée quand on touche une
//                              alerte : la notification est marquée
//                              lue, puis la bonne page s'ouvre.
//  Le panneau lui-même est dans core/notifications.js.
//  Ce module n'apparaît pas dans le menu (menu: false).
// =============================================================

import { h, vider, message } from '../../core/ui.js';
import { lireNotification, noterOuverte, ouvrirNotifications } from '../../core/notifications.js';

const PAGE_PAR_DEFAUT = '#/accueil';

function remplacerAdresse(adresse) {
  location.replace(`${location.pathname}${location.search}${adresse}`);
}

export default {
  id: 'notifications',
  nom: 'Notifications',
  icone: '🔔',
  ordre: 98,
  menu: false,

  async afficher(zone) {
    const [, id] = location.hash.replace(/^#\/?/, '').split('/');
    if (!id) {
      // Le panneau s'ouvre une fois arrivé sur le tableau de bord
      // (un changement d'adresse referme le panneau).
      window.addEventListener('hashchange', () => ouvrirNotifications(), { once: true });
      remplacerAdresse(PAGE_PAR_DEFAUT);
      return;
    }
    noterOuverte(location.hash);
    vider(zone);
    zone.append(h('p', { class: 'chargement' }, 'Ouverture…'));
    let lien = null;
    try {
      lien = await lireNotification(id);
    } catch (e) {
      console.warn('Notification : ouverture impossible', e);
      message('Notification indisponible. Vérifie ta connexion.', 'erreur');
      remplacerAdresse(PAGE_PAR_DEFAUT);
      return;
    }
    if (!lien) message('Cette notification n’existe plus.');
    remplacerAdresse(lien || PAGE_PAR_DEFAUT);
  },
};
