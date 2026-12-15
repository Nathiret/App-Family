// =============================================================
//  FONCTION SERVEUR « alerte-test » (étape 5.4)
// =============================================================
//  Rôle : envoyer une alerte test au téléphone sur lequel on a
//  touché « Envoyer une alerte test » (Mon compte › 🔔 Alertes).
//
//  Appelée par l'app (personne connectée), jamais par un visiteur :
//  la fonction vérifie elle-même la connexion (« Verify JWT »
//  DÉSACTIVÉ dans Supabase, comme pour calendrier-ics : c'est le
//  code ci-dessous qui contrôle la connexion).
//
//  CE FICHIER EST UNE COPIE DE RÉFÉRENCE : la fonction vit dans
//  Supabase (Edge Functions > alerte-test), où elle a été créée
//  par copier-coller. Si tu la modifies, colle la nouvelle version
//  dans Supabase puis clique sur « Deploy ».
//
//  Secrets nécessaires (Supabase > Edge Functions > Secrets) :
//    VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT
//  La clé secrète de la base est fournie par Supabase lui-même.
//  Aucune clé n'est écrite ici.
//
//  Sécurité :
//   - Seul le téléphone de la personne connectée peut être visé
//     (fonction SQL alertes_abonnement_test, réservée au serveur).
//   - Seuls les services d'envoi Apple, Google, Mozilla et
//     Microsoft sont contactés.
//   - L'adresse d'envoi (secrète) n'est jamais écrite dans les
//     journaux : seulement le nom du service et la réponse.
//   - Le contenu de l'alerte est chiffré pour le téléphone
//     (norme Web Push : RFC 8291 et RFC 8292).
// =============================================================

import { createClient } from 'npm:@supabase/supabase-js@2';

// ---------- Réglages ----------------------------------------------
// Site autorisé à appeler la fonction.
const SITES_AUTORISES = ['https://nathiret.github.io'];

// Texte de l'alerte test (court : il s'affiche sur l'écran verrouillé).
const ALERTE_TEST = {
  titre: '🔔 Alertes activées',
  texte: 'Test réussi',
  lien: '#/compte/alertes',
};

// Services d'envoi acceptés (les mêmes que dans 05c-alertes.sql).
const ADRESSE_VALIDE =
  /^https:\/\/(web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)\/[A-Za-z0-9._~:/?#@!$&'()*+,;=%-]+$/;

// ---------- Connexion à la base (clé secrète fournie par Supabase) --
function cleSecrete(): string {
  const nouvelles = Deno.env.get('SUPABASE_SECRET_KEYS');
  if (nouvelles) {
    try {
      const cles = JSON.parse(nouvelles);
      if (cles && typeof cles.default === 'string') return cles.default;
    } catch (_) { /* on essaie l'ancienne clé */ }
  }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
}

const supabase = createClient(Deno.env.get('SUPABASE_URL') ?? '', cleSecrete(), {
  auth: { persistSession: false, autoRefreshToken: false },
});

// ---------- Outils base64url ----------------------------------------
function versB64(octets: Uint8Array): string {
  let t = '';
  for (const o of octets) t += String.fromCharCode(o);
  return btoa(t).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
function deB64(texte: string): Uint8Array {
  const b = texte.replaceAll('-', '+').replaceAll('_', '/').padEnd(Math.ceil(texte.length / 4) * 4, '=');
  return Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
}
function concat(...parties: Uint8Array[]): Uint8Array {
  const r = new Uint8Array(parties.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of parties) { r.set(p, i); i += p.length; }
  return r;
}
const texteEnOctets = (t: string) => new TextEncoder().encode(t);

async function hkdf(sel: Uint8Array, matiere: Uint8Array, info: Uint8Array, longueur: number) {
  const cle = await crypto.subtle.importKey('raw', matiere as BufferSource, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: sel as BufferSource, info: info as BufferSource }, cle, longueur * 8));
}

// ---------- Signature de l'app (VAPID, RFC 8292) ---------------------
async function enteteVapid(adresse: string): Promise<string> {
  const publique = Deno.env.get('VAPID_PUBLIC_KEY') ?? '';
  const privee = Deno.env.get('VAPID_PRIVATE_KEY') ?? '';
  const contact = Deno.env.get('VAPID_SUBJECT') ?? '';
  const brute = deB64(publique);
  if (brute.length !== 65 || deB64(privee).length !== 32 || !/^(https:|mailto:)/.test(contact)) {
    throw new Error('CLES_VAPID');
  }
  const cle = await crypto.subtle.importKey('jwk', {
    kty: 'EC', crv: 'P-256', d: privee,
    x: versB64(brute.slice(1, 33)), y: versB64(brute.slice(33, 65)),
  }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);

  const entete = versB64(texteEnOctets(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const contenu = versB64(texteEnOctets(JSON.stringify({
    aud: new URL(adresse).origin,
    exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: contact,
  })));
  const signature = new Uint8Array(await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' }, cle, texteEnOctets(`${entete}.${contenu}`) as BufferSource));
  return `vapid t=${entete}.${contenu}.${versB64(signature)}, k=${publique}`;
}

// ---------- Chiffrement pour le téléphone (RFC 8291, aes128gcm) ------
async function chiffrer(message: string, cleTelephone: string, secretTelephone: string): Promise<Uint8Array> {
  const publiqueTel = deB64(cleTelephone);
  const secretTel = deB64(secretTelephone);

  const paire = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const publiqueServeur = new Uint8Array(await crypto.subtle.exportKey('raw', paire.publicKey));
  const cleTel = await crypto.subtle.importKey('raw', publiqueTel as BufferSource, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const partage = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: cleTel }, paire.privateKey, 256));

  const ikm = await hkdf(secretTel, partage,
    concat(texteEnOctets('WebPush: info\0'), publiqueTel, publiqueServeur), 32);
  const sel = crypto.getRandomValues(new Uint8Array(16));
  const cleContenu = await hkdf(sel, ikm, texteEnOctets('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(sel, ikm, texteEnOctets('Content-Encoding: nonce\0'), 12);

  const aes = await crypto.subtle.importKey('raw', cleContenu as BufferSource, 'AES-GCM', false, ['encrypt']);
  const chiffre = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce as BufferSource }, aes,
    concat(texteEnOctets(message), new Uint8Array([2])) as BufferSource));

  const taille = new Uint8Array(4);
  new DataView(taille.buffer).setUint32(0, 4096);
  return concat(sel, taille, new Uint8Array([publiqueServeur.length]), publiqueServeur, chiffre);
}

/** Envoie une alerte à un téléphone. Renvoie le code de réponse du service. */
async function envoyerAlerte(abo: { endpoint: string; cle_p256dh: string; cle_auth: string }, contenu: object) {
  const corps = await chiffrer(JSON.stringify(contenu), abo.cle_p256dh, abo.cle_auth);
  const reponse = await fetch(abo.endpoint, {
    method: 'POST',
    headers: {
      Authorization: await enteteVapid(abo.endpoint),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: '3600',
      Urgency: 'high',
    },
    body: corps as BufferSource,
  });
  const detail = (await reponse.text().catch(() => '')).slice(0, 200);
  return { statut: reponse.status, detail };
}

// ---------- Réponses ---------------------------------------------------
function entetesCors(demande: Request): Record<string, string> {
  const origine = demande.headers.get('Origin') ?? '';
  return {
    'Access-Control-Allow-Origin': SITES_AUTORISES.includes(origine) ? origine : SITES_AUTORISES[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function repondre(demande: Request, statut: number, contenu: object) {
  return new Response(JSON.stringify(contenu), {
    status: statut,
    headers: { ...entetesCors(demande), 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

// ---------- La fonction ------------------------------------------------
Deno.serve(async (demande) => {
  if (demande.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: entetesCors(demande) });
  }
  if (demande.method !== 'POST') {
    return repondre(demande, 405, { erreur: 'Méthode non autorisée.' });
  }

  // 1) Qui appelle ? (la session de l'app)
  const jeton = (demande.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: session, error: erreurSession } = jeton
    ? await supabase.auth.getUser(jeton)
    : { data: null, error: true };
  if (erreurSession || !session?.user) {
    return repondre(demande, 401, { erreur: 'Connexion expirée : reconnecte-toi.' });
  }

  // 2) Quel téléphone ?
  const corps = await demande.json().catch(() => null);
  const endpoint = typeof corps?.endpoint === 'string' ? corps.endpoint : '';
  if (!ADRESSE_VALIDE.test(endpoint) || endpoint.length > 1000) {
    return repondre(demande, 400, { erreur: 'Adresse d’envoi non reconnue.' });
  }

  const { data: lignes, error: erreurBase } = await supabase.rpc('alertes_abonnement_test', {
    p_user: session.user.id, p_endpoint: endpoint,
  });
  if (erreurBase) {
    console.error('alerte-test : erreur de la base', erreurBase.code, erreurBase.message);
    return repondre(demande, 503, { erreur: 'Service momentanément indisponible.' });
  }
  const abo = Array.isArray(lignes) ? lignes[0] : null;
  if (!abo) {
    return repondre(demande, 404, { erreur: 'Ce téléphone n’est pas inscrit : touche « Activer les alertes ».' });
  }

  // 3) Envoi
  const service = new URL(endpoint).hostname;
  let resultat;
  try {
    resultat = await envoyerAlerte(abo, ALERTE_TEST);
  } catch (e) {
    const cles = e instanceof Error && e.message === 'CLES_VAPID';
    console.error('alerte-test : envoi impossible', service, cles ? 'clés VAPID absentes ou invalides' : String(e));
    return repondre(demande, 502, {
      erreur: cles ? 'Clés d’envoi manquantes dans Supabase (Secrets).' : 'Envoi impossible pour le moment.',
    });
  }
  console.log('alerte-test :', service, resultat.statut, resultat.statut >= 300 ? resultat.detail : '');

  if (resultat.statut >= 200 && resultat.statut < 300) {
    await supabase.rpc('alertes_noter_envoi', { p_endpoint: endpoint, p_reussi: true });
    return repondre(demande, 200, { ok: true });
  }
  if (resultat.statut === 404 || resultat.statut === 410) {
    await supabase.rpc('alertes_noter_envoi', { p_endpoint: endpoint, p_reussi: false });
    return repondre(demande, 410, { erreur: 'Ce téléphone n’est plus inscrit : touche « Activer les alertes ».' });
  }
  if (resultat.statut === 400 || resultat.statut === 403) {
    return repondre(demande, 502, { erreur: `Envoi refusé par ${service} (clés d’envoi ?).` });
  }
  return repondre(demande, 502, { erreur: `Envoi refusé par ${service} (code ${resultat.statut}).` });
});
