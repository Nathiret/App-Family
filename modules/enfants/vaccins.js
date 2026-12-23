// =============================================================
//  ENFANTS — LE CALENDRIER DES VACCINS ET L'ÉTAT DE CHAQUE DOSE
// =============================================================
//  Aucun écran ici : les calendriers proposés, le calcul des dates
//  et « où en est ce vaccin ? ». Les écrans sont dans sante.js.
//
//  Dates INDICATIVES : le médecin et le carnet de santé font foi.
//  Source : Programme de vaccination de la Fédération
//  Wallonie-Bruxelles (vaccination-info.be), vérifié le 23/12/2026.
//  Changer une ligne ici ne change PAS les vaccins déjà enregistrés.
// =============================================================

import { aujourdhui, decaler, plusMois, ecartJours } from './commun.js';

// -------------------------------------------------------------
//  RÉGLAGES
// -------------------------------------------------------------
export const RAPPEL_JOURS = 21;         // « à prévoir » (orange) à partir de 3 semaines avant
const ANCIEN_JOURS = 60;                // dose déjà dépassée de plus de 60 jours quand la liste a été
                                        // ajoutée : « à compléter » d'après le carnet, sans orange
export const PLANIFIABLE_JOURS = 183;   // bouton « Planifier » visible à partir de 6 mois avant
export const SOURCE_VERIFIEE = '23/12/2026';
export const SOURCE_LIEN = 'https://www.vaccination-info.be/calendrier-de-vaccination/';

// Le nouveau calendrier vaut pour un enfant dont les premiers
// vaccins (8 semaines) tombent à partir de cette date.
const NOUVEAU_CALENDRIER = '2026-11-01';

// Ce que chaque vaccin protège, ou ce qu'il faut savoir.
// Le nom à gauche = le début du « modele » enregistré.
const NOTES = {
  hexavalent: 'Polio, diphtérie, tétanos, coqueluche, Hib, hépatite B',
  rotavirus: 'En pharmacie, à apporter le jour même',
  rro: 'Rougeole, rubéole, oreillons',
  tetravalent: 'Polio, diphtérie, tétanos, coqueluche',
};
const NOTE_ROTAVIRUS_3 = 'Seulement si le vaccin prescrit se donne en 3 doses';

// Une étape = un âge. « semaines » ou « mois » : l'âge exact pour la date.
// Vaccins : [modele, nom, dose, coché d'office ?]. « modele » : ne pas le
// changer (il est enregistré) et ne pas l'utiliser deux fois par calendrier.
const PLUS_TARD = [
  { nom: '5-6 ans', mois: 60, vaccins: [['tetravalent-1', 'Tétravalent', 'Rappel']] },
  { nom: '7-8 ans', mois: 84, vaccins: [['rro-2', 'RRO', '2e dose']] },
];
const CALENDRIER_ACTUEL = [
  { nom: '2 mois', semaines: 8, vaccins: [
    ['hexavalent-1', 'Hexavalent', '1re dose'], ['pneumocoques-1', 'Pneumocoques', '1re dose'], ['rotavirus-1', 'Rotavirus', '1re dose']] },
  { nom: '3 mois', semaines: 12, vaccins: [['rotavirus-2', 'Rotavirus', '2e dose']] },
  { nom: '4 mois', semaines: 16, vaccins: [
    ['hexavalent-2', 'Hexavalent', '2e dose'], ['pneumocoques-2', 'Pneumocoques', '2e dose'], ['rotavirus-3', 'Rotavirus', '3e dose', false]] },
  { nom: '12 mois', mois: 12, vaccins: [['hexavalent-3', 'Hexavalent', '3e dose'], ['rro-1', 'RRO', '1re dose']] },
  { nom: '15 mois', mois: 15, vaccins: [['pneumocoques-3', 'Pneumocoques', '3e dose'], ['meningocoques-1', 'Méningocoques ACWY', '1 dose']] },
  ...PLUS_TARD,
];
const CALENDRIER_ANCIEN = [
  { nom: '2 mois', semaines: 8, vaccins: [
    ['hexavalent-1', 'Hexavalent', '1re dose'], ['pneumocoques-1', 'Pneumocoques', '1re dose'], ['rotavirus-1', 'Rotavirus', '1re dose']] },
  { nom: '3 mois', semaines: 12, vaccins: [['hexavalent-2', 'Hexavalent', '2e dose'], ['rotavirus-2', 'Rotavirus', '2e dose']] },
  { nom: '4 mois', semaines: 16, vaccins: [
    ['hexavalent-3', 'Hexavalent', '3e dose'], ['pneumocoques-2', 'Pneumocoques', '2e dose'], ['rotavirus-3', 'Rotavirus', '3e dose', false]] },
  { nom: '12 mois', mois: 12, vaccins: [['pneumocoques-3', 'Pneumocoques', '3e dose'], ['rro-1', 'RRO', '1re dose']] },
  { nom: '15 mois', mois: 15, vaccins: [['hexavalent-4', 'Hexavalent', '4e dose'], ['meningocoques-1', 'Méningocoques ACWY', '1 dose']] },
  ...PLUS_TARD,
];


// -------------------------------------------------------------
//  Le calendrier d'un enfant
// -------------------------------------------------------------
const dateEtape = (naissance, etape) => (etape.semaines ? decaler(naissance, etape.semaines * 7) : plusMois(naissance, etape.mois));
export const estAncienCalendrier = (naissance) => decaler(naissance, 56) < NOUVEAU_CALENDRIER;

/** [{ nom, date, vaccins: [{ modele, nom, dose, coche, note }] }] */
export function calendrierPour(naissance) {
  return (estAncienCalendrier(naissance) ? CALENDRIER_ANCIEN : CALENDRIER_ACTUEL).map((etape) => ({
    nom: etape.nom,
    date: dateEtape(naissance, etape),
    vaccins: etape.vaccins.map(([modele, nom, dose, coche = true]) => ({ modele, nom, dose, coche, note: noteVaccin({ modele }) })),
  }));
}

export function noteVaccin(v) {
  if (v.modele === 'rotavirus-3') return NOTE_ROTAVIRUS_3;
  return NOTES[String(v.modele || '').replace(/-\d+$/, '')] || '';
}

/** Date de naissance corrigée : nouvelles dates des doses pas encore faites
 *  (seulement celles qui suivaient encore le calendrier). [{ id, prevu_le }] */
export function datesRecalees(vaccins, ancienne, nouvelle) {
  if (!ancienne || !nouvelle || ancienne === nouvelle) return [];
  const dates = (naissance) => new Map(calendrierPour(naissance).flatMap((e) => e.vaccins.map((v) => [v.modele, e.date])));
  const avant = dates(ancienne);
  const apres = dates(nouvelle);
  return vaccins
    .filter((v) => !v.fait_le && v.modele && v.prevu_le && v.prevu_le === avant.get(v.modele) && apres.get(v.modele))
    .map((v) => ({ id: v.id, prevu_le: apres.get(v.modele) }));
}


// -------------------------------------------------------------
//  Où en est ce vaccin ?
// -------------------------------------------------------------
/** Le rendez-vous est-il terminé (ou au moins commencé) ? */
export function rdvPasse(ev, maintenant = new Date()) {
  const jour = aujourdhui();
  const fin = ev.date_fin || ev.date_debut;
  if (fin !== jour) return fin < jour;
  if (ev.journee_entiere) return false;
  const heure = `${String(maintenant.getHours()).padStart(2, '0')}:${String(maintenant.getMinutes()).padStart(2, '0')}`;
  return String(ev.heure_fin || ev.heure_debut || '').slice(0, 5) <= heure;
}

// Du plus pressé au moins pressé (c'est l'ordre de la carte sur la fiche).
export const ETATS = ['a_confirmer', 'a_prevoir', 'planifie', 'plus_tard', 'a_completer', 'fait'];

/** evenement = le rendez-vous relié (ou rien). */
export function etatVaccin(v, evenement) {
  if (v.fait_le) return 'fait';
  if (evenement) return rdvPasse(evenement) ? 'a_confirmer' : 'planifie';
  if (!v.prevu_le) return 'a_completer';
  if (v.cree_le && v.prevu_le < decaler(String(v.cree_le).slice(0, 10), -ANCIEN_JOURS)) return 'a_completer';
  return ecartJours(aujourdhui(), v.prevu_le) <= RAPPEL_JOURS ? 'a_prevoir' : 'plus_tard';
}

/** Nom d'un âge pour une date : « 2 mois », « 5-6 ans »… */
function nomAge(naissance, date) {
  if (!naissance || !date) return '';
  const jours = ecartJours(naissance, date);
  const etape = calendrierPour(naissance).find((e) => Math.abs(ecartJours(e.date, date)) <= 7);
  if (etape) return etape.nom;
  if (jours < 0) return '';
  if (jours < 28) return 'Premières semaines';
  const mois = Math.floor(jours / 30.44);
  if (mois < 1) return '1 mois';
  if (mois < 24) return `${mois} mois`;
  const ans = Math.floor(mois / 12);
  return `${ans} ans`;
}

/**
 * Les vaccins d'un enfant regroupés par date prévue (= par âge), dans
 * l'ordre : [{ cle, nom, date, vaccins, restants, etat, evenement }].
 * L'état du groupe est celui du vaccin le plus pressé.
 */
export function groupes(e, vaccins, evenements) {
  const parDate = new Map();
  for (const v of vaccins) {
    const cle = v.prevu_le || v.fait_le || '';
    if (!parDate.has(cle)) parDate.set(cle, []);
    parDate.get(cle).push(v);
  }
  return [...parDate.entries()]
    .sort(([a], [b]) => (a || '9999').localeCompare(b || '9999'))
    .map(([cle, liste]) => {
      liste.sort((a, b) => String(a.cree_le).localeCompare(String(b.cree_le)) || a.nom.localeCompare(b.nom, 'fr'));
      const avecEtat = liste.map((v) => ({ v, etat: etatVaccin(v, evenements.get(v.evenement_id)) }));
      const etat = ETATS.find((x) => avecEtat.some((y) => y.etat === x));
      const premier = avecEtat.find((y) => y.etat === etat);
      return {
        cle: cle || 'sans-date',
        nom: nomAge(e.naissance, cle) || 'Sans date',
        date: cle,
        vaccins: liste,
        restants: liste.filter((v) => !v.fait_le),
        etat,
        evenement: evenements.get(premier.v.evenement_id) || null,
      };
    });
}

/** Le groupe à montrer en premier (rien si tout est fait ou à compléter). */
export function groupePresse(liste) {
  for (const x of ['a_confirmer', 'a_prevoir', 'planifie', 'plus_tard']) {
    const g = liste.find((y) => y.etat === x);
    if (g) return g;
  }
  return null;
}
