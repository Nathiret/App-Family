// =============================================================
//  CARNET DE MAISON — LES ENTRETIENS À VENIR
// =============================================================
//  Un entretien est une TÂCHE reliée à un équipement (colonne
//  « equipement_id » des Tâches). Ici : lire les entretiens pas
//  encore faits et écrire « Entretien dans 12 j ».
//  Utilisé par la liste et la fiche du Carnet, et par la pilule de
//  Maison et Infos (modules/maison/module.js).
// =============================================================

import { aujourdhui } from '../infos/fichiers.js';

// -------------------------------------------------------------
//  RÉGLAGE
// -------------------------------------------------------------
// « Entretien dans … » passe en orange à partir de ce nombre de jours.
const JOURS_ENTRETIEN_BIENTOT = 7;

const nbsp = '\u00a0';

/** Nombre de jours entre deux dates « 2026-12-22 » (négatif si « fin » est avant). */
export function joursEntre(debut, fin) {
  const jour = (t) => { const [a, m, j] = t.split('-').map(Number); return Date.UTC(a, m - 1, j); };
  return Math.round((jour(fin) - jour(debut)) / 86400000);
}

/** Entretiens à faire, le plus proche d'abord (ceux sans date à la fin). */
export async function lireEntretiens(supabase, idEquipement = null) {
  let requete = supabase.from('taches')
    .select('id, titre, echeance, equipement_id, repetition, intervalle').eq('fait', false);
  requete = idEquipement ? requete.eq('equipement_id', idEquipement) : requete.not('equipement_id', 'is', null);
  const { data, error } = await requete;
  if (error) throw error;
  return data.sort((a, b) => String(a.echeance || '9999').localeCompare(String(b.echeance || '9999'))
    || a.titre.localeCompare(b.titre, 'fr'));
}

/**
 * Où en est un entretien, ou null s'il n'a pas de date :
 * { etat: 'retard' | 'bientot' | 'ok', court: 'Entretien dans 12 j', delai: 'dans 12 jours' }
 */
export function delaiEntretien(echeance) {
  if (!echeance) return null;
  const n = joursEntre(aujourdhui(), echeance);
  if (n < 0) return { etat: 'retard', court: 'Entretien en retard', delai: 'en retard' };
  if (n === 0) return { etat: 'bientot', court: 'Entretien aujourd’hui', delai: 'aujourd’hui' };
  return {
    etat: n <= JOURS_ENTRETIEN_BIENTOT ? 'bientot' : 'ok',
    court: `Entretien dans ${n}${nbsp}j`,
    delai: `dans ${n}${nbsp}jour${n > 1 ? 's' : ''}`,
  };
}

/** Pour la pilule de Maison et Infos : l'entretien daté le plus proche. */
export async function resumeEntretiens(supabase) {
  const prochain = (await lireEntretiens(supabase)).find((t) => t.echeance);
  return prochain ? delaiEntretien(prochain.echeance) : null;
}
