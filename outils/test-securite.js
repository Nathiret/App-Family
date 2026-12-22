// =============================================================
//  TEST DE SÉCURITÉ « VISITEUR NON CONNECTÉ »
// =============================================================
//  Interroge la base SANS connexion (comme n'importe qui sur
//  internet qui connaîtrait l'adresse et la clé publique).
//  Résultat attendu : ✅ partout.
//
//  À CHAQUE NOUVELLE TABLE (ou nouveau stockage de fichiers) :
//  ajoute son nom dans la liste ci-dessous.
// =============================================================

import { SUPABASE_URL, SUPABASE_CLE_PUBLIQUE } from '../core/config.js';

const TABLES = [
  'foyer',
  'membres',
  'articles_courses',
  'articles_frequents',
  'recettes',
  'repas_planifies',
  'taches',
  'enfants',
  'evenements',
  'flux_calendrier',
  'abonnements_push',
  'reglages_alertes',
  'alertes_envoyees',
  'alertes_confiees',
  'codes_siri',
  'charges_recurrentes',
  'depenses',
  'plafonds_budget',
  'notifications',
  'stocks',
  'contacts',
  'infos',
  'documents',
  'equipements',
  'interventions',
  'personnes_cadeaux',
  'souhaits',
  'cadeaux',
  'vaccins',
  'mesures',
  'checklist_naissance',
];

// Espaces de stockage de fichiers (photos…) : doivent être privés.
const STOCKAGES = [
  'photos-recettes',
  'documents',
];

const zone = document.getElementById('resultats');
const lignes = [];
let toutBon = true;

function ligne(ok, texte) {
  if (ok === false) toutBon = false;
  const symbole = ok === true ? '✅' : ok === false ? '❌' : '⚠️';
  const p = document.createElement('p');
  p.textContent = `${symbole} ${texte}`;
  lignes.push(p);
}

async function testerTable(table) {
  try {
    const rep = await fetch(`${SUPABASE_URL}/rest/v1/${table}?select=*&limit=5`, {
      headers: { apikey: SUPABASE_CLE_PUBLIQUE },
      credentials: 'omit',
      cache: 'no-store',
    });
    const corps = await rep.json().catch(() => null);
    if (rep.ok && Array.isArray(corps) && corps.length === 0) {
      ligne(true, `Table « ${table} » : aucune donnée visible.`);
    } else if (rep.ok && Array.isArray(corps)) {
      ligne(false, `Table « ${table} » : ${corps.length} ligne(s) VISIBLE(S) sans connexion ! Préviens Claude.`);
    } else if (rep.status === 401 || rep.status === 403 || (corps && corps.code === '42501')) {
      ligne(true, `Table « ${table} » : accès refusé aux visiteurs.`);
    } else if (rep.status === 404 || (corps && corps.code === 'PGRST205')) {
      ligne(null, `Table « ${table} » : introuvable (le script SQL a-t-il été lancé ?).`);
    } else {
      ligne(null, `Table « ${table} » : réponse inattendue (code ${rep.status}).`);
    }
  } catch (e) {
    ligne(null, `Table « ${table} » : test impossible (${e.message}).`);
  }
}

async function testerStockage(compartiment) {
  try {
    const rep = await fetch(`${SUPABASE_URL}/storage/v1/object/list/${compartiment}`, {
      method: 'POST',
      headers: { apikey: SUPABASE_CLE_PUBLIQUE, 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefix: '', limit: 5 }),
      credentials: 'omit',
      cache: 'no-store',
    });
    const corps = await rep.json().catch(() => null);
    if (rep.ok && Array.isArray(corps) && corps.length === 0) {
      ligne(true, `Stockage « ${compartiment} » : aucun fichier visible.`);
    } else if (rep.ok && Array.isArray(corps)) {
      ligne(false, `Stockage « ${compartiment} » : ${corps.length} fichier(s) VISIBLE(S) sans connexion ! Préviens Claude.`);
    } else if (rep.status >= 400 && rep.status < 500) {
      ligne(true, `Stockage « ${compartiment} » : accès refusé aux visiteurs.`);
    } else {
      ligne(null, `Stockage « ${compartiment} » : réponse inattendue (code ${rep.status}).`);
    }
  } catch (e) {
    ligne(null, `Stockage « ${compartiment} » : test impossible (${e.message}).`);
  }
}

async function testerInscription() {
  try {
    const rep = await fetch(`${SUPABASE_URL}/auth/v1/settings`, {
      headers: { apikey: SUPABASE_CLE_PUBLIQUE },
      credentials: 'omit',
      cache: 'no-store',
    });
    const reglages = await rep.json();
    if (reglages.disable_signup === true) {
      ligne(true, 'Inscription libre : fermée.');
    } else {
      ligne(false, "Inscription libre : OUVERTE ! Désactive « Allow new users to sign up » dans Supabase.");
    }
  } catch (e) {
    ligne(null, `Inscription libre : test impossible (${e.message}).`);
  }
}

// Fonctions réservées au serveur : un visiteur ne doit pas pouvoir
// les appeler (ex. celle qui fabrique le calendrier de l'iPhone).
const FONCTIONS_SERVEUR = [
  { nom: 'flux_calendrier_ics', parametres: { p_jeton: '0'.repeat(64) } },
  { nom: 'alertes_abonnement_test', parametres: { p_user: '00000000-0000-0000-0000-000000000000', p_endpoint: 'https://web.push.apple.com/test' } },
  { nom: 'alertes_noter_envoi', parametres: { p_endpoint: 'https://web.push.apple.com/test', p_reussi: true } },
  { nom: 'alertes_a_envoyer', parametres: {} },
  { nom: 'alertes_annuler', parametres: { p_user: '00000000-0000-0000-0000-000000000000', p_cle: 'test' } },
  { nom: 'alertes_cle_valide', parametres: { p_cle: 'test' } },
  { nom: 'siri_ajouter', parametres: { p_code: '0'.repeat(64), p_articles: [{ nom: 'test' }] } },
  { nom: 'siri_contexte', parametres: { p_code: '0'.repeat(64) } },
  { nom: 'siri_ajouter_tache', parametres: { p_code: '0'.repeat(64), p_tache: { titre: 'test' } } },
  { nom: 'siri_ajouter_evenement', parametres: { p_code: '0'.repeat(64), p_evenement: { titre: 'test', categorie: 'divers', date: '2030-01-01' } } },
  { nom: 'siri_programme', parametres: { p_code: '0'.repeat(64) } },
  // Réservée aux personnes connectées (inscription d'un téléphone).
  { nom: 'abonnement_push_enregistrer', libelle: 'refusée aux visiteurs',
    parametres: { p_endpoint: 'https://web.push.apple.com/test', p_p256dh: 'x', p_auth: 'x', p_appareil: 'test' } },
  // Réservée aux personnes connectées (échéances automatiques du budget).
  { nom: 'budget_mettre_a_jour', libelle: 'refusée aux visiteurs', parametres: {} },
  // Réservée aux personnes connectées (boutons − / + du stock).
  { nom: 'stock_ajuster', libelle: 'refusée aux visiteurs',
    parametres: { p_id: '00000000-0000-0000-0000-000000000000', p_delta: 1 } },
  // Réservée aux personnes connectées (espace utilisé, onglet Fichiers).
  { nom: 'documents_espace_utilise', libelle: 'refusée aux visiteurs', parametres: {} },
];

async function testerFonctionServeur({ nom, parametres, libelle = 'réservée au serveur' }) {
  try {
    const rep = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${nom}`, {
      method: 'POST',
      headers: { apikey: SUPABASE_CLE_PUBLIQUE, 'Content-Type': 'application/json' },
      body: JSON.stringify(parametres),
      credentials: 'omit',
      cache: 'no-store',
    });
    const corps = await rep.json().catch(() => null);
    if (rep.ok) {
      ligne(false, `Fonction « ${nom} » : appelable sans connexion ! Préviens Claude.`);
    } else if (rep.status === 401 || rep.status === 403 || (corps && corps.code === '42501')) {
      ligne(true, `Fonction « ${nom} » : ${libelle}.`);
    } else if (rep.status === 404 || (corps && corps.code === 'PGRST202')) {
      ligne(null, `Fonction « ${nom} » : introuvable (le script SQL a-t-il été lancé ?).`);
    } else {
      ligne(null, `Fonction « ${nom} » : réponse inattendue (code ${rep.status}).`);
    }
  } catch (e) {
    ligne(null, `Fonction « ${nom} » : test impossible (${e.message}).`);
  }
}

// Fonctions en ligne (Edge Functions) réservées aux personnes
// connectées : sans connexion, elles doivent répondre « 401 ».
const FONCTIONS_EN_LIGNE = [
  'alerte-test',
  'alertes-envoi',
  'siri-courses',
  'siri-famille',
];

async function testerFonctionEnLigne(nom) {
  try {
    const rep = await fetch(`${SUPABASE_URL}/functions/v1/${nom}`, {
      method: 'POST',
      headers: { apikey: SUPABASE_CLE_PUBLIQUE, 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint: 'https://web.push.apple.com/test' }),
      credentials: 'omit',
      cache: 'no-store',
    });
    if (rep.status === 401) {
      ligne(true, `Fonction en ligne « ${nom} » : refusée sans connexion.`);
    } else if (rep.ok) {
      ligne(false, `Fonction en ligne « ${nom} » : utilisable sans connexion ! Préviens Claude.`);
    } else if (rep.status === 404) {
      ligne(null, `Fonction en ligne « ${nom} » : introuvable (a-t-elle été déployée ?).`);
    } else {
      ligne(null, `Fonction en ligne « ${nom} » : réponse inattendue (code ${rep.status}).`);
    }
  } catch (e) {
    ligne(null, `Fonction en ligne « ${nom} » : test impossible (${e.message}).`);
  }
}

await testerInscription();
for (const t of TABLES) await testerTable(t);
for (const c of STOCKAGES) await testerStockage(c);
for (const f of FONCTIONS_SERVEUR) await testerFonctionServeur(f);
for (const f of FONCTIONS_EN_LIGNE) await testerFonctionEnLigne(f);

zone.replaceChildren(...lignes);
const bilan = document.createElement('p');
bilan.textContent = toutBon && !lignes.some((p) => p.textContent.startsWith('⚠️'))
  ? '🔒 Tout est protégé.'
  : 'Au moins un point demande ton attention.';
bilan.className = 'carte';
zone.after(bilan);
