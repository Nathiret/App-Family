// =============================================================
//  CADEAUX — RÉGLAGES, DONNÉES ET PETITS OUTILS PARTAGÉS
// =============================================================
//  Utilisé par tous les écrans du module (idees.js, idee.js,
//  souhaits.js, personnes.js).
//
//  LA RÈGLE « SURPRISE » est appliquée par la base
//  (supabase/15-cadeaux.sql) : une idée cachée n'arrive JAMAIS sur
//  le téléphone de la personne concernée. L'écran ajoute une
//  protection contre un regard par-dessus l'épaule : les idées
//  pour l'autre adulte sont repliées à chaque ouverture.
// =============================================================

import { h } from '../../core/ui.js';
import { avatar } from '../../core/avatar.js';
import { chargerStyle as chargerStyleInfos, sansAccents } from '../infos/commun.js';


// -------------------------------------------------------------
//  RÉGLAGES
// -------------------------------------------------------------
//  OCCASIONS : tu peux changer le NOM, l'ICÔNE et l'ordre des
//  lignes. Ne change PAS l'« id » d'une occasion existante (ses
//  idées passeraient dans « Autre »). Pour en ajouter une : copie
//  une ligne et donne-lui un nouvel id (minuscules, sans espace ni
//  accent, tirets permis).
// -------------------------------------------------------------
export const OCCASIONS = [
  { id: 'anniversaire',  icone: '🎂', nom: 'Anniversaire' },
  { id: 'noel',          icone: '🎄', nom: 'Noël' },
  { id: 'saint-nicolas', icone: '🎅', nom: 'Saint-Nicolas' },
  { id: 'naissance',     icone: '👶', nom: 'Naissance' },
  { id: 'fete-parents',  icone: '💐', nom: 'Fête des mères / pères' },
  { id: 'autre',         icone: '🎁', nom: 'Autre' },
];

export const STATUTS = [
  { id: 'idee',   nom: 'Idée' },
  { id: 'achete', nom: 'Acheté' },
  { id: 'offert', nom: 'Offert' },
];

const PRIX_MAX = 9999999999;   // en centimes (limite de la base)

const COLONNES_IDEE = 'id, personne_id, membre_id, enfant_id, titre, occasion, annee, lien, prix, statut, notes, '
  + 'visible, souhait_id, cree_par, cree_le';
const COLONNES_SOUHAIT = 'id, membre_id, enfant_id, titre, lien, prix, notes, recu_le, cree_le';


// -------------------------------------------------------------
//  Données gardées en mémoire entre deux écrans
// -------------------------------------------------------------
export const etat = {
  charge: false,
  moi: null,              // numéro de la personne connectée
  personnes: [],          // adultes, enfants puis liste libre
  idees: [],
  souhaits: [],
  recherche: '',
  surprises: false,       // idées pour l'autre adulte dépliées ? (jamais gardé)
  offertsOuverts: false,
  recusOuverts: false,
  liste: 'moi',           // liste de souhaits affichée
  brouillon: null,        // idée « pour moi » transformée en souhait
  defilement: 0,
};

/** Relit tout le module dans la base (seulement ce que j'ai le droit de voir). */
export async function charger(contexte) {
  const { supabase, utilisateur } = contexte;
  const [m, e, p, s, c] = await Promise.all([
    supabase.from('membres').select('user_id, prenom_affiche, avatar'),
    supabase.from('enfants').select('id, prenom, naissance, a_naitre, ordre, avatar'),
    supabase.from('personnes_cadeaux').select('id, nom'),
    supabase.from('souhaits').select(COLONNES_SOUHAIT).order('cree_le', { ascending: false }),
    supabase.from('cadeaux').select(COLONNES_IDEE).order('cree_le', { ascending: false }),
  ]);
  for (const r of [m, e, p, s, c]) if (r.error) throw r.error;

  const moi = utilisateur.id;
  const adultes = [...m.data].sort((a, b) => (b.user_id === moi) - (a.user_id === moi)).map((x) => ({
    genre: 'adulte', colonne: 'membre_id', id: x.user_id, nom: x.prenom_affiche || 'Sans prénom', avatar: x.avatar, moi: x.user_id === moi,
  }));
  const enfants = [...e.data].sort((a, b) => (a.ordre - b.ordre) || a.prenom.localeCompare(b.prenom, 'fr')).map((x) => ({
    genre: 'enfant', colonne: 'enfant_id', id: x.id, nom: x.prenom, avatar: x.avatar, naissance: x.naissance, a_naitre: x.a_naitre, moi: false,
  }));
  const libres = [...p.data].sort((a, b) => a.nom.localeCompare(b.nom, 'fr', { sensitivity: 'base' })).map((x) => ({
    genre: 'libre', colonne: 'personne_id', id: x.id, nom: x.nom, moi: false,
  }));
  etat.moi = moi;
  etat.personnes = [...adultes, ...enfants, ...libres];
  etat.personnes.forEach((x, i) => { x.rang = i; });
  etat.souhaits = s.data;
  etat.idees = c.data;
  etat.charge = true;
}


// -------------------------------------------------------------
//  Personnes
// -------------------------------------------------------------
export const nbsp = '\u00a0';
export const idPersonne = (x) => x.membre_id || x.enfant_id || x.personne_id;
export const trouverPersonne = (id) => etat.personnes.find((p) => p.id === id) || null;
export const personneDe = (x) => trouverPersonne(idPersonne(x))
  || { genre: 'libre', id: idPersonne(x), nom: 'Personne supprimée', moi: false };
/** Idée qu'on me montre (je la lis, je ne la change pas). */
export const pourMoi = (idee) => idee.membre_id === etat.moi;
/** Idée pour un autre adulte du foyer : une surprise. */
export const estSurprise = (idee) => Boolean(idee.membre_id) && idee.membre_id !== etat.moi;
export const autresAdultes = () => etat.personnes.filter((p) => p.genre === 'adulte' && !p.moi);
/** « Charlotte » (ou « Charlotte et Paul » s'il y a plus de deux adultes). */
export const nomsAutres = () => autresAdultes().map((p) => p.nom).join(' et ');
export const prenomDe = (userId) => (userId === etat.moi ? 'toi' : (trouverPersonne(userId) || { nom: 'l’autre parent' }).nom);

/** Colonnes « pour qui » à enregistrer (une seule est remplie). */
export function colonnesPersonne(p) {
  return { personne_id: null, membre_id: null, enfant_id: null, [p.colonne]: p.id };
}

/** Rond de la personne : son avatar, ou son initiale (liste libre). */
export function rondPersonne(p, taille = 36) {
  if (p.genre !== 'libre') return avatar({ ...p, prenom: p.nom }, taille, p.rang || 0);
  return h('span', { class: 'ip-rond cd-initiale', 'aria-hidden': 'true' }, ([...p.nom][0] || '?').toUpperCase());
}


// -------------------------------------------------------------
//  Occasions et années
// -------------------------------------------------------------
export const occasion = (id) => OCCASIONS.find((o) => o.id === id) || OCCASIONS[OCCASIONS.length - 1];
export const nomOccasion = (x) => {
  const o = occasion(x.occasion);
  return `${o.icone} ${o.nom}${x.annee ? ` ${x.annee}` : ''}`;
};

const deux = (n) => String(n).padStart(2, '0');
export function aujourdhui() {
  const d = new Date();
  return `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`;
}

/** Jour de l'occasion dans l'année (« 12-25 »), ou null s'il n'est pas connu. */
function jourOccasion(id, personne, annee) {
  if (id === 'noel') return '12-25';
  if (id === 'saint-nicolas') return '12-06';
  if (id === 'fete-parents') {
    // Belgique : fête des pères = 2e dimanche de juin (la dernière des deux).
    const premier = new Date(annee, 5, 1).getDay();
    return `06-${deux(((7 - premier) % 7) + 8)}`;
  }
  if (id === 'anniversaire' && personne && personne.naissance) return personne.naissance.slice(5);
  return null;
}

/** Année proposée d'office : la prochaine fois que l'occasion arrive. */
export function anneeProposee(id, personne) {
  if (id === 'autre') return null;
  const auj = aujourdhui();
  const annee = Number(auj.slice(0, 4));
  if (id === 'naissance' && personne && personne.naissance) return Number(personne.naissance.slice(0, 4));
  // Un enfant ne fête pas d'anniversaire l'année de sa naissance.
  if (id === 'anniversaire' && personne && personne.naissance && Number(personne.naissance.slice(0, 4)) >= annee) {
    return Number(personne.naissance.slice(0, 4)) + 1;
  }
  const jour = jourOccasion(id, personne, annee);
  if (jour) return `${annee}-${jour}` >= auj ? annee : annee + 1;
  return Number(auj.slice(5, 7)) >= 11 ? annee + 1 : annee;   // date inconnue : en fin d'année, la suivante
}

/** Prochaine occasion probable pour cette personne. */
export function occasionProposee(personne) {
  if (!personne) return 'noel';
  const auj = aujourdhui();
  if (personne.a_naitre || (personne.naissance && personne.naissance > auj)) return 'naissance';   // pas encore né(e)
  const possibles = ['noel'];
  if (personne.genre === 'enfant') possibles.push('saint-nicolas');
  if (personne.naissance) possibles.push('anniversaire');
  const date = (id) => {
    const a = anneeProposee(id, personne);
    return `${a}-${jourOccasion(id, personne, a)}`;
  };
  return possibles.sort((a, b) => (date(a) < date(b) ? -1 : 1))[0];
}

/** Puces « occasion » + « année ». choix = { occasion, annee } est tenu à jour. */
export function choixOccasion(choix, { anneeChoisie = false, onChange = () => {} } = {}) {
  let personne = null;
  let anneeFixee = anneeChoisie;       // l'année touchée à la main n'est plus changée
  let occasionFixee = anneeChoisie;
  const zoneOccasions = h('div', { class: 'ip-categories', role: 'group', 'aria-label': 'Occasion' });
  const zoneAnnees = h('div', { class: 'ip-categories', role: 'group', 'aria-label': 'Année' });
  const puce = (texte, actif, onclick) => h('button', {
    type: 'button', class: `ip-puce${actif ? ' actif' : ''}`, 'aria-pressed': actif ? 'true' : 'false', onclick,
  }, texte);

  function dessiner() {
    zoneOccasions.replaceChildren(...OCCASIONS.map((o) => puce(`${o.icone} ${o.nom}`, o.id === occasion(choix.occasion).id, () => {
      choix.occasion = o.id;
      occasionFixee = true;
      if (!anneeFixee) choix.annee = anneeProposee(o.id, personne);
      dessiner();
      onChange();
    })));
    const cetteAnnee = Number(aujourdhui().slice(0, 4));
    const annees = [...new Set([cetteAnnee, cetteAnnee + 1, choix.annee].filter(Boolean))].sort();
    zoneAnnees.replaceChildren(...[...annees, null].map((a) => puce(a ? String(a) : 'Sans année', a === (choix.annee || null), () => {
      choix.annee = a;
      anneeFixee = true;
      dessiner();
      onChange();
    })));
  }
  /** La personne change : on propose sa prochaine occasion (sauf choix fait à la main). */
  function pour(p) {
    personne = p;
    if (!occasionFixee) choix.occasion = occasionProposee(p);
    if (!anneeFixee) choix.annee = anneeProposee(choix.occasion, p);
    dessiner();
  }
  dessiner();
  return { zoneOccasions, zoneAnnees, pour };
}


// -------------------------------------------------------------
//  Prix et liens
// -------------------------------------------------------------
export const enCentimes = (prix) => Math.round(Number(prix) * 100);
export const aUnPrix = (x) => x.prix !== null && x.prix !== undefined;

/** 18000 → « 180 € » ; 4990 → « 49,90 € » */
export function euros(centimes) {
  const [entier, decimales] = (centimes / 100).toFixed(2).split('.');
  const milliers = entier.replace(/\B(?=(\d{3})+(?!\d))/g, nbsp);
  return `${milliers}${decimales === '00' ? '' : `,${decimales}`}${nbsp}€`;
}
export const prixDe = (x) => (aUnPrix(x) ? euros(enCentimes(x.prix)) : null);

/** Texte du champ prix → centimes (null si vide, NaN si illisible). */
export function lirePrix(texte) {
  const propre = String(texte || '').replace(/[\s\u00a0\u202f€]/g, '').replace(',', '.');
  if (!propre) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(propre)) return NaN;
  const centimes = Math.round(parseFloat(propre) * 100);
  return centimes > PRIX_MAX ? NaN : centimes;
}
export const textePrix = (x) => {
  if (!aUnPrix(x)) return '';
  const c = enCentimes(x.prix);
  return c % 100 === 0 ? String(c / 100) : (c / 100).toFixed(2).replace('.', ',');
};

/**
 * Lien collé → lien propre ('' si vide, null si illisible).
 * « Super vélo https://… » (partage iPhone) → le lien seul ;
 * « www.magasin.be/velo » → « https://www.magasin.be/velo ».
 */
export function lireLien(texte) {
  const brut = String(texte || '').trim();
  if (!brut) return '';
  const trouve = brut.match(/https?:\/\/\S+/i);
  const lien = trouve ? trouve[0] : `https://${brut}`;
  if (/\s/.test(lien) || lien.length > 1000) return null;
  try {
    const u = new URL(lien);
    return /^https?:$/.test(u.protocol) && /\.[a-z0-9-]{2,}$/i.test(u.hostname) && !u.username ? lien : null;
  } catch (e) { return null; }
}
export function siteDe(lien) {
  try { return new URL(lien).hostname.replace(/^www\./, ''); } catch (e) { return ''; }
}


// -------------------------------------------------------------
//  Morceaux d'écran communs
// -------------------------------------------------------------
const ONGLETS = [{ id: 'idees', nom: 'Idées' }, { id: 'souhaits', nom: 'Souhaits' }];
const CLE_ONGLET = 'cadeaux-onglet';   // dernier onglet ouvert, gardé sur ce téléphone
export function dernierOnglet() {
  try { return localStorage.getItem(CLE_ONGLET) === 'souhaits' ? 'souhaits' : 'idees'; } catch (e) { return 'idees'; }
}
export function barreOnglets(actif, aller) {
  try { localStorage.setItem(CLE_ONGLET, actif); } catch (e) { /* sans importance */ }
  return h('div', { class: 'ip-onglets cd-onglets', role: 'tablist', 'aria-label': 'Cadeaux' },
    ONGLETS.map((o) => h('button', {
      type: 'button', role: 'tab', class: `ip-onglet${o.id === actif ? ' actif' : ''}`,
      'aria-selected': o.id === actif ? 'true' : 'false',
      onclick: () => { if (o.id !== actif) { etat.defilement = 0; aller(`cadeaux/${o.id}`, true); } },
    }, o.nom)));
}

/** En-tête qui se déplie : « › OFFERTS 4 ». */
export function enteteDepliable(texte, nombre, ouvert, onclick) {
  return h('button', {
    type: 'button', class: 'cd-depliable', 'aria-expanded': ouvert ? 'true' : 'false', onclick,
  },
  h('span', { class: 'cd-depliable-fleche', 'aria-hidden': 'true' }, '›'),
  h('span', { class: 'ip-section-titre' }, texte, nombre ? h('span', { class: 'ip-section-nombre' }, String(nombre)) : null));
}

/** Champ de texte sur une ligne, au style des formulaires. */
export function champTexte(attributs, valeur) {
  const champ = h('input', { type: 'text', autocomplete: 'off', enterkeyhint: 'done', ...attributs });
  champ.value = valeur || '';
  champ.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); champ.blur(); } });
  champ.addEventListener('input', () => champ.classList.remove('ip-champ-erreur'));
  return champ;
}
/** Champ « lien » : le lien corrigé s'affiche dès qu'on quitte le champ. */
export function champLien(id, valeur) {
  const champ = champTexte({
    id, maxlength: 2000, inputmode: 'url', autocapitalize: 'off', spellcheck: 'false', placeholder: 'Facultatif : colle l’adresse du site',
  }, valeur);
  champ.addEventListener('blur', () => { const l = lireLien(champ.value); if (l !== null) champ.value = l; });
  return champ;
}

/** Lignes Prix, Lien et Notes d'une fiche (carte, ou null si tout est vide). */
export function carteDetails(x) {
  const lignes = [
    aUnPrix(x) ? h('div', { class: 'ip-detail-ligne' }, h('div', { class: 'ip-detail-lien' },
      h('span', { class: 'ip-detail-nom' }, 'Prix estimé'), h('span', { class: 'ip-detail-valeur' }, prixDe(x)))) : null,
    x.lien ? h('div', { class: 'ip-detail-ligne' },
      h('a', { class: 'ip-detail-lien', href: x.lien, target: '_blank', rel: 'noopener noreferrer' },
        h('span', { class: 'ip-detail-nom' }, 'Lien'), h('span', { class: 'ip-detail-valeur ip-detail-tel' }, siteDe(x.lien))),
      h('span', { class: 'ip-fleche', 'aria-hidden': 'true' }, '›')) : null,
    x.notes ? h('div', { class: 'ip-detail-bloc' },
      h('span', { class: 'ip-detail-nom' }, 'Notes'), h('p', { class: 'ip-texte-long' }, x.notes)) : null,
  ].filter(Boolean);
  return lignes.length ? h('section', { class: 'carte ip-details-carte' }, lignes) : null;
}

export function introuvable(zone, texte, adresse) {
  zone.replaceChildren(h('div', { class: 'carte' }, h('p', {}, texte), h('a', { class: 'bouton large', href: `#/${adresse}` }, '‹ Retour')));
}

/** Message lisible pour une erreur de la base. */
export function texteErreur(error) {
  if (error.code === '23505') return 'Ce souhait est déjà réservé.';
  if (error.code === 'P0001') return error.message;   // déjà en français (15-cadeaux.sql)
  if (/failed to fetch|network|load failed/i.test(error.message || '')) return 'Pas de connexion internet.';
  return `Impossible d’enregistrer : ${error.message}`;
}

/** Panneau qui monte du bas. Renvoie la fonction qui le ferme. */
export function ouvrirPanneau(titre, contenu) {
  const voile = h('div', { class: 'cd-voile', onclick: () => fermer() });
  const haut = h('div', { class: 'cd-panneau-haut' },
    h('div', { class: 'cd-panneau-poignee', 'aria-hidden': 'true' }), h('h3', { class: 'cd-panneau-titre' }, titre));
  const panneau = h('div', { class: 'cd-panneau', role: 'dialog', 'aria-modal': 'true', 'aria-label': titre }, haut, contenu);
  let ferme = false;
  const echap = (ev) => { if (ev.key === 'Escape') fermer(); };
  function fermer() {
    if (ferme) return;
    ferme = true;
    document.removeEventListener('keydown', echap);
    window.removeEventListener('hashchange', fermer);
    panneau.classList.remove('ouvert');
    voile.classList.remove('ouvert');
    setTimeout(() => { panneau.remove(); voile.remove(); }, 250);
  }
  // Glisser le haut vers le bas = fermer.
  let depart = null;
  let decalage = 0;
  haut.addEventListener('pointerdown', (ev) => {
    depart = ev.clientY; decalage = 0;
    try { haut.setPointerCapture(ev.pointerId); } catch (e) { /* sans importance */ }
    panneau.classList.add('glisse');
  });
  haut.addEventListener('pointermove', (ev) => {
    if (depart === null) return;
    decalage = Math.max(0, ev.clientY - depart);
    panneau.style.transform = `translateY(${decalage}px)`;
  });
  const fin = () => {
    if (depart === null) return;
    depart = null;
    panneau.classList.remove('glisse');
    panneau.style.transform = '';
    if (decalage > 80) fermer();
  };
  haut.addEventListener('pointerup', fin);
  haut.addEventListener('pointercancel', fin);
  document.addEventListener('keydown', echap);
  window.addEventListener('hashchange', fermer);
  document.body.append(voile, panneau);
  requestAnimationFrame(() => requestAnimationFrame(() => { voile.classList.add('ouvert'); panneau.classList.add('ouvert'); }));
  return fermer;
}

export function chargerStyle() {
  chargerStyleInfos();   // dessins communs avec Infos pratiques (classes ip-…)
  if (document.querySelector('link[data-module="cadeaux"]')) return;
  document.head.append(h('link', { rel: 'stylesheet', href: 'modules/cadeaux/style.css', 'data-module': 'cadeaux' }));
}

export const memeNom = (a, b) => sansAccents(a) === sansAccents(b);


// -------------------------------------------------------------
//  Un écran : affichage tout de suite, relecture, synchro
// -------------------------------------------------------------
let arreterPrecedent = null;
export function arreterEcran() { if (arreterPrecedent) arreterPrecedent(); }

/**
 * Affiche un écran qui se redessine quand les données changent
 * (autre téléphone, retour dans l'app).
 */
export async function suivre(zone, contexte, dessiner) {
  const { supabase, message } = contexte;
  const racine = h('div', { class: 'cd-ecran' });
  zone.append(racine);
  let minuteur = null;
  let arrete = false;

  const redessiner = () => { if (!arrete && racine.isConnected) dessiner(racine); };
  async function relire() {
    try {
      await charger(contexte);
      redessiner();
    } catch (e) { console.error('Cadeaux : rechargement impossible', e); }
  }
  const bientot = () => { clearTimeout(minuteur); minuteur = setTimeout(relire, 300); };
  const visibilite = () => {
    if (document.visibilityState === 'visible') return bientot();
    // L'app passe derrière : les surprises se replient tout de suite.
    if (etat.surprises) { etat.surprises = false; redessiner(); }
  };

  const canal = supabase.channel('cadeaux');
  for (const table of ['cadeaux', 'souhaits', 'personnes_cadeaux']) {
    canal.on('postgres_changes', { event: '*', schema: 'public', table }, bientot);
  }
  canal.subscribe((e) => {
    if (e === 'CHANNEL_ERROR' || e === 'TIMED_OUT') console.warn('Cadeaux : synchro en direct indisponible', e);
  });
  document.addEventListener('visibilitychange', visibilite);
  function arreter() {
    if (arrete) return;
    arrete = true;
    clearTimeout(minuteur);
    supabase.removeChannel(canal);
    document.removeEventListener('visibilitychange', visibilite);
    window.removeEventListener('hashchange', arreter);
    if (arreterPrecedent === arreter) arreterPrecedent = null;
  }
  window.addEventListener('hashchange', arreter);
  arreterPrecedent = arreter;

  if (etat.charge) {
    redessiner();
    relire();
    return;
  }
  racine.append(h('p', { class: 'chargement' }, 'Chargement…'));
  try {
    await charger(contexte);
    redessiner();
  } catch (e) {
    console.error(e);
    racine.replaceChildren(h('p', { class: 'vide' }, 'Impossible de charger les cadeaux. Vérifie ta connexion.'));
    message(texteErreur(e), 'erreur');
  }
}

// On quitte la section : les surprises se replient.
window.addEventListener('hashchange', () => {
  if (!/^#\/?cadeaux(\/|$)/.test(location.hash)) etat.surprises = false;
});
