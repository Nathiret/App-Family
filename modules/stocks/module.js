// =============================================================
//  MODULE « STOCK / PLACARDS »
// =============================================================
//  Ce qu'on a à la maison (placard, frigo, congélateur…), une
//  ligne par article :
//  - quantité réglée directement sur la ligne (− / +), mise à jour
//    en direct sur les deux téléphones ;
//  - « Bientôt périmé » en haut de la liste ;
//  - « à racheter » (épuisé ou sous un seuil) → écran de
//    vérification puis ajout à la liste de courses ;
//  - ajout rapide : écrire le nom puis toucher l'emplacement ;
//  - « Ranger dans le stock » : ouvert par les Courses (adresse
//    #/courses/ranger) quand on retire des articles cochés qui
//    sont suivis ici (fonction afficherRanger, plus bas).
//
//  Base de données : table « stocks » et fonction
//  « stock_ajuster » (script supabase/12-stocks.sql).
//  Rangé sous « Maison et Infos » (modules/registre.js, GROUPES).
//
//  Les textes affichés sont écrits directement ici : pour en
//  changer un, cherche la phrase dans ce fichier et modifie-la.
// =============================================================

import { h, vider } from '../../core/ui.js';
import { ligneGlissable, fermerLigneOuverte } from '../../core/glisser.js';
import { RAYONS } from '../courses/module.js';


// -------------------------------------------------------------
//  RÉGLAGES
// -------------------------------------------------------------
//  EMPLACEMENTS : tu peux changer le NOM, l'ICÔNE et l'ordre des
//  lignes. Ne change PAS l'« id » d'un emplacement existant (les
//  articles déjà rangés là seraient mis dans le premier de la
//  liste). Pour en ajouter un : copie une ligne et donne-lui un
//  nouvel id (minuscules, sans espace ni accent, tirets permis).
// -------------------------------------------------------------
export const EMPLACEMENTS = [
  { id: 'placard',       icone: '🥫', nom: 'Placard' },
  { id: 'frigo',         icone: '🥛', nom: 'Frigo' },
  { id: 'congelateur',   icone: '❄️', nom: 'Congélateur' },
  { id: 'cave',          icone: '🍷', nom: 'Cave / réserve' },
  { id: 'bebe',          icone: '🍼', nom: 'Bébé' },
  { id: 'salle-de-bain', icone: '🧴', nom: 'Salle de bain' },
  { id: 'entretien',     icone: '🧽', nom: 'Entretien' },
];

const JOURS_BIENTOT_PERIME = 7;   // « Bientôt périmé » : dans 7 jours ou moins (ou déjà périmé)
const QUANTITE_MAX = 999;         // même limite que la base
const SEUIL_MAX = 99;             // « à racheter quand il en reste … ou moins »
const DELAI_ENVOI = 400;          // ms : plusieurs appuis rapides sur − / + = un seul envoi
const RANGER_MAX = 99;            // « Ranger dans le stock » : + 99 au plus par article

const COLONNES = 'id, nom, nom_cle, quantite, unite, seuil, emplacement, rayon, peremption, note, cree_le';


// -------------------------------------------------------------
//  Petits outils
// -------------------------------------------------------------
const cle = (texte) => (texte || '').trim().toLowerCase();
const pad = (n) => String(n).padStart(2, '0');
const versTexte = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const lireDate = (t) => { const [a, m, j] = t.split('-').map(Number); return new Date(a, m - 1, j, 12); };
const aujourdhui = () => versTexte(new Date());
const ecartJours = (t) => Math.round((lireDate(t) - lireDate(aujourdhui())) / 86400000);
const dateValide = (t) => /^\d{4}-\d{2}-\d{2}$/.test(t || '') && t >= '2000-01-01' && t <= '2100-12-31';

const JOURS_COURTS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
const MOIS_COURTS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
function dateCourte(t, avecJour = false) {
  const d = lireDate(t);
  const annee = d.getFullYear() !== new Date().getFullYear() ? ` ${d.getFullYear()}` : '';
  return `${avecJour ? `${JOURS_COURTS[d.getDay()]} ` : ''}${d.getDate()}\u00a0${MOIS_COURTS[d.getMonth()]}${annee}`;
}

function textePeremption(t) {
  const n = ecartJours(t);
  if (n < -1) return `périmé depuis ${-n}\u00a0jours`;
  if (n === -1) return 'périmé depuis hier';
  if (n === 0) return 'périme aujourd’hui';
  if (n === 1) return 'périme demain';
  if (n <= JOURS_BIENTOT_PERIME) return `périme dans ${n}\u00a0jours`;
  return `périme le ${dateCourte(t)}`;
}

const emplacement = (id) => EMPLACEMENTS.find((e) => e.id === id) || EMPLACEMENTS[0];
const rayonValide = (id) => (RAYONS.some((r) => r.id === id) ? id : 'divers');
const ordreRayon = (id) => RAYONS.findIndex((r) => r.id === rayonValide(id));

/** Vrai si l'article est à racheter (épuisé ou sous son seuil). */
export function estARacheter(a) {
  return a.seuil !== null && a.seuil !== undefined && a.quantite <= a.seuil;
}
/** Vrai si l'article périme dans 7 jours ou moins (ou est déjà périmé), et qu'il en reste. */
export function estBientotPerime(a) {
  return Boolean(a.peremption) && a.quantite > 0 && ecartJours(a.peremption) <= JOURS_BIENTOT_PERIME;
}

/**
 * Résumé pour la pilule de « Maison et Infos » :
 * { aRacheter: nombre, bientotPerimes: nombre }.
 */
export async function resumeStock(supabase) {
  const { data, error } = await supabase.from('stocks').select('quantite, seuil, peremption');
  if (error) throw error;
  return {
    aRacheter: data.filter(estARacheter).length,
    bientotPerimes: data.filter(estBientotPerime).length,
  };
}

function chargerStyle() {
  if (document.querySelector('link[data-module="stocks"]')) return;
  document.head.append(h('link', { rel: 'stylesheet', href: 'modules/stocks/style.css', 'data-module': 'stocks' }));
}

function aller(chemin, remplacer = false) {
  if (remplacer) location.replace(`#/${chemin}`);
  else location.hash = `#/${chemin}`;
}

const pluriel = (n, un, plusieurs) => `${n}\u00a0${n > 1 ? plusieurs : un}`;


// -------------------------------------------------------------
//  Données gardées en mémoire entre deux écrans
// -------------------------------------------------------------
const etat = {
  articles: [],
  charge: false,
  frequents: [],      // mémoire des achats (rayon de la dernière fois, suggestions)
  filtre: 'tout',     // 'tout' ou un id d'emplacement
  defilement: 0,
  brouillon: null,    // pré-remplissage du formulaire
};
let nettoyagePrecedent = null;

async function chargerArticles(supabase) {
  const { data, error } = await supabase.from('stocks').select(COLONNES).order('nom');
  if (error) throw error;
  etat.articles = data;
  etat.charge = true;
}

async function chargerFrequents(supabase) {
  const { data, error } = await supabase.from('articles_frequents')
    .select('nom, nom_cle, rayon')
    .order('nb_achats', { ascending: false })
    .limit(300);
  if (error) throw error;
  etat.frequents = data;
}

function memoriser(ligne) {
  const i = etat.articles.findIndex((a) => a.id === ligne.id);
  if (i >= 0) etat.articles[i] = ligne;
  else etat.articles.push(ligne);
}

const trierParNom = (a, b) => a.nom.localeCompare(b.nom, 'fr', { sensitivity: 'base' });


export default {
  id: 'stocks',
  nom: 'Stock / Placards',
  icone: '🥫',
  icone_svg: 'icones/modules/stock.svg',
  ordre: 7,

  async afficher(zone, contexte) {
    chargerStyle();
    if (nettoyagePrecedent) nettoyagePrecedent();
    const [, premier] = location.hash.replace(/^#\/?/, '').split('/');
    if (premier === 'nouveau') return afficherFormulaire(zone, contexte, null);
    if (premier === 'racheter') return afficherRacheter(zone, contexte);
    if (premier) return afficherFormulaire(zone, contexte, premier);
    return afficherListe(zone, contexte);
  },
};


// =============================================================
//  ÉCRAN 1 — LA LISTE
// =============================================================
async function afficherListe(zone, contexte) {
  const { supabase, message } = contexte;
  const attente = new Map();   // id → { delta, minuteur } : appuis − / + pas encore envoyés

  // ---------- Ajout rapide ------------------------------------
  const suggestions = h('datalist', { id: 'stocks-suggestions' });
  const champ = h('input', {
    type: 'text', class: 'stocks-champ-rapide', maxlength: 80, autocomplete: 'off',
    autocapitalize: 'sentences', enterkeyhint: 'done', placeholder: 'Ajouter un article…',
    list: 'stocks-suggestions', 'aria-label': 'Nouvel article',
  });
  const boutonPlus = h('button', {
    type: 'button', class: 'bouton principal stocks-plus', 'aria-label': 'Nouvel article avec tous les réglages',
    onclick: () => ouvrirNouveau(),
  });
  const zoneRapide = h('div', { class: 'stocks-rapide' });
  const ajout = h('div', { class: 'stocks-ajout' }, champ, boutonPlus, suggestions);

  champ.addEventListener('input', dessinerRapide);
  champ.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter') return;
    ev.preventDefault();
    const nom = champ.value.trim();
    if (!nom) return;
    const existant = articleDuNom(nom);
    if (existant) ajouterUn(existant);
    else ajouterRapide(emplacementPropose());
  });

  const zoneBandeau = h('div', {});
  const zoneFiltres = h('div', { class: 'stocks-puces', role: 'group', 'aria-label': 'Emplacements' });
  const zoneListe = h('div', { class: 'stocks-liste' });
  const zoneBas = h('div', {});
  zone.append(ajout, zoneRapide, zoneBandeau, zoneFiltres, zoneListe, zoneBas);

  const articleDuNom = (nom) => etat.articles.find((a) => a.nom_cle === cle(nom));
  const emplacementPropose = () => (etat.filtre !== 'tout' ? etat.filtre : EMPLACEMENTS[0].id);

  function dessinerSuggestions() {
    vider(suggestions);
    const dansLeStock = new Set(etat.articles.map((a) => a.nom_cle));
    for (const f of etat.frequents.filter((x) => !dansLeStock.has(x.nom_cle)).slice(0, 60)) {
      suggestions.append(h('option', { value: f.nom }));
    }
  }

  function dessinerRapide() {
    vider(zoneRapide);
    const nom = champ.value.trim();
    if (!nom) return;
    const puce = (texte, action, classe = '') =>
      h('button', { type: 'button', class: `stocks-puce stocks-puce-rapide ${classe}`.trim(), onclick: action }, texte);
    const existant = articleDuNom(nom);
    if (existant) {
      const emp = emplacement(existant.emplacement);
      zoneRapide.append(
        puce(`+1 à «\u00a0${existant.nom}\u00a0» (${existant.quantite})`, () => ajouterUn(existant)),
        puce(`Modifier · ${emp.icone} ${emp.nom}`, () => ouvrir(existant), 'options'));
      return;
    }
    // L'emplacement filtré d'abord, puis les autres.
    const premier = emplacementPropose();
    const ordre = [emplacement(premier), ...EMPLACEMENTS.filter((e) => e.id !== premier)];
    for (const e of ordre) zoneRapide.append(puce(`+ ${e.icone} ${e.nom}`, () => ajouterRapide(e.id)));
    zoneRapide.append(puce('Plus d’options…', () => ouvrirNouveau(), 'options'));
    zoneRapide.scrollLeft = 0;
  }

  // ---------- Dessin complet ----------------------------------
  function dessiner() {
    if (!zoneListe.isConnected) return;
    fermerLigneOuverte();
    dessinerSuggestions();
    dessinerBandeau();

    // Filtres : seulement les emplacements qui ont des articles.
    const presents = EMPLACEMENTS.filter((e) => etat.articles.some((a) => emplacement(a.emplacement).id === e.id));
    if (etat.filtre !== 'tout' && !presents.some((e) => e.id === etat.filtre)) etat.filtre = 'tout';
    vider(zoneFiltres);
    if (presents.length > 1) {
      const choix = [{ id: 'tout', nom: 'Tout' }, ...presents.map((e) => ({ id: e.id, nom: `${e.icone} ${e.nom}` }))];
      for (const c of choix) {
        zoneFiltres.append(h('button', {
          type: 'button',
          class: `stocks-puce${c.id === etat.filtre ? ' actif' : ''}`,
          'aria-pressed': c.id === etat.filtre ? 'true' : 'false',
          onclick: () => { etat.filtre = c.id; dessiner(); dessinerRapide(); },
        }, c.nom));
      }
    }

    const visibles = etat.filtre === 'tout'
      ? etat.articles
      : etat.articles.filter((a) => emplacement(a.emplacement).id === etat.filtre);

    vider(zoneListe);
    if (!etat.articles.length) {
      zoneListe.append(h('div', { class: 'carte stocks-vide' },
        h('p', { class: 'stocks-vide-titre' }, 'Le stock est vide'),
        h('p', { class: 'petit' }, 'Écris un article ci-dessus, puis touche l’endroit où il est rangé.')));
      vider(zoneBas);
      return;
    }

    // Bientôt périmé (en haut, avec l'emplacement dans les détails)
    const perimes = visibles.filter(estBientotPerime)
      .sort((a, b) => a.peremption.localeCompare(b.peremption) || trierParNom(a, b));
    if (perimes.length) {
      const dejaPerime = perimes.some((a) => ecartJours(a.peremption) < 0);
      zoneListe.append(h('section', { class: `stocks-section stocks-section-perime${dejaPerime ? ' alerte' : ''}` },
        h('h3', { class: 'stocks-section-titre' }, 'Bientôt périmé', h('span', { class: 'stocks-section-nombre' }, String(perimes.length))),
        h('ul', { class: 'glisse-liste' }, perimes.map((a) => ligneArticle(a, true)))));
    }

    // Puis par emplacement
    const reste = visibles.filter((a) => !estBientotPerime(a));
    for (const e of EMPLACEMENTS) {
      const liste = reste.filter((a) => emplacement(a.emplacement).id === e.id).sort(trierParNom);
      if (!liste.length) continue;
      zoneListe.append(h('section', { class: 'stocks-section' },
        h('h3', { class: 'stocks-section-titre' }, `${e.icone} ${e.nom}`, h('span', { class: 'stocks-section-nombre' }, String(liste.length))),
        h('ul', { class: 'glisse-liste' }, liste.map((a) => ligneArticle(a, false)))));
    }

    vider(zoneBas);
    zoneBas.append(h('p', { class: 'petit centre stocks-astuce' },
      'Astuce : touche − ou + pour changer la quantité, le nom pour tout modifier, et fais glisser la ligne vers la gauche pour la supprimer.'));
  }

  // ---------- Bandeau « à racheter » --------------------------
  function dessinerBandeau() {
    vider(zoneBandeau);
    const n = etat.articles.filter(estARacheter).length;
    if (!n) return;
    zoneBandeau.append(h('a', { class: 'carte stocks-bandeau', href: '#/stocks/racheter' },
      h('span', { class: 'stocks-bandeau-icone', 'aria-hidden': 'true' }, '🛒'),
      h('span', { class: 'stocks-bandeau-textes' },
        h('span', { class: 'stocks-bandeau-titre' }, `${pluriel(n, 'article', 'articles')} à racheter`),
        h('span', { class: 'stocks-bandeau-sous' }, 'Les ajouter à la liste de courses')),
      h('span', { class: 'stocks-bandeau-fleche', 'aria-hidden': 'true' }, '›')));
  }

  // ---------- Une ligne ---------------------------------------
  function ligneArticle(a, dansPerimes) {
    const details = [];
    // Dans « Bientôt périmé », l'endroit compte plus que l'unité.
    if (a.unite && !dansPerimes) details.push(h('span', {}, a.unite));
    if (dansPerimes) {
      const e = emplacement(a.emplacement);
      details.push(h('span', {}, `${e.icone} ${e.nom}`));
    }
    if (a.quantite === 0) details.push(h('span', { class: 'stocks-etat epuise' }, 'Épuisé'));
    else if (estARacheter(a)) details.push(h('span', { class: 'stocks-etat bas' }, 'Bientôt fini'));
    if (a.peremption && a.quantite > 0) {
      const n = ecartJours(a.peremption);
      details.push(h('span', { class: n < 0 ? 'stocks-etat epuise' : (n <= JOURS_BIENTOT_PERIME ? 'stocks-etat bas' : '') },
        textePeremption(a.peremption)));
    }
    if (a.note) details.push(h('span', {}, '📝'));
    const detailsAvecPoints = [];
    details.forEach((d, i) => { if (i) detailsAvecPoints.push(' · '); detailsAvecPoints.push(d); });

    const moins = h('span', { class: `stocks-bouton${a.quantite <= 0 ? ' inactif' : ''}`, 'data-action': 'moins', 'aria-hidden': 'true' });
    const plus = h('span', { class: `stocks-bouton${a.quantite >= QUANTITE_MAX ? ' inactif' : ''}`, 'data-action': 'plus', 'aria-hidden': 'true' });
    moins.classList.add('moins');
    plus.classList.add('plus');

    let cible = null;   // endroit touché : − , + ou le reste de la ligne
    const li = ligneGlissable({
      classe: `stocks-ligne${a.quantite === 0 ? ' epuisee' : ''}`,
      contenu: [
        h('span', { class: 'stocks-texte' },
          h('span', { class: 'stocks-nom' }, a.nom),
          detailsAvecPoints.length ? h('span', { class: 'stocks-details' }, detailsAvecPoints) : null),
        h('span', { class: 'stocks-compteur' },
          moins,
          h('span', { class: 'stocks-nombre' }, String(a.quantite)),
          plus),
      ],
      actions: [
        { texte: 'Modifier', onclick: () => ouvrir(a) },
        { texte: 'Supprimer', classe: 'supprimer', onclick: () => supprimer(a) },
      ],
      onAppui: () => {
        const action = cible && cible.closest ? cible.closest('[data-action]') : null;
        if (action && action.dataset.action === 'plus') ajuster(a, +1, li, dansPerimes);
        else if (action && action.dataset.action === 'moins') ajuster(a, -1, li, dansPerimes);
        else ouvrir(a);
      },
    });
    li.dataset.stock = a.id;
    li.addEventListener('pointerdown', (ev) => { cible = ev.target; }, true);
    li.addEventListener('keydown', () => { cible = null; }, true);
    const bouton = li.querySelector('.glisse-avant');
    if (bouton) bouton.setAttribute('aria-label', `${a.nom} : ${a.quantite}${a.unite ? ` ${a.unite}` : ''}. Touche pour modifier.`);
    return li;
  }

  // ---------- Actions -----------------------------------------
  function ouvrir(a) {
    etat.defilement = window.scrollY;
    aller(`stocks/${a.id}`);
  }

  function ouvrirNouveau() {
    const nom = champ.value.trim();
    const connu = etat.frequents.find((f) => f.nom_cle === cle(nom));
    etat.brouillon = { nom, emplacement: emplacementPropose(), rayon: connu ? connu.rayon : null };
    etat.defilement = window.scrollY;
    aller('stocks/nouveau');
  }

  async function ajouterRapide(idEmplacement) {
    const nom = champ.value.trim();
    if (!nom) return;
    const connu = etat.frequents.find((f) => f.nom_cle === cle(nom));
    const { data, error } = await supabase.from('stocks')
      .insert({ nom, quantite: 1, emplacement: idEmplacement, rayon: rayonValide(connu && connu.rayon) })
      .select(COLONNES).single();
    if (error) {
      if (error.code === '23505') return message(`«\u00a0${nom}\u00a0» est déjà dans le stock.`, 'erreur');
      return message(`Impossible d’ajouter : ${error.message}`, 'erreur');
    }
    memoriser(data);
    champ.value = '';
    dessinerRapide();
    dessiner();
    const e = emplacement(idEmplacement);
    message(`«\u00a0${data.nom}\u00a0» ajouté · ${e.icone} ${e.nom}`, 'succes');
  }

  function ajouterUn(a) {
    champ.value = '';
    dessinerRapide();
    const li = zoneListe.querySelector(`[data-stock="${a.id}"]`);
    ajuster(a, +1, li, estBientotPerime(a));
    message(`«\u00a0${a.nom}\u00a0» : ${a.quantite} en stock`, 'succes');
  }

  /** − / + : la ligne change tout de suite, l'envoi part après une courte pause. */
  function ajuster(a, delta, li, dansPerimes) {
    const nouveau = Math.min(QUANTITE_MAX, Math.max(0, a.quantite + delta));
    if (nouveau === a.quantite) return;
    const reel = nouveau - a.quantite;
    a.quantite = nouveau;
    // La ligne reste à sa place (elle ne saute pas de section sous le doigt).
    if (li && li.isConnected) {
      li.replaceWith(ligneArticle(a, dansPerimes));
    }
    dessinerBandeau();
    const e = attente.get(a.id) || { delta: 0, minuteur: null };
    e.delta += reel;
    clearTimeout(e.minuteur);
    e.minuteur = setTimeout(() => envoyer(a.id), DELAI_ENVOI);
    attente.set(a.id, e);
  }

  async function envoyer(id) {
    const e = attente.get(id);
    if (!e) return;
    attente.delete(id);
    clearTimeout(e.minuteur);
    if (!e.delta) return;
    const { data, error } = await supabase.rpc('stock_ajuster', { p_id: id, p_delta: e.delta });
    if (error) {
      message(`Quantité non enregistrée : ${error.message}`, 'erreur');
      rechargerBientot();
      return;
    }
    if (data === null) {
      message('Cet article n’existe plus (supprimé sur l’autre téléphone ?).', 'erreur');
      rechargerBientot();
      return;
    }
    // La base renvoie la vraie quantité (l'autre téléphone a pu la changer aussi).
    const a = etat.articles.find((x) => x.id === id);
    if (a && !attente.has(id) && a.quantite !== data) {
      a.quantite = data;
      rechargerBientot();
    }
  }

  async function supprimer(a) {
    const { error } = await supabase.from('stocks').delete().eq('id', a.id);
    if (error) return message(error.message, 'erreur');
    etat.articles = etat.articles.filter((x) => x.id !== a.id);
    dessiner();
    message(`«\u00a0${a.nom}\u00a0» retiré du stock`, 'succes');
  }

  // ---------- Chargement et synchro en direct -----------------
  let minuteur = null;
  function rechargerBientot() {
    clearTimeout(minuteur);
    minuteur = setTimeout(async () => {
      // Pas de rechargement pendant qu'on touche − / + (la ligne sauterait).
      if (attente.size) return rechargerBientot();
      try {
        await chargerArticles(supabase);
        dessiner();
      } catch (e) {
        console.error('Stock : rechargement impossible', e);
      }
    }, 300);
  }

  const revenir = etat.defilement;
  etat.defilement = 0;
  if (etat.charge) {
    dessiner();
    requestAnimationFrame(() => window.scrollTo(0, revenir));
    Promise.all([chargerArticles(supabase), chargerFrequents(supabase)])
      .then(() => { if (!attente.size) dessiner(); })
      .catch((e) => console.error('Stock : rechargement impossible', e));
  } else {
    zoneListe.append(h('p', { class: 'chargement' }, 'Chargement…'));
    try {
      await Promise.all([chargerArticles(supabase), chargerFrequents(supabase).catch(() => {})]);
      dessiner();
    } catch (e) {
      vider(zoneListe);
      zoneListe.append(h('p', { class: 'vide' }, 'Impossible de charger le stock. Vérifie ta connexion.'));
      message(e.message, 'erreur');
    }
  }

  const canal = supabase
    .channel('stocks-liste')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'stocks' }, rechargerBientot)
    .subscribe((etatCanal) => {
      if (etatCanal === 'CHANNEL_ERROR' || etatCanal === 'TIMED_OUT') {
        console.warn('Stock : synchro en direct indisponible', etatCanal);
      }
    });

  const auRetour = () => { if (document.visibilityState === 'visible') rechargerBientot(); };
  document.addEventListener('visibilitychange', auRetour);

  function nettoyer() {
    // Les appuis pas encore envoyés partent tout de suite.
    for (const id of [...attente.keys()]) envoyer(id);
    supabase.removeChannel(canal);
    document.removeEventListener('visibilitychange', auRetour);
    window.removeEventListener('hashchange', nettoyer);
    clearTimeout(minuteur);
    nettoyagePrecedent = null;
  }
  window.addEventListener('hashchange', nettoyer);
  nettoyagePrecedent = nettoyer;
}


// =============================================================
//  ÉCRAN 2 — AJOUTER / MODIFIER UN ARTICLE
// =============================================================
async function afficherFormulaire(zone, contexte, id) {
  const { supabase, message } = contexte;

  let existant = null;
  if (id) {
    existant = etat.articles.find((a) => a.id === id) || null;
    if (!existant) {
      const { data } = await supabase.from('stocks').select(COLONNES).eq('id', id).maybeSingle();
      existant = data || null;
    }
    if (!existant) {
      zone.append(h('div', { class: 'carte' },
        h('p', {}, 'Cet article n’existe plus (il a peut-être été supprimé sur l’autre téléphone).'),
        h('a', { class: 'bouton large', href: '#/stocks' }, '‹ Retour au stock')));
      return;
    }
  }
  if (!etat.frequents.length) chargerFrequents(supabase).catch(() => {});
  const brouillon = existant ? null : (etat.brouillon || {});
  etat.brouillon = null;
  const depart = existant || {
    nom: brouillon.nom || '', quantite: 1, unite: '', seuil: 0,
    emplacement: brouillon.emplacement || EMPLACEMENTS[0].id,
    rayon: rayonValide(brouillon.rayon), peremption: null, note: '',
  };

  let quantite = depart.quantite;
  let choixEmplacement = emplacement(depart.emplacement).id;
  let modeRachat = depart.seuil === null || depart.seuil === undefined ? 'jamais' : (depart.seuil > 0 ? 'seuil' : 'epuise');
  let seuil = depart.seuil > 0 ? depart.seuil : 2;
  let peremption = depart.peremption || null;
  let rayonChoisiALaMain = Boolean(existant);
  let modifie = false;

  // ---------- Nom ---------------------------------------------
  const champNom = h('input', {
    type: 'text', id: 'stock-nom', maxlength: 80, autocomplete: 'off',
    autocapitalize: 'sentences', enterkeyhint: 'done', placeholder: 'Ex. : pâtes, lait, couches…',
  });
  champNom.value = depart.nom;
  champNom.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); champNom.blur(); } });
  champNom.addEventListener('input', () => {
    // Rayon de la dernière fois si l'article est connu des courses.
    if (rayonChoisiALaMain) return;
    const connu = etat.frequents.find((f) => f.nom_cle === cle(champNom.value));
    choixRayon.value = rayonValide(connu && connu.rayon);
  });

  // ---------- Quantité : − [ 3 ] + ----------------------------
  const champQuantite = h('input', {
    type: 'text', inputmode: 'numeric', pattern: '[0-9]*', class: 'stocks-quantite-champ',
    maxlength: 3, 'aria-label': 'Quantité',
  });
  const boutonMoins = h('button', { type: 'button', class: 'compteur-bouton', 'aria-label': 'Un de moins' }, '−');
  const boutonPlusQ = h('button', { type: 'button', class: 'compteur-bouton', 'aria-label': 'Un de plus' }, '+');
  function reglerQuantite(n) {
    quantite = Math.min(QUANTITE_MAX, Math.max(0, Number.isFinite(n) ? Math.round(n) : 0));
    if (document.activeElement !== champQuantite) champQuantite.value = String(quantite);
    boutonMoins.disabled = quantite <= 0;
    boutonPlusQ.disabled = quantite >= QUANTITE_MAX;
  }
  boutonMoins.addEventListener('click', () => { modifie = true; champQuantite.blur(); reglerQuantite(quantite - 1); });
  boutonPlusQ.addEventListener('click', () => { modifie = true; champQuantite.blur(); reglerQuantite(quantite + 1); });
  champQuantite.addEventListener('focus', () => champQuantite.select());
  champQuantite.addEventListener('input', () => {
    champQuantite.value = champQuantite.value.replace(/\D/g, '').slice(0, 3);
    reglerQuantite(champQuantite.value === '' ? 0 : Number(champQuantite.value));
  });
  champQuantite.addEventListener('blur', () => { champQuantite.value = String(quantite); });
  champQuantite.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); champQuantite.blur(); } });
  reglerQuantite(quantite);

  const champUnite = h('input', {
    type: 'text', id: 'stock-unite', maxlength: 20, autocomplete: 'off',
    autocapitalize: 'off', enterkeyhint: 'done', placeholder: 'boîtes, paquets…',
  });
  champUnite.value = depart.unite || '';
  champUnite.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); champUnite.blur(); } });

  // ---------- Emplacement -------------------------------------
  const zoneEmplacements = h('div', { class: 'stocks-emplacements', role: 'group', 'aria-label': 'Emplacement' });
  function dessinerEmplacements() {
    vider(zoneEmplacements);
    for (const e of EMPLACEMENTS) {
      zoneEmplacements.append(h('button', {
        type: 'button',
        class: `stocks-puce${e.id === choixEmplacement ? ' actif' : ''}`,
        'aria-pressed': e.id === choixEmplacement ? 'true' : 'false',
        onclick: () => { choixEmplacement = e.id; modifie = true; dessinerEmplacements(); },
      }, `${e.icone} ${e.nom}`));
    }
  }

  // ---------- À racheter --------------------------------------
  const zoneRachat = h('div', { class: 'stocks-segments', role: 'group', 'aria-label': 'À racheter' });
  const zoneSeuil = h('div', { class: 'stocks-seuil' });
  const phraseRachat = h('p', { class: 'petit stocks-phrase' });
  const valeurSeuil = h('span', { class: 'compteur-valeur' });
  const seuilMoins = h('button', { type: 'button', class: 'compteur-bouton', 'aria-label': 'Seuil plus bas' }, '−');
  const seuilPlus = h('button', { type: 'button', class: 'compteur-bouton', 'aria-label': 'Seuil plus haut' }, '+');
  seuilMoins.addEventListener('click', () => { seuil = Math.max(1, seuil - 1); modifie = true; dessinerRachat(); });
  seuilPlus.addEventListener('click', () => { seuil = Math.min(SEUIL_MAX, seuil + 1); modifie = true; dessinerRachat(); });
  zoneSeuil.append(
    h('span', { class: 'stocks-seuil-texte' }, 'Quand il en reste'),
    h('div', { class: 'compteur' }, seuilMoins, valeurSeuil, seuilPlus),
    h('span', { class: 'stocks-seuil-texte' }, 'ou moins'));

  const MODES = [
    { id: 'epuise', nom: 'Si épuisé' },
    { id: 'seuil', nom: 'Sous un seuil' },
    { id: 'jamais', nom: 'Jamais' },
  ];
  function dessinerRachat() {
    vider(zoneRachat);
    for (const m of MODES) {
      zoneRachat.append(h('button', {
        type: 'button',
        class: `stocks-segment${m.id === modeRachat ? ' actif' : ''}`,
        'aria-pressed': m.id === modeRachat ? 'true' : 'false',
        onclick: () => { modeRachat = m.id; modifie = true; dessinerRachat(); },
      }, m.nom));
    }
    zoneSeuil.hidden = modeRachat !== 'seuil';
    valeurSeuil.textContent = String(seuil);
    seuilMoins.disabled = seuil <= 1;
    seuilPlus.disabled = seuil >= SEUIL_MAX;
    phraseRachat.textContent = modeRachat === 'jamais'
      ? 'Jamais proposé aux courses.'
      : modeRachat === 'seuil'
        ? `Proposé aux courses quand il en reste ${seuil} ou moins.`
        : 'Proposé aux courses quand il n’y en a plus.';
  }

  const choixRayon = h('select', { id: 'stock-rayon' },
    RAYONS.map((r) => h('option', { value: r.id }, `${r.icone} ${r.nom}`)));
  choixRayon.value = rayonValide(depart.rayon);
  choixRayon.addEventListener('change', () => { rayonChoisiALaMain = true; });

  // ---------- Péremption --------------------------------------
  const puceSans = h('button', { type: 'button', class: 'stocks-puce', onclick: () => choisirPeremption(null) }, 'Aucune');
  const texteDate = h('span', {});
  const champDate = h('input', { type: 'date', class: 'stocks-champ-date', 'aria-label': 'Date de péremption' });
  const puceDate = h('label', { class: 'stocks-puce stocks-puce-date' }, texteDate, champDate);
  const phrasePeremption = h('p', { class: 'petit stocks-phrase' });
  champDate.addEventListener('click', () => {
    try { if (champDate.showPicker) champDate.showPicker(); } catch (e) { /* sans importance */ }
  });
  champDate.addEventListener('change', () => { if (dateValide(champDate.value)) choisirPeremption(champDate.value); });
  function choisirPeremption(valeur) {
    peremption = valeur;
    modifie = true;
    dessinerPeremption();
  }
  function dessinerPeremption() {
    puceSans.classList.toggle('actif', !peremption);
    puceDate.classList.toggle('actif', Boolean(peremption));
    texteDate.textContent = peremption ? `📅 ${dateCourte(peremption, true)}` : '📅 Choisir une date';
    champDate.value = peremption || '';
    const n = peremption ? ecartJours(peremption) : null;
    phrasePeremption.textContent = peremption ? `${textePeremption(peremption).replace(/^./, (c) => c.toUpperCase())}.` : '';
    phrasePeremption.classList.toggle('alerte', n !== null && n <= JOURS_BIENTOT_PERIME);
  }

  // ---------- Note --------------------------------------------
  const champNote = h('textarea', { id: 'stock-note', rows: 2, maxlength: 500, placeholder: 'Marque, où exactement…' });
  champNote.value = depart.note || '';
  const ajusterNote = () => { champNote.style.height = 'auto'; champNote.style.height = `${champNote.scrollHeight + 2}px`; };
  champNote.addEventListener('input', ajusterNote);
  requestAnimationFrame(ajusterNote);

  // ---------- Enregistrer / annuler ---------------------------
  const boutonEnregistrer = h('button', { type: 'button', class: 'bouton principal' }, existant ? 'Enregistrer' : 'Ajouter');
  const boutonAnnuler = h('button', { type: 'button', class: 'bouton' }, 'Annuler');
  const quitter = () => aller('stocks', true);

  boutonAnnuler.addEventListener('click', () => {
    if (modifie && !confirm('Abandonner les modifications ?')) return;
    quitter();
  });

  boutonEnregistrer.addEventListener('click', async () => {
    const nom = champNom.value.trim();
    if (!nom) {
      message('Écris le nom de l’article.', 'erreur');
      champNom.focus();
      return;
    }
    const doublon = etat.articles.find((a) => a.nom_cle === cle(nom) && (!existant || a.id !== existant.id));
    if (doublon) {
      const e = emplacement(doublon.emplacement);
      message(`«\u00a0${doublon.nom}\u00a0» est déjà dans le stock (${e.icone} ${e.nom}).`, 'erreur');
      return;
    }
    const donnees = {
      nom,
      quantite,
      unite: champUnite.value.trim(),
      emplacement: choixEmplacement,
      seuil: modeRachat === 'jamais' ? null : (modeRachat === 'seuil' ? seuil : 0),
      rayon: rayonValide(choixRayon.value),
      peremption,
      note: champNote.value.trim(),
    };
    boutonEnregistrer.disabled = true;
    boutonEnregistrer.textContent = 'Enregistrement…';
    const requete = existant
      ? supabase.from('stocks').update(donnees).eq('id', existant.id)
      : supabase.from('stocks').insert(donnees);
    const { data, error } = await requete.select(COLONNES).single();
    if (error) {
      boutonEnregistrer.disabled = false;
      boutonEnregistrer.textContent = existant ? 'Enregistrer' : 'Ajouter';
      if (error.code === '23505') return message(`«\u00a0${nom}\u00a0» est déjà dans le stock.`, 'erreur');
      return message(`Impossible d’enregistrer : ${error.message}`, 'erreur');
    }
    memoriser(data);
    modifie = false;
    message(existant ? 'Article enregistré ✅' : 'Article ajouté ✅', 'succes');
    quitter();
  });

  async function supprimerArticle() {
    if (!confirm(`Retirer «\u00a0${existant.nom}\u00a0» du stock ?`)) return;
    const { error } = await supabase.from('stocks').delete().eq('id', existant.id);
    if (error) return message(error.message, 'erreur');
    etat.articles = etat.articles.filter((a) => a.id !== existant.id);
    message(`«\u00a0${existant.nom}\u00a0» retiré du stock`, 'succes');
    quitter();
  }

  // ---------- Mise en page ------------------------------------
  const formulaire = h('div', { class: 'stocks-formulaire' },
    h('a', { class: 'stocks-retour', href: '#/stocks' }, '‹ Stock / Placards'),
    h('h2', { class: 'stocks-formulaire-titre' }, existant ? 'Modifier l’article' : 'Nouvel article'),

    h('section', { class: 'carte stocks-carte stocks-champs' },
      h('label', { for: 'stock-nom' }, 'Article'),
      champNom,
      h('div', { class: 'stocks-ligne-champs' },
        h('div', {},
          h('label', {}, 'Quantité'),
          h('div', { class: 'compteur stocks-quantite' }, boutonMoins, champQuantite, boutonPlusQ)),
        h('div', {}, h('label', { for: 'stock-unite' }, 'Unité (facultatif)'), champUnite)),
      h('label', {}, 'Rangé où\u00a0?'),
      zoneEmplacements),

    h('section', { class: 'carte stocks-carte stocks-champs' },
      h('label', {}, 'À racheter'),
      zoneRachat,
      zoneSeuil,
      phraseRachat,
      h('label', { for: 'stock-rayon' }, 'Rayon des courses'),
      choixRayon),

    h('section', { class: 'carte stocks-carte stocks-champs' },
      h('label', {}, 'Péremption'),
      h('div', { class: 'stocks-dates' }, puceSans, puceDate),
      phrasePeremption,
      h('label', { for: 'stock-note' }, 'Note'),
      champNote),

    existant
      ? h('button', { type: 'button', class: 'bouton discret large stocks-supprimer', onclick: supprimerArticle }, '🗑️ Retirer du stock')
      : null,

    h('div', { class: 'stocks-barre-bas' }, boutonAnnuler, boutonEnregistrer)
  );
  formulaire.addEventListener('input', () => { modifie = true; });
  formulaire.addEventListener('change', () => { modifie = true; });

  dessinerEmplacements();
  dessinerRachat();
  dessinerPeremption();
  zone.append(formulaire);
  if (!existant && !depart.nom) champNom.focus();
}


// =============================================================
//  ÉCRAN 3 — À RACHETER (vérification avant les courses)
// =============================================================
async function afficherRacheter(zone, contexte) {
  const { supabase, message } = contexte;
  const retour = h('a', { class: 'stocks-retour', href: '#/stocks' }, '‹ Stock / Placards');
  const corps = h('div', {}, h('p', { class: 'chargement' }, 'Chargement…'));
  zone.append(retour, h('h2', { class: 'stocks-formulaire-titre' }, 'À racheter'), corps);

  let surLaListe;
  try {
    const [, rCourses] = await Promise.all([
      chargerArticles(supabase),
      supabase.from('articles_courses').select('nom, coche'),
    ]);
    if (rCourses.error) throw rCourses.error;
    surLaListe = new Set(rCourses.data.filter((c) => !c.coche).map((c) => cle(c.nom)));
  } catch (e) {
    vider(corps);
    corps.append(h('p', { class: 'vide' }, 'Impossible de charger le stock. Vérifie ta connexion.'));
    message(e.message, 'erreur');
    return;
  }

  const trier = (a, b) => ordreRayon(a.rayon) - ordreRayon(b.rayon) || trierParNom(a, b);
  const candidats = etat.articles.filter(estARacheter);
  const aEnvoyer = candidats.filter((a) => !surLaListe.has(a.nom_cle)).sort(trier);
  const deja = candidats.filter((a) => surLaListe.has(a.nom_cle)).sort(trier);
  const coches = new Set(aEnvoyer.map((a) => a.id));

  vider(corps);
  if (!candidats.length) {
    corps.append(h('div', { class: 'carte stocks-vide' },
      h('p', { class: 'stocks-vide-titre' }, 'Rien à racheter 🎉'),
      h('p', { class: 'petit' }, 'Un article apparaît ici quand il est épuisé ou sous son seuil.')));
    return;
  }

  const boutonAjouter = h('button', { type: 'button', class: 'bouton principal' });
  const boutonAnnuler = h('button', { type: 'button', class: 'bouton', onclick: () => aller('stocks', true) }, 'Annuler');
  const lienTout = h('button', { type: 'button', class: 'stocks-lien-tout' });

  function detailsDe(a) {
    const e = emplacement(a.emplacement);
    // L'unité est écrite au pluriel (« boîtes ») : affichée seulement à partir de 2.
    const reste = a.quantite === 0 ? 'Épuisé' : `Il en reste ${a.quantite}${a.unite && a.quantite > 1 ? ` ${a.unite}` : ''}`;
    return `${reste} · ${e.icone} ${e.nom}`;
  }
  const rayonDe = (a) => RAYONS[ordreRayon(a.rayon)] || RAYONS[RAYONS.length - 1];

  const lignes = aEnvoyer.map((a) => {
    const bouton = h('button', {
      type: 'button', class: 'stocks-choix', role: 'checkbox',
      onclick: () => { if (coches.has(a.id)) coches.delete(a.id); else coches.add(a.id); majChoix(); },
    },
      h('span', { class: 'stocks-case', 'aria-hidden': 'true' }),
      h('span', { class: 'stocks-texte' },
        h('span', { class: 'stocks-nom' }, a.nom),
        h('span', { class: 'stocks-details' }, detailsDe(a))),
      h('span', { class: 'stocks-rayon', title: rayonDe(a).nom, 'aria-hidden': 'true' }, rayonDe(a).icone));
    return { a, bouton };
  });

  function majChoix() {
    for (const { a, bouton } of lignes) {
      const oui = coches.has(a.id);
      bouton.classList.toggle('coche', oui);
      bouton.setAttribute('aria-checked', oui ? 'true' : 'false');
    }
    const n = coches.size;
    boutonAjouter.textContent = n ? `Ajouter ${pluriel(n, 'article', 'articles')}` : 'Rien à ajouter';
    boutonAjouter.disabled = !n;
    lienTout.textContent = n === lignes.length ? 'Tout décocher' : 'Tout cocher';
  }
  lienTout.addEventListener('click', () => {
    if (coches.size === lignes.length) coches.clear();
    else for (const { a } of lignes) coches.add(a.id);
    majChoix();
  });

  if (lignes.length) {
    corps.append(
      h('div', { class: 'stocks-entete-choix' },
        h('p', { class: 'petit' }, 'Décoche ce que tu ne veux pas racheter.'),
        lienTout),
      h('ul', { class: 'stocks-choix-liste' }, lignes.map(({ bouton }) => h('li', {}, bouton))));
  }
  if (deja.length) {
    corps.append(h('section', { class: 'stocks-section stocks-deja' },
      h('h3', { class: 'stocks-section-titre' }, 'Déjà sur la liste de courses', h('span', { class: 'stocks-section-nombre' }, String(deja.length))),
      h('ul', { class: 'stocks-choix-liste' }, deja.map((a) => h('li', {},
        h('div', { class: 'stocks-choix inactif' },
          h('span', { class: 'stocks-case deja', 'aria-hidden': 'true' }),
          h('span', { class: 'stocks-texte' },
            h('span', { class: 'stocks-nom' }, a.nom),
            h('span', { class: 'stocks-details' }, detailsDe(a))),
          h('span', { class: 'stocks-rayon', 'aria-hidden': 'true' }, rayonDe(a).icone)))))));
  }
  if (!lignes.length) {
    corps.append(h('p', { class: 'petit centre stocks-astuce' }, 'Tout est déjà sur la liste de courses.'));
  } else {
    corps.append(h('div', { class: 'stocks-barre-bas' }, boutonAnnuler, boutonAjouter));
  }

  boutonAjouter.addEventListener('click', async () => {
    const choisis = lignes.filter(({ a }) => coches.has(a.id)).map(({ a }) => a);
    if (!choisis.length) return;
    boutonAjouter.disabled = true;
    boutonAjouter.textContent = 'Ajout…';
    // La liste de courses est relue juste avant (pas de doublon si
    // l'autre téléphone vient d'ajouter le même article).
    const { data: actuels, error: e1 } = await supabase.from('articles_courses').select('nom, coche');
    if (e1) {
      majChoix();
      return message(`Impossible d’ajouter : ${e1.message}`, 'erreur');
    }
    const present = new Set(actuels.filter((c) => !c.coche).map((c) => cle(c.nom)));
    const nouveaux = choisis.filter((a) => !present.has(a.nom_cle))
      .map((a) => ({ nom: a.nom, quantite: null, rayon: rayonValide(a.rayon) }));
    if (nouveaux.length) {
      const { error } = await supabase.from('articles_courses').insert(nouveaux);
      if (error) {
        majChoix();
        return message(`Impossible d’ajouter : ${error.message}`, 'erreur');
      }
    }
    message(nouveaux.length
      ? `${pluriel(nouveaux.length, 'article ajouté', 'articles ajoutés')} aux courses ✅`
      : 'Déjà sur la liste de courses ✅', 'succes');
    aller('stocks', true);
  });

  majChoix();
}


// =============================================================
//  ÉCRAN 4 — « RANGER DANS LE STOCK » (depuis les Courses)
// =============================================================
//  Ouvert par le bouton « Retirer les articles cochés » des
//  Courses (adresse #/courses/ranger) quand au moins un article
//  coché est suivi dans le stock (même nom, majuscules et espaces
//  autour ignorés : même règle que la mémoire des achats).
//  - une ligne par article suivi, cochée d'office, avec « + n » ;
//  - si l'article a une date de péremption : la garder, la changer
//    ou l'effacer (rien n'est changé si on n'y touche pas) ;
//  - « Ranger et retirer » : ajoute les quantités au stock, puis
//    retire TOUS les articles cochés de la liste de courses (ceux
//    qui ne sont pas suivis sont simplement retirés).
// =============================================================

//  Quantité proposée d'après la quantité écrite dans les courses :
//  un nombre entier au début (1 à 99) qui n'est pas un poids ni un
//  petit volume → ce nombre (« 2 », « 6 bières », « 2 litres ») ;
//  sinon 1 (« 500 g », « 1,5 kg », « 2 kilos et demi », vide).
const POIDS_ET_PETITS_VOLUMES = /^(k?g|gr|grammes?|kilos?|kilogrammes?|mg|ml|cl|dl|millilitres?|centilitres?|décilitres?)(?![a-zà-ÿ])/i;
export function quantiteProposee(texte) {
  const m = /^\s*(\d{1,2})(?![\d,./])\s*(.*)$/.exec(texte || '');
  if (!m) return 1;
  const n = Number(m[1]);
  if (n < 1 || POIDS_ET_PETITS_VOLUMES.test(m[2])) return 1;
  return n;
}

export async function afficherRanger(zone, contexte) {
  const { supabase, message } = contexte;
  chargerStyle();
  const retourCourses = () => location.replace('#/courses');
  const retour = h('a', { class: 'stocks-retour', href: '#/courses' }, '‹ Courses');
  const corps = h('div', {}, h('p', { class: 'chargement' }, 'Chargement…'));
  zone.append(retour, h('h2', { class: 'stocks-formulaire-titre' }, 'Ranger dans le stock'), corps);

  let coches;
  try {
    const [, rCourses] = await Promise.all([
      chargerArticles(supabase),
      supabase.from('articles_courses').select('id, nom, quantite, coche').eq('coche', true).order('cree_le'),
    ]);
    if (rCourses.error) throw rCourses.error;
    coches = rCourses.data.filter((c) => c.coche);
  } catch (e) {
    vider(corps);
    corps.append(h('p', { class: 'vide' }, 'Impossible de charger le stock. Vérifie ta connexion.'));
    message(e.message, 'erreur');
    return;
  }

  vider(corps);
  if (!coches.length) {
    corps.append(h('div', { class: 'carte stocks-vide' },
      h('p', { class: 'stocks-vide-titre' }, 'Aucun article coché'),
      h('p', { class: 'petit' }, 'Il n’y a plus rien à retirer de la liste de courses.')),
    h('a', { class: 'bouton large', href: '#/courses' }, '‹ Retour aux courses'));
    return;
  }

  // Articles cochés regroupés par nom (le même article coché deux
  // fois = une seule ligne, quantités additionnées).
  const parStock = new Map(etat.articles.map((a) => [a.nom_cle, a]));
  const groupes = new Map();
  let autres = 0;
  for (const c of coches) {
    const a = parStock.get(cle(c.nom));
    if (!a) { autres += 1; continue; }
    if (!groupes.has(a.id)) groupes.set(a.id, { a, quantites: [], n: 0 });
    const g = groupes.get(a.id);
    if (c.quantite) g.quantites.push(c.quantite);
    g.n += quantiteProposee(c.quantite);
  }
  const idsCoches = coches.map((c) => c.id);

  const faits = new Set();          // articles déjà rangés (si un envoi a échoué en route)
  const lignes = [...groupes.values()]
    .sort((x, y) => EMPLACEMENTS.indexOf(emplacement(x.a.emplacement)) - EMPLACEMENTS.indexOf(emplacement(y.a.emplacement))
      || trierParNom(x.a, y.a))   // même ordre qu'à l'écran
    .map((g) => ligneRanger(g));

  const boutonValider = h('button', { type: 'button', class: 'bouton principal' });
  const boutonAnnuler = h('button', { type: 'button', class: 'bouton', onclick: retourCourses }, 'Annuler');
  const lienTout = h('button', { type: 'button', class: 'stocks-lien-tout' });

  function ligneRanger(g) {
    const { a } = g;
    const max = Math.max(1, Math.min(RANGER_MAX, QUANTITE_MAX - a.quantite));
    const ligne = { a, choisi: true, n: Math.min(max, Math.max(1, g.n)), date: a.peremption || null, li: null };

    const details = h('span', { class: 'stocks-details' });
    const achete = g.quantites.length
      ? h('span', { class: 'stocks-details' }, `Acheté\u00a0: ${g.quantites.join(' + ')}`)
      : null;
    const choix = h('button', {
      type: 'button', class: 'stocks-ranger-choix', role: 'checkbox',
      onclick: () => { if (faits.has(a.id)) return; ligne.choisi = !ligne.choisi; dessiner(); majBas(); },
    },
      h('span', { class: 'stocks-case', 'aria-hidden': 'true' }),
      h('span', { class: 'stocks-texte' },
        h('span', { class: 'stocks-nom' }, a.nom),
        details,
        achete));

    const nombre = h('span', { class: 'stocks-nombre' });
    const moins = h('button', { type: 'button', class: 'stocks-bouton moins', 'aria-label': `Moins de ${a.nom}` });
    const plus = h('button', { type: 'button', class: 'stocks-bouton plus', 'aria-label': `Plus de ${a.nom}` });
    moins.addEventListener('click', () => { if (ligne.n > 1) { ligne.n -= 1; dessiner(); } });
    plus.addEventListener('click', () => { if (ligne.n < max) { ligne.n += 1; dessiner(); } });

    // Péremption : seulement si l'article en a déjà une.
    let zoneDate = null;
    let puceDate = null;
    let puceSans = null;
    let texteDate = null;
    let champDate = null;
    if (a.peremption) {
      texteDate = h('span', {});
      champDate = h('input', { type: 'date', class: 'stocks-champ-date', 'aria-label': `Nouvelle date de péremption de ${a.nom}` });
      champDate.addEventListener('click', () => {
        try { if (champDate.showPicker) champDate.showPicker(); } catch (e) { /* sans importance */ }
      });
      champDate.addEventListener('change', () => { if (dateValide(champDate.value)) { ligne.date = champDate.value; dessiner(); } });
      puceDate = h('label', { class: 'stocks-puce stocks-puce-date' }, texteDate, champDate);
      puceSans = h('button', { type: 'button', class: 'stocks-puce', onclick: () => { ligne.date = null; dessiner(); } }, 'Sans date');
      zoneDate = h('div', { class: 'stocks-ranger-dates' }, puceDate, puceSans);
    }

    function dessiner() {
      const fait = faits.has(a.id);
      ligne.li.classList.toggle('coche', ligne.choisi);
      ligne.li.classList.toggle('fait', fait);
      choix.classList.toggle('coche', ligne.choisi);
      choix.setAttribute('aria-checked', ligne.choisi ? 'true' : 'false');
      const unite = (q) => (a.unite && q > 1 ? ` ${a.unite}` : '');
      const apres = a.quantite + ligne.n;
      // « 0 → 2 bouteilles » : il y en a 0, il y en aura 2 (l'endroit
      // est donné par le titre de la section : Frigo, Placard…).
      details.textContent = fait
        ? 'Rangé dans le stock ✅'
        : ligne.choisi
          ? `${a.quantite} → ${apres}${unite(apres)}`
          : `Pas rangé · il en reste ${a.quantite}`;
      nombre.textContent = `+${ligne.n}`;
      const actif = ligne.choisi && !fait;
      moins.disabled = !actif || ligne.n <= 1;
      plus.disabled = !actif || ligne.n >= max;
      moins.classList.toggle('inactif', moins.disabled);
      plus.classList.toggle('inactif', plus.disabled);
      if (zoneDate) {
        zoneDate.hidden = !actif;
        puceSans.classList.toggle('actif', !ligne.date);
        puceDate.classList.toggle('actif', Boolean(ligne.date));
        texteDate.textContent = ligne.date
          ? `📅 Périme le ${dateCourte(ligne.date)}`
          : '📅 Date de péremption';
        champDate.value = ligne.date || a.peremption;
      }
    }

    ligne.li = h('li', { class: 'stocks-ranger-ligne' },
      h('div', { class: 'stocks-ranger-haut' },
        choix,
        h('span', { class: 'stocks-compteur' }, moins, nombre, plus)),
      zoneDate);
    ligne.dessiner = dessiner;
    dessiner();
    return ligne;
  }

  function majBas() {
    const choisis = lignes.filter((l) => l.choisi && !faits.has(l.a.id)).length;
    boutonValider.textContent = choisis ? 'Ranger et retirer' : 'Retirer sans ranger';
    const aCocher = lignes.filter((l) => !faits.has(l.a.id));
    lienTout.textContent = aCocher.every((l) => l.choisi) ? 'Tout décocher' : 'Tout cocher';
  }
  lienTout.addEventListener('click', () => {
    const aCocher = lignes.filter((l) => !faits.has(l.a.id));
    const tous = aCocher.every((l) => l.choisi);
    for (const l of aCocher) { l.choisi = !tous; l.dessiner(); }
    majBas();
  });

  if (lignes.length) {
    corps.append(
      h('div', { class: 'stocks-entete-choix' },
        h('p', { class: 'petit' }, lignes.length > 1
          ? 'Ces articles sont suivis dans le stock. Décoche ceux que tu ne ranges pas.'
          : 'Cet article est suivi dans le stock. Décoche-le si tu ne le ranges pas.'),
        lignes.length > 1 ? lienTout : null),
      // Une section par emplacement (dans l'ordre de la liste EMPLACEMENTS).
      ...EMPLACEMENTS.map((e) => {
        const ici = lignes.filter((l) => emplacement(l.a.emplacement).id === e.id);
        if (!ici.length) return null;
        return h('section', { class: 'stocks-section' },
          h('h3', { class: 'stocks-section-titre' }, `${e.icone} ${e.nom}`),
          h('ul', { class: 'stocks-choix-liste stocks-ranger-liste' }, ici.map((l) => l.li)));
      }).filter(Boolean));
  } else {
    // (Cas rare : le stock a changé entre-temps sur l'autre téléphone.)
    corps.append(h('div', { class: 'carte stocks-vide' },
      h('p', { class: 'stocks-vide-titre' }, 'Rien à ranger'),
      h('p', { class: 'petit' }, 'Aucun article coché n’est suivi dans le stock.')));
  }
  if (autres) {
    corps.append(h('p', { class: 'petit centre stocks-astuce' }, autres === 1
      ? (lignes.length ? '1 autre article coché sera simplement retiré de la liste.' : 'L’article coché sera simplement retiré de la liste.')
      : (lignes.length ? `${autres}\u00a0autres articles cochés seront simplement retirés de la liste.` : `Les ${autres}\u00a0articles cochés seront simplement retirés de la liste.`)));
  }
  corps.append(h('div', { class: 'stocks-barre-bas' }, boutonAnnuler, boutonValider));

  boutonValider.addEventListener('click', async () => {
    boutonValider.disabled = true;
    boutonAnnuler.disabled = true;
    boutonValider.textContent = 'Un instant…';
    const aRanger = lignes.filter((l) => l.choisi && !faits.has(l.a.id));
    let ranges = faits.size;
    let introuvables = 0;
    try {
      // 1) Le stock d'abord (un article à la fois : si la connexion
      //    coupe, ceux déjà rangés ne le seront pas deux fois).
      for (const l of aRanger) {
        const { data, error } = await supabase.rpc('stock_ajuster', { p_id: l.a.id, p_delta: l.n });
        if (error) throw error;
        if (data === null) { introuvables += 1; faits.add(l.a.id); l.dessiner(); continue; }
        if (l.date !== (l.a.peremption || null)) {
          const { error: e2 } = await supabase.from('stocks').update({ peremption: l.date }).eq('id', l.a.id);
          if (e2) throw e2;
        }
        faits.add(l.a.id);
        ranges += 1;
        l.dessiner();
      }
      // 2) Puis la liste de courses : seulement ce qui est encore coché.
      const { error } = await supabase.from('articles_courses').delete().in('id', idsCoches).eq('coche', true);
      if (error) throw error;
    } catch (e) {
      boutonValider.disabled = false;
      boutonAnnuler.disabled = false;
      majBas();
      return message(`Impossible de tout ranger\u00a0: ${e.message}. Réessaie.`, 'erreur');
    }
    etat.charge = false;   // le stock sera relu à la prochaine ouverture
    if (introuvables) {
      message(`${pluriel(introuvables, 'article n’était', 'articles n’étaient')} plus dans le stock (supprimé${introuvables > 1 ? 's' : ''} entre-temps).`, 'erreur');
    } else {
      message(ranges
        ? `${pluriel(ranges, 'article rangé', 'articles rangés')} dans le stock ✅`
        : 'Articles cochés retirés ✅', 'succes');
    }
    retourCourses();
  });

  majBas();
}
