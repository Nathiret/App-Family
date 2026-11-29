// =============================================================
//  CONNEXION / DÉCONNEXION
// =============================================================
//  Connexion par e-mail + mot de passe uniquement.
//  L'inscription libre est désactivée dans Supabase : les comptes
//  sont créés par l'administrateur dans le tableau de bord Supabase.
// =============================================================

import { supabase } from './supabase.js';

export async function sessionActuelle() {
  const { data } = await supabase.auth.getSession();
  return data.session;
}

export async function seConnecter(email, motDePasse) {
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim(),
    password: motDePasse,
  });
  if (error) throw new Error(traduireErreur(error));
  return data.session;
}

export async function seDeconnecter() {
  await supabase.auth.signOut();
}

export async function changerMotDePasse(nouveau) {
  const { error } = await supabase.auth.updateUser({ password: nouveau });
  if (error) throw new Error(traduireErreur(error));
}

/**
 * Charge la fiche « membre » de la personne connectée, avec son foyer.
 * Renvoie null si le compte n'est relié à aucun foyer.
 */
export async function chargerMembre(idUtilisateur) {
  const { data, error } = await supabase
    .from('membres')
    .select('id, foyer_id, prenom_affiche, role, foyer:foyer_id ( id, nom )')
    .eq('user_id', idUtilisateur)
    .maybeSingle();
  if (error) throw new Error('Impossible de lire ta fiche membre. ' + error.message);
  return data;
}

/** Écoute les changements de connexion (ex. session expirée). */
export function surChangementConnexion(rappel) {
  supabase.auth.onAuthStateChange((evenement, session) => rappel(evenement, session));
}

function traduireErreur(error) {
  const texte = (error && error.message) || '';
  if (/invalid login credentials/i.test(texte)) return 'E-mail ou mot de passe incorrect.';
  if (/email not confirmed/i.test(texte)) return "Ce compte n'est pas encore confirmé.";
  if (/password should be at least/i.test(texte)) return 'Le mot de passe est trop court.';
  if (/same.*password|different from the old/i.test(texte)) return "Le nouveau mot de passe doit être différent de l'ancien.";
  if (/weak|pwned|leaked/i.test(texte)) return 'Ce mot de passe est trop faible, choisis-en un autre.';
  if (/failed to fetch|network/i.test(texte)) return 'Pas de connexion internet.';
  if (/rate limit|too many/i.test(texte)) return 'Trop de tentatives. Réessaie dans quelques minutes.';
  return 'Une erreur est survenue : ' + texte;
}
