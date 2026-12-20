// =============================================================
//  FONCTION SERVEUR « alertes-envoi » (étape 5.5)
// =============================================================
//  Rôle : envoyer les alertes automatiques aux téléphones :
//    ☀️ résumé du matin, ❗ veille au soir des tâches importantes,
//    📅 rappel avant un événement, 👉 « … t'a confié : … ».
//
//  Qui l'appelle ? Uniquement la base elle-même (jamais l'app) :
//   - toutes les 15 minutes (planificateur pg_cron) ;
//   - tout de suite quand une tâche est confiée à quelqu'un.
//  Voir le script 05e-alertes-planification.sql.
//
//  Ce que la fonction calcule ? Rien : la base décide quoi envoyer
//  à qui (fonction SQL alertes_a_envoyer, script 05d), avec les
//  réglages de chaque personne et l'heure de Bruxelles. Elle note
//  aussi chaque alerte dans un carnet : jamais deux fois la même.
//  Cette fonction ne fait que chiffrer et livrer.
//
//  « Verify JWT » DÉSACTIVÉ dans Supabase : c'est le code ci-dessous
//  qui contrôle l'appel, avec une clé d'appel secrète fabriquée et
//  rangée dans le coffre de la base (Vault). La fonction ne la
//  connaît pas : elle demande à la base si la clé reçue est la bonne
//  (fonction SQL alertes_cle_valide, réservée au serveur).
//
//  CE FICHIER EST UNE COPIE DE RÉFÉRENCE : la fonction vit dans
//  Supabase (Edge Functions > alertes-envoi), où elle a été créée
//  par copier-coller. Si tu la modifies, colle la nouvelle version
//  dans Supabase puis clique sur « Deploy ».
//
//  Secrets nécessaires (Supabase > Edge Functions > Secrets), les
//  mêmes que pour « alerte-test » :
//    VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT
//  La clé secrète de la base est fournie par Supabase lui-même.
//  Aucune clé n'est écrite ici.
//
//  Sécurité :
//   - Sans la bonne clé d'appel : refus (401), rien n'est lu.
//   - Seuls les services d'envoi Apple, Google, Mozilla et
//     Microsoft sont contactés.
//   - Les journaux ne contiennent que des nombres et des noms de
//     service : ni titre, ni prénom, ni adresse d'envoi.
//   - Le contenu de l'alerte est chiffré pour le téléphone
//     (norme Web Push : RFC 8291 et RFC 8292).
//
//  Depuis R6 (script 10-notifications.sql), chaque alerte porte aussi :
//   - id    : numéro de la notification dans l'historique (page 🔔) ;
//             toucher l'alerte la marque lue ;
//   - badge : nombre de notifications nouvelles, affiché sur l'icône
//             de l'app (iPhone : réglage « Pastilles »).
//
//  Si un téléphone ne répond pas (panne passagère) et qu'aucun
//  autre appareil de la personne n'a reçu l'alerte, elle est remise
//  en attente : nouvel essai au passage suivant (15 min plus tard),
//  tant qu'elle n'est pas trop vieille.
// =============================================================

import { createClient } from 'npm:@supabase/supabase-js@2';

// ---------- Réglages ----------------------------------------------
// Site autorisé à interroger la fonction (seulement pour le test de
// sécurité, qui vérifie qu'elle refuse sans clé).
const SITES_AUTORISES = ['https://nathiret.github.io'];

// Nom de l'en-tête qui porte la clé d'appel (même nom dans 05e).
const ENTETE_CLE = 'x-cle-alertes';

// Services d'envoi acceptés (les mêmes que dans 05c-alertes.sql).
const ADRESSE_VALIDE =
  /^https:\/\/(web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)\/[A-Za-z0-9._~:/?#@!$&'()*+,;=%-]+$/;

// Envois en même temps (au plus) et attente maximale par envoi.
const ENVOIS_SIMULTANES = 8;
const ATTENTE_MAX_MS = 10000;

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
/** Lit et contrôle les clés VAPID (une fois par appel). */
async function clesVapid() {
  const publique = Deno.env.get('VAPID_PUBLIC_KEY') ?? '';
  const privee = Deno.env.get('VAPID_PRIVATE_KEY') ?? '';
  const contact = Deno.env.get('VAPID_SUBJECT') ?? '';
  let brute: Uint8Array;
  try {
    brute = deB64(publique);
    if (brute.length !== 65 || deB64(privee).length !== 32 || !/^(https:|mailto:)/.test(contact)) throw new Error();
  } catch (_) {
    throw new Error('CLES_VAPID');
  }
  const cle = await crypto.subtle.importKey('jwk', {
    kty: 'EC', crv: 'P-256', d: privee,
    x: versB64(brute.slice(1, 33)), y: versB64(brute.slice(33, 65)),
  }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']).catch(() => { throw new Error('CLES_VAPID'); });
  return { publique, contact, cle };
}
type ClesVapid = Awaited<ReturnType<typeof clesVapid>>;

/** En-tête de signature, un par service d'envoi (réutilisé pour tout l'appel). */
async function enteteVapid(cles: ClesVapid, adresse: string, memoire: Map<string, Promise<string>>): Promise<string> {
  const origine = new URL(adresse).origin;
  if (!memoire.has(origine)) {
    memoire.set(origine, (async () => {
      const entete = versB64(texteEnOctets(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
      const contenu = versB64(texteEnOctets(JSON.stringify({
        aud: origine,
        exp: Math.floor(Date.now() / 1000) + 12 * 3600,
        sub: cles.contact,
      })));
      const signature = new Uint8Array(await crypto.subtle.sign(
        { name: 'ECDSA', hash: 'SHA-256' }, cles.cle, texteEnOctets(`${entete}.${contenu}`) as BufferSource));
      return `vapid t=${entete}.${contenu}.${versB64(signature)}, k=${cles.publique}`;
    })());
  }
  return memoire.get(origine)!;
}

// ---------- Chiffrement pour le téléphone (RFC 8291, aes128gcm) ------
// (identique à « alerte-test »)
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

// ---------- Une alerte, telle que la base la donne ---------------------
type Ligne = {
  user_id: string; cle: string;
  endpoint: string; cle_p256dh: string; cle_auth: string;
  titre: string; texte: string | null; lien: string; groupe: string; ttl: number;
  notification_id: string | null; badge: number | null;
};

const NUMERO_VALIDE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Résultat d'un envoi vers un appareil.
type Issue = 'recue' | 'expiree' | 'refusee' | 'passagere';

/** Envoie une alerte à un appareil et dit comment ça s'est passé. */
async function envoyer(l: Ligne, cles: ClesVapid, memoire: Map<string, Promise<string>>): Promise<Issue> {
  const service = (() => { try { return new URL(l.endpoint).hostname; } catch (_) { return '?'; } })();
  if (!ADRESSE_VALIDE.test(l.endpoint) || l.endpoint.length > 1000) {
    console.error('alertes-envoi : adresse d’envoi non reconnue', service);
    return 'refusee';
  }
  const contenu = {
    titre: String(l.titre ?? '').slice(0, 120),
    texte: String(l.texte ?? '').slice(0, 1000),
    lien: typeof l.lien === 'string' && l.lien.startsWith('#/') ? l.lien : '#/',
    groupe: String(l.groupe ?? '').slice(0, 100),
    id: typeof l.notification_id === 'string' && NUMERO_VALIDE.test(l.notification_id) ? l.notification_id : '',
    badge: Number.isInteger(l.badge) ? Math.max(0, Math.min(Number(l.badge), 999)) : null,
  };
  const ttl = Math.max(60, Math.min(Number(l.ttl) || 3600, 86400));
  try {
    const corps = await chiffrer(JSON.stringify(contenu), l.cle_p256dh, l.cle_auth);
    const reponse = await fetch(l.endpoint, {
      method: 'POST',
      headers: {
        Authorization: await enteteVapid(cles, l.endpoint, memoire),
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: String(ttl),
        Urgency: 'high',
      },
      body: corps as BufferSource,
      signal: AbortSignal.timeout(ATTENTE_MAX_MS),
    });
    const detail = reponse.status >= 300 ? (await reponse.text().catch(() => '')).slice(0, 200) : '';
    await reponse.body?.cancel().catch(() => {});
    const s = reponse.status;
    if (s >= 200 && s < 300) return 'recue';
    if (s === 404 || s === 410) return 'expiree';
    console.error('alertes-envoi : refus du service', service, s, detail);
    if (s === 429 || s >= 500) return 'passagere';
    return 'refusee';
  } catch (e) {
    console.error('alertes-envoi : service injoignable', service, e instanceof Error ? e.name : 'erreur');
    return 'passagere';
  }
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

  // 1) Bonne clé d'appel ? (c'est la base qui la garde et qui juge)
  const cle = demande.headers.get(ENTETE_CLE) ?? '';
  if (cle.length < 32 || cle.length > 200) {
    return repondre(demande, 401, { erreur: 'Accès refusé.' });
  }
  const { data: valide, error: erreurCle } = await supabase.rpc('alertes_cle_valide', { p_cle: cle });
  if (erreurCle) {
    console.error('alertes-envoi : contrôle de la clé impossible', erreurCle.code, erreurCle.message);
    return repondre(demande, 503, { erreur: 'Service momentanément indisponible.' });
  }
  if (valide !== true) {
    return repondre(demande, 401, { erreur: 'Accès refusé.' });
  }

  // 2) Clés d'envoi présentes ? (sinon on ne réserve rien : rien n'est perdu)
  let cles: ClesVapid;
  try {
    cles = await clesVapid();
  } catch (_) {
    console.error('alertes-envoi : clés VAPID absentes ou invalides (Secrets)');
    return repondre(demande, 500, { erreur: 'Clés d’envoi manquantes dans Supabase (Secrets).' });
  }

  // 3) Ce qu'il faut envoyer maintenant (déjà réservé dans le carnet)
  const { data, error } = await supabase.rpc('alertes_a_envoyer');
  if (error) {
    console.error('alertes-envoi : erreur de la base', error.code, error.message);
    return repondre(demande, 503, { erreur: 'Service momentanément indisponible.' });
  }
  const lignes: Ligne[] = Array.isArray(data) ? data : [];
  if (lignes.length === 0) {
    return repondre(demande, 200, { ok: true, alertes: 0 });
  }

  // 4) Envoi à chaque appareil (quelques-uns à la fois)
  const memoire = new Map<string, Promise<string>>();
  const issues: Issue[] = new Array(lignes.length);
  let suivant = 0;
  async function ouvrier() {
    while (suivant < lignes.length) {
      const i = suivant++;
      issues[i] = await envoyer(lignes[i], cles, memoire);
    }
  }
  await Promise.all(Array.from({ length: Math.min(ENVOIS_SIMULTANES, lignes.length) }, ouvrier));

  // 5) Carnet : appareils joignables, appareils disparus
  const parAppareil = new Map<string, Issue>();
  lignes.forEach((l, i) => {
    const avant = parAppareil.get(l.endpoint);
    if (avant === 'recue' || avant === 'expiree') return;
    parAppareil.set(l.endpoint, issues[i]);
  });
  for (const [endpoint, issue] of parAppareil) {
    if (issue !== 'recue' && issue !== 'expiree') continue;
    const { error: e } = await supabase.rpc('alertes_noter_envoi', { p_endpoint: endpoint, p_reussi: issue === 'recue' });
    if (e) console.error('alertes-envoi : carnet des appareils non mis à jour', e.code);
  }

  // 6) Alerte reçue par aucun appareil à cause d'une panne passagère :
  //    on la remet en attente (nouvel essai au passage suivant).
  const parAlerte = new Map<string, { user_id: string; cle: string; issues: Issue[] }>();
  lignes.forEach((l, i) => {
    const k = `${l.user_id}|${l.cle}`;
    if (!parAlerte.has(k)) parAlerte.set(k, { user_id: l.user_id, cle: l.cle, issues: [] });
    parAlerte.get(k)!.issues.push(issues[i]);
  });
  let remises = 0;
  for (const a of parAlerte.values()) {
    if (!a.issues.includes('recue') && a.issues.includes('passagere')) {
      const { error: e } = await supabase.rpc('alertes_annuler', { p_user: a.user_id, p_cle: a.cle });
      if (e) console.error('alertes-envoi : remise en attente impossible', e.code);
      else remises++;
    }
  }

  const bilan = {
    ok: true,
    alertes: parAlerte.size,
    envois: lignes.length,
    recues: issues.filter((x) => x === 'recue').length,
    expirees: issues.filter((x) => x === 'expiree').length,
    refusees: issues.filter((x) => x === 'refusee').length,
    passageres: issues.filter((x) => x === 'passagere').length,
    remises_en_attente: remises,
  };
  console.log('alertes-envoi :', JSON.stringify(bilan));
  return repondre(demande, 200, bilan);
});
