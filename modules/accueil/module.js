// =============================================================
//  MODULE « TABLEAU DE BORD » (dossier « accueil »)
// =============================================================
//  Page d'accueil de l'app : « Bonjour <prénom> », la date, puis
//  les modules en bulles autour de la maison de la famille.
//  Chaque bulle porte une petite pilule de résumé (articles à
//  acheter, repas du soir, tâches à faire, prochain événement…).
//
//  Le dossier garde le nom « accueil » (adresse #/accueil) ; seul
//  le nom affiché est « Tableau de bord ».
//
//  Réglages : la liste BULLES ci-dessous (position de chaque bulle
//  dans une zone de 390 × 660 px, qui se réduit toute seule sur un
//  écran plus étroit). Une bulle dont le module n'est pas dans
//  modules/registre.js apparaît grisée « Bientôt ».
//
//  Les textes affichés sont écrits directement ici : pour en
//  changer un, cherche la phrase dans ce fichier et modifie-la.
// =============================================================

import { h, vider } from '../../core/ui.js';
import { NOM_APP } from '../../core/config.js';
import { avatar } from '../../core/avatar.js';

// ---------- Réglages ------------------------------------------
const LARGEUR_PLAN = 390;
const HAUTEUR_PLAN = 660;
const CENTRE = { x: 195, y: 262 };
const JOURS_A_VENIR = 30;       // le prochain événement est cherché sur 30 jours
const AVATARS_MAX = 5;          // nombre de petits ronds au centre
const TAILLES_AVATARS = [34, 32, 28, 28, 28];

// Position du CENTRE de chaque bulle (x) et du haut du cercle (y), en px.
// « petit » = nom un peu plus petit (noms longs).
const BULLES = [
  { id: 'repas',      nom: 'Repas',          x: 195, y: 36,  icone: 'icones/modules/repas.svg' },
  { id: 'courses',    nom: 'Courses',        x: 65,  y: 166, icone: 'icones/modules/courses.svg' },
  { id: 'taches',     nom: 'Tâches',         x: 326, y: 166, icone: 'icones/modules/taches.svg' },
  { id: 'recettes',   nom: 'Recettes',       x: 120, y: 354, icone: 'icones/modules/recettes.svg' },
  { id: 'calendrier', nom: 'Calendrier',     x: 276, y: 354, icone: null /* dessinée avec le jour du mois */ },
  { id: 'maison',     nom: 'Maison et Infos', x: 197, y: 527, icone: 'icones/modules/maison.svg', petit: true, pointille: true },
];

// Petits points décoratifs : [x, y, rayon]
const POINTS = [[40, 120, 4], [352, 110, 3], [24, 440, 3], [370, 450, 4], [318, 610, 3], [70, 610, 3], [262, 30, 3]];

const JOURS_COURTS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];

// ---------- Dates (heure locale, jamais toISOString) ----------
const deux = (n) => String(n).padStart(2, '0');
const versTexte = (d) => `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`;
const lireDate = (t) => { const [a, m, j] = t.split('-').map(Number); return new Date(a, m - 1, j, 12); };
function ajouterJours(t, n) {
  const d = lireDate(t);
  d.setDate(d.getDate() + n);
  return versTexte(d);
}
const minutes = (heure) => { const [hh, mm] = String(heure).slice(0, 5).split(':').map(Number); return hh * 60 + mm; };
const majuscule = (t) => t.charAt(0).toUpperCase() + t.slice(1);

// ---------- Style du module -----------------------------------
function chargerStyle() {
  if (document.querySelector('link[data-module="accueil"]')) return;
  document.head.append(h('link', { rel: 'stylesheet', href: 'modules/accueil/style.css', 'data-module': 'accueil' }));
}

// ---------- Petits dessins (SVG) -------------------------------
const NS = 'http://www.w3.org/2000/svg';
function svg(nom, attributs = {}, ...enfants) {
  const el = document.createElementNS(NS, nom);
  for (const [cle, valeur] of Object.entries(attributs)) el.setAttribute(cle, String(valeur));
  for (const enfant of enfants) if (enfant) el.append(enfant);
  return el;
}

/** Décor : cercles, traits vers chaque bulle, petits points. */
function dessinerConstellation() {
  const traits = BULLES.map((b) => svg('line', {
    x1: CENTRE.x, y1: CENTRE.y, x2: b.x, y2: b.y + 42,
    ...(b.pointille ? { 'stroke-dasharray': '4 6' } : {}),
  }));
  return svg('svg', {
    class: 'tb-constellation', 'aria-hidden': 'true', width: LARGEUR_PLAN, height: HAUTEUR_PLAN,
    fill: 'none', stroke: '#E8DACC', 'stroke-width': 1.2,
  },
  svg('circle', { cx: CENTRE.x, cy: CENTRE.y, r: 120 }),
  svg('circle', { cx: CENTRE.x, cy: CENTRE.y, r: 205 }),
  ...traits,
  ...POINTS.map(([cx, cy, r]) => svg('circle', { cx, cy, r, fill: '#E2D2C2', stroke: 'none' })));
}

/** Icône du calendrier avec le numéro du jour (même dessin que icones/modules/calendrier.svg). */
function iconeCalendrier(jour) {
  const texte = svg('text', {
    x: 32, y: 49, 'text-anchor': 'middle', 'font-family': '-apple-system,Inter,Arial,sans-serif',
    'font-size': 19, 'font-weight': 700, fill: '#6B4A3A', stroke: 'none',
  });
  texte.textContent = String(jour);
  return svg('svg', {
    viewBox: '0 0 64 64', width: '100%', height: '100%', fill: 'none', stroke: '#6B4A3A',
    'stroke-width': 2.4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
  },
  svg('rect', { x: 8, y: 12, width: 48, height: 44, rx: 8, fill: '#FFF8EF' }),
  svg('path', { d: 'M8 26V20a8 8 0 0 1 8-8h32a8 8 0 0 1 8 8v6z', fill: '#E6765F' }),
  svg('path', { d: 'M20 7v10M44 7v10' }),
  texte);
}

// ---------- Bulles --------------------------------------------
function creerBulle(b, actif) {
  const dessin = b.icone
    ? h('img', { src: b.icone, alt: '', width: 56, height: 56 })
    : iconeCalendrier(new Date().getDate());
  const cercle = h('span', { class: `tb-cercle tb-f1${b.pointille ? ' tb-cercle-page' : ''}` },
    h('span', { class: 'tb-icone' }, dessin));
  const nom = h('span', { class: `tb-nom${b.petit ? ' petit' : ''}` }, b.nom);
  const pastille = h('span', { class: 'tb-pastille cache' });
  const bulle = actif
    ? h('a', { class: 'tb-bulle', href: `#/${b.id}`, 'aria-label': b.nom }, cercle, nom, pastille)
    : h('div', { class: 'tb-bulle bientot' }, cercle, nom, pastille);
  bulle.style.left = `${b.x}px`;
  bulle.style.top = `${b.y}px`;
  return { bulle, pastille, cercle };
}

/** Écrit le texte d'une pilule. ton : '' (neutre), 'po' (orange), 'pg' (verte). */
function ecrirePastille(el, texte, { ton = '', fin = '' } = {}) {
  vider(el);
  el.className = `tb-pastille${ton ? ` ${ton}` : ''}`;
  el.append(h('span', { class: 'tb-pastille-texte' }, texte));
  if (fin) el.append(h('span', { class: 'tb-pastille-fin' }, fin));
}

// ---------- Données des pilules --------------------------------
// Chaque fonction renvoie le texte de la pilule (ou lève une erreur :
// la pilule reste alors cachée, le reste du tableau de bord fonctionne).

async function pastilleCourses(supabase) {
  const { count, error } = await supabase.from('articles_courses')
    .select('id', { count: 'exact', head: true }).eq('coche', false);
  if (error) throw error;
  if (!count) return ['Liste vide'];
  return [count === 1 ? '1 article' : `${count} articles`, { ton: 'po' }];
}

async function pastilleRepas(supabase, aujourdhui) {
  const { data, error } = await supabase.from('repas_planifies')
    .select('titre, position').eq('jour', aujourdhui).eq('creneau', 'soir')
    .order('position', { ascending: true });
  if (error) throw error;
  if (!data.length) return ['Rien de prévu ce soir'];
  return [`Ce soir : ${data[0].titre}`];
}

// Tâches « à faire » = les miennes et « Tous les deux », pour aujourd'hui ou en retard.
async function pastilleTaches(supabase, moi, aujourdhui) {
  const { count, error } = await supabase.from('taches')
    .select('id', { count: 'exact', head: true })
    .eq('fait', false).lte('echeance', aujourdhui)
    .or(`assigne_a.is.null,assigne_a.eq.${moi}`);
  if (error) throw error;
  if (!count) return ['Rien à faire'];
  return [`${count} à faire`, { ton: 'pg' }];
}

async function pastilleRecettes(supabase) {
  const { count, error } = await supabase.from('recettes')
    .select('id', { count: 'exact', head: true }).eq('favori', true);
  if (error) throw error;
  if (!count) return ['Aucun favori'];
  return [count === 1 ? '1 favori' : `${count} favoris`];
}

// Prochain événement qui me concerne (les miens et « Tous les deux »).
async function pastilleCalendrier(supabase, moi, aujourdhui) {
  const { occurrences } = await import('../calendrier/module.js');
  const limite = ajouterJours(aujourdhui, JOURS_A_VENIR);
  const { data, error } = await supabase.from('evenements')
    .select('titre, pour_qui, journee_entiere, date_debut, date_fin, heure_debut, heure_fin, repetition, repetition_fin')
    .or(`repetition.not.is.null,date_fin.gte.${aujourdhui}`);
  if (error) throw error;

  const maintenant = new Date();
  const minuteActuelle = maintenant.getHours() * 60 + maintenant.getMinutes();
  const liste = [];
  for (const ev of data) {
    if (ev.pour_qui && ev.pour_qui !== moi) continue;
    for (const occ of occurrences(ev, aujourdhui, limite)) {
      const jour = occ.debut < aujourdhui ? aujourdhui : occ.debut;   // en cours = aujourd'hui
      const avecHeure = !ev.journee_entiere && ev.heure_debut && occ.debut === jour;
      // Un événement d'un seul jour déjà terminé n'est plus proposé.
      if (jour === aujourdhui && occ.debut === occ.fin && !ev.journee_entiere && ev.heure_debut) {
        const fin = ev.heure_fin ? minutes(ev.heure_fin) : minutes(ev.heure_debut) + 60;
        if (fin < minuteActuelle) continue;
      }
      liste.push({ titre: ev.titre, jour, heure: avecHeure ? String(ev.heure_debut).slice(0, 5) : '' });
    }
  }
  // Par jour ; le même jour : d'abord ceux qui ont une heure (dans l'ordre), puis les « journée entière ».
  const cle = (e) => `${e.jour} ${e.heure || '99:99'}`;
  liste.sort((a, b) => (cle(a) < cle(b) ? -1 : cle(a) > cle(b) ? 1 : 0));
  if (!liste.length) return ['Rien de prévu'];

  const duJour = liste.filter((e) => e.jour === aujourdhui);
  if (duJour.length) {
    const e = duJour[0];
    return [e.heure ? `${e.heure} ${e.titre}` : e.titre, { fin: duJour.length > 1 ? `· ${duJour.length} év.` : '' }];
  }
  const e = liste[0];
  const d = lireDate(e.jour);
  const quand = e.jour === ajouterJours(aujourdhui, 1) ? 'Demain' : `${JOURS_COURTS[d.getDay()]} ${d.getDate()}`;
  return [`${quand}${e.heure ? ` ${e.heure}` : ''} · ${e.titre}`];
}

// Personnes affichées au centre : moi, l'autre adulte, puis les enfants déjà nés.
async function chargerPersonnes(supabase, moi, aujourdhui) {
  const [m, e] = await Promise.all([
    supabase.from('membres').select('user_id, prenom_affiche'),
    supabase.from('enfants').select('id, prenom, naissance, ordre'),
  ]);
  if (m.error) throw m.error;
  const adultes = [...m.data]
    .sort((a, b) => (b.user_id === moi) - (a.user_id === moi))
    .map((x) => ({ prenom: x.prenom_affiche || '' }));
  const enfants = e.error ? [] : [...e.data]
    .filter((x) => !x.naissance || x.naissance <= aujourdhui)   // pas encore né = pas encore affiché
    .sort((a, b) => (a.ordre - b.ordre) || a.prenom.localeCompare(b.prenom, 'fr'))
    .map((x) => ({ prenom: x.prenom }));
  return [...adultes, ...enfants].slice(0, AVATARS_MAX);
}

// ---------- Le module ------------------------------------------
export default {
  id: 'accueil',            // nom technique (= nom du dossier)
  nom: 'Tableau de bord',   // nom affiché en haut de l'écran
  icone: '🏡',
  ordre: 1,

  async afficher(zone, contexte) {
    chargerStyle();
    const { supabase, membre } = contexte;
    const moi = contexte.utilisateur.id;
    const prenom = membre.prenom_affiche || '';
    const present = new Set((contexte.modules || []).map((m) => m.id));

    // --- Salutation + date (la météo viendra à côté de la date) ---
    const dateAffichee = majuscule(new Date().toLocaleDateString('fr-BE', { weekday: 'long', day: 'numeric', month: 'long' }));
    const meteo = h('span', { class: 'tb-meteo' });
    const salut = h('section', { class: 'tb-salut' },
      h('h2', {}, prenom ? `Bonjour ${prenom} 👋` : 'Bonjour 👋'),
      h('div', { class: 'tb-date' }, h('span', {}, dateAffichee), meteo)
    );

    // --- Plan : décor, bulles, centre ---
    const bulles = {};
    const interieur = h('div', { class: 'tb-interieur' }, dessinerConstellation());
    for (const b of BULLES) {
      const actif = present.has(b.id);
      const e = creerBulle(b, actif);
      bulles[b.id] = e;
      if (!actif) ecrirePastille(e.pastille, 'Bientôt');
      interieur.append(e.bulle);
    }
    if (present.has('maison')) ecrirePastille(bulles.maison.pastille, 'Budget, stock…');

    const rangAvatars = h('div', { class: 'tb-avatars' });
    interieur.append(
      h('div', { class: 'tb-centre' },
        h('img', { src: 'icones/modules/famille.svg', alt: '', width: 62, height: 62 }),
        h('span', { class: 'tb-centre-nom' }, NOM_APP)),
      rangAvatars
    );
    const plan = h('div', { class: 'tb-plan' }, interieur);
    const racine = h('div', { class: 'tb' }, salut, plan);
    zone.append(racine);

    // --- Taille : on réduit le plan sur un écran plus étroit que 390 px ---
    function ajusterEchelle() {
      const e = Math.min(1, racine.clientWidth / LARGEUR_PLAN);
      interieur.style.transform = e < 1 ? `scale(${e})` : '';
      plan.style.width = `${Math.round(LARGEUR_PLAN * e)}px`;
      plan.style.height = `${Math.round(HAUTEUR_PLAN * e)}px`;
    }
    ajusterEchelle();

    // --- Pilules et avatars (chacun indépendant : une panne n'en gêne pas une autre) ---
    function pastille(id, promesse) {
      return promesse.then(([texte, options]) => ecrirePastille(bulles[id].pastille, texte, options))
        .catch((e) => console.error(`Tableau de bord : pilule « ${id} » indisponible`, e));
    }
    function rafraichir() {
      const aujourdhui = versTexte(new Date());
      if (present.has('courses')) pastille('courses', pastilleCourses(supabase));
      if (present.has('repas')) pastille('repas', pastilleRepas(supabase, aujourdhui));
      if (present.has('taches')) pastille('taches', pastilleTaches(supabase, moi, aujourdhui));
      if (present.has('recettes')) pastille('recettes', pastilleRecettes(supabase));
      if (present.has('calendrier')) pastille('calendrier', pastilleCalendrier(supabase, moi, aujourdhui));
      chargerPersonnes(supabase, moi, aujourdhui).then((personnes) => {
        vider(rangAvatars);
        personnes.forEach((p, i) => {
          const rond = avatar(p, TAILLES_AVATARS[i] || 28, i);
          if (i > 0) rond.style.marginLeft = '-6px';
          rangAvatars.append(rond);
        });
      }).catch((e) => console.error('Tableau de bord : personnes indisponibles', e));
    }
    rafraichir();

    // --- Mise à jour au retour au premier plan et si l'écran change de taille ---
    // (les écouteurs se retirent tout seuls quand on quitte le tableau de bord)
    function auRetour() {
      if (!racine.isConnected) return nettoyer();
      if (document.visibilityState === 'visible') rafraichir();
    }
    function auRedimensionnement() {
      if (!racine.isConnected) return nettoyer();
      ajusterEchelle();
    }
    function nettoyer() {
      document.removeEventListener('visibilitychange', auRetour);
      window.removeEventListener('resize', auRedimensionnement);
    }
    document.addEventListener('visibilitychange', auRetour);
    window.addEventListener('resize', auRedimensionnement);
  },
};
