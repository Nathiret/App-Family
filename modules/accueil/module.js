// =============================================================
//  MODULE « ACCUEIL »
// =============================================================
//  Page d'accueil provisoire. Elle sera remplacée plus tard par
//  le Tableau de bord (étape 9 du cahier des charges).
//
//  Ce module sert aussi d'EXEMPLE pour créer les suivants :
//  chaque module est un dossier contenant un fichier module.js
//  qui décrit : id, nom, icône, ordre, et la fonction afficher().
//
//  Les textes affichés sont écrits directement ici : pour en
//  changer un, cherche la phrase dans ce fichier et modifie-la.
// =============================================================

import { h } from '../../core/ui.js';

export default {
  id: 'accueil',       // nom technique (= nom du dossier)
  nom: 'Tableau de bord',   // nom affiché dans le menu et en haut de l'écran
  icone: '🏡',         // icône affichée dans le menu
  ordre: 1,            // position dans le menu (1 = en haut)

  async afficher(zone, contexte) {
    const prenom = contexte.membre.prenom_affiche || '';

    zone.append(
      h('section', { class: 'bienvenue' },
        h('h2', {}, prenom ? `Bonjour ${prenom} 👋` : 'Bonjour 👋'),
        h('p', { class: 'doux' }, contexte.foyer ? `Foyer : ${contexte.foyer.nom}` : '')
      )
    );

    // Raccourcis vers les autres modules (construits automatiquement)
    const autres = contexte.modules.filter((m) => m.id !== 'accueil');
    if (autres.length) {
      zone.append(
        h('div', { class: 'tuiles' },
          autres.map((m) =>
            h('a', { class: 'tuile', href: `#/${m.id}` },
              h('span', { class: 'tuile-icone', 'aria-hidden': 'true' }, m.icone || '•'),
              h('span', {}, m.nom)
            )
          )
        )
      );
    }

    zone.append(
      h('div', { class: 'carte' },
        h('h3', {}, "L'app est prête 🎉"),
        h('p', {}, 'Les prochaines sections (courses, repas, recettes, tâches…) apparaîtront ici au fur et à mesure.')
      )
    );
  },
};
