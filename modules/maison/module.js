// =============================================================
//  MODULE « MAISON ET INFOS »
// =============================================================
//  Page radiale (même style que le tableau de bord, sur le fond
//  des sections) qui regroupe les sections de la maison :
//  Budget commun (actif), puis Stock / Placards, Infos pratiques,
//  Enfants, Listes / Idées et Maison / Travaux (« Bientôt » tant
//  que leur module n'existe pas).
//
//  Réglages : la liste BULLES ci-dessous (x = centre de la bulle,
//  y = haut du cercle, en px dans une zone de 390 × 660). Pour
//  qu'une section apparaisse aussi en retrait sous « Maison et
//  Infos » dans le menu, ajoute sa ligne dans GROUPES de
//  modules/registre.js.
// =============================================================

import { h } from '../../core/ui.js';
import { NOM_APP } from '../../core/config.js';
import { planRadial, ecrirePastille } from '../../core/radial.js';
import { niveauxContour } from '../../core/usage.js';

// taille = taille du nom (px) ; largeur = largeur max de la pilule.
const BULLES = [
  { id: 'stock',    nom: 'Stock / Placards', x: 195, y: 36,  icone: 'icones/modules/stock.svg', taille: 14 },
  { id: 'infos',    nom: 'Infos pratiques',  x: 58,  y: 166, icone: 'icones/modules/infos.svg', taille: 14 },
  { id: 'enfants',  nom: 'Enfants',          x: 332, y: 166, icone: 'icones/modules/enfants.svg' },
  { id: 'listes',   nom: 'Listes / Idées',   x: 112, y: 354, icone: 'icones/modules/listes.svg', taille: 15 },
  { id: 'travaux',  nom: 'Maison / Travaux', x: 282, y: 354, icone: 'icones/modules/travaux.svg', taille: 14 },
  { id: 'budget',   nom: 'Budget commun',    x: 195, y: 500, icone: 'icones/modules/budget.svg', taille: 15 },
];

export default {
  id: 'maison',
  nom: 'Maison et Infos',
  icone: '🏠',
  icone_svg: 'icones/modules/maison.svg',
  ordre: 7,

  async afficher(zone, contexte) {
    const { supabase } = contexte;
    const modules = contexte.modules || [];

    const tete = h('section', { class: 'rd-tete' },
      h('h2', {}, 'Maison et Infos'),
      h('div', { class: 'rd-sous rd-sous-famille' }, NOM_APP));

    const plan = planRadial({
      bulles: BULLES,
      modules,
      centre: { icone: 'icones/modules/maison.svg', nom: 'Maison & Infos' },
    });
    plan.contours(niveauxContour(Object.fromEntries(BULLES.map((b) => [b.id, [b.id]]))));

    const racine = h('div', { class: 'rd' }, tete, plan.element);
    zone.append(racine);
    plan.ajuster();

    // Pilule du budget : « 2 à payer » (jamais de montant).
    if (modules.some((m) => m.id === 'budget')) {
      try {
        const { nombreAPayer } = await import('../budget/module.js');
        const n = await nombreAPayer(supabase);
        if (n) ecrirePastille(plan.pastilles.budget, `${n} à payer`, { ton: 'po' });
        else ecrirePastille(plan.pastilles.budget, 'Rien à payer');
      } catch (e) {
        console.error('Maison et Infos : pilule du budget indisponible', e);
      }
    }
  },
};
