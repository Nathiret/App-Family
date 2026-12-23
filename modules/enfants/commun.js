// =============================================================
//  ENFANTS — RÉGLAGES, DONNÉES ET PETITS OUTILS PARTAGÉS
// =============================================================
//  Âge, compte à rebours, lecture de la base et synchro en direct,
//  utilisés par module.js (liste et fiche) et modifier.js.
// =============================================================

import { h } from '../../core/ui.js';
import { chargerStyle as chargerStyleInfos } from '../infos/commun.js';

// -------------------------------------------------------------
//  RÉGLAGES
// -------------------------------------------------------------
export const PILULE_ORANGE_JOURS = 21;    // la pilule « J-n » devient orange à partir de J-21
export const BOUTON_VISIBLE_JOURS = 42;   // « Elle est née ! » bien visible à partir de J-42 (discret avant)
export const ERREUR_CORRIGIBLE_ANS = 1;   // « Modifier » permet de revenir à « à naître » jusqu'à cet âge
export const DATE_PREVUE_MAX_ANS = 1;     // date prévue : au plus tard dans un an
const SEMAINES_JUSQU_A_MOIS = 3;          // âge en semaines jusqu'à 3 mois
const MOIS_JUSQU_A = 24;                  // puis en mois jusqu'à 2 ans

export const nbsp = '\u00a0';
const TIRET = '\u2011';                   // tiret insécable : « J-65 » n'est jamais coupé en deux


// -------------------------------------------------------------
//  Dates (toujours en texte « 2027-02-25 »)
// -------------------------------------------------------------
const deux = (n) => String(n).padStart(2, '0');
const versTexte = (d) => `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`;
const morceaux = (texte) => String(texte).split('-').map(Number);
const numeroJour = (texte) => { const [a, m, j] = morceaux(texte); return Date.UTC(a, m - 1, j) / 86400000; };

export const aujourdhui = () => versTexte(new Date());
/** Aujourd'hui décalé de n années (n négatif = dans le passé). */
export function dansAnnees(n) {
  const d = new Date();
  d.setFullYear(d.getFullYear() + n);
  return versTexte(d);
}
/** « 2027-02-25 » décalé de n jours. */
export function decaler(texte, n) {
  const [a, m, j] = morceaux(texte);
  return versTexte(new Date(a, m - 1, j + n));
}
/** « 14 janv. » (avec l'année si ce n'est pas celle en cours). */
export function dateCourte(texte) {
  const [a, m, j] = morceaux(texte);
  const options = { day: 'numeric', month: 'short' };
  if (a !== new Date().getFullYear()) options.year = 'numeric';
  return new Date(a, m - 1, j).toLocaleDateString('fr-BE', options);
}
/** « jeudi 25 février 2027 », ou « 25 février 2027 » sans le jour de la semaine. */
export function dateLongue(texte, avecJour = true) {
  const [a, m, j] = morceaux(texte);
  const d = new Date(a, m - 1, j);
  const jour = d.toLocaleDateString('fr-BE', { weekday: 'long' });
  const mois = d.toLocaleDateString('fr-BE', { month: 'long' });
  return `${avecJour ? `${jour} ` : ''}${j === 1 ? '1er' : j}${nbsp}${mois} ${a}`;
}

const pluriel = (n, mot) => `${n}${nbsp}${mot}${n > 1 ? 's' : ''}`;


// -------------------------------------------------------------
//  Âge
// -------------------------------------------------------------
//  Jours la première semaine, semaines jusqu'à 3 mois, mois
//  jusqu'à 2 ans, puis « 2 ans et 4 mois ».
// -------------------------------------------------------------
export function age(naissance, jour = aujourdhui()) {
  if (!naissance) return '';
  const jours = numeroJour(jour) - numeroJour(naissance);
  if (jours < 0) return '';
  if (jours === 0) return 'Née aujourd’hui';
  if (jours < 7) return pluriel(jours, 'jour');
  const [a1, m1, j1] = morceaux(naissance);
  const [a2, m2, j2] = morceaux(jour);
  const mois = (a2 - a1) * 12 + (m2 - m1) - (j2 < j1 ? 1 : 0);
  if (mois < SEMAINES_JUSQU_A_MOIS) return pluriel(Math.floor(jours / 7), 'semaine');
  if (mois < MOIS_JUSQU_A) return `${mois}${nbsp}mois`;
  const ans = Math.floor(mois / 12);
  const reste = mois % 12;
  return pluriel(ans, 'an') + (reste ? ` et ${reste}${nbsp}mois` : '');
}


// -------------------------------------------------------------
//  Compte à rebours
// -------------------------------------------------------------
/** Jours avant la date prévue (négatif si elle est dépassée), null sans date. */
export const joursAvant = (e, jour = aujourdhui()) => (e.naissance ? numeroJour(e.naissance) - numeroJour(jour) : null);

/** « J-65 », « Jour J », « J+2 » */
export function compteCourt(n) {
  if (n === null) return 'À naître';
  if (n === 0) return `Jour${nbsp}J`;
  return n > 0 ? `J${TIRET}${n}` : `J+${-n}`;
}
/** « encore 9 semaines et 2 jours » */
export function compteLong(n) {
  if (n === null) return 'Ajoute la date prévue avec «\u00a0Modifier\u00a0».';
  if (n === 0) return `C’est pour aujourd’hui${nbsp}!`;
  if (n === 1) return `C’est pour demain${nbsp}!`;
  const total = Math.abs(n);
  const semaines = Math.floor(total / 7);
  const jours = total % 7;
  const duree = [semaines ? pluriel(semaines, 'semaine') : '', jours ? pluriel(jours, 'jour') : ''].filter(Boolean).join(' et ');
  return n > 0 ? `encore ${duree}` : `date dépassée de ${duree}`;
}


// -------------------------------------------------------------
//  Données
// -------------------------------------------------------------
const COLONNES = 'id, prenom, naissance, a_naitre, medecin_id, ordre, avatar';
const COLONNES_LIGNES = 'id, enfant_id, section, titre, position, fait, tache_id, envoye_courses, cree_le';
export const etat = { charge: false, enfants: [], contacts: [], membres: [], lignes: [], taches: new Map() };

export async function charger({ supabase }) {
  const [e, c, m, l] = await Promise.all([
    supabase.from('enfants').select(COLONNES),
    supabase.from('contacts').select('id, nom, categorie, telephone1, telephone2, adresse'),
    supabase.from('membres').select('id, user_id, prenom_affiche'),
    supabase.from('checklist_naissance').select(COLONNES_LIGNES),
  ]);
  for (const r of [e, c, m, l]) if (r.error) throw r.error;
  // Les tâches reliées à la checklist (date, personne, titre).
  const ids = l.data.map((x) => x.tache_id).filter(Boolean);
  const t = ids.length
    ? await supabase.from('taches').select('id, titre, echeance, assigne_a').in('id', ids)
    : { data: [] };
  if (t.error) throw t.error;
  etat.membres = m.data;
  etat.lignes = l.data;
  etat.taches = new Map(t.data.map((x) => [x.id, x]));
  etat.enfants = [...e.data]
    .sort((a, b) => (a.ordre - b.ordre) || a.prenom.localeCompare(b.prenom, 'fr'))
    // Même « rang » que sur le tableau de bord (couleur de fond de l'avatar), après les adultes.
    .map((x, i) => ({ ...x, genre: 'enfant', rang: m.data.length + i }));
  etat.contacts = c.data;
  etat.charge = true;
}

export const trouver = (id) => etat.enfants.find((e) => e.id === id) || null;
export const medecinDe = (e) => etat.contacts.find((c) => c.id === e.medecin_id) || null;

/**
 * Pilule de Maison et Infos : { texte, orange }, ou null sans enfant.
 * Avant la naissance : le compte à rebours. Après : l'âge du plus jeune.
 */
export async function resumeEnfants(supabase) {
  const { data, error } = await supabase.from('enfants').select('prenom, naissance, a_naitre');
  if (error) throw error;
  const aNaitre = data.filter((e) => e.a_naitre)
    .sort((a, b) => (a.naissance || '9999').localeCompare(b.naissance || '9999'))[0];
  if (aNaitre) {
    const n = joursAvant(aNaitre);
    return { texte: compteCourt(n), orange: n !== null && n <= PILULE_ORANGE_JOURS };
  }
  const plusJeune = data.filter((e) => e.naissance).sort((a, b) => b.naissance.localeCompare(a.naissance))[0];
  return plusJeune ? { texte: age(plusJeune.naissance), orange: false } : null;
}

/** Message lisible pour une erreur de la base. */
export function texteErreur(error) {
  if (error.code === 'P0001') return error.message;   // déjà en français (16-famille.sql)
  if (/failed to fetch|network|load failed/i.test(error.message || '')) return 'Pas de connexion internet.';
  return `Impossible d’enregistrer : ${error.message}`;
}


// -------------------------------------------------------------
//  Morceaux d'écran
// -------------------------------------------------------------
export function chargerStyle() {
  chargerStyleInfos();   // dessins communs avec Infos pratiques (classes ip-…)
  if (document.querySelector('link[data-module="enfants"]')) return;
  document.head.append(h('link', { rel: 'stylesheet', href: 'modules/enfants/style.css', 'data-module': 'enfants' }));
}

export function introuvable(zone) {
  zone.replaceChildren(h('div', { class: 'carte' },
    h('p', {}, 'Cette fiche n’existe plus (elle a peut-être été supprimée sur l’autre téléphone).'),
    h('a', { class: 'bouton large', href: '#/enfants' }, '‹ Retour')));
}

let arreterPrecedent = null;
export function arreterEcran() { if (arreterPrecedent) arreterPrecedent(); }

/**
 * Affiche un écran qui se redessine quand les données changent
 * (autre téléphone, retour dans l'app). « dessiner(racine, redessiner) » peut
 * renvoyer une fonction « occupé ? » : tant qu'elle répond vrai
 * (une date est en train d'être choisie), l'écran n'est pas touché.
 */
export async function suivre(zone, contexte, dessiner) {
  const { supabase } = contexte;
  const racine = h('div', { class: 'en-ecran' });
  zone.append(racine);
  let minuteur = null;
  let arrete = false;
  let occupe = null;

  const redessiner = () => {
    if (arrete || !racine.isConnected || (occupe && occupe())) return;
    occupe = dessiner(racine, redessiner) || null;
  };
  async function relire() {
    try {
      await charger(contexte);
      redessiner();
    } catch (e) { console.error('Enfants : rechargement impossible', e); }
  }
  const bientot = () => { clearTimeout(minuteur); minuteur = setTimeout(relire, 300); };
  const visibilite = () => { if (document.visibilityState === 'visible') bientot(); };

  const canal = supabase.channel('enfants');
  for (const table of ['enfants', 'contacts', 'checklist_naissance', 'taches']) {
    canal.on('postgres_changes', { event: '*', schema: 'public', table }, bientot);
  }
  canal.subscribe((e) => {
    if (e === 'CHANNEL_ERROR' || e === 'TIMED_OUT') console.warn('Enfants : synchro en direct indisponible', e);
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
    racine.replaceChildren(h('p', { class: 'vide' }, 'Impossible de charger les fiches. Vérifie ta connexion.'));
  }
}
