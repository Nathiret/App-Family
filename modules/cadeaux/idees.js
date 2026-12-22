// =============================================================
//  CADEAUX — LA LISTE DES IDÉES
// =============================================================
//  « Par personne » ou « Par occasion », avec le total de chaque
//  groupe. Les idées pour l'autre adulte sont repliées à chaque
//  ouverture : la ligne « toucher pour voir » est TOUJOURS là,
//  qu'il y ait des idées ou non (sinon ce serait un indice).
// =============================================================

import { h } from '../../core/ui.js';
import { ligneGlissable, fermerLigneOuverte } from '../../core/glisser.js';
import { aller, barreRecherche, correspond, avecPoints } from '../infos/commun.js';
import {
  etat, suivre, barreOnglets, enteteDepliable, nbsp, personneDe, pourMoi, estSurprise, autresAdultes, nomsAutres,
  rondPersonne, occasion, nomOccasion, OCCASIONS, enCentimes, aUnPrix, euros, prixDe, texteErreur,
} from './commun.js';

const CLE_VUE = 'cadeaux-vue';   // vue choisie, gardée sur ce téléphone
const lireVue = () => { try { return localStorage.getItem(CLE_VUE) === 'occasion' ? 'occasion' : 'personne'; } catch (e) { return 'personne'; } };
let vue = lireVue();

/** Change le statut ; renvoie vrai si c'est enregistré. */
export async function changerStatut(contexte, idee, statut) {
  const { data, error } = await contexte.supabase.from('cadeaux').update({ statut }).eq('id', idee.id).select('id');
  if (error || !data.length) {
    contexte.message(error ? texteErreur(error) : 'Cette idée n’est plus disponible.', 'erreur');
    return false;
  }
  const actuelle = etat.idees.find((x) => x.id === idee.id);
  if (actuelle) actuelle.statut = statut;
  contexte.message({ idee: 'Remis en idée', achete: 'Acheté ✅', offert: 'Offert 🎁' }[statut], 'succes');
  return true;
}

/** Supprime une idée ou annule une réservation, après confirmation. */
export async function supprimerIdee(contexte, idee) {
  const question = idee.souhait_id
    ? `Annuler la réservation de «${nbsp}${idee.titre}${nbsp}»${nbsp}? L’idée, son prix et ses notes seront supprimés.`
    : `Supprimer l’idée «${nbsp}${idee.titre}${nbsp}»${nbsp}?`;
  if (!confirm(question)) return false;
  const { error } = await contexte.supabase.from('cadeaux').delete().eq('id', idee.id);
  if (error) { contexte.message(texteErreur(error), 'erreur'); return false; }
  etat.idees = etat.idees.filter((x) => x.id !== idee.id);
  contexte.message(idee.souhait_id ? 'Réservation annulée' : 'Idée supprimée', 'succes');
  return true;
}

/** « Prévu 180 € · déjà acheté 75 € · 2 sans prix » */
function texteTotal(liste) {
  const somme = (l) => l.filter(aUnPrix).reduce((t, x) => t + enCentimes(x.prix), 0);
  const avec = liste.filter(aUnPrix);
  const achetes = avec.filter((x) => x.statut !== 'idee');
  const sans = liste.length - avec.length;
  return [
    avec.length ? `Prévu ${euros(somme(avec))}`.replace(' ', nbsp) : null,
    achetes.length ? `déjà acheté${nbsp}${euros(somme(achetes))}` : null,
    sans ? `${sans}${nbsp}sans prix` : null,
  ].filter(Boolean).join(' · ');
}

const cleOccasion = (x) => `${occasion(x.occasion).id}|${x.annee || ''}`;
const ORDRE_ANNEE = ['anniversaire', 'fete-parents', 'naissance', 'saint-nicolas', 'noel'];   // dans une même année
function parOccasion(liste) {
  const groupes = new Map();
  for (const x of liste) {
    const c = cleOccasion(x);
    if (!groupes.has(c)) groupes.set(c, []);
    groupes.get(c).push(x);
  }
  const rang = (x) => {
    const id = occasion(x.occasion).id;
    const i = ORDRE_ANNEE.indexOf(id);
    return (x.annee || 9999) * 100 + (i >= 0 ? i : 50 + OCCASIONS.findIndex((o) => o.id === id));
  };
  return [...groupes.values()].sort((a, b) => rang(a[0]) - rang(b[0]));
}

/** Sépare ce qui est terminé : occasion entièrement offerte (ou idée offerte sans année). */
function separer(liste) {
  const enCours = [];
  const offerts = [];
  for (const groupe of parOccasion(liste)) {
    const tousOfferts = groupe.every((x) => x.statut === 'offert');
    for (const x of groupe) ((x.annee ? tousOfferts : x.statut === 'offert') ? offerts : enCours).push(x);
  }
  return { enCours, offerts };
}

const ORDRE_STATUT = { idee: 0, achete: 1, offert: 2 };
const trier = (liste) => [...liste].sort((a, b) => ORDRE_STATUT[a.statut] - ORDRE_STATUT[b.statut] || (a.cree_le < b.cree_le ? 1 : -1));


export async function afficherIdees(zone, contexte) {
  let zoneListe = null;
  let boutonsVue = [];
  const revenir = etat.defilement;
  etat.defilement = 0;
  const partir = (adresse) => { etat.defilement = window.scrollY; aller(adresse); };

  const recherche = barreRecherche({
    placeholder: 'Rechercher une idée…',
    valeur: etat.recherche,
    etiquettePlus: 'Nouvelle idée',
    onRecherche: (v) => { etat.recherche = v; dessinerListe(); },
    onPlus: () => partir('cadeaux/idees/nouveau'),
  });

  await suivre(zone, contexte, (racine) => {
    if (!zoneListe) {
      const bouton = (id, texte) => h('button', {
        type: 'button', class: 'ip-puce', 'data-vue': id,
        onclick: () => {
          vue = id;
          try { localStorage.setItem(CLE_VUE, id); } catch (e) { /* sans importance */ }
          dessinerListe();
        },
      }, texte);
      boutonsVue = [bouton('personne', 'Par personne'), bouton('occasion', 'Par occasion')];
      zoneListe = h('div', { class: 'ip-liste' });
      racine.replaceChildren(barreOnglets('idees', aller), recherche.element,
        h('div', { class: 'ip-puces', role: 'group', 'aria-label': 'Présentation' }, boutonsVue), zoneListe);
      dessinerListe();
      if (revenir) requestAnimationFrame(() => window.scrollTo(0, revenir));
      return;
    }
    dessinerListe();
  });

  function dessinerListe() {
    if (!zoneListe) return;
    fermerLigneOuverte();
    for (const b of boutonsVue) {
      b.classList.toggle('actif', b.dataset.vue === vue);
      b.setAttribute('aria-pressed', b.dataset.vue === vue ? 'true' : 'false');
    }
    const cherche = etat.recherche.trim();
    const correspondent = (x) => correspond([x.titre, x.notes, personneDe(x).nom, nomOccasion(x)].join(' '), cherche);
    const avecAutre = autresAdultes().length > 0;
    const repliees = avecAutre && !etat.surprises;

    const montrees = etat.idees.filter((x) => pourMoi(x) && correspondent(x));
    // Repliées : les surprises sont absentes de TOUT (listes, totaux, recherche).
    const affichables = etat.idees.filter((x) => !pourMoi(x) && !(repliees && estSurprise(x)));
    const separees = separer(affichables);        // calculé avant la recherche
    const enCours = separees.enCours.filter(correspondent);
    const offerts = separees.offerts.filter(correspondent);
    const morceaux = [];

    if (vue === 'occasion') {
      for (const g of parOccasion(enCours)) morceaux.push(section(nomOccasion(g[0]), g, 'personne', repliees && !cherche));
    } else {
      for (const p of etat.personnes) {
        if (p.moi || p.genre === 'adulte') continue;
        const siennes = enCours.filter((x) => personneDe(x).id === p.id);
        if (siennes.length) morceaux.push(section(p.nom, siennes, 'occasion'));
      }
      if (avecAutre && etat.surprises) {
        for (const p of autresAdultes()) {
          const siennes = enCours.filter((x) => x.membre_id === p.id);
          if (siennes.length) morceaux.push(section(p.nom, siennes, 'occasion'));
          else morceaux.push(h('section', { class: 'ip-section' }, h('h3', { class: 'ip-section-titre' }, p.nom),
            h('p', { class: 'petit cd-aucune' }, cherche ? 'Aucune idée ne correspond.' : `Aucune idée en cours pour ${p.nom}.`)));
        }
      }
    }

    if (!morceaux.length) {
      if (cherche) {
        morceaux.push(h('p', { class: 'vide ip-aucun' }, `Aucune idée ${repliees ? 'affichée ' : ''}ne correspond à «${nbsp}${cherche}${nbsp}».`));
      } else {
        // Texte neutre : vrai aussi quand il n'y a que des surprises repliées.
        morceaux.push(h('div', { class: 'carte ip-vide' },
          h('p', { class: 'ip-vide-titre' }, 'Une idée de cadeau en tête ?'),
          h('p', { class: 'petit' }, 'Touche + pour la noter avant de l’oublier.')));
      }
    }

    if (avecAutre) morceaux.push(ligneSurprises(repliees));
    if (montrees.length) {
      morceaux.push(h('section', { class: 'ip-section' },
        entete('Pour toi', montrees.length, 'On te montre ces idées'),
        h('ul', { class: 'glisse-liste' }, trier(montrees).map((x) => ligneIdee(x, 'occasion')))));
    }
    if (offerts.length) {
      const ouvert = etat.offertsOuverts || Boolean(cherche);
      morceaux.push(h('section', { class: 'ip-section' },
        enteteDepliable('Offerts', offerts.length, ouvert, () => { etat.offertsOuverts = !ouvert; dessinerListe(); }),
        ouvert ? parOccasion(offerts).reverse().map((g) => section(nomOccasion(g[0]), g, 'personne', false, true)) : null));
    }

    morceaux.push(h('a', { class: 'cd-lien-personnes', href: '#/cadeaux/personnes' }, '👥 Gérer la liste des personnes ›'));
    if (affichables.length) {
      morceaux.push(h('p', { class: 'petit centre ip-astuce' },
        'Astuce : fais glisser une idée vers la gauche pour la passer en «\u00a0Acheté\u00a0», la modifier ou la supprimer.'));
    }
    zoneListe.replaceChildren(...morceaux);
  }

  function entete(titre, nombre, total, horsSurprises = false) {
    return h('div', { class: 'cd-entete' },
      h('div', { class: 'cd-entete-ligne' },
        h('h3', { class: 'ip-section-titre' }, titre, h('span', { class: 'ip-section-nombre' }, String(nombre))),
        horsSurprises ? h('span', { class: 'cd-hors' }, 'hors surprises') : null),
      total ? h('p', { class: 'cd-total' }, total) : null);
  }
  function section(titre, liste, detail, horsSurprises = false, offerts = false) {
    const total = offerts
      ? texteTotal(liste).replace(/^Prévu/, 'Total').replace(/ · déjà acheté[^·]*/, '').trim()
      : texteTotal(liste);
    return h('section', { class: 'ip-section' }, entete(titre, liste.length, total, horsSurprises),
      h('ul', { class: 'glisse-liste' }, trier(liste).map((x) => ligneIdee(x, detail))));
  }

  /** Toujours affichée, avec le même texte qu'il y ait des idées ou non. */
  function ligneSurprises(repliees) {
    return h('button', {
      type: 'button', class: 'carte cd-surprises', 'aria-expanded': repliees ? 'false' : 'true',
      onclick: () => { etat.surprises = repliees; dessinerListe(); },
    },
    h('span', { class: 'ip-rond', 'aria-hidden': 'true' }, repliees ? '🙈' : '🙉'),
    h('span', { class: 'ip-texte' },
      h('span', { class: 'cd-surprises-nom' }, nomsAutres()),
      h('span', { class: 'ip-details' }, repliees ? 'Toucher pour voir' : 'Toucher pour masquer')));
  }

  function ligneIdee(x, detail) {
    const p = personneDe(x);
    const lecture = pourMoi(x);
    const souhait = x.souhait_id ? etat.souhaits.find((s) => s.id === x.souhait_id) : null;
    const suivant = { idee: ['Acheté', 'achete'], achete: ['Offert', 'offert'] }[x.statut];
    const details = avecPoints([
      detail === 'personne' ? p.nom : `${occasion(x.occasion).nom}${x.annee ? ` ${x.annee}` : ''}`,
      prixDe(x),
      x.souhait_id ? 'souhait réservé' : null,
      souhait && souhait.recu_le && x.statut !== 'offert' ? 'déjà reçu' : null,
      x.visible && !lecture ? `montrée à ${p.nom}` : null,
    ]);
    const statut = x.statut === 'idee' ? null
      : h('span', { class: `cd-statut ${x.statut}` }, x.statut === 'achete' ? 'Acheté' : 'Offert');
    return ligneGlissable({
      classe: 'ip-ligne cd-ligne',
      contenu: [
        detail === 'personne' ? rondPersonne(p) : h('span', { class: 'ip-rond', 'aria-hidden': 'true' }, occasion(x.occasion).icone),
        h('span', { class: 'ip-texte' }, h('span', { class: 'ip-nom' }, x.titre), h('span', { class: 'ip-details' }, details)),
        statut,
        h('span', { class: 'ip-fleche', 'aria-hidden': 'true' }, '›'),
      ],
      actions: lecture ? [] : [
        suivant ? { texte: suivant[0], classe: 'cd-action-statut', onclick: async () => { if (await changerStatut(contexte, x, suivant[1])) dessinerListe(); } } : null,
        { texte: 'Modifier', onclick: () => partir(`cadeaux/idees/${x.id}/modifier`) },
        { texte: x.souhait_id ? 'Annuler' : 'Supprimer', classe: 'supprimer', onclick: async () => { if (await supprimerIdee(contexte, x)) dessinerListe(); } },
      ].filter(Boolean),
      onAppui: () => partir(`cadeaux/idees/${x.id}`),
    });
  }
}
