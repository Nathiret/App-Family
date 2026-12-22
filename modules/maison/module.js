// =============================================================
//  MODULE « MAISON ET INFOS »
// =============================================================
//  Page radiale (même style que le tableau de bord, sur le fond
//  des sections) qui regroupe les sections de la maison :
//  Stock / Placards, Infos pratiques, Enfants, Carnet de maison,
//  Listes / Idées (Cadeaux) et Budget commun. Une bulle dont le
//  module est désactivé reste grisée (« Bientôt »).
//  L'« id » d'une bulle est celui de son module (son dossier).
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
  { id: 'stocks',   nom: 'Stock / Placards', x: 195, y: 36,  icone: 'icones/modules/stock.svg', taille: 14 },
  { id: 'infos',    nom: 'Infos pratiques',  x: 58,  y: 166, icone: 'icones/modules/infos.svg', taille: 14 },
  { id: 'enfants',  nom: 'Enfants',          x: 332, y: 166, icone: 'icones/modules/enfants.svg' },
  { id: 'cadeaux',  nom: 'Listes / Idées',   x: 112, y: 354, icone: 'icones/modules/listes.svg', taille: 15 },
  { id: 'carnet',   nom: 'Carnet de maison', x: 282, y: 354, icone: 'icones/modules/travaux.svg', taille: 14 },
  { id: 'budget',   nom: 'Budget commun',    x: 195, y: 500, icone: 'icones/modules/budget.svg', taille: 15 },
];

export default {
  id: 'maison',
  nom: 'Maison et Infos',
  icone: '🏠',
  icone_svg: 'icones/modules/maison.svg',
  ordre: 7,

  async afficher(zone, contexte) {
    const { supabase, utilisateur } = contexte;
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

    // Les pilules se remplissent en même temps.
    const actif = (id) => modules.some((m) => m.id === id);
    await Promise.all([
      // Budget : « 2 à payer » (jamais de montant).
      actif('budget') && (async () => {
        try {
          const { nombreAPayer } = await import('../budget/module.js');
          const n = await nombreAPayer(supabase);
          if (n) ecrirePastille(plan.pastilles.budget, `${n} à payer`, { ton: 'po' });
          else ecrirePastille(plan.pastilles.budget, 'Rien à payer');
        } catch (e) {
          console.error('Maison et Infos : pilule du budget indisponible', e);
        }
      })(),
      // Stock : « 3 à racheter » (orange s'il y a des produits bientôt périmés).
      actif('stocks') && (async () => {
        try {
          const { resumeStock } = await import('../stocks/module.js');
          const { aRacheter, bientotPerimes } = await resumeStock(supabase);
          const pilule = plan.pastilles.stocks;
          if (aRacheter) ecrirePastille(pilule, `${aRacheter} à racheter`, { ton: bientotPerimes ? 'po' : '' });
          else if (bientotPerimes) {
            ecrirePastille(pilule, `${bientotPerimes} bientôt périmé${bientotPerimes > 1 ? 's' : ''}`, { ton: 'po' });
          } else ecrirePastille(pilule, 'Rien à racheter');
        } catch (e) {
          console.error('Maison et Infos : pilule du stock indisponible', e);
        }
      })(),
      // Carnet de maison : « Entretien dans 45 j » (orange à 7 jours ou moins).
      actif('carnet') && (async () => {
        try {
          const { resumeEntretiens } = await import('../carnet/entretiens.js');
          const prochain = await resumeEntretiens(supabase);
          if (prochain) ecrirePastille(plan.pastilles.carnet, prochain.court, { ton: prochain.etat === 'ok' ? '' : 'po' });
          else ecrirePastille(plan.pastilles.carnet, 'Aucun entretien prévu');
        } catch (e) {
          console.error('Maison et Infos : pilule du carnet indisponible', e);
        }
      })(),
      // Enfants : « J-65 » avant la naissance (orange à J-21), puis l'âge du plus jeune.
      actif('enfants') && (async () => {
        try {
          const { resumeEnfants } = await import('../enfants/commun.js');
          const r = await resumeEnfants(supabase);
          ecrirePastille(plan.pastilles.enfants, r ? r.texte : 'À compléter', { ton: r && r.orange ? 'po' : '' });
        } catch (e) {
          console.error('Maison et Infos : pilule des enfants indisponible', e);
        }
      })(),
      // Cadeaux : « 5 idées » (ce qui reste à acheter).
      actif('cadeaux') && (async () => {
        try {
          const { resumeCadeaux } = await import('../cadeaux/module.js');
          const n = await resumeCadeaux(supabase, utilisateur.id);
          ecrirePastille(plan.pastilles.cadeaux, n ? `${n} idée${n > 1 ? 's' : ''}` : 'Aucune idée');
        } catch (e) {
          console.error('Maison et Infos : pilule des cadeaux indisponible', e);
        }
      })(),
    ]);
  },
};
