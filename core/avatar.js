// =============================================================
//  AVATARS (ronds avec l'initiale)
// =============================================================
//  avatar(personne, taille, rang) fabrique le petit rond d'une
//  personne : { prenom, avatar? }.
//
//  Version PROVISOIRE (étape R3a) : une couleur douce + l'initiale
//  du prénom. À l'étape R3e, cette même fonction dessinera le vrai
//  avatar (champ « avatar » de la personne) : les écrans qui
//  l'utilisent n'auront rien à changer.
//
//  Les prénoms viennent de la base, jamais du code.
// =============================================================

import { h } from './ui.js';

// Fonds doux, pris dans l'ordre selon le rang de la personne.
const FONDS = ['#CFE0F0', '#F3D3CF', '#D6E7CC', '#F7E6B8', '#E3DAF0'];

export function avatar(personne, taille = 34, rang = 0) {
  const prenom = (personne && personne.prenom) || '';
  const initiale = ([...prenom][0] || '?').toUpperCase();
  const el = h('span', { class: 'avatar', 'aria-hidden': 'true' }, initiale);
  el.style.width = `${taille}px`;
  el.style.height = `${taille}px`;
  el.style.fontSize = `${Math.round(taille * 0.42)}px`;
  el.style.background = FONDS[rang % FONDS.length];
  // Forme réglée ici aussi (pas seulement dans core/style.css) : le rond
  // reste rond même si le téléphone garde une ancienne version du style.
  el.style.display = 'inline-flex';
  el.style.alignItems = 'center';
  el.style.justifyContent = 'center';
  el.style.borderRadius = '50%';
  el.style.flex = 'none';
  el.style.lineHeight = '1';
  return el;
}
