// =============================================================
//  AVATARS (petits visages dessinés)
// =============================================================
//  avatar(personne, taille, rang) fabrique le petit rond d'une
//  personne : { prenom, avatar?, naissance?, a_naitre?, genre? }.
//  Le dessin vient du champ « avatar » (colonne de la base, réglée
//  dans Mon compte › Avatars). Sans avatar réglé, un visage simple
//  est dessiné d'après l'âge (adulte / enfant selon la personne).
//
//  Le champ « avatar » est un petit objet :
//    { age, coiffure, cheveux, peau, barbe, lunettes, fond }
//  - age       : 'adulte' | 'ado' | 'enfant' | 'bebe'
//                (absent = calculé d'après la date de naissance)
//  - coiffure  : 'court' | 'long' | 'boucles' | 'couettes' | 'bebe'
//  - cheveux, peau, fond : une couleur de la liste ci-dessous
//  - barbe, lunettes     : true / false
//
//  Les prénoms et les avatars viennent de la base, jamais du code.
//  Pour changer une couleur proposée ou un seuil d'âge, modifie les
//  listes juste en dessous.
// =============================================================

import { h } from './ui.js';

// ---------- Réglages -------------------------------------------

// Seuils pour l'âge calculé d'après la date de naissance.
const BEBE_MOINS_DE_MOIS = 18;     // moins de 18 mois = bébé
const ENFANT_MOINS_DE_ANS = 12;    // jusqu'à 11 ans = enfant
const ADO_MOINS_DE_ANS = 18;       // jusqu'à 17 ans = ado, ensuite adulte

export const CHEVEUX = ['#3B2A20', '#6B4632', '#A8743F', '#C9A262', '#EDD58F', '#C7652F', '#8E8A86'];
// Couleurs du vêtement (réglables séparément du fond).
export const VETEMENTS = ['#7A9CC0', '#E59A8B', '#9DCB8A', '#C8B5E6', '#E0B55A', '#B8A798', '#3F5F82'];
export const PEAUX = ['#F6D9C4', '#EDC3A3', '#D9A47E', '#B57A55', '#7E5238'];
// fond = couleur du rond ; haut = couleur du vêtement qui va avec.
export const FONDS = [
  { fond: '#CFE0F0', haut: '#7A9CC0' },
  { fond: '#F3D3CF', haut: '#E59A8B' },
  { fond: '#D6E7CC', haut: '#9DCB8A' },
  { fond: '#E3DAF0', haut: '#C8B5E6' },
  { fond: '#F7E2B8', haut: '#E0B55A' },
  { fond: '#E9DFD4', haut: '#B8A798' },
];

// Chaque âge a sa propre silhouette : tête (taille, forme), visage (yeux
// plus grands et plus bas chez les petits), corps et cou courts.
//  corps : forme des épaules (sommet = hauteur du haut des épaules) ; cou : largeur ; tete : [x, y, échelle] ;
//  forme : [rayon horizontal, rayon vertical] de la tête ;
//  yeux : [écart, hauteur, rayon] ; joues : [écart, hauteur, rayon] ;
//  bouche : [hauteur, largeur] ; nez : true pour ado et adulte.
export const AGES = [
  {
    id: 'adulte', nom: 'Adulte', sommet: 46,
    corps: 'M9 66c1.5-14 10.5-20 23-20s21.5 6 23 20z', cou: 7, tete: [32, 30, 1],
    forme: [12, 13.4], yeux: [4.2, 30.4, 1.4], joues: [7.4, 34.8, 1.7], bouche: [36.4, 6], nez: true,
  },
  {
    id: 'ado', nom: 'Ado', sommet: 47.5,
    corps: 'M14 68c1.5-14.5 8.5-20.5 18-20.5s16.5 6 18 20.5z', cou: 6.4, tete: [32, 31.5, 0.92],
    forme: [12.3, 12.9], yeux: [4.4, 30.8, 1.55], joues: [7.5, 35, 1.9], bouche: [36.4, 6.2], nez: true,
  },
  {
    id: 'enfant', nom: 'Enfant', sommet: 50,
    corps: 'M18 72c1.5-14 7.5-22 14-22s12.5 8 14 22z', cou: 5.6, tete: [32, 33, 1.14],
    forme: [12.6, 12.4], yeux: [5, 32.2, 1.95], joues: [8.2, 36.4, 2.4], bouche: [37.5, 6.6], nez: false,
  },
  {
    id: 'bebe', nom: 'Bébé', sommet: 52.5,
    corps: 'M21 77c1-15 5-24.5 11-24.5s10 9.500 11 24.500z', cou: 4.6, tete: [32, 34.5, 1.3],
    forme: [13.2, 12.2], yeux: [5.4, 33.4, 2.25], joues: [9, 37.6, 2.8], bouche: [38.6, 5], nez: false,
  },
];

export const COIFFURES = [
  { id: 'court', nom: 'Court' },
  { id: 'rase', nom: 'Rasé' },
  { id: 'carre', nom: 'Carré' },
  { id: 'long', nom: 'Long' },
  { id: 'boucles', nom: 'Bouclés' },
  { id: 'frises', nom: 'Frisés' },
  { id: 'bouclescourts', nom: 'Frisottis' },
  { id: 'couettes', nom: 'Couettes' },
  { id: 'chignon', nom: 'Chignon' },
  { id: 'queue', nom: 'Queue' },
];

const COIFFURE_BEBE = 'bebe';   // un bébé n'a qu'une petite mèche

// ---------- Âge d'après la date de naissance -------------------

export function ageDepuisNaissance(naissance, aujourdhui = new Date()) {
  if (!naissance) return null;
  const [a, m, j] = String(naissance).split('-').map(Number);
  if (!a || !m || !j) return null;
  let mois = (aujourdhui.getFullYear() - a) * 12 + (aujourdhui.getMonth() + 1 - m);
  if (aujourdhui.getDate() < j) mois -= 1;
  if (mois < BEBE_MOINS_DE_MOIS) return 'bebe';
  const ans = Math.floor(mois / 12);
  if (ans < ENFANT_MOINS_DE_ANS) return 'enfant';
  if (ans < ADO_MOINS_DE_ANS) return 'ado';
  return 'adulte';
}

const idsAges = AGES.map((x) => x.id);
const ageValide = (a) => (idsAges.includes(a) ? a : null);

/** Âge dessiné : celui qui est réglé, sinon d'après la naissance, sinon selon le genre. */
export function ageEffectif(personne) {
  const brut = personne && personne.avatar;
  return ageValide(brut && brut.age)
    || (personne && personne.a_naitre ? 'bebe' : null)
    || ageDepuisNaissance(personne && personne.naissance)
    || (personne && personne.genre === 'enfant' ? 'enfant' : 'adulte');
}

/** Vrai si l'âge a été fixé à la main (sinon il suit la date de naissance). */
export function ageFixe(personne) {
  const brut = personne && personne.avatar;
  return Boolean(ageValide(brut && brut.age));
}

// ---------- Réglages complets (valeurs manquantes complétées) --------

/**
 * Renvoie tous les réglages d'une personne, avec des valeurs par défaut
 * pour ce qui n'est pas encore réglé. Les valeurs inconnues sont ignorées.
 */
export function reglagesAvatar(personne, rang = 0) {
  const brut = (personne && personne.avatar && typeof personne.avatar === 'object') ? personne.avatar : {};
  const age = ageEffectif(personne);
  const coiffuresChoisies = COIFFURES.map((c) => c.id);
  const fondDefaut = FONDS[rang % FONDS.length].fond;
  const res = {
    age,
    coiffure: age === 'bebe' ? COIFFURE_BEBE : (coiffuresChoisies.includes(brut.coiffure) ? brut.coiffure : 'court'),
    cheveux: CHEVEUX.includes(brut.cheveux) ? brut.cheveux : CHEVEUX[1],
    peau: PEAUX.includes(brut.peau) ? brut.peau : PEAUX[0],
    barbe: brut.barbe === true && (age === 'adulte' || age === 'ado'),
    lunettes: brut.lunettes === true && age !== 'bebe',
    fond: FONDS.some((f) => f.fond === brut.fond) ? brut.fond : fondDefaut,
  };
  // Vêtement : celui qui est réglé, sinon celui assorti au fond (anciens avatars).
  res.haut = VETEMENTS.includes(brut.haut) ? brut.haut : (FONDS.find((f) => f.fond === res.fond) || FONDS[0]).haut;
  return res;
}

// ---------- Dessin ---------------------------------------------

const NS = 'http://www.w3.org/2000/svg';
function s(balise, attributs = {}, ...enfants) {
  const el = document.createElementNS(NS, balise);
  for (const [cle, valeur] of Object.entries(attributs)) {
    if (valeur !== null && valeur !== undefined && valeur !== false) el.setAttribute(cle, String(valeur));
  }
  for (const e of enfants.flat()) if (e) el.append(e);
  return el;
}

let compteurClip = 0;

const CONTOUR = '#6B4A3A';

// Touffe de cheveux faite de ronds qui fusionnent : les ronds sont dessinés
// une première fois avec le contour, puis une seconde fois sans contour, ce
// qui efface les traits à l'intérieur et ne garde que la silhouette.
function touffe(ronds, couleur) {
  return s('g', {},
    s('g', { stroke: CONTOUR, 'stroke-width': 1.8 }, ronds.map(([x, y, r]) => s('circle', { cx: x, cy: y, r, fill: couleur }))),
    s('g', { stroke: 'none' }, ronds.map(([x, y, r]) => s('circle', { cx: x, cy: y, r, fill: couleur }))));
}

// Ronds des cheveux bouclés : un nuage autour de la tête (fournis en
// fonction du centre de la tête 32, 28).
function ronsFrises() {
  const ronds = [];
  for (let k = 0; k <= 10; k++) {
    const angle = -25 + k * 23;
    const a = (angle * Math.PI) / 180;
    ronds.push([32 + 16.2 * Math.cos(a), 27 - 15.2 * Math.sin(a), 6.2]);
  }
  ronds.push([32, 13.5, 6.4]);
  return ronds;
}

// Boucles courtes : un petit nuage serré, au ras de la tête (symétrique).
function ronsBouclesCourtes() {
  const ronds = [];
  for (let k = 0; k <= 10; k++) {
    const a = ((-10 + k * 20) * Math.PI) / 180;
    ronds.push([32 + 13 * Math.cos(a), 29.5 - 13.4 * Math.sin(a), 4.4]);
  }
  return ronds;
}

function ronsBoucles() {
  const ronds = [];
  for (let angle = -35; angle <= 215; angle += 25) {
    const a = (angle * Math.PI) / 180;
    ronds.push([32 + 13.4 * Math.cos(a), 29 - 13.8 * Math.sin(a), 5.2]);
  }
  ronds.push([19.5, 41, 4.4], [44.5, 41, 4.4]);   // boucles qui descendent sur les côtés
  return ronds;
}

/** Dessine le visage complet (SVG carré, rond) d'après des réglages complets. */
export function dessinAvatar(r) {
  const age = AGES.find((x) => x.id === r.age) || AGES[0];
  const haut = r.haut || (FONDS.find((f) => f.fond === r.fond) || FONDS[0]).haut;
  const [tx, ty, echelle] = age.tete;
  const [rx, ry] = age.forme;
  const idClip = `avatar-clip-${++compteurClip}`;
  const cheveux = r.cheveux;
  const [ecartYeux, hautYeux, rayonYeux] = age.yeux;
  const [ecartJoues, hautJoues, rayonJoues] = age.joues;
  const [hautBouche, largBouche] = age.bouche;
  const demi = largBouche / 2;

  const tete = [];

  // ----- derrière la tête -----
  if (r.coiffure === 'long') {
    tete.push(s('path', { d: 'M17 31c0-11 7-17 15-17s15 6 15 17v16c-3 2-7 2-9 0H26c-2 2-6 2-9 0z', fill: cheveux }));
  } else if (r.coiffure === 'carre') {
    tete.push(s('path', { d: 'M17.2 32c0-11.5 6-18 14.8-18s14.8 6.5 14.8 18c0 4.5 1 8 2.4 10.4-1 .8-2.4 1.2-4.2 1.2H19c-1.8 0-3.2-.4-4.2-1.2 1.4-2.4 2.4-5.9 2.4-10.4z', fill: cheveux }));
  } else if (r.coiffure === 'boucles') {
    tete.push(touffe(ronsBoucles(), cheveux));
  } else if (r.coiffure === 'frises') {
    tete.push(touffe(ronsFrises(), cheveux));
  } else if (r.coiffure === 'bouclescourts') {
    tete.push(touffe(ronsBouclesCourtes(), cheveux));
  } else if (r.coiffure === 'couettes') {
    // couettes accrochées haut sur la tête (de chaque côté, au-dessus des oreilles)
    tete.push(touffe([[16, 23, 5]], cheveux), touffe([[48, 23, 5]], cheveux));
  } else if (r.coiffure === 'chignon') {
    tete.push(touffe([[32, 11.5, 5.6]], cheveux));
  } else if (r.coiffure === 'queue') {
    tete.push(s('path', { d: 'M42 21c8-.5 12.500 5 11.500 13-.7 5.500-3 8.500-5 8 1-3.500.8-7.500-1.500-11-1.500-2.500-3.500-3.500-5-4z', fill: cheveux }));
  }

  // ----- oreilles et visage -----
  tete.push(
    s('circle', { cx: 32 - rx - 0.3, cy: 31.5, r: 2.4, fill: r.peau }),
    s('circle', { cx: 32 + rx + 0.3, cy: 31.5, r: 2.4, fill: r.peau }),
    s('ellipse', { cx: 32, cy: 30, rx, ry, fill: r.peau }));

  // ----- barbe (devant le visage, avec une ouverture pour la bouche) -----
  if (r.barbe) {
    tete.push(
      s('path', { d: 'M19.800 31c.4 10 5.300 17.600 12.200 17.600S43.800 41 44.200 31c-1 3-2.600 5-4.800 6.200-1.800-1.800-4.400-2.700-7.400-2.700s-5.600.9-7.400 2.700C22.400 36 20.800 34 19.800 31z', fill: cheveux }),
      s('ellipse', { cx: 32, cy: hautBouche + 0.8, rx: demi + 1.2, ry: 1.9, fill: r.peau, stroke: 'none' }));
  }

  // ----- cheveux devant -----
  if (r.coiffure === 'court') {
    tete.push(s('path', { d: 'M18.800 30c-.6-10 5.400-16.200 13.200-16.200S45.800 20 45.200 30c-1.500-3.800-3.500-6-5.700-7-3.600 2.200-9.400 2.800-14 1.500-1.400-.4-2.600-1-3.600-1.700-2 1.300-3.100 3.800-3.100 7.200z', fill: cheveux }));
  } else if (r.coiffure === 'rase') {
    tete.push(s('path', { d: 'M19.600 27.500c.4-7 5.600-11.200 12.400-11.200s12 4.200 12.400 11.200c-3-2.700-7.400-3.800-12.400-3.800s-9.400 1.100-12.400 3.800z', fill: cheveux }));
  } else if (r.coiffure === 'carre') {
    tete.push(s('path', { d: 'M19.200 29c-.2-8.200 5-13.300 12.800-13.300s13 5.100 12.800 13.300c-4.500-.4-9-2-12.800-4.800-3.800 2.800-8.300 4.400-12.800 4.800z', fill: cheveux }));
  } else if (r.coiffure === 'long') {
    tete.push(s('path', { d: 'M19 30c1-9 6-14 13-14s12 5 13 14c-5-1-10-4-13-8-3 4-8 7-13 8z', fill: cheveux }));
  } else if (r.coiffure === 'boucles') {
    tete.push(touffe([[26, 21.5, 3.9], [32, 20.5, 4.2], [38, 21.5, 3.9]], cheveux));
  } else if (r.coiffure === 'bouclescourts') {
    tete.push(touffe([[26.5, 21.5, 3.6], [32, 20.6, 3.8], [37.5, 21.5, 3.6]], cheveux));
  } else if (r.coiffure === 'frises') {
    tete.push(touffe([[24.5, 21.5, 4], [32, 20, 4.4], [39.5, 21.5, 4]], cheveux));
  } else if (r.coiffure === 'couettes') {
    tete.push(s('path', { d: 'M19.500 28.500c0-8.500 5.500-13 12.500-13s12.500 4.500 12.500 13c-3-3.500-7.500-5-12.500-5s-9.500 1.500-12.500 5z', fill: cheveux }));
  } else if (r.coiffure === 'chignon' || r.coiffure === 'queue') {
    tete.push(s('path', { d: 'M19.200 29c0-9.500 5.800-14.600 12.800-14.600S44.800 19.500 44.800 29c-3-4-7.400-6.200-12.800-6.200S22.200 25 19.200 29z', fill: cheveux }));
  } else {
    // bébé : une petite mèche
    tete.push(s('path', { d: 'M29 17.500c0-3 3.500-4.500 5.500-2.500', stroke: cheveux, 'stroke-width': 2.600, fill: 'none' }));
  }

  // ----- yeux, nez, joues, bouche -----
  tete.push(
    s('circle', { cx: 32 - ecartYeux, cy: hautYeux, r: rayonYeux, fill: CONTOUR, stroke: 'none' }),
    s('circle', { cx: 32 + ecartYeux, cy: hautYeux, r: rayonYeux, fill: CONTOUR, stroke: 'none' }),
    s('circle', { cx: 32 - ecartJoues, cy: hautJoues, r: rayonJoues, fill: '#F2A795', opacity: 0.5, stroke: 'none' }),
    s('circle', { cx: 32 + ecartJoues, cy: hautJoues, r: rayonJoues, fill: '#F2A795', opacity: 0.5, stroke: 'none' }),
    s('path', { d: `M${32 - demi} ${hautBouche - 1.2}c${largBouche * 0.3} ${2.2} ${largBouche * 0.7} ${2.2} ${largBouche} 0`, 'stroke-width': 1.7, fill: 'none' }));
  if (age.nez) {
    tete.push(s('path', { d: `M32 ${hautYeux + 1.8}c.9 1.100 .6 2.300-.6 2.500`, 'stroke-width': 1.2, fill: 'none', opacity: 0.7 }));
  }

  // ----- lunettes -----
  if (r.lunettes) {
    const rl = age.id === 'enfant' ? 5.2 : 4.6;
    tete.push(s('g', { fill: 'none', stroke: '#3A302A', 'stroke-width': 1.4 },
      s('circle', { cx: 32 - ecartYeux, cy: hautYeux, r: rl }),
      s('circle', { cx: 32 + ecartYeux, cy: hautYeux, r: rl }),
      s('path', { d: `M${32 - ecartYeux + rl} ${hautYeux - 0.3}h${2 * (ecartYeux - rl)}M${32 - ecartYeux - rl} ${hautYeux - 0.5}l-3 -.6M${32 + ecartYeux + rl} ${hautYeux - 0.5}l3 -.6` })));
  }

  // ----- cou : de sous le menton jusqu'aux épaules -----
  const menton = ty + (ry * echelle);              // bas du visage (dans le dessin général)
  const largeurCou = age.cou;
  const hautCou = menton - 3;
  const cou = s('path', {
    d: `M${32 - largeurCou / 2} ${hautCou}V${age.sommet + 1}c${largeurCou * 0.28} 1.4 ${largeurCou * 0.72} 1.4 ${largeurCou} 0V${hautCou}`,
    fill: r.peau,
  });

  return s('svg', {
    viewBox: '0 0 64 64', width: '100%', height: '100%', fill: 'none', stroke: CONTOUR,
    'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
  },
  // Le fond remplit tout le carré (r = 32) : aucun liseré transparent
  // entre le dessin et l'anneau blanc quand les ronds se chevauchent.
  s('defs', {}, s('clipPath', { id: idClip }, s('circle', { cx: 32, cy: 32, r: 32 }))),
  s('circle', { cx: 32, cy: 32, r: 32, fill: r.fond, stroke: 'none' }),
  s('g', { 'clip-path': `url(#${idClip})` },
    s('path', { d: age.corps, fill: haut }),
    cou,
    s('g', { transform: `translate(${tx} ${ty}) scale(${echelle}) translate(-32 -30)` }, tete)));
}

/**
 * Le petit rond d'une personne, à la taille demandée (en px).
 * « rang » : sa place dans la famille (sert à choisir la couleur de
 * fond tant que rien n'est réglé) ; la personne peut aussi porter
 * son propre « rang ».
 */
export function avatar(personne, taille = 34, rang = 0) {
  const place = (personne && Number.isInteger(personne.rang)) ? personne.rang : rang;
  const reglages = reglagesAvatar(personne, place);
  const el = h('span', { class: 'avatar', 'aria-hidden': 'true' }, dessinAvatar(reglages));
  el.style.background = reglages.fond;   // même couleur que le rond : pas de liseré au bord
  el.style.overflow = 'hidden';
  el.style.width = `${taille}px`;
  el.style.height = `${taille}px`;
  // Forme réglée ici aussi (pas seulement dans core/style.css) : le rond
  // reste rond même si le téléphone garde une ancienne version du style.
  el.style.display = 'inline-block';
  el.style.borderRadius = '50%';
  el.style.flex = 'none';
  el.style.lineHeight = '0';
  return el;
}

// ---------- Données de la famille ------------------------------

/**
 * Lit les adultes (membres) et les enfants du foyer avec leur avatar.
 * Si la colonne « avatar » n'existe pas encore (script 08-avatars.sql pas
 * lancé), les personnes sont lues sans avatar : rien ne plante.
 * « a_naitre » est vrai tant que la naissance n'est pas confirmée (module
 * Enfants, « Elle est née ! ») : une date prévue dépassée ne suffit pas.
 * Chaque personne reçoit son « rang » (moi d'abord, puis l'autre adulte,
 * puis les enfants).
 */
export async function chargerFamille(supabase, moi) {
  let m = await supabase.from('membres').select('id, user_id, prenom_affiche, avatar');
  const avatarMembres = !m.error;
  if (m.error) m = await supabase.from('membres').select('id, user_id, prenom_affiche');
  if (m.error) throw m.error;
  let e = await supabase.from('enfants').select('id, prenom, naissance, a_naitre, ordre, avatar');
  if (e.error) e = await supabase.from('enfants').select('id, prenom, naissance, ordre, avatar');   // script 16 pas lancé
  const avatarEnfants = !e.error;
  if (e.error) e = await supabase.from('enfants').select('id, prenom, naissance, ordre');

  const adultes = [...m.data]
    .sort((a, b) => (b.user_id === moi) - (a.user_id === moi))
    .map((x) => ({
      genre: 'adulte', id: x.id, prenom: x.prenom_affiche || '', avatar: x.avatar || null, moi: x.user_id === moi,
    }));
  const enfants = e.error ? [] : [...e.data]
    .sort((a, b) => (a.ordre - b.ordre) || a.prenom.localeCompare(b.prenom, 'fr'))
    .map((x) => ({
      genre: 'enfant', id: x.id, prenom: x.prenom, naissance: x.naissance, a_naitre: x.a_naitre, avatar: x.avatar || null, ordre: x.ordre, moi: false,
    }));
  const tous = [...adultes, ...enfants];
  tous.forEach((p, i) => { p.rang = i; });
  return { adultes, enfants, tous, avatarsDisponibles: avatarMembres && avatarEnfants };
}

/** À appeler après un changement d'avatar : le menu et le tableau de bord se mettent à jour. */
export function signalerChangementAvatars() {
  document.dispatchEvent(new CustomEvent('avatars-changes'));
}
