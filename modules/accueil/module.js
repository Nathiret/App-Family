// =============================================================
//  MODULE « TABLEAU DE BORD » (dossier « accueil »)
// =============================================================
//  Page d'accueil de l'app : « Bonjour <prénom> », la date et la
//  météo, puis les sections en bulles autour de la maison de la
//  famille. Chaque bulle porte une petite pilule de résumé.
//
//  Le dossier garde le nom « accueil » (adresse #/accueil) ; seul
//  le nom affiché est « Tableau de bord ».
//
//  Réglages : la liste BULLES ci-dessous (x = centre de la bulle,
//  y = haut du cercle, en px dans une zone de 390 × 660). Une
//  bulle dont le module n'est pas dans modules/registre.js
//  apparaît grisée « Bientôt ».
//  Le contour (fin, épais, doublé) suit l'usage de chaque section
//  sur ce téléphone (core/usage.js).
//
//  Les textes affichés sont écrits directement ici : pour en
//  changer un, cherche la phrase dans ce fichier et modifie-la.
// =============================================================

import { h, vider } from '../../core/ui.js';
import { NOM_APP } from '../../core/config.js';
import { avatar } from '../../core/avatar.js';
import { planRadial, ecrirePastille } from '../../core/radial.js';
import { niveauxContour } from '../../core/usage.js';
import { meteoDuFoyer } from '../../core/meteo.js';

// ---------- Réglages ------------------------------------------
const JOURS_A_VENIR = 30;       // le prochain événement est cherché sur 30 jours
const AVATARS_MAX = 5;          // nombre de petits ronds au centre
const TAILLES_AVATARS = [34, 32, 28, 28, 28];

// largeur = largeur maximale de la pilule (px).
const BULLES = [
  { id: 'repas',      nom: 'Repas',           x: 195, y: 36,  icone: 'icones/modules/repas.svg', largeur: 190 },
  { id: 'courses',    nom: 'Courses',         x: 65,  y: 166, icone: 'icones/modules/courses.svg', largeur: 118 },
  { id: 'taches',     nom: 'Tâches',          x: 326, y: 166, icone: 'icones/modules/taches.svg', largeur: 118 },
  { id: 'recettes',   nom: 'Recettes',        x: 120, y: 354, icone: 'icones/modules/recettes.svg', largeur: 150 },
  { id: 'calendrier', nom: 'Calendrier',      x: 276, y: 354, icone: 'icones/modules/calendrier.svg', largeur: 196 },
  { id: 'maison',     nom: 'Maison et Infos', x: 197, y: 527, icone: 'icones/modules/maison.svg', taille: 14, pointille: true, fondPage: true },
];

const JOURS_COURTS = ['Dim.', 'Lun.', 'Mar.', 'Mer.', 'Jeu.', 'Ven.', 'Sam.'];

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

function chargerStyle() {
  if (document.querySelector('link[data-module="accueil"]')) return;
  document.head.append(h('link', { rel: 'stylesheet', href: 'modules/accueil/style.css', 'data-module': 'accueil' }));
}

// ---------- Données des pilules --------------------------------
// Chaque fonction renvoie [texte, options] (ou lève une erreur : la
// pilule reste alors cachée, le reste du tableau de bord fonctionne).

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
  return [`Ce soir\u00A0: ${data[0].titre}`, { fin: data.length > 1 ? `+${data.length - 1}` : '' }];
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
// Aujourd'hui : « 18:30 Dîner · 2 év. » ; un autre jour, sur deux
// lignes : « Jeu. 24 · 18:00 » puis le titre.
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
      if (jour === aujourdhui && occ.debut === occ.fin && avecHeure) {
        const fin = ev.heure_fin ? minutes(ev.heure_fin) : minutes(ev.heure_debut) + 60;
        if (fin < minuteActuelle) continue;
      }
      liste.push({ titre: ev.titre, jour, heure: avecHeure ? String(ev.heure_debut).slice(0, 5) : '' });
    }
  }
  // Par jour ; le même jour : d'abord ceux qui ont une heure, puis les « journée entière ».
  const cle = (e) => `${e.jour} ${e.heure || '99:99'}`;
  liste.sort((a, b) => (cle(a) < cle(b) ? -1 : cle(a) > cle(b) ? 1 : 0));
  if (!liste.length) return ['Rien de prévu'];

  const duJour = liste.filter((e) => e.jour === aujourdhui);
  if (duJour.length) {
    const e = duJour[0];
    return [e.heure ? `${e.heure} ${e.titre}` : e.titre, { fin: duJour.length > 1 ? `·\u00A0${duJour.length}\u00A0év.` : '' }];
  }
  const e = liste[0];
  const d = lireDate(e.jour);
  const quand = e.jour === ajouterJours(aujourdhui, 1) ? 'Demain' : `${JOURS_COURTS[d.getDay()]} ${d.getDate()}`;
  return [`${quand}${e.heure ? ` · ${e.heure}` : ''}`, { ligne2: e.titre }];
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
    // (aussi fait par core/navigation.js ; ici en double par sécurité)
    document.documentElement.dataset.module = 'accueil';
    const { supabase, membre } = contexte;
    const moi = contexte.utilisateur.id;
    const prenom = membre.prenom_affiche || '';
    const modules = contexte.modules || [];
    const present = new Set(modules.map((m) => m.id));

    // --- Salutation, date, météo ---
    const dateAffichee = majuscule(new Date().toLocaleDateString('fr-BE', { weekday: 'long', day: 'numeric', month: 'long' }));
    const meteo = h('span', { class: 'tb-meteo' });
    const tete = h('section', { class: 'rd-tete' },
      h('h2', {}, prenom ? `Bonjour ${prenom} 👋` : 'Bonjour 👋'),
      h('div', { class: 'rd-sous' }, h('span', {}, dateAffichee), meteo));

    // --- Plan radial ---
    const rangAvatars = h('div', { class: 'tb-avatars' });
    const plan = planRadial({
      bulles: BULLES,
      modules,
      centre: { icone: 'icones/modules/famille.svg', nom: NOM_APP, enDessous: rangAvatars },
    });
    if (present.has('maison')) ecrirePastille(plan.pastilles.maison, 'Budget, stock…');

    // Contours selon l'usage sur ce téléphone (Maison et Infos compte aussi ses sous-sections).
    const groupes = {};
    for (const b of BULLES) groupes[b.id] = [b.id, ...modules.filter((m) => m.groupe === b.id).map((m) => m.id)];
    plan.contours(niveauxContour(groupes));

    const racine = h('div', { class: 'rd tb' }, tete, plan.element);
    zone.append(racine);
    plan.ajuster();

    // --- Pilules, avatars, météo (chacun indépendant : une panne n'en gêne pas une autre) ---
    function pastille(id, promesse) {
      return promesse.then(([texte, options]) => ecrirePastille(plan.pastilles[id], texte, options))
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
      meteoDuFoyer(supabase, membre.foyer_id)
        .then((texte) => {
          vider(meteo);
          // Pas encore de ville : petit lien vers Mon compte › Ville de la météo.
          meteo.append(texte || h('a', { href: '#/compte/meteo' }, 'Ajouter la météo'));
          plan.ajuster();   // la ligne de la date peut avoir changé de hauteur
        })
        .catch((e) => console.warn('Tableau de bord : météo indisponible', e));
    }
    rafraichir();

    // --- Mise à jour au retour au premier plan (écouteur retiré en quittant la page) ---
    function auRetour() {
      if (!racine.isConnected) {
        document.removeEventListener('visibilitychange', auRetour);
        return;
      }
      if (document.visibilityState === 'visible') rafraichir();
    }
    document.addEventListener('visibilitychange', auRetour);
  },
};
