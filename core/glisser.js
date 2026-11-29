// =============================================================
//  LIGNES « GLISSER À GAUCHE »
// =============================================================
//  Fabrique une ligne de liste qui, glissée vers la gauche,
//  dévoile des boutons cachés (ex. Modifier / Supprimer), comme
//  dans les apps de l'iPhone. Un simple appui sur la ligne
//  déclenche « onAppui ». Une seule ligne ouverte à la fois.
//
//  Utilisé par les modules Recettes et Repas. Le style est dans
//  core/style.css (section « Lignes glisser à gauche »).
//
//  Exemple :
//    ligneGlissable({
//      contenu: ['Texte de la ligne'],
//      actions: [
//        { texte: 'Modifier', onclick: () => … },
//        { texte: 'Supprimer', classe: 'supprimer', onclick: () => … },
//      ],
//      onAppui: () => …,
//    })
// =============================================================

import { h } from './ui.js';

// Largeur d'un bouton caché, en pixels (doit correspondre à
// « .glisse-action » dans core/style.css).
const LARGEUR_BOUTON = 86;

let ligneOuverte = null;

/** Referme la ligne ouverte. Renvoie vrai si une ligne était ouverte. */
export function fermerLigneOuverte() {
  if (!ligneOuverte) return false;
  const etaitAffichee = ligneOuverte.isConnected;
  ligneOuverte.classList.remove('ouvert');
  ligneOuverte = null;
  return etaitAffichee;
}

export function ligneGlissable({ contenu = [], actions = [], onAppui = null, classe = '' }) {
  const largeur = actions.length * LARGEUR_BOUTON;
  const li = h('li', { class: `glisse-ligne ${classe}`.trim() });
  li.style.setProperty('--largeur-actions', `${largeur}px`);

  const zoneActions = h('div', { class: 'glisse-actions' },
    actions.map((a) =>
      h('button', {
        type: 'button',
        class: `glisse-action ${a.classe || ''}`.trim(),
        onclick: (ev) => {
          ev.stopPropagation();
          fermerLigneOuverte();
          a.onclick();
        },
      }, a.texte)
    )
  );

  let depart = null;          // position du doigt au début du geste
  let horizontal = null;      // le geste est-il un glissement horizontal ?
  let position = 0;           // décalage actuel de la ligne
  let ignorerAppui = false;   // évite l'appui juste après un glissement

  const avant = h('button', {
    type: 'button',
    class: 'glisse-avant',
    onclick: () => {
      if (ignorerAppui) { ignorerAppui = false; return; }
      if (fermerLigneOuverte()) return;   // un appui referme d'abord une ligne ouverte
      if (onAppui) onAppui();
    },
  }, contenu);

  avant.addEventListener('pointerdown', (ev) => {
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    ignorerAppui = false;
    // Toucher une autre ligne referme celle qui était ouverte.
    if (ligneOuverte && ligneOuverte !== li) {
      if (fermerLigneOuverte()) ignorerAppui = true;
    }
    depart = { x: ev.clientX, y: ev.clientY, decalage: li.classList.contains('ouvert') ? -largeur : 0 };
    horizontal = null;
  });

  avant.addEventListener('pointermove', (ev) => {
    if (!depart || !largeur) return;
    const dx = ev.clientX - depart.x;
    const dy = ev.clientY - depart.y;
    if (horizontal === null) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      horizontal = Math.abs(dx) > Math.abs(dy);
      if (!horizontal) { depart = null; return; }   // c'est un défilement vertical
      try { avant.setPointerCapture(ev.pointerId); } catch (e) { /* sans importance */ }
      avant.classList.add('glisse');
    }
    position = Math.min(0, Math.max(-largeur - 24, depart.decalage + dx));
    avant.style.transform = `translateX(${position}px)`;
  });

  function finDuGeste() {
    if (!depart) return;
    if (horizontal) {
      ignorerAppui = true;
      const etaitOuvert = depart.decalage !== 0;
      const ouvrir = etaitOuvert ? position < -largeur + 40 : position < -40;
      avant.classList.remove('glisse');
      avant.style.transform = '';
      li.classList.toggle('ouvert', ouvrir);
      if (ouvrir) ligneOuverte = li;
      else if (ligneOuverte === li) ligneOuverte = null;
    }
    depart = null;
    horizontal = null;
  }
  avant.addEventListener('pointerup', finDuGeste);
  avant.addEventListener('pointercancel', finDuGeste);

  li.append(zoneActions, avant);
  return li;
}
