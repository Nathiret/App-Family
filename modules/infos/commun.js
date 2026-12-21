// =============================================================
//  INFOS PRATIQUES — PETITS OUTILS PARTAGÉS
// =============================================================
//  Utilisés par module.js (Contacts) et memos.js (Infos : mémos
//  et Wi-Fi) : onglets du haut, recherche sans accents, en-tête
//  « ‹ Retour … Modifier », champ de recherche avec bouton « + ».
//  Rien à régler ici : les réglages sont en haut de module.js et
//  de memos.js.
// =============================================================

import { h } from '../../core/ui.js';

// Les trois onglets du haut (l'ordre = l'ordre à l'écran).
export const ONGLETS = [
  { id: 'contacts', nom: 'Contacts' },
  { id: 'memos', nom: 'Infos' },
  { id: 'fichiers', nom: 'Fichiers' },
];

// Rappel affiché dans les formulaires (cahier des charges 6.8).
export const RAPPEL_SECURITE = 'Pas de codes d’alarme ou de digicode, ni de pièces d’identité ou de données bancaires ici.';

const CLE_ONGLET = 'infos-onglet';   // dernier onglet ouvert, gardé sur ce téléphone

export function dernierOnglet() {
  try {
    const v = localStorage.getItem(CLE_ONGLET);
    return ONGLETS.some((o) => o.id === v) ? v : 'contacts';
  } catch (e) { return 'contacts'; }
}
export function noterOnglet(id) {
  try { localStorage.setItem(CLE_ONGLET, id); } catch (e) { /* sans importance */ }
}

export function chargerStyle() {
  if (document.querySelector('link[data-module="infos"]')) return;
  document.head.append(h('link', { rel: 'stylesheet', href: 'modules/infos/style.css', 'data-module': 'infos' }));
}

export function aller(chemin, remplacer = false) {
  if (remplacer) location.replace(`#/${chemin}`);
  else location.hash = `#/${chemin}`;
}

/** Barre d'onglets « Contacts | Infos | Fichiers » (avec un nombre facultatif). */
export function barreOnglets(actif, nombres = {}) {
  return h('div', { class: 'ip-onglets', role: 'tablist', 'aria-label': 'Infos pratiques' },
    ONGLETS.map((o) => h('button', {
      type: 'button',
      role: 'tab',
      class: `ip-onglet${o.id === actif ? ' actif' : ''}`,
      'aria-selected': o.id === actif ? 'true' : 'false',
      onclick: () => { if (o.id !== actif) { noterOnglet(o.id); aller(`infos/${o.id}`, true); } },
    }, o.nom, nombres[o.id] ? h('span', { class: 'ip-onglet-nombre' }, String(nombres[o.id])) : null)));
}

/** Texte comparable : minuscules, sans accents, espaces réduits. */
export function sansAccents(texte) {
  return String(texte || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Vrai si tous les mots cherchés sont dans le texte (sans accents). */
export function correspond(texteComplet, recherche) {
  const mots = sansAccents(recherche).split(' ').filter(Boolean);
  if (!mots.length) return true;
  const t = sansAccents(texteComplet);
  return mots.every((m) => t.includes(m));
}

/** Champ de recherche + bouton « + » (même dessin que les autres sections). */
export function barreRecherche({ placeholder, valeur, onRecherche, onPlus, etiquettePlus }) {
  const champ = h('input', {
    type: 'search', class: 'ip-recherche', autocomplete: 'off', enterkeyhint: 'search',
    placeholder, 'aria-label': placeholder,
  });
  champ.value = valeur || '';
  champ.addEventListener('input', () => onRecherche(champ.value));
  champ.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); champ.blur(); } });
  const plus = h('button', { type: 'button', class: 'bouton principal ip-plus', 'aria-label': etiquettePlus, onclick: onPlus });
  return { element: h('div', { class: 'ip-ajout' }, champ, plus), champ };
}

/** En-tête d'une fiche : « ‹ Contacts » à gauche, « Modifier » à droite. */
export function enteteFiche(texteRetour, cheminRetour, cheminModifier) {
  return h('div', { class: 'ip-fiche-haut' },
    h('a', { class: 'ip-retour', href: `#/${cheminRetour}` }, `‹ ${texteRetour}`),
    cheminModifier
      ? h('a', { class: 'ip-modifier', href: `#/${cheminModifier}`, onclick: (ev) => { ev.preventDefault(); aller(cheminModifier, true); } }, 'Modifier')
      : null);
}

/** Petite ligne « titre de section » + nombre. */
export function titreSection(texte, nombre, classe = '') {
  return h('h3', { class: `ip-section-titre ${classe}`.trim() }, texte,
    nombre ? h('span', { class: 'ip-section-nombre' }, String(nombre)) : null);
}

/** Zone de texte qui grandit avec son contenu. */
export function ajusterTexte(champ) {
  if (!champ.offsetParent) return;   // cachée : on attend qu'elle soit visible
  champ.style.height = 'auto';
  champ.style.height = `${champ.scrollHeight + 2}px`;
}
export function texteGrandissant(attributs, valeur) {
  const champ = h('textarea', attributs);
  champ.value = valeur || '';
  champ.addEventListener('input', () => ajusterTexte(champ));
  requestAnimationFrame(() => ajusterTexte(champ));
  return champ;
}

/** Copie un texte ; renvoie vrai si c'est fait. */
export async function copier(texte) {
  try {
    await navigator.clipboard.writeText(texte);
    return true;
  } catch (e) {
    return false;
  }
}

/** Puces de catégories (passent à la ligne). */
export function pucesCategories(categories, choisie, onChoix) {
  const zone = h('div', { class: 'ip-categories', role: 'group', 'aria-label': 'Catégorie' });
  function dessiner(id) {
    zone.replaceChildren(...categories.map((c) => h('button', {
      type: 'button',
      class: `ip-puce${c.id === id ? ' actif' : ''}`,
      'aria-pressed': c.id === id ? 'true' : 'false',
      onclick: () => { dessiner(c.id); onChoix(c.id); },
    }, `${c.icone} ${c.nom}`)));
  }
  dessiner(choisie);
  return zone;
}

/** Interrupteur (même dessin que la page 🔔 Alertes). */
export function interrupteur(texte, actif, onChange) {
  const bouton = h('button', {
    type: 'button', role: 'switch', class: 'ip-interrupteur',
    'aria-checked': actif ? 'true' : 'false', 'aria-label': texte,
  });
  const ligne = h('div', { class: 'ip-ligne-interrupteur' }, h('span', {}, texte), bouton);
  bouton.addEventListener('click', () => {
    const v = bouton.getAttribute('aria-checked') !== 'true';
    bouton.setAttribute('aria-checked', v ? 'true' : 'false');
    onChange(v);
  });
  return ligne;
}

/** Ajoute des « · » entre des morceaux de détails. */
export function avecPoints(morceaux) {
  const res = [];
  morceaux.filter(Boolean).forEach((m, i) => { if (i) res.push(' · '); res.push(m); });
  return res;
}
