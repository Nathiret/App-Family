// =============================================================
//  ENFANTS — PANNEAU QUI MONTE DU BAS ET PUCES
// =============================================================
//  Partagé par la checklist (checklist.js) et la santé (sante.js).
//  Toucher à côté ou glisser le haut vers le bas = fermer.
// =============================================================

import { h } from '../../core/ui.js';
import { fermerLigneOuverte } from '../../core/glisser.js';

let fermerPanneau = null;

export function ouvrirPanneau(titre, remplir, aLaFermeture) {
  if (fermerPanneau) fermerPanneau();
  fermerLigneOuverte();
  const haut = h('div', { class: 'en-panneau-haut' },
    h('div', { class: 'en-panneau-poignee', 'aria-hidden': 'true' }));
  const voile = h('div', { class: 'en-voile', onclick: () => fermer(true) });
  const panneau = h('div', { class: 'en-panneau', role: 'dialog', 'aria-modal': 'true', 'aria-label': titre }, haut);

  function fermer(garder = false) {
    if (fermerPanneau !== fermer) return;
    fermerPanneau = null;
    document.removeEventListener('keydown', echap);
    window.removeEventListener('hashchange', partir);
    panneau.classList.remove('ouvert');
    voile.classList.remove('ouvert');
    setTimeout(() => { panneau.remove(); voile.remove(); }, 250);
    if (garder && aLaFermeture) aLaFermeture();
  }
  const echap = (ev) => { if (ev.key === 'Escape') fermer(true); };
  const partir = () => fermer(false);
  document.addEventListener('keydown', echap);
  window.addEventListener('hashchange', partir);
  panneau.append(...remplir(fermer).filter(Boolean));

  // Glisser le haut du panneau vers le bas = le fermer.
  let departY = null;
  let decalage = 0;
  haut.addEventListener('pointerdown', (ev) => {
    departY = ev.clientY;
    decalage = 0;
    try { haut.setPointerCapture(ev.pointerId); } catch (e) { /* sans importance */ }
    panneau.classList.add('glisse');
  });
  haut.addEventListener('pointermove', (ev) => {
    if (departY === null) return;
    decalage = Math.max(0, ev.clientY - departY);
    panneau.style.transform = `translateY(${decalage}px)`;
  });
  const fin = () => {
    if (departY === null) return;
    departY = null;
    panneau.classList.remove('glisse');
    panneau.style.transform = '';
    if (decalage > 80) fermer(true);
  };
  haut.addEventListener('pointerup', fin);
  haut.addEventListener('pointercancel', fin);

  document.body.append(voile, panneau);
  fermerPanneau = fermer;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    voile.classList.add('ouvert');
    panneau.classList.add('ouvert');
  }));
}

/** Rangée de puces à choix unique. */
export function puces(choix, depart, onChoix) {
  const zone = h('div', { class: 'en-puces' });
  const dessiner = (valeur) => zone.replaceChildren(...choix.map((c) => h('button', {
    type: 'button',
    class: `en-puce${c.id === valeur ? ' actif' : ''}`,
    'aria-pressed': c.id === valeur ? 'true' : 'false',
    onclick: () => { dessiner(c.id); onChoix(c.id); },
  }, c.nom)));
  dessiner(depart);
  return zone;
}
