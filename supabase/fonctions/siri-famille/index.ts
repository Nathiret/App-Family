// =============================================================
//  FONCTION SERVEUR « siri-famille » (étape 5.8)
// =============================================================
//  Rôle : les trois raccourcis Siri autres que les courses.
//    - « Ajoute une tâche »    : « appeler le garage demain »
//    - « Ajoute à l'agenda »   : « dentiste mardi à 14 h 30 »
//    - « Programme du jour »   : Siri lit les tâches et les
//                                événements du jour.
//
//  Qui l'appelle ? Les raccourcis de l'iPhone (app Raccourcis), avec :
//    méthode POST, corps JSON
//      { "code": "<64 caractères>", "action": "tache" | "agenda" | "programme",
//        "texte": "…", "heure": "…" (seulement 2e question de l'agenda) }
//  La réponse est un simple texte, que le raccourci affiche et que
//  Siri lit à voix haute.
//
//  Agenda sans jour ou sans heure : la fonction répond par une
//  QUESTION qui se termine par « ? » (« Quel jour ? », « Quel jour et
//  à quelle heure ? », « À quelle heure ? Ou toute la journée ? ») ;
//  rien n'est encore ajouté. Le raccourci la pose, puis renvoie la
//  même phrase avec la réponse dans « heure ».
//
//  « Verify JWT » DÉSACTIVÉ dans Supabase : le raccourci n'a pas de
//  compte. C'est le CODE SECRET du téléphone (Mon compte › 🎙️ Siri)
//  qui sert de clé ; c'est la base qui le juge (fonctions SQL du
//  script 05g-siri-famille.sql, réservées au serveur).
//
//  CE FICHIER EST UNE COPIE DE RÉFÉRENCE : la fonction vit dans
//  Supabase (Edge Functions > siri-famille), où elle a été créée
//  par copier-coller. Si tu la modifies, colle la nouvelle version
//  dans Supabase puis clique sur « Deploy ».
//
//  Sécurité :
//   - La clé secrète de la base n'est jamais écrite ici : Supabase
//     la fournit lui-même (SUPABASE_SECRET_KEYS ou
//     SUPABASE_SERVICE_ROLE_KEY).
//   - Aucun prénom n'est écrit ici : ils viennent de la base.
//   - Les journaux ne contiennent que l'action et des nombres :
//     jamais le code, jamais la phrase.
// =============================================================

import { createClient } from 'npm:@supabase/supabase-js@2';

// ---------- Réglages ----------------------------------------------
// Longueur maximale de la phrase dite à Siri (en caractères).
const TEXTE_MAX = 300;

// Programme du jour : nombre d'éléments lus par liste (au-delà,
// Siri dit « et 3 autres »).
const LUS_MAX = 6;

// Heure dite sans « du matin » ni « du soir » : en dessous de cette
// heure, c'est l'après-midi (« à 3 h » → 15 h ; « à 8 h » → 8 h).
const HEURE_MATIN_MIN = 7;

// Catégories de l'agenda devinées par mots-clés (minuscules, sans
// accents). La première catégorie trouvée dans cet ordre l'emporte.
// Les « id » sont ceux de CATEGORIES dans modules/calendrier/module.js.
const MOTS_CATEGORIES: [string, string[]][] = [
  ['anniversaire', ['anniversaire', 'anniv']],
  ['rendez-vous', ['rendez-vous', 'rendez vous', 'rdv', 'dentiste', 'medecin', 'docteur',
    'pediatre', 'kine', 'kinesitherapeute', 'osteo', 'osteopathe', 'gyneco', 'gynecologue',
    'sage-femme', 'echographie', 'echo', 'prise de sang', 'analyse', 'analyses', 'hopital',
    'clinique', 'vaccin', 'vaccination', 'ophtalmo', 'ophtalmologue', 'dermato',
    'dermatologue', 'orthodontiste', 'logopede', 'psy', 'psychologue', 'consultation',
    'controle', 'coiffeur', 'coiffeuse', 'notaire', 'banque', 'garage', 'veterinaire']],
  ['vacances', ['vacances', 'conge', 'conges', 'voyage', 'week-end a', 'sejour']],
  ['echeance', ['echeance', 'date limite', 'payer', 'paiement', 'facture', 'impots',
    'declaration', 'renouveler', 'renouvellement', 'expiration', 'inscription']],
  ['sortie', ['fete', 'soiree', 'restaurant', 'resto', 'souper', 'diner', 'barbecue', 'bbq',
    'apero', 'mariage', 'bapteme', 'communion', 'cinema', 'cine', 'concert', 'spectacle',
    'theatre', 'sortie', 'brunch', 'pique-nique', 'reveillon', 'match']],
  ['enfants', ['ecole', 'creche', 'gardienne', 'accueillante', 'reunion de parents',
    'stage', 'piscine', 'bebe']],
];

// Catégories toujours en « journée entière » (Siri ne demande pas
// l'heure, sauf si la phrase en contient une).
const JOURNEE_D_OFFICE = ['anniversaire', 'vacances', 'echeance'];

// Catégories où l'app propose « Concerne : (enfants) ».
const CATEGORIES_ENFANTS = ['rendez-vous', 'enfants'];

// Débuts de phrase retirés du titre d'une tâche.
const DEBUTS_TACHE = /^(?:(?:une\s+)?(?:tâche|tache)\s*:\s*|(?:ajoute|rajoute|mets|note|crée)[rsz]?\s+(?:une\s+)?(?:tâche|tache)\s*:?\s*|(?:rappelle[- ]moi|pense|penser|n'oublie pas|ne pas oublier)\s+(?:de\s+|d'|à\s+)|(?:il faut|je dois|on doit|faut)\s+)/i;
// Débuts de phrase retirés du titre d'un événement.
const DEBUTS_AGENDA = /^(?:(?:ajoute|rajoute|mets|note|crée)[rsz]?\s+(?:à|a|dans)\s+(?:l'agenda|mon agenda|l'calendrier|le calendrier|au calendrier)\s*:?\s*|(?:ajoute|rajoute|mets|note)[rsz]?\s+(?:au calendrier|à l'agenda)\s*:?\s*)/i;

// Erreurs connues de la dictée de l'iPhone (mot écrit → mot dit).
// Ex. « samedi » est souvent écrit « Sam ». La correction n'est pas
// faite si ce mot est le prénom d'une personne ou d'un enfant du foyer.
const CORRECTIONS_DICTEE: Record<string, string> = {
  sam: 'samedi',
  'je dis': 'jeudi',
  'je dit': 'jeudi',
  'jeu di': 'jeudi',
  'jeu dit': 'jeudi',
};

// Mots qui rendent une tâche importante (retirés du titre).
const IMPORTANT = /(?:^|[\s,;:]+)(?:(?:c'est\s+)?(?:très\s+|super\s+)?(?:importante?|urgente?|prioritaire)|en\s+urgence|en\s+priorité)(?![\p{L}\d])/giu;

// « matin », « soir »… dans la phrase : aide à lire l'heure
// (« mardi soir à 8 h » → 20 h).
const PARTIE_DU_JOUR = /(?<![\p{L}\d])(matin|après-midi|aprem|soir)(?![\p{L}\d])/iu;

// Site autorisé à interroger la fonction depuis un navigateur
// (seulement pour le test de sécurité, qui vérifie le refus).
const SITES_AUTORISES = ['https://nathiret.github.io'];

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

// ---------- Outils de texte -------------------------------------------
const sansAccents = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const echapper = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const AVANT = '(?<![\\p{L}\\d])';     // début de mot
const APRES = '(?![\\p{L}\\d])';      // fin de mot

/** Retire de « t » tout ce que « motif » trouve ; renvoie le texte et les morceaux trouvés. */
function retirer(t: string, motif: RegExp): { texte: string; trouve: RegExpExecArray | null } {
  const m = motif.exec(t);
  if (!m) return { texte: t, trouve: null };
  return { texte: (t.slice(0, m.index) + ' ' + t.slice(m.index + m[0].length)).replace(/\s+/g, ' '), trouve: m };
}

/** Nettoie un titre : espaces, ponctuation et petits mots restés en bout de phrase. */
function nettoyerTitre(t: string): string {
  let x = t.replace(/\s+/g, ' ').replace(/\s+([,;:.])/g, '$1').replace(/([,;:])(?:\s*[,;:])+/g, '$1').trim();
  for (let i = 0; i < 4; i++) {
    const avant = x;
    x = x.replace(/[\s,;:.!?…-]+$/, '').replace(/\s+(?:à|a|au|le|la|les|l'|pour|de|du|d'|des|ce|cette|cet|et|avant|d'ici|vers|dès)$/i, '').trim();
    if (x === avant) break;
  }
  x = x.replace(/^[\s,;:.!?…-]+/, '').trim();
  x = x.replace(/'/g, '’');
  return x.charAt(0).toUpperCase() + x.slice(1);
}

// ---------- Dates -------------------------------------------------------
// Les dates sont calculées « à plat » (jour, mois, année), à partir de
// la date du jour donnée par la base (heure de Bruxelles).
const JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août',
  'septembre', 'octobre', 'novembre', 'décembre'];
const MOIS_MOTIF = '(janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[ûu]t|septembre|octobre|novembre|d[ée]cembre)';
const NOMBRES: Record<string, number> = {
  un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9,
  dix: 10, onze: 11, douze: 12, treize: 13, quatorze: 14, quinze: 15, seize: 16,
  'dix-sept': 17, 'dix-huit': 18, 'dix-neuf': 19, vingt: 20, 'vingt et un': 21,
  'vingt et une': 21, 'vingt-et-une': 21, 'vingt-deux': 22, 'vingt-trois': 23, trente: 30,
  premier: 1,
};
const MOTS_NOMBRES = Object.keys(NOMBRES).sort((a, b) => b.length - a.length).map(echapper).join('|');

type Jour = { a: number; m: number; j: number };   // m : 1 à 12

const versDate = (d: Jour) => new Date(Date.UTC(d.a, d.m - 1, d.j));
const depuisDate = (x: Date): Jour => ({ a: x.getUTCFullYear(), m: x.getUTCMonth() + 1, j: x.getUTCDate() });
const plusJours = (d: Jour, n: number) => depuisDate(new Date(versDate(d).getTime() + n * 86400000));
const jourSemaine = (d: Jour) => (versDate(d).getUTCDay() + 6) % 7;      // 0 = lundi
const ecart = (a: Jour, b: Jour) => Math.round((versDate(b).getTime() - versDate(a).getTime()) / 86400000);
const existe = (a: number, m: number, j: number) => {
  const x = versDate({ a, m, j });
  return x.getUTCMonth() === m - 1 && x.getUTCDate() === j;
};
const texteIso = (d: Jour) => `${d.a}-${String(d.m).padStart(2, '0')}-${String(d.j).padStart(2, '0')}`;
const lireIso = (t: string): Jour => { const [a, m, j] = t.split('-').map(Number); return { a, m, j }; };
const nombre = (t: string) => (/^\d+$/.test(t) ? Number(t) : NOMBRES[t.toLowerCase()] ?? NaN);

/** Prochain jour « j » du mois (aujourd'hui compris), dans un mois qui l'a. */
function prochainQuantieme(auj: Jour, j: number): Jour | null {
  let a = auj.a, m = auj.m;
  if (j < auj.j) { m++; if (m > 12) { m = 1; a++; } }
  for (let i = 0; i < 12; i++) {
    if (existe(a, m, j)) return { a, m, j };
    m++; if (m > 12) { m = 1; a++; }
  }
  return null;
}

type DateLue = { jour: Jour | null; partie: string | null; passee?: boolean };

/**
 * Trouve une date dans la phrase et la retire du texte.
 * aujourd'hui, ce soir, demain (matin), après-demain, lundi (prochain,
 * en huit), le 24, le 24 décembre (2027), le 24/12, dans 3 jours,
 * dans 2 semaines, dans un mois, la semaine prochaine, ce week-end…
 */
function trouverDate(t: string, auj: Jour): { texte: string; date: DateLue } {
  const PREP = `(?:(?:pour|d'ici|avant|dès|à partir de|ce|cette|le)\\s+)?`;
  const PARTIE = `(?:\\s+(matin|midi|après-midi|aprem|soir))?`;
  let r: { texte: string; trouve: RegExpExecArray | null };

  // le 24 décembre 2027 / 24 décembre / le 1er janvier
  r = retirer(t, new RegExp(`${AVANT}${PREP}(?:(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\\s+)?(?:le\\s+)?(\\d{1,2}|1er|${MOTS_NOMBRES})\\s+${MOIS_MOTIF}(?:\\s+(\\d{4}))?${PARTIE}${APRES}`, 'iu'));
  if (r.trouve) {
    const j = r.trouve[1].toLowerCase() === '1er' ? 1 : nombre(r.trouve[1]);
    const nomMois = sansAccents(r.trouve[2]);
    const m = MOIS.findIndex((x) => sansAccents(x) === nomMois) + 1;
    let a = r.trouve[3] ? Number(r.trouve[3]) : auj.a;
    if (!r.trouve[3] && (m < auj.m || (m === auj.m && j < auj.j))) a++;
    if (j >= 1 && existe(a, m, j)) {
      const jour = { a, m, j };
      return { texte: r.texte, date: { jour, partie: r.trouve[4] ?? null, passee: ecart(auj, jour) < 0 } };
    }
  }

  // le 24/12(/2027)
  r = retirer(t, new RegExp(`${AVANT}${PREP}(?:le\\s+)?(\\d{1,2})[/.](\\d{1,2})(?:[/.](\\d{2,4}))?${PARTIE}${APRES}`, 'iu'));
  if (r.trouve) {
    const j = Number(r.trouve[1]), m = Number(r.trouve[2]);
    let a = r.trouve[3] ? Number(r.trouve[3]) : auj.a;
    if (a < 100) a += 2000;
    if (!r.trouve[3] && (m < auj.m || (m === auj.m && j < auj.j))) a++;
    if (m >= 1 && m <= 12 && j >= 1 && existe(a, m, j)) {
      const jour = { a, m, j };
      return { texte: r.texte, date: { jour, partie: r.trouve[4] ?? null, passee: ecart(auj, jour) < 0 } };
    }
  }

  // après-demain / demain / aujourd'hui / ce soir…
  r = retirer(t, new RegExp(`${AVANT}(?:pour\\s+|d'ici\\s+|avant\\s+)?(après[- ]demain|demain|aujourd'hui)${PARTIE}${APRES}`, 'iu'));
  if (r.trouve) {
    const mot = sansAccents(r.trouve[1]).replace(' ', '-');
    const n = mot === 'apres-demain' ? 2 : mot === 'demain' ? 1 : 0;
    return { texte: r.texte, date: { jour: plusJours(auj, n), partie: r.trouve[2] ?? null } };
  }
  r = retirer(t, new RegExp(`${AVANT}(?:pour\\s+)?(?:ce|cet)\\s+(matin|midi|après-midi|aprem|soir)${APRES}`, 'iu'));
  if (r.trouve) return { texte: r.texte, date: { jour: auj, partie: r.trouve[1] } };

  // dans 3 jours / dans une semaine / dans un mois / dans quinze jours
  r = retirer(t, new RegExp(`${AVANT}dans\\s+(\\d{1,3}|${MOTS_NOMBRES})\\s+(jours?|semaines?|mois)${APRES}`, 'iu'));
  if (r.trouve) {
    const n = nombre(r.trouve[1]);
    const unite = sansAccents(r.trouve[2]);
    if (n > 0) {
      let jour: Jour;
      if (unite.startsWith('jour')) jour = plusJours(auj, n);
      else if (unite.startsWith('semaine')) jour = plusJours(auj, 7 * n);
      else {
        let m = auj.m + n, a = auj.a;
        while (m > 12) { m -= 12; a++; }
        let j = auj.j;
        while (!existe(a, m, j)) j--;      // 31 janvier + 1 mois → 28 février
        jour = { a, m, j };
      }
      return { texte: r.texte, date: { jour, partie: null } };
    }
  }

  // la semaine prochaine (= lundi prochain)
  r = retirer(t, new RegExp(`${AVANT}(?:pour\\s+|d'ici\\s+|avant\\s+)?la\\s+semaine\\s+prochaine${APRES}`, 'iu'));
  if (r.trouve) return { texte: r.texte, date: { jour: plusJours(auj, 7 - jourSemaine(auj)), partie: null } };

  // le mois prochain (= le 1er du mois suivant)
  r = retirer(t, new RegExp(`${AVANT}(?:pour\\s+|d'ici\\s+|avant\\s+)?le\\s+mois\\s+prochain${APRES}`, 'iu'));
  if (r.trouve) {
    const jour = auj.m === 12 ? { a: auj.a + 1, m: 1, j: 1 } : { a: auj.a, m: auj.m + 1, j: 1 };
    return { texte: r.texte, date: { jour, partie: null } };
  }

  // ce week-end (samedi qui vient, aujourd'hui si on y est) / le week-end prochain
  r = retirer(t, new RegExp(`${AVANT}(?:pour\\s+|d'ici\\s+|avant\\s+)?(?:(ce)\\s+week-?end|le\\s+week-?end\\s+(prochain)|le\\s+week-?end)${APRES}`, 'iu'));
  if (r.trouve) {
    const js = jourSemaine(auj);
    let n = js <= 5 ? 5 - js : 0;           // samedi = 5 ; dimanche → aujourd'hui
    if (r.trouve[2] && js >= 5) n = 12 - js; // week-end prochain vu du week-end
    return { texte: r.texte, date: { jour: plusJours(auj, n), partie: null } };
  }

  // lundi / lundi prochain / lundi en huit / lundi 22 (le jour du mois l'emporte)
  r = retirer(t, new RegExp(`${AVANT}${PREP}(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)(?:\\s+(\\d{1,2}|1er))?(?:\\s+(prochain|en\\s+huit))?${PARTIE}(?:\\s+(prochain))?${APRES}`, 'iu'));
  if (r.trouve) {
    if (r.trouve[2]) {
      const q = r.trouve[2].toLowerCase() === '1er' ? 1 : Number(r.trouve[2]);
      const jour = prochainQuantieme(auj, q);
      if (jour) return { texte: r.texte, date: { jour, partie: r.trouve[4] ?? null } };
    } else {
      const cible = JOURS.indexOf(r.trouve[1].toLowerCase());
      let n = (cible - jourSemaine(auj) + 7) % 7;
      if (n === 0) n = 7;                   // « mardi » dit un mardi = mardi prochain
      if (r.trouve[3] && /huit/i.test(r.trouve[3])) n += 7;
      return { texte: r.texte, date: { jour: plusJours(auj, n), partie: r.trouve[4] ?? null } };
    }
  }

  // le 24 / le 1er (prochain 24 du mois)
  r = retirer(t, new RegExp(`${AVANT}${PREP.replace('|le', '')}le\\s+(\\d{1,2}|1er|premier)(?![\\p{L}\\d:/.,h])${PARTIE}${APRES}`, 'iu'));
  if (r.trouve) {
    const q = /^(1er|premier)$/i.test(r.trouve[1]) ? 1 : Number(r.trouve[1]);
    const jour = q >= 1 && q <= 31 ? prochainQuantieme(auj, q) : null;
    if (jour) return { texte: r.texte, date: { jour, partie: r.trouve[2] ?? null } };
  }

  return { texte: t, date: { jour: null, partie: null } };
}

// ---------- Heures ------------------------------------------------------
type Heure = { h: number; m: number };
const MOTS_HEURES = 'une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize|quatorze|quinze|seize|dix-sept|dix-huit|dix-neuf|vingt|vingt et une|vingt-et-une|vingt-deux|vingt-trois';
const MOTS_MINUTES = 'cinq|dix|quinze|vingt|vingt-cinq|trente|trente-cinq|quarante|quarante-cinq|cinquante|cinquante-cinq';
const MINUTES: Record<string, number> = { cinq: 5, dix: 10, quinze: 15, vingt: 20, 'vingt-cinq': 25,
  trente: 30, 'trente-cinq': 35, quarante: 40, 'quarante-cinq': 45, cinquante: 50, 'cinquante-cinq': 55 };
const UNE_HEURE =
  `(?:midi|minuit|(?:\\d{1,2}|${MOTS_HEURES})\\s*(?:heures?|h(?![\\p{L}])|:)(?:\\s*(?:\\d{2}|${MOTS_MINUTES})(?![\\p{L}\\d]))?)` +
  `(?:\\s+(?:et\\s+demie?|et\\s+quart|moins\\s+le\\s+quart|moins\\s+(?:\\d{1,2}|${MOTS_MINUTES})))?` +
  `(?:\\s+(?:du\\s+matin|de\\s+l'après-midi|de\\s+l'aprem|du\\s+soir|de\\s+la\\s+nuit))?`;

/** « 14 h 30 », « 9 heures et quart », « midi », « 8 h du soir »… → { h, m } (partie = indice « soir »). */
function lireUneHeure(brut: string, partie: string | null): Heure | null {
  const t = brut.toLowerCase().replace(/\s+/g, ' ').trim();
  let h: number, m = 0;
  if (t.startsWith('midi')) h = 12;
  else if (t.startsWith('minuit')) h = 0;
  else {
    const x = new RegExp(`^(\\d{1,2}|${MOTS_HEURES})\\s*(?:heures?|h|:)\\s*(\\d{2}|${MOTS_MINUTES})?`, 'u').exec(t);
    if (!x) return null;
    h = /^\d+$/.test(x[1]) ? Number(x[1]) : nombre(x[1]);
    if (x[2]) m = /^\d+$/.test(x[2]) ? Number(x[2]) : MINUTES[x[2]];
  }
  if (/et demie?/.test(t)) m += 30;
  else if (/et quart/.test(t)) m += 15;
  else if (/moins le quart/.test(t)) { h -= 1; m = 45; }
  else {
    const moins = new RegExp(`moins (\\d{1,2}|${MOTS_MINUTES})`).exec(t);
    if (moins) { h -= 1; m = 60 - (/^\d+$/.test(moins[1]) ? Number(moins[1]) : MINUTES[moins[1]]); }
  }
  const indice = /du soir|de l'après-midi|de l'aprem/.test(t) ? 'soir'
    : /du matin/.test(t) ? 'matin'
    : /de la nuit/.test(t) ? 'nuit'
    : partie && /soir|après-midi|aprem/i.test(partie) ? 'soir'
    : partie && /matin/i.test(partie) ? 'matin' : null;
  if (!t.startsWith('midi') && !t.startsWith('minuit')) {
    if (indice === 'soir' && h < 12) h += 12;
    else if (indice === null && h >= 1 && h < HEURE_MATIN_MIN) h += 12;
  }
  if (!(h >= 0 && h <= 23 && m >= 0 && m <= 59)) return null;
  return { h, m };
}

type HeuresLues = { journee: boolean; debut: Heure | null; fin: Heure | null };

/** Trouve « toute la journée », « de 14 h à 16 h » ou « à 14 h 30 » et le retire du texte. */
function trouverHeures(t: string, partie: string | null): { texte: string; heures: HeuresLues } {
  let r = retirer(t, new RegExp(`${AVANT}(?:(?:pendant|sur)\\s+)?(?:toute\\s+la\\s+journée|la\\s+journée\\s+entière|journée\\s+entière|toute\\s+la\\s+journée\\s+entière)${APRES}`, 'iu'));
  if (r.trouve) return { texte: r.texte, heures: { journee: true, debut: null, fin: null } };

  // de 14 h à 16 h / entre 14 h et 15 h / 14 h - 16 h
  r = retirer(t, new RegExp(`${AVANT}(?:de|entre|à partir de)?\\s*(${UNE_HEURE})\\s*(?:à|a|et|-|jusqu'à)\\s*(${UNE_HEURE})${APRES}`, 'iu'));
  if (r.trouve) {
    const debut = lireUneHeure(r.trouve[1], partie);
    let fin = lireUneHeure(r.trouve[2], partie);
    if (debut && fin && fin.h * 60 + fin.m <= debut.h * 60 + debut.m && fin.h < 12) fin = { h: fin.h + 12, m: fin.m };
    if (debut && fin && fin.h * 60 + fin.m <= debut.h * 60 + debut.m) fin = null;
    if (debut) return { texte: r.texte, heures: { journee: false, debut, fin } };
  }

  // à 14 h 30 (jusqu'à 16 h)
  r = retirer(t, new RegExp(`${AVANT}(?:à|a|vers|dès|pour)?\\s*(${UNE_HEURE})(?:\\s+jusqu'à\\s+(${UNE_HEURE}))?${APRES}`, 'iu'));
  if (r.trouve) {
    const debut = lireUneHeure(r.trouve[1], partie);
    let fin = r.trouve[2] ? lireUneHeure(r.trouve[2], partie) : null;
    if (debut && fin && fin.h * 60 + fin.m <= debut.h * 60 + debut.m) fin = null;
    if (debut) return { texte: r.texte, heures: { journee: false, debut, fin } };
  }
  return { texte: t, heures: { journee: false, debut: null, fin: null } };
}

/** Réponse à « À quelle heure ? » : comme ci-dessus, plus « 14 », « 14 30 ». */
function lireReponseHeure(reponse: string, partie: string | null): HeuresLues | null {
  const t = reponse.normalize('NFC').replace(/[’]/g, "'").replace(/[.!?…]+$/, '').replace(/\s+/g, ' ').trim();
  const nu = /^(?:à\s+)?(\d{1,2})(?:\s+(\d{2}))?$/i.exec(t);
  if (nu) {
    const x = lireUneHeure(`${nu[1]} h ${nu[2] ?? ''}`, partie);
    return x ? { journee: false, debut: x, fin: null } : null;
  }
  const { texte, heures } = trouverHeures(t, partie);
  if (!heures.journee && !heures.debut) return null;
  // La réponse ne doit contenir que l'heure (sinon on n'a pas compris).
  if (texte.replace(/[\s,.;:!?…-]+/g, '').replace(/^(?:à|a|vers)$/i, '').length > 0) return null;
  return heures;
}

// ---------- Personnes et enfants ----------------------------------------
type Membre = { id: string; prenom: string | null };
type Enfant = { id: string; prenom: string };
type Contexte = { aujourdhui: string; maintenant: string; moi: string; membres: Membre[]; enfants: Enfant[] };

const motifPrenom = (p: string) => {
  const a = echapper(p), b = echapper(sansAccents(p));
  return a.toLowerCase() === b ? a : `${a}|${b}`;
};

/** « pour Charlotte », « pour moi », « pour nous deux »… → la personne (undefined = rien dit). */
function trouverPersonne(t: string, ctx: Contexte): { texte: string; qui: string | null | undefined } {
  let r = retirer(t, new RegExp(`${AVANT}(?:pour|à)\\s+(?:nous\\s+deux|nous|(?:tous|toutes)\\s+les\\s+deux|les\\s+deux|tout\\s+le\\s+monde)${APRES}`, 'iu'));
  if (r.trouve) return { texte: r.texte, qui: null };
  r = retirer(t, new RegExp(`${AVANT}pour\\s+moi${APRES}`, 'iu'));
  if (r.trouve) return { texte: r.texte, qui: ctx.moi };
  for (const m of ctx.membres) {
    if (!m.prenom) continue;
    r = retirer(t, new RegExp(`${AVANT}(?:pour|(?:à\\s+)?confier?\\s+à|confiée?\\s+à)\\s+(?:${motifPrenom(m.prenom)})${APRES}`, 'iu'));
    if (r.trouve) return { texte: r.texte, qui: m.id };
  }
  return { texte: t, qui: undefined };
}

/** Enfants nommés dans la phrase (le prénom reste dans le titre). */
function trouverEnfants(t: string, ctx: Contexte): Enfant[] {
  return ctx.enfants.filter((e) => e.prenom
    && new RegExp(`${AVANT}(?:${motifPrenom(e.prenom)})${APRES}`, 'iu').test(t));
}

function devinerCategorie(titre: string): string | null {
  const t = sansAccents(titre);
  for (const [id, mots] of MOTS_CATEGORIES) {
    if (mots.some((mot) => new RegExp(`(?<![a-z0-9])${echapper(mot)}(?![a-z0-9])`).test(t))) return id;
  }
  return null;
}

// ---------- Ce que la fonction comprend ---------------------------------
/** Nettoie la phrase et corrige les erreurs connues de la dictée. */
function preparer(texte: string, ctx?: Contexte): string {
  let t = texte.normalize('NFC').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
  if (ctx) {
    const prenoms = [...ctx.membres.map((m) => m.prenom), ...ctx.enfants.map((e) => e.prenom)]
      .filter((p): p is string => !!p).map(sansAccents);
    for (const [ecrit, dit] of Object.entries(CORRECTIONS_DICTEE)) {
      if (prenoms.includes(ecrit)) continue;
      t = t.replace(new RegExp(`${AVANT}${echapper(ecrit)}\\.?${APRES}`, 'giu'), dit);
    }
  }
  return t.replace(/^[«"“\s-]+|[»"”\s.!?…]+$/g, '');
}

export type TacheComprise = { titre: string; echeance: string | null; assigne_a: string | null; importante: boolean };

export function comprendreTache(texte: string, ctx: Contexte): TacheComprise | null {
  const auj = lireIso(ctx.aujourdhui);
  let t = preparer(texte, ctx).replace(DEBUTS_TACHE, '');
  const sansImportant = t.replace(IMPORTANT, ' ').trim();
  const importante = sansImportant !== t.trim();
  t = sansImportant.replace(DEBUTS_TACHE, '');
  const p = trouverPersonne(t, ctx); t = p.texte;
  const d = trouverDate(t, auj); t = d.texte;
  const titre = nettoyerTitre(t.replace(DEBUTS_TACHE, ''));
  if (!titre) return null;
  return {
    titre: titre.slice(0, 120),
    echeance: d.date.jour && !d.date.passee ? texteIso(d.date.jour) : null,
    assigne_a: p.qui === undefined ? ctx.moi : p.qui,
    importante,
  };
}

export type EvenementCompris = {
  titre: string; categorie: string; date: string | null; passee: boolean;
  journee: boolean; heure_debut: string | null; heure_fin: string | null;
  pour_qui: string | null; enfants_ids: string[];
};

const hh = (x: Heure | null) => (x ? `${String(x.h).padStart(2, '0')}:${String(x.m).padStart(2, '0')}` : null);

export function comprendreEvenement(texte: string, ctx: Contexte): EvenementCompris | null {
  const auj = lireIso(ctx.aujourdhui);
  let t = preparer(texte, ctx).replace(DEBUTS_AGENDA, '');
  const p = trouverPersonne(t, ctx); t = p.texte;
  // L'heure d'abord (« mardi 14 h 30 » : 14 n'est pas un jour).
  const partie = PARTIE_DU_JOUR.exec(t)?.[1] ?? null;
  const h = trouverHeures(t, partie); t = h.texte;
  const d = trouverDate(t, auj); t = d.texte;
  const titre = nettoyerTitre(t);
  if (!titre) return null;
  const enfants = trouverEnfants(titre, ctx);
  const categorie = devinerCategorie(titre) ?? (enfants.length ? 'enfants' : 'divers');
  const journee = h.heures.journee || (!h.heures.debut && JOURNEE_D_OFFICE.includes(categorie));
  return {
    titre: titre.slice(0, 120),
    categorie,
    date: d.date.jour ? texteIso(d.date.jour) : null,
    passee: !!d.date.passee,
    journee,
    heure_debut: journee ? null : hh(h.heures.debut),
    heure_fin: journee ? null : hh(h.heures.fin),
    pour_qui: p.qui === undefined ? null : p.qui,
    enfants_ids: CATEGORIES_ENFANTS.includes(categorie) ? enfants.map((e) => e.id) : [],
  };
}

/**
 * Complète l'événement avec la réponse à la question (« mardi », « 14 h »,
 * « samedi toute la journée »…). Renvoie 'ok', ou ce qui manque encore :
 * 'jour', 'heure' ou 'passee' (date déjà passée).
 */
export function completerEvenement(ev: EvenementCompris, texte: string, reponse: string, ctx: Contexte): 'ok' | 'jour' | 'heure' | 'passee' {
  const besoinJour = !ev.date;
  const besoinHeure = !ev.journee && !ev.heure_debut;
  const auj = lireIso(ctx.aujourdhui);
  const partieTexte = PARTIE_DU_JOUR.exec(preparer(texte, ctx))?.[1] ?? null;
  let t = preparer(reponse, ctx);

  // Seulement l'heure à trouver : « 14 », « 14 30 », « midi »… acceptés.
  if (!besoinJour) {
    const h = lireReponseHeure(t, PARTIE_DU_JOUR.exec(t)?.[1] ?? partieTexte);
    if (!h) return 'heure';
    ev.journee = h.journee;
    ev.heure_debut = h.journee ? null : hh(h.debut);
    ev.heure_fin = h.journee ? null : hh(h.fin);
    return 'ok';
  }

  // Le jour (et peut-être l'heure) à trouver dans la réponse.
  const partie = PARTIE_DU_JOUR.exec(t)?.[1] ?? partieTexte;
  const h = trouverHeures(t, partie); t = h.texte;
  const d = trouverDate(t, auj); t = d.texte;
  const reste = t.replace(/[\s,.;:!?…-]+/g, ' ').replace(/(?<![\p{L}])(?:à|a|le|la|vers|et|ce|cette|pour|matin|midi|après-midi|aprem|soir)(?![\p{L}])/giu, '').trim();
  if (!d.date.jour || reste) return 'jour';
  if (d.date.passee) return 'passee';
  ev.date = texteIso(d.date.jour);
  if (h.heures.journee) { ev.journee = true; ev.heure_debut = null; ev.heure_fin = null; }
  else if (h.heures.debut) { ev.journee = false; ev.heure_debut = hh(h.heures.debut); ev.heure_fin = hh(h.heures.fin); }
  if (besoinHeure && !ev.journee && !ev.heure_debut) return 'heure';
  return 'ok';
}

// ---------- Phrases dites par Siri ---------------------------------------
function enMinuscule(t: string): string {
  const premierMot = t.split(' ')[0];
  return premierMot.slice(1) === premierMot.slice(1).toLowerCase() ? t.charAt(0).toLowerCase() + t.slice(1) : t;
}
const majuscule = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
function enumerer(elements: string[]): string {
  if (elements.length <= 1) return elements.join('');
  return elements.slice(0, -1).join(', ') + ' et ' + elements[elements.length - 1];
}

/** « demain, mardi 22 décembre », « vendredi 1er janvier 2027 ». */
export function dateParlee(iso: string, aujIso: string): string {
  const d = lireIso(iso), auj = lireIso(aujIso);
  const n = ecart(auj, d);
  const relatif = n === 0 ? 'aujourd’hui, ' : n === 1 ? 'demain, ' : n === 2 ? 'après-demain, ' : '';
  return `${relatif}${JOURS[jourSemaine(d)]} ${d.j === 1 ? '1er' : d.j} ${MOIS[d.m - 1]}${d.a !== auj.a ? ' ' + d.a : ''}`;
}

/** « 14:30 » → « 14 h 30 » ; « 12:00 » → « midi ». */
export function heureParlee(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  if (h === 12 && m === 0) return 'midi';
  if (h === 0 && m === 0) return 'minuit';
  return `${h} h${m ? ' ' + String(m).padStart(2, '0') : ''}`;
}

const prenomDe = (id: string | null, ctx: Contexte) => ctx.membres.find((m) => m.id === id)?.prenom ?? null;

const PHRASES = {
  codeInconnu: 'Ce raccourci n’est plus autorisé. Crée un nouveau code dans l’app : Mon compte, Siri.',
  tropLong: 'C’est trop long d’un coup. Rien n’a été ajouté.',
  tacheVide: 'Je n’ai pas compris la tâche. Rien n’a été ajouté. Réessaie, par exemple : appeler le garage demain.',
  agendaVide: 'Je n’ai pas compris l’événement. Rien n’a été ajouté. Réessaie, par exemple : dentiste mardi à 14 h 30.',
  // Questions quand il manque le jour et / ou l'heure. Elles se
  // terminent TOUJOURS par « ? » : c'est ce que teste le raccourci.
  questionJour: 'Quel jour ?',
  questionJourHeure: 'Quel jour et à quelle heure ?',
  questionHeure: 'À quelle heure ? Ou toute la journée ?',
  datePassee: 'Cette date est déjà passée. Rien n’a été ajouté.',
  // Réponse à la question non comprise : Siri répète ce qu'il a entendu.
  reponseIncomprise: (manque: 'jour' | 'heure', entendu: string) =>
    `Je n’ai pas compris ${manque === 'jour' ? 'le jour' : 'l’heure'} dans « ${entendu.trim().replace(/[.!?…]+$/, '').slice(0, 60)} ». Rien n’a été ajouté.`,
  invalide: 'Je n’ai pas pu l’ajouter. Rien n’a été ajouté.',
  action: 'Ce raccourci est mal réglé : l’action est inconnue.',
  panne: 'L’app est momentanément indisponible. Rien n’a été ajouté, réessaie dans un instant.',
  panneProgramme: 'Le programme est momentanément indisponible. Réessaie dans un instant.',
  methode: 'Méthode non autorisée.',
};

function phraseTache(r: { titre: string; echeance: string | null; assigne_a: string | null; prenom: string | null; importante: boolean }, ctx: Contexte): string {
  const pour = r.assigne_a === ctx.moi ? '' : r.assigne_a === null ? ' pour vous deux' : r.prenom ? ` pour ${r.prenom}` : '';
  const quand = r.echeance ? dateParlee(r.echeance, ctx.aujourdhui) : 'sans date';
  return `${r.importante ? 'Tâche importante ajoutée' : 'Tâche ajoutée'}${pour} : ${enMinuscule(r.titre)}, ${quand}.`;
}

function phraseEvenement(r: { titre: string; date: string; heure_debut: string | null; heure_fin: string | null; prenom: string | null; rappel: string | null }, ctx: Contexte): string {
  const pour = r.prenom ? ` pour ${r.prenom}` : '';
  const quand = dateParlee(r.date, ctx.aujourdhui);
  const heures = !r.heure_debut ? ', toute la journée'
    : r.heure_fin ? ` de ${heureParlee(r.heure_debut)} à ${heureParlee(r.heure_fin)}`
    : ` à ${heureParlee(r.heure_debut)}`;
  const rappel = r.rappel === '1h' ? ' Rappel une heure avant.' : r.rappel === '15min' ? ' Rappel 15 minutes avant.'
    : r.rappel === 'veille' ? ' Rappel la veille au soir.' : '';
  return `Ajouté à l’agenda${pour} : ${enMinuscule(r.titre)}, ${quand}${heures}.${rappel}`;
}

type Programme = {
  aujourdhui: string;
  evenements: { titre: string; heure_debut: string | null; heure_fin: string | null }[];
  taches_jour: { titre: string; importante: boolean }[];
  taches_retard: { titre: string; importante: boolean }[];
};

function liste(elements: string[]): string {
  const lus = elements.slice(0, LUS_MAX);
  const reste = elements.length - lus.length;
  return reste > 0 ? `${lus.join(', ')} et ${reste} ${reste > 1 ? 'autres' : 'autre'}` : enumerer(lus);
}
const pluriel = (n: number, un: string, plusieurs: string) => `${n} ${n > 1 ? plusieurs : un}`;
const nomTache = (t: { titre: string; importante: boolean }) => enMinuscule(t.titre) + (t.importante ? ' (importante)' : '');

export function phraseProgramme(p: Programme): string {
  const d = lireIso(p.aujourdhui);
  const parties = [`Programme du ${JOURS[jourSemaine(d)]} ${d.j === 1 ? '1er' : d.j} ${MOIS[d.m - 1]}.`];
  const ev = p.evenements, tj = p.taches_jour, tr = p.taches_retard;
  if (!ev.length && !tj.length && !tr.length) {
    return `${parties[0]} Rien de prévu : ni événement, ni tâche.`;
  }
  if (ev.length) {
    const lignes = ev.map((e) => (!e.heure_debut ? 'toute la journée, '
      : e.heure_fin ? `de ${heureParlee(e.heure_debut)} à ${heureParlee(e.heure_fin)}, `
      : `à ${heureParlee(e.heure_debut)}, `) + enMinuscule(e.titre));
    const lus = lignes.slice(0, LUS_MAX);
    const reste = lignes.length - lus.length;
    parties.push(`${majuscule(pluriel(ev.length, 'événement', 'événements'))} : ${lus.join(' ; ')}${reste > 0 ? ` ; et ${reste} ${reste > 1 ? 'autres' : 'autre'}` : ''}.`);
  } else {
    parties.push('Aucun événement.');
  }
  if (tj.length) parties.push(`${majuscule(pluriel(tj.length, 'tâche', 'tâches'))} pour aujourd’hui : ${liste(tj.map(nomTache))}.`);
  else parties.push('Aucune tâche pour aujourd’hui.');
  if (tr.length) parties.push(`${majuscule(pluriel(tr.length, 'tâche en retard', 'tâches en retard'))} : ${liste(tr.map(nomTache))}.`);
  return parties.join(' ');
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

function repondre(demande: Request, statut: number, texte: string) {
  return new Response(texte, {
    status: statut,
    headers: { ...entetesCors(demande), 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

/** Appelle une fonction SQL ; renvoie son objet JSON ou null (panne). */
async function base(fonction: string, args: Record<string, unknown>): Promise<Record<string, unknown> | null> {
  const { data, error } = await supabase.rpc(fonction, args);
  if (error || !data || typeof data !== 'object') {
    console.error(`siri-famille : erreur de la base (${fonction})`, error?.code ?? 'réponse vide');
    return null;
  }
  return data as Record<string, unknown>;
}

// ---------- La fonction ------------------------------------------------
Deno.serve(async (demande) => {
  if (demande.method === 'OPTIONS') return new Response(null, { status: 204, headers: entetesCors(demande) });
  if (demande.method !== 'POST') return repondre(demande, 405, PHRASES.methode);

  // 1) Lire le corps : { code, action, texte, heure }
  let corps: Record<string, unknown> = {};
  try {
    const lu = await demande.json();
    if (lu && typeof lu === 'object' && !Array.isArray(lu)) corps = lu;
  } catch (_) { /* corps illisible : traité comme sans code */ }

  const code = typeof corps.code === 'string' ? corps.code.trim() : '';
  if (!/^[0-9a-f]{64}$/.test(code)) return repondre(demande, 401, PHRASES.codeInconnu);

  // « tache », « tâche », « Tâche »… (le clavier de l'iPhone ajoute parfois l'accent).
  const action = typeof corps.action === 'string' ? sansAccents(corps.action.trim()) : '';
  const texte = typeof corps.texte === 'string' ? corps.texte : '';
  const heure = typeof corps.heure === 'string' ? corps.heure : '';
  if (texte.length > TEXTE_MAX || heure.length > TEXTE_MAX) return repondre(demande, 400, PHRASES.tropLong);

  // 2) Programme du jour : une seule question à la base.
  if (action === 'programme') {
    const r = await base('siri_programme', { p_code: code });
    if (!r) return repondre(demande, 503, PHRASES.panneProgramme);
    if (r.statut === 'code_inconnu') { console.log('siri-famille : code refusé'); return repondre(demande, 401, PHRASES.codeInconnu); }
    if (r.statut !== 'ok') return repondre(demande, 503, PHRASES.panneProgramme);
    const p = r as unknown as Programme;
    console.log(`siri-famille : programme lu (${p.evenements.length} év., ${p.taches_jour.length} + ${p.taches_retard.length} tâches)`);
    return repondre(demande, 200, phraseProgramme(p));
  }
  if (action !== 'tache' && action !== 'agenda') return repondre(demande, 400, PHRASES.action);

  // 3) Le contexte (code reconnu, date du jour, prénoms du foyer).
  const c = await base('siri_contexte', { p_code: code });
  if (!c) return repondre(demande, 503, PHRASES.panne);
  if (c.statut === 'code_inconnu') { console.log('siri-famille : code refusé'); return repondre(demande, 401, PHRASES.codeInconnu); }
  if (c.statut !== 'ok') return repondre(demande, 503, PHRASES.panne);
  const ctx = c as unknown as Contexte;

  // 4a) Ajouter une tâche
  if (action === 'tache') {
    const tache = comprendreTache(texte, ctx);
    if (!tache) return repondre(demande, 400, PHRASES.tacheVide);
    const r = await base('siri_ajouter_tache', { p_code: code, p_tache: tache });
    if (!r) return repondre(demande, 503, PHRASES.panne);
    if (r.statut === 'code_inconnu') return repondre(demande, 401, PHRASES.codeInconnu);
    if (r.statut !== 'ok') { console.log('siri-famille : tâche refusée par la base'); return repondre(demande, 400, PHRASES.invalide); }
    console.log(`siri-famille : tâche ajoutée (date : ${tache.echeance ? 'oui' : 'non'})`);
    return repondre(demande, 200, phraseTache(r as never, ctx));
  }

  // 4b) Ajouter à l'agenda
  // « heure » = la réponse à la question du raccourci (jour et / ou heure).
  const ev = comprendreEvenement(texte, ctx);
  if (!ev) return repondre(demande, 400, PHRASES.agendaVide);
  if (ev.passee) return repondre(demande, 400, PHRASES.datePassee);
  const manque = { jour: !ev.date, heure: !ev.journee && !ev.heure_debut };
  if (manque.jour || manque.heure) {
    // Il manque quelque chose : on le demande (rien n'est ajouté).
    if (!heure.trim()) {
      return repondre(demande, 200, manque.jour && manque.heure ? PHRASES.questionJourHeure
        : manque.jour ? PHRASES.questionJour : PHRASES.questionHeure);
    }
    const resultat = completerEvenement(ev, texte, heure, ctx);
    if (resultat !== 'ok') {
      return repondre(demande, 400, resultat === 'passee' ? PHRASES.datePassee
        : PHRASES.reponseIncomprise(resultat, heure));
    }
  }
  const r = await base('siri_ajouter_evenement', {
    p_code: code,
    p_evenement: {
      titre: ev.titre, categorie: ev.categorie, date: ev.date,
      heure_debut: ev.heure_debut, heure_fin: ev.heure_fin,
      pour_qui: ev.pour_qui, enfants_ids: ev.enfants_ids,
    },
  });
  if (!r) return repondre(demande, 503, PHRASES.panne);
  if (r.statut === 'code_inconnu') return repondre(demande, 401, PHRASES.codeInconnu);
  if (r.statut !== 'ok') { console.log('siri-famille : événement refusé par la base'); return repondre(demande, 400, PHRASES.invalide); }
  console.log(`siri-famille : événement ajouté (${ev.journee ? 'journée' : 'avec heure'})`);
  return repondre(demande, 200, phraseEvenement(r as never, ctx));
});
