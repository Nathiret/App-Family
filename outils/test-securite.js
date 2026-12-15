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
];

// Espaces de stockage de fichiers (photos…) : doivent être privés.
const STOCKAGES = [
  'photos-recettes',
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
];

async function testerFonctionServeur({ nom, parametres }) {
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
      ligne(true, `Fonction « ${nom} » : réservée au serveur.`);
    } else if (rep.status === 404 || (corps && corps.code === 'PGRST202')) {
      ligne(null, `Fonction « ${nom} » : introuvable (le script SQL a-t-il été lancé ?).`);
    } else {
      ligne(null, `Fonction « ${nom} » : réponse inattendue (code ${rep.status}).`);
    }
  } catch (e) {
    ligne(null, `Fonction « ${nom} » : test impossible (${e.message}).`);
  }
}

await testerInscription();
for (const t of TABLES) await testerTable(t);
for (const c of STOCKAGES) await testerStockage(c);
for (const f of FONCTIONS_SERVEUR) await testerFonctionServeur(f);

zone.replaceChildren(...lignes);
const bilan = document.createElement('p');
bilan.textContent = toutBon && !lignes.some((p) => p.textContent.startsWith('⚠️'))
  ? '🔒 Tout est protégé.'
  : 'Au moins un point demande ton attention.';
bilan.className = 'carte';
zone.after(bilan);
