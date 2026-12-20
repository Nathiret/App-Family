// =============================================================
//  OUTILS D'AFFICHAGE COMMUNS
// =============================================================
//  h()        : fabrique un élément de page (bouton, titre, etc.)
//  vider()    : efface le contenu d'une zone
//  message()  : petit message temporaire en bas de l'écran
//  compteur() : petit réglage « − 2 + » (ex. nombre de personnes)
//  icone()    : petite icône au trait (menu, maison, cloche, chevron)
//
//  Sécurité : le texte est toujours inséré comme du texte simple
//  (jamais comme du code HTML), ce qui empêche qu'un contenu saisi
//  dans l'app puisse exécuter quoi que ce soit.
// =============================================================

/**
 * Crée un élément.
 * Exemple : h('button', { class: 'bouton', onclick: () => ... }, 'Valider')
 */
export function h(balise, attributs = {}, ...enfants) {
  const el = document.createElement(balise);
  for (const [cle, valeur] of Object.entries(attributs || {})) {
    if (valeur === null || valeur === undefined || valeur === false) continue;
    if (cle.startsWith('on') && typeof valeur === 'function') {
      el.addEventListener(cle.slice(2), valeur);
    } else if (cle === 'class') {
      el.className = valeur;
    } else if (valeur === true) {
      el.setAttribute(cle, '');
    } else {
      el.setAttribute(cle, String(valeur));
    }
  }
  for (const enfant of enfants.flat()) {
    if (enfant === null || enfant === undefined || enfant === false) continue;
    el.append(enfant instanceof Node ? enfant : document.createTextNode(String(enfant)));
  }
  return el;
}

export function vider(zone) {
  while (zone.firstChild) zone.removeChild(zone.firstChild);
}

/**
 * Petite icône au trait (24 px) qui prend la couleur du texte.
 * Noms possibles : 'menu', 'maison', 'cloche', 'chevron'.
 */
const TRACES = {
  menu: 'M4 7h16M4 12h16M4 17h16',
  maison: 'M4 11.5 12 4.5l8 7M6.5 10v9.5h11V10M10 19.5v-5h4v5',
  cloche: 'M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0',
  chevron: 'M9 6l6 6-6 6',
};
export function icone(nom, taille = 24) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  const reglages = {
    viewBox: '0 0 24 24', width: taille, height: taille, fill: 'none', stroke: 'currentColor',
    'stroke-width': '1.8', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
  };
  for (const [cle, valeur] of Object.entries(reglages)) svg.setAttribute(cle, String(valeur));
  const trace = document.createElementNS(NS, 'path');
  trace.setAttribute('d', TRACES[nom] || '');
  svg.append(trace);
  return svg;
}

let minuteurMessage = null;
export function message(texte, type = 'info') {
  const zone = document.getElementById('message');
  if (!zone) return;
  zone.textContent = texte;
  zone.className = `message visible ${type}`;
  clearTimeout(minuteurMessage);
  minuteurMessage = setTimeout(() => { zone.className = 'message'; }, 3500);
}

/**
 * Petit réglage « − valeur + ».
 * Exemple : const c = compteur({ valeur: 2, min: 1, max: 50, onChange: (v) => … });
 *           zone.append(c.el);  …  c.valeur  (valeur actuelle)
 */
export function compteur({ valeur, min = 1, max = 99, onChange = null, etiquette = '' }) {
  let v = valeur;
  const affichage = h('span', { class: 'compteur-valeur', 'aria-live': 'polite' }, String(v));
  const moins = h('button', { type: 'button', class: 'compteur-bouton', 'aria-label': `Moins ${etiquette}`.trim() }, '−');
  const plus = h('button', { type: 'button', class: 'compteur-bouton', 'aria-label': `Plus ${etiquette}`.trim() }, '+');
  function regler(n) {
    v = Math.min(max, Math.max(min, Number(n) || min));
    affichage.textContent = String(v);
    moins.disabled = v <= min;
    plus.disabled = v >= max;
  }
  moins.addEventListener('click', () => { regler(v - 1); if (onChange) onChange(v); });
  plus.addEventListener('click', () => { regler(v + 1); if (onChange) onChange(v); });
  regler(v);
  return {
    el: h('div', { class: 'compteur' }, moins, affichage, plus),
    get valeur() { return v; },
    regler,
  };
}
