// =============================================================
//  FONCTION SERVEUR « siri-courses » (étape 5.6)
// =============================================================
//  Rôle : recevoir la phrase dite à Siri (« lait, œufs et 2 kg de
//  pommes »), la découper en articles, les ajouter à la liste de
//  courses du foyer, et renvoyer la phrase que Siri dit en retour
//  (« Ajouté aux courses : lait, œufs et 2 kg de pommes. »).
//
//  Qui l'appelle ? Le raccourci « Ajoute aux courses » de l'iPhone
//  (app Raccourcis), avec :
//    méthode POST, corps JSON { "code": "<64 caractères>", "texte": "…" }
//  La réponse est un simple texte, que le raccourci affiche et que
//  Siri lit à voix haute.
//
//  « Verify JWT » DÉSACTIVÉ dans Supabase : le raccourci n'a pas de
//  compte. C'est le CODE SECRET du téléphone (créé dans l'app :
//  Mon compte › 🎙️ Siri) qui sert de clé. La fonction ne le juge pas
//  elle-même : c'est la base qui le reconnaît (fonction SQL
//  siri_ajouter, script 05f-siri.sql, réservée au serveur).
//
//  CE FICHIER EST UNE COPIE DE RÉFÉRENCE : la fonction vit dans
//  Supabase (Edge Functions > siri-courses), où elle a été créée
//  par copier-coller. Si tu la modifies, colle la nouvelle version
//  dans Supabase puis clique sur « Deploy ».
//
//  Sécurité :
//   - La clé secrète de la base n'est jamais écrite ici : Supabase
//     la fournit lui-même (SUPABASE_SECRET_KEYS ou
//     SUPABASE_SERVICE_ROLE_KEY).
//   - Code absent, faux, désactivé ou supprimé : refus (401), rien
//     n'est ajouté.
//   - Les journaux ne contiennent que des nombres : jamais le code,
//     jamais la phrase ni les articles.
//
//  Tout ou rien : si la phrase est refusée (trop d'articles, article
//  trop long…), AUCUN article n'est ajouté, et Siri le dit.
// =============================================================

import { createClient } from 'npm:@supabase/supabase-js@2';

// ---------- Réglages ----------------------------------------------
// Longueur maximale de la phrase dite à Siri (en caractères).
// (Le nombre maximum d'articles, 10, est réglé dans 05f-siri.sql.)
const TEXTE_MAX = 300;

// Site autorisé à interroger la fonction depuis un navigateur
// (seulement pour le test de sécurité, qui vérifie le refus).
const SITES_AUTORISES = ['https://nathiret.github.io'];

// Mots qui séparent deux articles (en plus des virgules).
const SEPARATEURS = /\s*[,;\n]+\s*|\s+(?:et|puis|ainsi que)\s+|\s*&\s*/i;

// Nombres dits en toutes lettres (début d'un article).
const NOMBRES: Record<string, number> = {
  un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7,
  huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12, quinze: 15, vingt: 20,
  trente: 30, quarante: 40, cinquante: 50, cent: 100,
};

// Unités reconnues après un nombre : « 2 litres de lait » → article
// « lait », quantité « 2 litres ».
//  - Symboles : « de » facultatif (« 500 g farine »).
const UNITES_SYMBOLES = ['kg', 'g', 'gr', 'mg', 'l', 'cl', 'ml', 'dl'];
//  - Mots : « de » obligatoire (« 2 sacs poubelle » reste un article).
const UNITES_MOTS = [
  'kilo', 'kilos', 'kilogramme', 'kilogrammes', 'gramme', 'grammes',
  'litre', 'litres', 'centilitre', 'centilitres', 'millilitre', 'millilitres',
  'décilitre', 'décilitres', 'paquet', 'paquets', 'boîte', 'boîtes', 'boite',
  'boites', 'bouteille', 'bouteilles', 'pack', 'packs', 'sachet', 'sachets',
  'pot', 'pots', 'barquette', 'barquettes', 'tranche', 'tranches',
  'demi-douzaine', 'douzaine', 'douzaines', 'filet', 'filets', 'sac', 'sacs',
  'rouleau', 'rouleaux', 'botte', 'bottes', 'tube', 'tubes', 'canette',
  'canettes', 'brique', 'briques', 'carton', 'cartons', 'pièce', 'pièces',
  'tablette', 'tablettes', 'bocal', 'bocaux', 'flacon', 'flacons',
  'gousse', 'gousses', 'part', 'parts',
];

// Petits mots retirés au début d'un article (« du pain » → « pain »).
const ARTICLES = /^(?:un peu d['’]\s*|un peu de\s+|quelques\s+|de la\s+|de l['’]\s*|du\s+|des\s+|de\s+|d['’]\s*|les\s+|le\s+|la\s+|l['’]\s*|un\s+|une\s+)/i;

// Morceaux de phrase qui ne sont pas des articles.
const MOTS_VIDES = new Set([
  'aussi', 'merci', 'stp', 's’il te plaît', "s'il te plaît", 'voilà', 'voila',
  'c’est tout', "c'est tout", 'rien', 'et', 'ok', 'oui',
]);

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

// ---------- Découpage de la phrase ------------------------------------
type Article = { nom: string; quantite: string | null };

const echapper = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const MOTS_NOMBRES = Object.keys(NOMBRES).join('|');
const SYMBOLES = UNITES_SYMBOLES.map(echapper).join('|');
const MOTS_UNITES = [...UNITES_MOTS].sort((a, b) => b.length - a.length).map(echapper).join('|');
// Marqueurs internes (caractères qui ne se dictent pas).
const VIRGULE = '\u2063';   // virgule d'un nombre : « 1,5 »
const DEMI = '\u2064';      // « et demi » : « 1 litre et demi »

// nombre [unité-symbole | unité-mot] [et demi] [de|d'] nom
const QUANTITE = new RegExp(
  `^(\\d+(?:[.${VIRGULE}]\\d+)?|${MOTS_NOMBRES})` +
  `(?:\\s*(${SYMBOLES})(?![\\p{L}])(\\s*${DEMI})?(?:\\s+(?:de\\s+|d['’]\\s*)|\\s+)` +
  `|\\s+(${MOTS_UNITES})(?![\\p{L}-])(\\s*${DEMI})?\\s+(?:de\\s+|d['’]\\s*)` +
  `|\\s+)(.+)$`,
  'iu',
);

/** Une phrase → une liste d'articles { nom, quantite }. */
export function decouper(texte: string): Article[] {
  let t = texte.normalize('NFC').replace(/\s+/g, ' ').trim();
  t = t.replace(/^[«"“'\s-]+|[»"”\s.!?…]+$/g, '');
  t = t.replace(/^(?:ajoute[rsz]?|rajoute[rsz]?|mets|mettre)\s+/i, '');
  t = t.replace(/\s+(?:à|a|sur)\s+(?:la|ma)\s+liste(?:\s+de\s+courses)?$|\s+aux\s+courses$/i, '');
  t = t.replace(/(\d),(\d)/g, `$1${VIRGULE}$2`);
  t = t.replace(/\s+et\s+demie?(?![\p{L}])/giu, ` ${DEMI}`);

  const articles: Article[] = [];
  for (const morceau of t.split(SEPARATEURS)) {
    let m = morceau.replace(/^[\s.!?…:-]+|[\s.!?…:-]+$/g, '').replace(/\s+aussi$/i, '').trim();
    if (!m || MOTS_VIDES.has(m.toLowerCase())) continue;

    let quantite: string | null = null;
    const q = QUANTITE.exec(m);
    if (q) {
      const [, nombreBrut, symbole, demi1, motUnite, demi2, reste] = q;
      const motNombre = nombreBrut.toLowerCase();
      const unite = (symbole ?? motUnite ?? '').toLowerCase();
      const estUnUne = motNombre === 'un' || motNombre === 'une';
      // « une baguette » : « une » est un petit mot, pas une quantité.
      if (!(estUnUne && !unite)) {
        const nombre = motNombre in NOMBRES
          ? String(NOMBRES[motNombre])
          : nombreBrut.replace(VIRGULE, ',').replace('.', ',');
        quantite = nombre + (unite ? ' ' + unite : '') + (demi1 || demi2 ? ' et demi' : '');
        m = reste.trim();
      }
    }
    if (!quantite) m = m.replace(ARTICLES, '');
    m = m.replaceAll(DEMI, 'et demi').replaceAll(VIRGULE, ',').replace(/'/g, '’').replace(/\s+/g, ' ').trim();
    if (!m || MOTS_VIDES.has(m.toLowerCase())) continue;
    articles.push({ nom: m, quantite });
  }
  return articles;
}

// ---------- Phrase dite par Siri --------------------------------------
/** « Lait » → « lait » (mais « IKEA » et « Coca-Cola » restent). */
function enMinuscule(nom: string): string {
  const premierMot = nom.split(' ')[0];
  return premierMot.slice(1) === premierMot.slice(1).toLowerCase()
    ? nom.charAt(0).toLowerCase() + nom.slice(1)
    : nom;
}
const majuscule = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** « a », « a et b », « a, b et c ». */
function enumerer(elements: string[]): string {
  if (elements.length <= 1) return elements.join('');
  return elements.slice(0, -1).join(', ') + ' et ' + elements[elements.length - 1];
}

/** « 2 litres de lait », « 3 baguettes », « 2 kg d’oranges », « œufs ». */
function articleParle(a: { nom: string; quantite: string | null }): string {
  const nom = enMinuscule(a.nom);
  if (!a.quantite) return nom;
  if (/^[\d,]+$/.test(a.quantite)) return `${a.quantite} ${nom}`;
  return `${a.quantite} ${/^[aeiouyhéèêëàâîïôöûüœæ]/i.test(nom) ? 'd’' : 'de '}${nom}`;
}

function phraseOk(ajoutes: Article[], deja: string[]): string {
  const phrases: string[] = [];
  if (ajoutes.length) phrases.push(`Ajouté aux courses : ${enumerer(ajoutes.map(articleParle))}.`);
  if (deja.length) {
    phrases.push(majuscule(`${enumerer(deja.map(enMinuscule))} ${deja.length > 1 ? 'étaient' : 'était'} déjà sur la liste.`));
  }
  return phrases.join(' ') || 'C’est noté.';
}

const PHRASES = {
  codeInconnu: 'Ce raccourci n’est plus autorisé. Crée un nouveau code dans l’app : Mon compte, Siri.',
  vide: 'Je n’ai pas compris l’article. Rien n’a été ajouté. Réessaie, par exemple : du lait et des œufs.',
  tropLong: 'C’est trop long d’un coup. Rien n’a été ajouté.',
  trop: (max: number) => `C’est trop d’articles d’un coup : dis-en ${max} au maximum. Rien n’a été ajouté.`,
  invalide: 'Un des articles est trop long. Rien n’a été ajouté.',
  panne: 'La liste de courses est momentanément indisponible. Rien n’a été ajouté, réessaie dans un instant.',
  methode: 'Méthode non autorisée.',
};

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

function repondre(demande: Request, statut: number, texte: string) {
  return new Response(texte, {
    status: statut,
    headers: {
      ...entetesCors(demande),
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

// ---------- La fonction ------------------------------------------------
Deno.serve(async (demande) => {
  if (demande.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: entetesCors(demande) });
  }
  if (demande.method !== 'POST') {
    return repondre(demande, 405, PHRASES.methode);
  }

  // 1) Lire le corps : { code, texte }
  let corps: Record<string, unknown> = {};
  try {
    const lu = await demande.json();
    if (lu && typeof lu === 'object' && !Array.isArray(lu)) corps = lu;
  } catch (_) { /* corps illisible : traité comme sans code */ }

  const code = typeof corps.code === 'string' ? corps.code.trim() : '';
  if (!/^[0-9a-f]{64}$/.test(code)) {
    return repondre(demande, 401, PHRASES.codeInconnu);
  }

  const texte = typeof corps.texte === 'string' ? corps.texte : '';
  if (texte.length > TEXTE_MAX) {
    return repondre(demande, 400, PHRASES.tropLong);
  }

  // 2) Découper la phrase (une phrase vide est envoyée quand même à
  //    la base, pour qu'un code faux soit toujours refusé en 401).
  const articles = decouper(texte);

  // 3) La base reconnaît le code et ajoute (tout ou rien).
  const { data, error } = await supabase.rpc('siri_ajouter', { p_code: code, p_articles: articles });
  if (error || !data || typeof data !== 'object') {
    console.error('siri-courses : erreur de la base', error?.code ?? 'réponse vide');
    return repondre(demande, 503, PHRASES.panne);
  }

  const resultat = data as { statut: string; max?: number; ajoutes?: Article[]; deja?: string[] };
  switch (resultat.statut) {
    case 'ok': {
      const ajoutes = resultat.ajoutes ?? [];
      const deja = resultat.deja ?? [];
      console.log(`siri-courses : ${ajoutes.length} ajouté(s), ${deja.length} déjà sur la liste`);
      return repondre(demande, 200, phraseOk(ajoutes, deja));
    }
    case 'code_inconnu':
      console.log('siri-courses : code refusé');
      return repondre(demande, 401, PHRASES.codeInconnu);
    case 'vide':
      return repondre(demande, 400, PHRASES.vide);
    case 'trop':
      console.log(`siri-courses : ${articles.length} articles, refusé`);
      return repondre(demande, 400, PHRASES.trop(resultat.max ?? 10));
    case 'invalide':
      return repondre(demande, 400, PHRASES.invalide);
    default:
      console.error('siri-courses : réponse inattendue de la base');
      return repondre(demande, 503, PHRASES.panne);
  }
});
