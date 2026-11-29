// =============================================================
//  OUTILS D'AFFICHAGE COMMUNS
// =============================================================
//  h()        : fabrique un élément de page (bouton, titre, etc.)
//  vider()    : efface le contenu d'une zone
//  message()  : petit message temporaire en bas de l'écran
//  compteur() : petit réglage « − 2 + » (ex. nombre de personnes)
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
