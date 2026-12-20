// =============================================================
//  PAGE « RADIALE » (tableau de bord, Maison et Infos)
// =============================================================
//  Dessine des bulles rondes autour d'un cercle central, sur un
//  plan de 390 × 660 px (réduit tout seul sur un écran plus
//  étroit), avec le décor « constellation » (cercles, traits,
//  petits points).
//
//  planRadial({ bulles, centre, modules }) renvoie :
//    { element, pastilles: { id: élément }, contours(niveaux), arreter() }
//
//  Chaque bulle : { id, nom, x, y, icone, taille?, pointille?, fondPage? }
//   - x : centre de la bulle ; y : haut du cercle (en px du plan)
//   - une bulle dont le module n'est pas actif est grisée « Bientôt »
//   - taille : taille du nom (16 par défaut)
// =============================================================

import { h, vider } from './ui.js';
import { dessinModule } from './navigation.js';

export const LARGEUR_PLAN = 390;
export const HAUTEUR_PLAN = 660;
const CENTRE = { x: 195, y: 262 };
// Petits points décoratifs : [x, y, rayon]
const POINTS = [[40, 120, 4], [352, 110, 3], [24, 440, 3], [370, 450, 4], [318, 610, 3], [70, 610, 3], [262, 30, 3]];

const NS = 'http://www.w3.org/2000/svg';
function svg(nom, attributs = {}, ...enfants) {
  const el = document.createElementNS(NS, nom);
  for (const [cle, valeur] of Object.entries(attributs)) el.setAttribute(cle, String(valeur));
  for (const enfant of enfants) if (enfant) el.append(enfant);
  return el;
}

function constellation(bulles) {
  return svg('svg', {
    class: 'rd-constellation', 'aria-hidden': 'true', width: LARGEUR_PLAN, height: HAUTEUR_PLAN,
    fill: 'none', stroke: '#E8DACC', 'stroke-width': 1.2,
  },
  svg('circle', { cx: CENTRE.x, cy: CENTRE.y, r: 120 }),
  svg('circle', { cx: CENTRE.x, cy: CENTRE.y, r: 205 }),
  ...bulles.map((b) => svg('line', {
    x1: CENTRE.x, y1: CENTRE.y, x2: b.x, y2: b.y + 42,
    ...(b.pointille ? { 'stroke-dasharray': '4 6' } : {}),
  })),
  ...POINTS.map(([cx, cy, r]) => svg('circle', { cx, cy, r, fill: '#E2D2C2', stroke: 'none' })));
}

/** Écrit le texte d'une pilule. ton : '' (neutre), 'po' (orange), 'pg' (verte). */
export function ecrirePastille(el, texte, { ton = '', fin = '', ligne2 = '' } = {}) {
  vider(el);
  el.className = `rd-pastille${ton ? ` ${ton}` : ''}${ligne2 ? ' deux-lignes' : ''}`;
  const haut = h('span', { class: 'rd-pastille-ligne' }, h('span', { class: 'rd-pastille-texte' }, texte));
  if (fin) haut.append(h('span', { class: 'rd-pastille-fin' }, fin));
  el.append(haut);
  if (ligne2) el.append(h('span', { class: 'rd-pastille-ligne' }, h('span', { class: 'rd-pastille-texte' }, ligne2)));
}

function chargerStyle() {
  if (document.querySelector('link[data-style="radial"]')) return;
  document.head.append(h('link', { rel: 'stylesheet', href: 'core/radial.css', 'data-style': 'radial' }));
}

export function planRadial({ bulles, centre, modules }) {
  chargerStyle();
  const parId = new Map((modules || []).map((m) => [m.id, m]));
  const pastilles = {};
  const cercles = {};
  const interieur = h('div', { class: 'rd-interieur' }, constellation(bulles));

  for (const b of bulles) {
    const m = parId.get(b.id);
    const dessin = m && typeof m.icone_dessin === 'function'
      ? dessinModule(m, 56)
      : h('img', { src: b.icone, alt: '', width: 56, height: 56 });
    const cercle = h('span', { class: `rd-cercle rd-f1${b.fondPage ? ' rd-cercle-page' : ''}` },
      h('span', { class: 'rd-icone' }, dessin));
    const nom = h('span', { class: 'rd-nom' }, b.nom);
    if (b.taille) nom.style.fontSize = `${b.taille}px`;
    const pastille = h('span', { class: 'rd-pastille cache' });
    if (b.largeur) pastille.style.maxWidth = `${b.largeur}px`;
    const bulle = m
      ? h('a', { class: 'rd-bulle', href: `#/${b.id}`, 'aria-label': b.nom }, cercle, nom, pastille)
      : h('div', { class: 'rd-bulle bientot', 'aria-disabled': 'true' }, cercle, nom, pastille);
    if (!m) ecrirePastille(pastille, 'Bientôt');
    bulle.style.left = `${b.x}px`;
    bulle.style.top = `${b.y}px`;
    pastilles[b.id] = pastille;
    cercles[b.id] = cercle;
    interieur.append(bulle);
  }

  interieur.append(h('div', { class: 'rd-centre' },
    h('img', { src: centre.icone, alt: '', width: 62, height: 62 }),
    h('span', { class: 'rd-centre-nom' }, centre.nom)));
  if (centre.enDessous) interieur.append(centre.enDessous);

  const element = h('div', { class: 'rd-plan' }, interieur);

  // Plan réduit sur un écran plus étroit que 390 px.
  function ajuster() {
    const largeur = element.parentElement ? element.parentElement.clientWidth : LARGEUR_PLAN;
    const e = Math.min(1, largeur / LARGEUR_PLAN);
    interieur.style.transform = e < 1 ? `scale(${e})` : '';
    element.style.width = `${Math.round(LARGEUR_PLAN * e)}px`;
    element.style.height = `${Math.round(HAUTEUR_PLAN * e)}px`;
  }
  function auRedimensionnement() {
    if (!element.isConnected) return arreter();
    ajuster();
  }
  function arreter() { window.removeEventListener('resize', auRedimensionnement); }
  window.addEventListener('resize', auRedimensionnement);
  requestAnimationFrame(ajuster);

  /** Contours : { id: 1 | 2 | 3 } (fin, épais, doublé). Bulles actives seulement. */
  function contours(niveaux) {
    for (const [id, cercle] of Object.entries(cercles)) {
      if (!parId.has(id)) continue;
      cercle.classList.remove('rd-f1', 'rd-f2', 'rd-f3');
      cercle.classList.add(`rd-f${niveaux[id] || 1}`);
    }
  }

  return { element, pastilles, contours, ajuster, arreter };
}
