// =============================================================
//  ENFANTS — CHECKLIST DE NAISSANCE
// =============================================================
//    carteChecklist()            la carte sur la fiche de l'enfant
//    #/enfants/<id>/checklist    les listes (un onglet par section)
//    #/enfants/<id>/preparer     ajouter les lignes du modèle
//
//  Toucher le rond coche la ligne. Toucher la ligne ouvre un panneau
//  (nom, « → Tâche », « → Courses »). Glisser à gauche supprime.
//  Cocher une ligne coche sa tâche, et l'inverse (c'est la base qui
//  le fait : supabase/16-famille.sql).
//
//  Le contenu du modèle est dans modele.js.
// =============================================================

import { h } from '../../core/ui.js';
import { ligneGlissable, fermerLigneOuverte } from '../../core/glisser.js';
import { aller, enteteFiche, titreSection, ajusterTexte } from '../infos/commun.js';
import {
  charger, etat, trouver, introuvable, suivre, texteErreur, aujourdhui, decaler, dateCourte, chargerStyle, nbsp,
} from './commun.js';
import { SECTIONS, MODELE, PEUT_ETRE_DEJA_LA } from './modele.js';

// -------------------------------------------------------------
//  RÉGLAGES
// -------------------------------------------------------------
const DATES_PROPOSEES = [42, 21];       // « Pour quand ? » : J-42 et J-21 avant la date prévue
const CATEGORIE_TACHE = 'enfants';      // catégorie des tâches créées
const RAYON_PAR_DEFAUT = 'bebe';        // rayon d'un article jamais acheté
const LONGUEUR_ARTICLE_MAX = 80;        // limite de la liste de courses

let ongletChoisi = 'valise';            // gardé tant que l'app reste ouverte

const cle = (texte) => String(texte || '').trim().toLowerCase();
const section = (id) => SECTIONS.find((s) => s.id === id) || SECTIONS[0];
const lignesDe = (idEnfant) => etat.lignes.filter((l) => l.enfant_id === idEnfant);
const trier = (a, b) => (Number(a.fait) - Number(b.fait)) || (a.position - b.position)
  || String(a.cree_le).localeCompare(String(b.cree_le));

function compte(lignes, idSection) {
  const l = lignes.filter((x) => x.section === idSection);
  return { faites: l.filter((x) => x.fait).length, total: l.length };
}


// =============================================================
//  LA CARTE SUR LA FICHE
// =============================================================
export function carteChecklist(e) {
  const lignes = lignesDe(e.id);
  const restantes = lignes.filter((l) => !l.fait).length;
  // Après la naissance : seulement s'il y a des lignes ; repliée quand tout est fait.
  if (!e.a_naitre && !lignes.length) return null;
  const adresse = `#/enfants/${e.id}/checklist`;
  if (!e.a_naitre && !restantes) {
    return h('a', { class: 'en-lien-avatars', href: adresse }, 'Checklist de naissance (terminée) ›');
  }
  let contenu;
  if (!lignes.length) {
    contenu = h('a', { class: 'carte en-medecin-vide', href: `#/enfants/${e.id}/preparer` },
      h('span', { class: 'ip-rond', 'aria-hidden': 'true' }, '🧳'),
      h('span', { class: 'en-medecin-choisir' }, 'Préparer la checklist'),
      h('span', { class: 'ip-fleche', 'aria-hidden': 'true' }, '›'));
  } else {
    const barre = h('span', { class: 'en-cl-barre' }, h('span', {}));
    barre.firstChild.style.width = `${Math.round(((lignes.length - restantes) / lignes.length) * 100)}%`;
    contenu = h('a', { class: 'carte en-cl-carte', href: adresse },
      h('span', { class: 'en-cl-carte-texte' },
        h('span', { class: 'en-cl-comptes' }, SECTIONS.map((s) => {
          const c = compte(lignes, s.id);
          return c.total
            ? h('span', { class: 'en-cl-compte' }, `${s.onglet} `, h('strong', {}, `${c.faites}/${c.total}`))
            : null;
        })),
        barre),
      h('span', { class: 'ip-fleche', 'aria-hidden': 'true' }, '›'));
  }
  return h('div', { class: 'en-cl-bloc' }, titreSection('Checklist de naissance'), contenu);
}


// =============================================================
//  ACTIONS
// =============================================================
/** Ajoute une ligne aux Courses (mêmes règles que le module Courses). */
async function versCourses(contexte, ligne) {
  const { supabase, message } = contexte;
  const nom = ligne.titre.trim();
  if (nom.length > LONGUEUR_ARTICLE_MAX) {
    message(`Raccourcis le nom (${LONGUEUR_ARTICLE_MAX} caractères max) pour l’envoyer aux Courses.`, 'erreur');
    return false;
  }
  const [liste, memoire] = await Promise.all([
    supabase.from('articles_courses').select('nom, coche'),
    supabase.from('articles_frequents').select('rayon, nom_cle').eq('nom_cle', cle(nom)),
  ]);
  const erreur = liste.error || memoire.error;
  if (erreur) { message(texteErreur(erreur), 'erreur'); return false; }
  const deja = liste.data.some((a) => !a.coche && cle(a.nom) === cle(nom));
  if (!deja) {
    const { error } = await supabase.from('articles_courses')
      .insert({ nom, quantite: null, rayon: (memoire.data[0] && memoire.data[0].rayon) || RAYON_PAR_DEFAUT });
    if (error) { message(texteErreur(error), 'erreur'); return false; }
  }
  const { error } = await supabase.from('checklist_naissance').update({ envoye_courses: true }).eq('id', ligne.id);
  if (error) { message(texteErreur(error), 'erreur'); return false; }
  ligne.envoye_courses = true;
  message(deja ? `«${nbsp}${nom}${nbsp}» est déjà dans les Courses.` : `«${nbsp}${nom}${nbsp}» ajouté aux Courses 🛒`, 'succes');
  return true;
}

/** Crée la tâche et la relie à la ligne. */
async function creerTache(contexte, ligne, echeance, assigne) {
  const { supabase, message } = contexte;
  const { data, error } = await supabase.from('taches')
    .insert({ titre: ligne.titre, categorie: CATEGORIE_TACHE, assigne_a: assigne, echeance })
    .select('id').single();
  if (error) { message(texteErreur(error), 'erreur'); return false; }
  // Seulement si la ligne n'a pas déjà une tâche (créée sur l'autre téléphone).
  const lien = await supabase.from('checklist_naissance')
    .update({ tache_id: data.id }).eq('id', ligne.id).is('tache_id', null).select('id');
  if (lien.error || !lien.data.length) {
    await supabase.from('taches').delete().eq('id', data.id);
    message(lien.error ? texteErreur(lien.error) : 'Cette ligne a déjà une tâche (créée sur l’autre téléphone).',
      lien.error ? 'erreur' : 'info');
    return !lien.error;
  }
  message('Tâche ajoutée ✅', 'succes');
  return true;
}


// =============================================================
//  PANNEAU QUI MONTE DU BAS
// =============================================================
let fermerPanneau = null;

function ouvrirPanneau(titre, remplir, aLaFermeture) {
  if (fermerPanneau) fermerPanneau();
  fermerLigneOuverte();
  const haut = h('div', { class: 'en-panneau-haut' },
    h('div', { class: 'en-panneau-poignee', 'aria-hidden': 'true' }));
  const voile = h('div', { class: 'en-voile', onclick: () => fermer(true) });
  const panneau = h('div', { class: 'en-panneau', role: 'dialog', 'aria-modal': 'true', 'aria-label': titre }, haut);

  function fermer(garder = false) {
    if (fermerPanneau !== fermer) return;
    fermerPanneau = null;
    document.removeEventListener('keydown', echap);
    window.removeEventListener('hashchange', partir);
    panneau.classList.remove('ouvert');
    voile.classList.remove('ouvert');
    setTimeout(() => { panneau.remove(); voile.remove(); }, 250);
    if (garder && aLaFermeture) aLaFermeture();
  }
  const echap = (ev) => { if (ev.key === 'Escape') fermer(true); };
  const partir = () => fermer(false);
  document.addEventListener('keydown', echap);
  window.addEventListener('hashchange', partir);
  panneau.append(...remplir(fermer).filter(Boolean));

  // Glisser le haut du panneau vers le bas = le fermer.
  let departY = null;
  let decalage = 0;
  haut.addEventListener('pointerdown', (ev) => {
    departY = ev.clientY;
    decalage = 0;
    try { haut.setPointerCapture(ev.pointerId); } catch (e) { /* sans importance */ }
    panneau.classList.add('glisse');
  });
  haut.addEventListener('pointermove', (ev) => {
    if (departY === null) return;
    decalage = Math.max(0, ev.clientY - departY);
    panneau.style.transform = `translateY(${decalage}px)`;
  });
  const fin = () => {
    if (departY === null) return;
    departY = null;
    panneau.classList.remove('glisse');
    panneau.style.transform = '';
    if (decalage > 80) fermer(true);
  };
  haut.addEventListener('pointerup', fin);
  haut.addEventListener('pointercancel', fin);

  document.body.append(voile, panneau);
  fermerPanneau = fermer;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    voile.classList.add('ouvert');
    panneau.classList.add('ouvert');
  }));
}

/** Rangée de puces à choix unique. */
function puces(choix, depart, onChoix) {
  const zone = h('div', { class: 'en-puces' });
  const dessiner = (valeur) => zone.replaceChildren(...choix.map((c) => h('button', {
    type: 'button',
    class: `en-puce${c.id === valeur ? ' actif' : ''}`,
    'aria-pressed': c.id === valeur ? 'true' : 'false',
    onclick: () => { dessiner(c.id); onChoix(c.id); },
  }, c.nom)));
  dessiner(depart);
  return zone;
}

/** « Pour quand ? Pour qui ? » puis création de la tâche. */
function panneauTache(contexte, e, ligne, rafraichir) {
  const auj = aujourdhui();
  const dates = [];
  if (e.a_naitre && e.naissance && ligne.section !== 'apres') {
    for (const n of DATES_PROPOSEES) {
      const jour = decaler(e.naissance, -n);
      if (jour >= auj) dates.push({ id: jour, nom: `J\u2011${n} · ${dateCourte(jour)}` });
    }
  } else if (!e.a_naitre) {
    dates.push({ id: auj, nom: 'Aujourd’hui' }, { id: decaler(auj, 1), nom: 'Demain' });
  }
  let quand = dates.length ? dates[0].id : '';
  let qui = null;
  const moi = contexte.utilisateur.id;
  const personnes = [...etat.membres].sort((a, b) => (b.user_id === moi) - (a.user_id === moi))
    .map((m) => ({ id: m.user_id, nom: m.prenom_affiche || (m.user_id === moi ? 'Moi' : 'Autre') }));

  ouvrirPanneau(`Nouvelle tâche : ${ligne.titre}`, (fermer) => {
    const champDate = h('input', { type: 'date', class: 'en-panneau-date', min: auj, 'aria-label': 'Date limite', hidden: true });
    const creer = h('button', { type: 'button', class: 'bouton principal large' }, 'Créer la tâche');
    creer.addEventListener('click', async () => {
      const echeance = quand === 'autre' ? champDate.value : quand;
      if (quand === 'autre' && !echeance) return contexte.message('Choisis la date.', 'erreur');
      creer.disabled = true;
      if (await creerTache(contexte, ligne, echeance || null, qui)) { fermer(); await rafraichir(); }
      else creer.disabled = false;
    });
    return [
      h('h3', { class: 'en-panneau-titre' }, ligne.titre),
      h('p', { class: 'en-panneau-question' }, `Pour quand${nbsp}?`),
      puces([...dates, { id: 'autre', nom: '📅 Autre date' }, { id: '', nom: 'Sans date' }], quand, (v) => {
        quand = v;
        champDate.hidden = v !== 'autre';
      }),
      champDate,
      h('p', { class: 'en-panneau-question' }, `Pour qui${nbsp}?`),
      puces([...personnes, { id: null, nom: 'Tous les deux' }], qui, (v) => { qui = v; }),
      creer,
      h('button', { type: 'button', class: 'bouton discret large', onclick: () => fermer() }, 'Annuler'),
    ];
  });
}

/** Le panneau d'une ligne : nom, « → Tâche », « → Courses », supprimer. */
function panneauLigne(contexte, e, ligne, rafraichir) {
  const { supabase, message } = contexte;
  const champ = h('textarea', {
    rows: 1, maxlength: 120, autocomplete: 'off', enterkeyhint: 'done',
    class: 'en-panneau-nom', 'aria-label': 'Nom de la ligne',
  });
  champ.value = ligne.titre;
  champ.addEventListener('input', () => { champ.value = champ.value.replace(/\n/g, ' '); ajusterTexte(champ); });

  async function renommer() {
    const titre = champ.value.trim();
    if (!titre || titre === ligne.titre) return;
    const ancien = ligne.titre;
    const { error } = await supabase.from('checklist_naissance').update({ titre }).eq('id', ligne.id);
    if (error) return message(texteErreur(error), 'erreur');
    ligne.titre = titre;
    const tache = etat.taches.get(ligne.tache_id);
    // La tâche reliée suit, sauf si on l'a renommée dans Tâches.
    if (tache && tache.titre === ancien) await supabase.from('taches').update({ titre }).eq('id', tache.id);
    await rafraichir();
  }

  ouvrirPanneau(`Modifier : ${ligne.titre}`, (fermer) => {
    champ.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); fermer(true); } });
    const tache = etat.taches.get(ligne.tache_id);
    const boutonTache = h('button', {
      type: 'button', class: 'bouton',
      onclick: async () => {
        if (tache) { fermer(true); aller(`taches/${tache.id}`); return; }
        fermer();
        await renommer();
        panneauTache(contexte, e, ligne, rafraichir);
      },
    }, tache ? 'Voir la tâche' : '→ Tâche');
    const boutonCourses = h('button', {
      type: 'button', class: 'bouton',
      onclick: async () => {
        fermer();
        await renommer();
        if (await versCourses(contexte, ligne)) await rafraichir();
      },
    }, '→ Courses');
    return [
      champ,
      h('div', { class: 'en-panneau-boutons' }, boutonTache, boutonCourses),
      ligne.envoye_courses ? h('p', { class: 'petit en-panneau-note' }, '🛒 Déjà envoyé aux Courses.') : null,
      h('button', { type: 'button', class: 'bouton principal large', onclick: () => fermer(true) }, 'OK'),
      h('button', {
        type: 'button', class: 'bouton discret large',
        onclick: () => { fermer(); supprimer(contexte, ligne, rafraichir); },
      }, '🗑️ Supprimer la ligne'),
    ];
  }, renommer);
  requestAnimationFrame(() => ajusterTexte(champ));
}

async function supprimer(contexte, ligne, rafraichir) {
  const { supabase, message } = contexte;
  const suite = ligne.tache_id ? '\n\nSa tâche reste dans Tâches.' : '';
  if (!confirm(`Supprimer «${nbsp}${ligne.titre}${nbsp}» de la checklist${nbsp}?${suite}`)) return;
  const { error } = await supabase.from('checklist_naissance').delete().eq('id', ligne.id);
  if (error) return message(texteErreur(error), 'erreur');
  await rafraichir();
}


// =============================================================
//  ÉCRAN — LES LISTES
// =============================================================
function detailsLigne(ligne, moi) {
  const morceaux = [];
  const tache = etat.taches.get(ligne.tache_id);
  if (tache) {
    const m = etat.membres.find((x) => x.user_id === tache.assigne_a);
    const qui = !tache.assigne_a ? 'Tous les deux' : (m && m.prenom_affiche) || (tache.assigne_a === moi ? 'Moi' : null);
    morceaux.push(['✅ Tâche', tache.echeance ? dateCourte(tache.echeance) : null, qui].filter(Boolean).join(' · '));
  }
  if (ligne.envoye_courses) morceaux.push('🛒 envoyé');
  return morceaux.join(' · ');
}

function construireListes(racine, contexte, id, redessiner) {
  const { supabase, message } = contexte;
  const zoneEntete = h('div', {});
  const onglets = h('div', { class: 'ip-onglets en-onglets', role: 'tablist', 'aria-label': 'Sections' });
  const champ = h('input', {
    type: 'text', maxlength: 120, autocomplete: 'off', autocapitalize: 'sentences', enterkeyhint: 'done',
    class: 'ip-recherche', placeholder: 'Ajouter une ligne…', 'aria-label': 'Ajouter une ligne',
  });
  const plus = h('button', { type: 'submit', class: 'bouton principal ip-plus', 'aria-label': 'Ajouter' });
  const zoneListe = h('div', {});
  const pied = h('a', { class: 'en-lien-avatars', href: `#/enfants/${id}/preparer` }, 'Ajouter depuis le modèle ›');

  const rafraichir = async () => {
    try { await charger(contexte); } catch (err) { console.error(err); }
    redessiner();
  };

  const formulaire = h('form', {
    class: 'ip-ajout',
    onsubmit: async (ev) => {
      ev.preventDefault();
      const titre = champ.value.trim();
      if (!titre) return message('Écris d’abord quoi ajouter.', 'erreur');
      const lignes = lignesDe(id).filter((l) => l.section === ongletChoisi);
      if (lignes.some((l) => cle(l.titre) === cle(titre))) return message(`«${nbsp}${titre}${nbsp}» est déjà dans la liste.`);
      plus.disabled = true;
      const position = Math.min(9999, lignes.reduce((max, l) => Math.max(max, l.position), 0) + 1);
      const { error } = await supabase.from('checklist_naissance')
        .insert({ enfant_id: id, section: ongletChoisi, titre, position });
      plus.disabled = false;
      if (error) return message(texteErreur(error), 'erreur');
      champ.value = '';
      await rafraichir();
    },
  }, champ, plus);

  racine.replaceChildren(h('div', { class: 'en-cl' }, zoneEntete, onglets, formulaire, zoneListe, pied));

  async function cocher(ligne) {
    ligne.fait = !ligne.fait;          // à l'écran tout de suite
    redessiner();
    const { error } = await supabase.from('checklist_naissance').update({ fait: ligne.fait }).eq('id', ligne.id);
    if (error) {
      ligne.fait = !ligne.fait;
      redessiner();
      message(texteErreur(error), 'erreur');
    }
  }

  function uneLigne(e, ligne) {
    const s = section(ligne.section);
    const tache = etat.taches.get(ligne.tache_id);
    let bouton = null;
    if (!ligne.fait && s.action === 'tache' && !tache) bouton = '→ Tâche';
    if (!ligne.fait && s.action === 'courses' && !ligne.envoye_courses) bouton = '→ Courses';
    const details = detailsLigne(ligne, contexte.utilisateur.id);
    let zone = 'texte';
    const li = ligneGlissable({
      classe: ligne.fait ? 'en-cl-faite' : '',
      contenu: [
        h('span', { class: 'en-cl-rond', 'data-zone': 'rond', 'aria-hidden': 'true' }, h('span', {})),
        h('span', { class: 'en-cl-texte' },
          h('span', { class: 'en-cl-titre' }, ligne.titre),
          details ? h('span', { class: 'en-cl-details' }, details) : null),
        bouton ? h('span', { class: 'en-cl-action', 'data-zone': 'action' }, bouton) : null,
      ],
      actions: [{ texte: 'Supprimer', classe: 'supprimer', onclick: () => supprimer(contexte, ligne, rafraichir) }],
      onAppui: async () => {
        const touche = zone;
        zone = 'texte';
        if (touche === 'rond') return cocher(ligne);
        if (touche === 'action') {
          if (s.action === 'tache') return panneauTache(contexte, e, ligne, rafraichir);
          if (await versCourses(contexte, ligne)) await rafraichir();
          return;
        }
        panneauLigne(contexte, e, ligne, rafraichir);
      },
    });
    // La ligne entière est un seul bouton : on repère l'endroit touché.
    li.addEventListener('pointerdown', (ev) => {
      const cible = ev.target.closest('[data-zone]');
      zone = cible ? cible.dataset.zone : 'texte';
    }, true);
    return li;
  }

  return function dessiner() {
    const e = trouver(id);
    if (!e) return introuvable(racine);
    const toutes = lignesDe(id);
    zoneEntete.replaceChildren(
      enteteFiche(e.prenom, `enfants/${id}`),
      h('h2', { class: 'en-cl-grand-titre' }, 'Checklist de naissance'));
    onglets.replaceChildren(...SECTIONS.map((s) => {
      const c = compte(toutes, s.id);
      return h('button', {
        type: 'button', role: 'tab',
        class: `ip-onglet${s.id === ongletChoisi ? ' actif' : ''}`,
        'aria-selected': s.id === ongletChoisi ? 'true' : 'false',
        onclick: () => { ongletChoisi = s.id; champ.value = ''; redessiner(); },
      }, h('span', {}, s.onglet),
        h('span', { class: 'en-onglet-reste' }, c.total ? (c.total > c.faites ? `${c.total - c.faites}` : '✓') : '–'));
    }));
    const lignes = toutes.filter((l) => l.section === ongletChoisi).sort(trier);
    const c = compte(toutes, ongletChoisi);
    zoneListe.replaceChildren(h('div', {},
      titreSection(section(ongletChoisi).nom, c.total ? `${c.faites}/${c.total}` : null),
      lignes.length
        ? h('ul', { class: 'glisse-liste' }, lignes.map((l) => uneLigne(e, l)))
        : h('div', { class: 'carte ip-vide' },
          h('p', { class: 'ip-vide-titre' }, 'Rien ici pour l’instant'),
          h('p', { class: 'petit' }, 'Ajoute une ligne ci-dessus, ou pars du modèle.'))));
    return null;
  };
}

export async function afficherChecklist(zone, contexte, id) {
  chargerStyle();
  let dessiner = null;
  return suivre(zone, contexte, (racine, redessiner) => {
    if (!trouver(id)) { introuvable(racine); dessiner = null; return null; }
    if (!dessiner || !racine.querySelector('.en-cl')) dessiner = construireListes(racine, contexte, id, redessiner);
    dessiner();
    return null;
  });
}


// =============================================================
//  ÉCRAN — PRÉPARER (le modèle à ajuster avant d'ajouter)
// =============================================================
export async function afficherPreparer(zone, contexte, id) {
  const { supabase, message } = contexte;
  chargerStyle();
  const racine = h('div', { class: 'en-ecran' }, h('p', { class: 'chargement' }, 'Chargement…'));
  zone.append(racine);
  try {
    await charger(contexte);
  } catch (err) {
    console.error(err);
    racine.replaceChildren(h('p', { class: 'vide' }, 'Impossible de charger le modèle. Vérifie ta connexion.'));
    return;
  }
  const e = trouver(id);
  if (!e) return introuvable(racine);

  const existantes = lignesDe(id);
  const premiere = !existantes.length;   // liste vide : tout est coché d'office
  const connue = (s, titre) => existantes.some((l) => l.section === s && cle(l.titre) === cle(titre));
  const propositions = [];                // { section, coche, champ }
  let modifie = false;

  const boutonAjouter = h('button', { type: 'button', class: 'bouton principal' });
  const boutonAnnuler = h('button', { type: 'button', class: 'bouton' }, 'Annuler');
  const compter = () => {
    const n = propositions.filter((p) => p.coche.checked && p.champ.value.trim()).length;
    boutonAjouter.textContent = `Ajouter ${n}${nbsp}ligne${n > 1 ? 's' : ''}`;
    boutonAjouter.disabled = !n;
  };

  function proposer(idSection, titre, coche) {
    const caseCoche = h('input', { type: 'checkbox', class: 'en-mo-case', 'aria-label': 'Garder cette ligne' });
    caseCoche.checked = coche;
    const champ = h('textarea', { class: 'en-mo-champ', rows: 1, maxlength: 120, autocomplete: 'off', enterkeyhint: 'done' });
    champ.value = titre;
    const li = h('li', { class: `en-mo-ligne${coche ? '' : ' decochee'}` }, h('label', { class: 'en-mo-zone' }, caseCoche), champ);
    caseCoche.addEventListener('change', () => { modifie = true; li.classList.toggle('decochee', !caseCoche.checked); compter(); });
    champ.addEventListener('input', () => {
      champ.value = champ.value.replace(/\n/g, ' ');
      modifie = true;
      ajusterTexte(champ);
      compter();
    });
    champ.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); champ.blur(); } });
    propositions.push({ section: idSection, coche: caseCoche, champ });
    return li;
  }

  function groupe(titre, idSection, titres, coche) {
    const restants = titres.filter((t) => !connue(idSection, t));
    const liste = h('ul', { class: 'en-mo-liste' }, restants.map((t) => proposer(idSection, t, coche)));
    const autre = h('button', {
      type: 'button', class: 'en-mo-plus',
      onclick: () => {
        const li = proposer(idSection, '', true);
        li.querySelector('.en-mo-champ').placeholder = 'Nouvelle ligne';
        liste.append(li);
        ajusterTexte(li.querySelector('.en-mo-champ'));
        li.querySelector('.en-mo-champ').focus();
        compter();
      },
    }, '+ Ajouter une ligne');
    return h('section', {}, titreSection(titre), h('div', { class: 'en-mo-carte' }, liste, autre));
  }

  const quitter = () => aller(`enfants/${id}/checklist`, true);
  boutonAnnuler.addEventListener('click', () => {
    if (modifie && !confirm(`Abandonner les modifications${nbsp}?`)) return;
    aller(premiere ? `enfants/${id}` : `enfants/${id}/checklist`, true);
  });
  boutonAjouter.addEventListener('click', async () => {
    boutonAjouter.disabled = true;
    boutonAjouter.textContent = 'Enregistrement…';
    // Relu juste avant : l'autre téléphone a pu ajouter les mêmes lignes.
    try { await charger(contexte); } catch (err) { console.error(err); }
    const deja = new Set(lignesDe(id).map((l) => `${l.section}|${cle(l.titre)}`));
    const rang = new Map();
    for (const l of lignesDe(id)) rang.set(l.section, Math.max(rang.get(l.section) || 0, l.position));
    const lignes = [];
    for (const p of propositions) {
      const titre = p.champ.value.trim();
      const k = `${p.section}|${cle(titre)}`;
      if (!p.coche.checked || !titre || deja.has(k)) continue;
      deja.add(k);
      rang.set(p.section, (rang.get(p.section) || 0) + 1);
      lignes.push({ enfant_id: id, section: p.section, titre, position: Math.min(9999, rang.get(p.section)) });
    }
    if (lignes.length) {
      const { error } = await supabase.from('checklist_naissance').insert(lignes);
      if (error) { compter(); return message(texteErreur(error), 'erreur'); }
      message(`${lignes.length}${nbsp}ligne${lignes.length > 1 ? 's ajoutées' : ' ajoutée'} ✅`, 'succes');
    } else {
      message('Ces lignes sont déjà dans la checklist.');
    }
    quitter();
  });

  const groupes = SECTIONS.flatMap((s) => {
    const res = [groupe(s.nom, s.id, MODELE[s.id], premiere)];
    if (PEUT_ETRE_DEJA_LA.section === s.id) {
      res.push(groupe(PEUT_ETRE_DEJA_LA.titre, s.id, PEUT_ETRE_DEJA_LA.lignes, false));
    }
    return res;
  });

  racine.replaceChildren(h('div', { class: 'en-mo' },
    enteteFiche(e.prenom, `enfants/${id}`),
    h('h2', { class: 'en-cl-grand-titre' }, 'Préparer la checklist'),
    h('p', { class: 'petit en-mo-intro' },
      premiere
        ? 'Décoche, corrige ou ajoute, puis enregistre. La liste de ta maternité reste prioritaire.'
        : 'Coche ce que tu veux ajouter. Les lignes déjà dans ta checklist ne sont pas reproposées.'),
    ...groupes,
    h('div', { class: 'en-mo-barre' }, boutonAnnuler, boutonAjouter)));
  compter();
  // Hauteur de chaque champ selon son texte (une fois affiché).
  requestAnimationFrame(() => propositions.forEach((p) => ajusterTexte(p.champ)));
}
