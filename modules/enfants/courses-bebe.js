// =============================================================
//  ENFANTS — COURSES BÉBÉ
// =============================================================
//    lienCoursesBebe()          la carte (liste des enfants et fiche)
//    #/enfants/courses          l'écran, ouvert depuis la liste
//    #/enfants/<id>/courses     le même, ouvert depuis une fiche
//
//  Une seule liste pour toute la famille : les articles déjà
//  achetés au rayon Bébé. L'app les retient toute seule à chaque
//  ajout dans les Courses (table « articles_frequents »,
//  supabase/02-courses.sql). Rien n'est enregistré ici avant
//  « Ajouter ».
//
//  Toucher un article le coche ; « Quantité » est facultatif.
//  Glisser à gauche l'oublie (aussi dans les suggestions des Courses).
//
//  Les idées de départ sont dans modele.js (IDEES_COURSES).
// =============================================================

import { h } from '../../core/ui.js';
import { ligneGlissable } from '../../core/glisser.js';
import { RAYONS } from '../courses/module.js';
import { enteteFiche, titreSection } from '../infos/commun.js';
import { chargerStyle, texteErreur, nbsp } from './commun.js';
import { ouvrirPanneau } from './panneau.js';
import { IDEES_COURSES } from './modele.js';

// -------------------------------------------------------------
//  RÉGLAGES
// -------------------------------------------------------------
const RAYON = 'bebe';                  // id du rayon Bébé (modules/courses/module.js)
const IDEES_SI_MOINS_DE = 6;           // les idées s'affichent tant qu'il y a moins de 6 habituels
const LONGUEUR_ARTICLE_MAX = 80;       // limites de la liste de courses
const LONGUEUR_QUANTITE_MAX = 40;
const QUANTITES = ['1', '2', '3', '4'];

const cle = (texte) => String(texte || '').trim().toLowerCase();
const nomRayon = (id) => (RAYONS.find((r) => r.id === id) || {}).nom || 'Divers';

/** La carte « 🛒 Courses bébé » (rien si le module Courses est éteint). */
export function lienCoursesBebe(contexte, idEnfant = null) {
  if (!(contexte.modules || []).some((m) => m.id === 'courses')) return null;
  return h('a', { class: 'carte en-medecin-vide en-cb-lien', href: `#/enfants/${idEnfant ? `${idEnfant}/` : ''}courses` },
    h('span', { class: 'ip-rond', 'aria-hidden': 'true' }, '🛒'),
    h('span', { class: 'en-va-texte' },
      h('span', { class: 'en-va-nom' }, 'Courses bébé'),
      h('span', { class: 'en-va-detail' }, 'À cocher, puis envoyer aux Courses')),
    h('span', { class: 'ip-fleche', 'aria-hidden': 'true' }, '›'));
}


// =============================================================
//  L'ÉCRAN
// =============================================================
export async function afficherCoursesBebe(zone, contexte, idEnfant = null) {
  const { supabase, message } = contexte;
  chargerStyle();
  const racine = h('div', { class: 'en-ecran' }, h('p', { class: 'chargement' }, 'Chargement…'));
  zone.append(racine);

  let frequents = [];                  // la mémoire des achats (tous les rayons)
  let surListe = new Map();            // articles à acheter en ce moment, par nom
  let achatsUniques = new Set();       // noms envoyés depuis la checklist de naissance
  const ajoutes = [];                  // écrits à la main sur cet écran : { nom, rayon }
  const choisis = new Map();           // cochés : nom en minuscules → quantité ('' si aucune)

  async function lire() {
    const [f, c, l] = await Promise.all([
      supabase.from('articles_frequents').select('id, nom, nom_cle, rayon, nb_achats, dernier_ajout')
        .order('nb_achats', { ascending: false }).order('dernier_ajout', { ascending: false }),
      supabase.from('articles_courses').select('nom, quantite, rayon, coche'),
      supabase.from('checklist_naissance').select('titre').eq('envoye_courses', true),
    ]);
    for (const r of [f, c, l]) if (r.error) throw r.error;
    frequents = f.data;
    surListe = new Map(c.data.filter((a) => !a.coche).map((a) => [cle(a.nom), a]));
    achatsUniques = new Set(l.data.map((x) => cle(x.titre)));
  }

  /** Ce que l'écran montre, dans l'ordre. */
  function articles() {
    const habituels = frequents
      // Une poussette achetée une fois pour la naissance n'est pas « habituelle ».
      .filter((f) => f.rayon === RAYON && !(f.nb_achats <= 1 && achatsUniques.has(f.nom_cle)))
      .map((f) => ({ nom: f.nom, rayon: RAYON, id: f.id }));
    const vus = new Set(habituels.map((a) => cle(a.nom)));
    const aLaMain = ajoutes.filter((a) => !vus.has(cle(a.nom)));
    for (const a of aLaMain) vus.add(cle(a.nom));
    const idees = habituels.length < IDEES_SI_MOINS_DE
      ? IDEES_COURSES.filter((nom) => !vus.has(cle(nom))).map((nom) => ({ nom, rayon: rayonDe(nom) }))
      : [];
    for (const a of idees) vus.add(cle(a.nom));
    const libre = (a) => !surListe.has(cle(a.nom));
    return {
      aLaMain: aLaMain.filter(libre), habituels: habituels.filter(libre), idees: idees.filter(libre),
      deja: [...surListe.values()].filter((a) => a.rayon === RAYON || vus.has(cle(a.nom)))
        .sort((a, b) => a.nom.localeCompare(b.nom, 'fr')),
      connus: [...aLaMain, ...habituels, ...idees],
    };
  }
  /** Rayon de la dernière fois, sinon Bébé. */
  const rayonDe = (nom) => (frequents.find((f) => f.nom_cle === cle(nom)) || { rayon: RAYON }).rayon;

  // ---------- Écrire un article --------------------------------
  const champ = h('input', {
    type: 'text', class: 'ip-recherche', maxlength: LONGUEUR_ARTICLE_MAX, autocomplete: 'off',
    autocapitalize: 'sentences', enterkeyhint: 'done', placeholder: 'Ajouter un article…', 'aria-label': 'Ajouter un article',
  });
  const formulaire = h('form', {
    class: 'ip-ajout en-cb-ajout',
    onsubmit: (ev) => {
      ev.preventDefault();
      const nom = champ.value.trim();
      if (!nom) { champ.focus(); return; }
      if (surListe.has(cle(nom))) { message(`«${nbsp}${nom}${nbsp}» est déjà dans les Courses.`); return; }
      if (!articles().connus.some((a) => cle(a.nom) === cle(nom))) ajoutes.unshift({ nom, rayon: rayonDe(nom) });
      if (!choisis.has(cle(nom))) choisis.set(cle(nom), '');
      champ.value = '';
      dessiner();
    },
  }, champ, h('button', { type: 'submit', class: 'bouton principal ip-plus', 'aria-label': 'Ajouter à la sélection' }));

  // ---------- Quantité -----------------------------------------
  function panneauQuantite(a) {
    const k = cle(a.nom);
    const saisie = h('input', {
      type: 'text', id: 'en-cb-quantite', class: 'en-panneau-champ', maxlength: LONGUEUR_QUANTITE_MAX,
      autocomplete: 'off', enterkeyhint: 'done', placeholder: 'Ex. : 2 paquets',
    });
    saisie.value = choisis.get(k) || '';
    const garder = () => { choisis.set(k, saisie.value.trim()); dessiner(); };
    ouvrirPanneau(`Quantité : ${a.nom}`, (fermer) => {
      saisie.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); fermer(true); } });
      return [
        h('h3', { class: 'en-panneau-titre' }, a.nom),
        h('label', { class: 'en-panneau-question en-panneau-etiquette', for: 'en-cb-quantite' }, 'Quantité (facultatif)'),
        saisie,
        h('div', { class: 'en-puces en-cb-quantites' }, QUANTITES.map((q) => h('button', {
          type: 'button', class: 'en-puce', onclick: () => { saisie.value = q; fermer(true); },
        }, q))),
        h('button', { type: 'button', class: 'bouton principal large', onclick: () => fermer(true) }, 'OK'),
      ];
    }, garder);
  }

  // ---------- Oublier un article -------------------------------
  async function oublier(a) {
    if (!a.id) {                       // écrit ici, pas encore envoyé : rien à effacer dans la base
      ajoutes.splice(ajoutes.indexOf(a), 1);
      choisis.delete(cle(a.nom));
      return dessiner();
    }
    if (!confirm(`Oublier «${nbsp}${a.nom}${nbsp}»${nbsp}?\n\nIl disparaît aussi des suggestions des Courses, jusqu’au prochain achat.`)) return;
    const { error } = await supabase.from('articles_frequents').delete().eq('id', a.id);
    if (error) return message(texteErreur(error), 'erreur');
    choisis.delete(cle(a.nom));
    await relire();
  }

  // ---------- Envoyer ------------------------------------------
  const boutonEnvoyer = h('button', { type: 'button', class: 'bouton principal' });
  let envoi = false;
  function compter() {
    const n = choisis.size;
    boutonEnvoyer.disabled = !n || envoi;
    boutonEnvoyer.textContent = envoi ? 'Envoi…' : (n ? `Ajouter ${n}${nbsp}article${n > 1 ? 's' : ''}` : 'Coche des articles');
  }
  boutonEnvoyer.addEventListener('click', async () => {
    envoi = true;
    compter();
    try {
      const parCle = new Map(articles().connus.map((a) => [cle(a.nom), a]));
      await lire();                    // relu juste avant : pas de doublon avec l'autre téléphone
      const lignes = [...choisis].filter(([k]) => parCle.has(k) && !surListe.has(k)).map(([k, quantite]) => ({
        nom: parCle.get(k).nom, quantite: quantite || null, rayon: parCle.get(k).rayon,
      }));
      if (lignes.length) {
        const { error } = await supabase.from('articles_courses').insert(lignes);
        if (error) throw error;
      }
      choisis.clear();
      ajoutes.length = 0;
      message(lignes.length
        ? `${lignes.length}${nbsp}article${lignes.length > 1 ? 's ajoutés' : ' ajouté'} aux Courses 🛒`
        : 'Ces articles sont déjà dans les Courses.', 'succes');
    } catch (err) {
      console.error(err);
      message(texteErreur(err), 'erreur');
    }
    envoi = false;
    await relire();
  });

  // ---------- Affichage ----------------------------------------
  const zoneListe = h('div', { class: 'en-cb-liste' });

  function ligne(a, effacable) {
    const k = cle(a.nom);
    const coche = choisis.has(k);
    const quantite = choisis.get(k);
    let surQuantite = false;
    const li = ligneGlissable({
      classe: `en-cb-ligne${coche ? ' cochee' : ''}`,
      contenu: [
        h('span', { class: 'en-cb-case', 'aria-hidden': 'true' }),
        h('span', { class: 'en-va-texte' },
          h('span', { class: 'en-va-vaccin' }, a.nom),
          a.rayon !== RAYON ? h('span', { class: 'en-va-detail' }, `Rayon ${nomRayon(a.rayon)}`) : null),
        coche ? h('span', { class: `en-cl-action en-cb-quantite${quantite ? ' remplie' : ''}`, 'data-zone': 'quantite' }, quantite || 'Quantité') : null,
      ],
      actions: effacable ? [{ texte: a.id ? 'Oublier' : 'Retirer', classe: 'supprimer', onclick: () => oublier(a) }] : [],
      onAppui: () => {
        if (surQuantite) { surQuantite = false; return panneauQuantite(a); }
        if (coche) choisis.delete(k); else choisis.set(k, '');
        dessiner();
      },
    });
    li.addEventListener('pointerdown', (ev) => { surQuantite = Boolean(ev.target.closest('[data-zone="quantite"]')); }, true);
    li.querySelector('.glisse-avant').setAttribute('aria-pressed', coche ? 'true' : 'false');
    return li;
  }
  const section = (titre, liste, effacable) => (liste.length
    ? h('section', { class: 'en-va-bloc' }, titreSection(titre), h('ul', { class: 'glisse-liste' }, liste.map((a) => ligne(a, effacable))))
    : null);

  function dessiner() {
    const l = articles();
    // Un article coché qui vient d'arriver dans les Courses n'est plus à envoyer.
    const visibles = new Set([...l.aLaMain, ...l.habituels, ...l.idees].map((a) => cle(a.nom)));
    for (const k of [...choisis.keys()]) if (!visibles.has(k)) choisis.delete(k);
    zoneListe.replaceChildren(h('div', {},
      section('Ajoutés maintenant', l.aLaMain, true),
      section('Habituels', l.habituels, true),
      section(l.habituels.length ? 'Autres idées' : 'Quelques idées', l.idees, false),
      l.deja.length ? h('section', { class: 'en-va-bloc' }, titreSection('Déjà dans les Courses', l.deja.length),
        h('ul', { class: 'en-mo-carte en-mo-liste en-cb-deja' }, l.deja.map((a) => h('li', { class: 'en-cb-deja-ligne' },
          h('span', { class: 'en-va-vaccin' }, a.nom), a.quantite ? h('span', { class: 'en-va-detail' }, a.quantite) : null)))) : null));
    compter();
  }

  // ---------- Synchro (autre téléphone, retour dans l'app) ------
  let arrete = false;
  let minuteur = null;
  async function relire() {
    try {
      await lire();
      if (!arrete) dessiner();
    } catch (err) { console.error('Courses bébé : rechargement impossible', err); compter(); }
  }
  const bientot = () => { clearTimeout(minuteur); minuteur = setTimeout(() => { if (!envoi) relire(); }, 300); };
  const visibilite = () => { if (document.visibilityState === 'visible') bientot(); };
  const canal = supabase.channel('enfants-courses')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'articles_courses' }, bientot);
  canal.subscribe();
  document.addEventListener('visibilitychange', visibilite);
  window.addEventListener('hashchange', () => {
    arrete = true;
    clearTimeout(minuteur);
    supabase.removeChannel(canal);
    document.removeEventListener('visibilitychange', visibilite);
  }, { once: true });

  try {
    await lire();
  } catch (err) {
    console.error(err);
    racine.replaceChildren(h('p', { class: 'vide' }, 'Impossible de charger les articles. Vérifie ta connexion.'));
    return;
  }
  racine.replaceChildren(h('div', { class: 'en-mo' },
    enteteFiche(idEnfant ? 'Fiche' : 'Enfants', idEnfant ? `enfants/${idEnfant}` : 'enfants'),
    h('h2', { class: 'en-cl-grand-titre' }, 'Courses bébé'),
    formulaire,
    zoneListe,
    h('div', { class: 'en-mo-barre en-cb-barre' },
      h('a', { class: 'bouton', href: '#/courses' }, 'Voir la liste'), boutonEnvoyer)));
  dessiner();
}
