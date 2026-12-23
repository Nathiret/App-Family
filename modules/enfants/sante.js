// =============================================================
//  ENFANTS — SANTÉ : VACCINS, RENDEZ-VOUS, ANNIVERSAIRE
// =============================================================
//    blocVaccins()               sur la fiche : le prochain âge
//    blocRendezVous()            sur la fiche : à venir et passés
//    carteAnniversaire()         sur la fiche : l'ajouter au Calendrier
//    #/enfants/<id>/vaccins      tous les vaccins, regroupés par âge
//    #/enfants/<id>/proposer     le calendrier officiel à ajuster
//
//  Les rendez-vous vivent dans le Calendrier (catégorie Rendez-vous,
//  « Concerne » l'enfant) : c'est lui qui envoie le rappel. Leur titre
//  reste neutre, car il s'affiche sur l'écran verrouillé, et rien
//  n'est écrit dans les notes (elles partent vers l'iPhone).
//
//  Le calendrier des vaccins et le délai de 3 semaines sont dans
//  vaccins.js.
// =============================================================

import { h } from '../../core/ui.js';
import { ligneGlissable } from '../../core/glisser.js';
import { occurrences } from '../calendrier/module.js';
import { aller, enteteFiche, titreSection, sansAccents } from '../infos/commun.js';
import {
  charger, etat, trouver, medecinDe, introuvable, suivre, texteErreur, chargerStyle,
  aujourdhui, decaler, dateCourte, dateLongue, ecartJours, nbsp,
} from './commun.js';
import { ouvrirPanneau, puces } from './panneau.js';
import {
  groupes, groupePresse, calendrierPour, estAncienCalendrier, noteVaccin, datesRecalees, etatVaccin, rdvPasse,
  PLANIFIABLE_JOURS, SOURCE_VERIFIEE, SOURCE_LIEN,
} from './vaccins.js';

// -------------------------------------------------------------
//  RÉGLAGES
// -------------------------------------------------------------
const CATEGORIE_RDV = 'rendez-vous';      // catégories du Calendrier (ne pas changer)
const CATEGORIE_ANNIVERSAIRE = 'anniversaire';
const RAPPELS = [
  { id: '1h', nom: '1 h avant' },
  { id: 'veille', nom: 'La veille au soir' },
  { id: '', nom: 'Aucun' },
];
const RAPPEL_PAR_DEFAUT = '1h';
const RDV_A_VENIR_JOURS = 730;            // rendez-vous à venir : jusqu'à 2 ans

const TEXTES_ETAT = {
  a_confirmer: ['À confirmer', 'orange'],
  a_prevoir: ['À prévoir', 'orange'],
  planifie: ['Planifié', 'vert'],
  plus_tard: ['Plus tard', ''],
  a_completer: ['À compléter', ''],
  fait: ['Fait', 'vert'],
};

const vaccinsDe = (idEnfant) => etat.vaccins.filter((v) => v.enfant_id === idEnfant);
const groupesDe = (e) => groupes(e, vaccinsDe(e.id), etat.evenements);
const calendrierActif = (contexte) => (contexte.modules || []).some((m) => m.id === 'calendrier');
const heureCourte = (t) => String(t || '').slice(0, 5);
const pluriel = (n, mot) => `${n}${nbsp}${mot}${n > 1 ? 's' : ''}`;
const nomComplet = (v) => [v.nom, v.dose].filter(Boolean).join(' · ');

/** « jeu. 22 avr. · 14:30 » */
function quandCourt(ev, jour = ev.date_debut) {
  const [a, m, j] = jour.split('-').map(Number);
  const semaine = new Date(a, m - 1, j).toLocaleDateString('fr-BE', { weekday: 'short' });
  return `${semaine} ${dateCourte(jour)}${ev.journee_entiere ? '' : ` · ${heureCourte(ev.heure_debut)}`}`;
}

/** « vers le 22 avril 2027 », ou « vers avril 2032 » quand c'est loin. */
function versDate(date) {
  if (!date) return '';
  if (ecartJours(aujourdhui(), date) > PLANIFIABLE_JOURS * 2) {
    const [a, m] = date.split('-').map(Number);
    return `vers ${new Date(a, m - 1, 1).toLocaleDateString('fr-BE', { month: 'long' })} ${a}`;
  }
  return `vers le ${dateLongue(date, false)}`;
}

const pilule = (idEtat) => h('span', { class: `en-va-pilule ${TEXTES_ETAT[idEtat][1]}`.trim() }, TEXTES_ETAT[idEtat][0]);

function relecture(contexte, redessiner) {
  return async () => {
    try { await charger(contexte); } catch (err) { console.error(err); }
    redessiner();
  };
}

/** Pour la liste des enfants : « Vaccin à prévoir », « Vaccin à confirmer » ou rien. */
export function alerteVaccins(e) {
  if (e.a_naitre) return null;
  const etats = vaccinsDe(e.id).map((v) => etatVaccin(v, etat.evenements.get(v.evenement_id)));
  if (etats.includes('a_confirmer')) return 'Vaccin à confirmer';
  return etats.includes('a_prevoir') ? 'Vaccin à prévoir' : null;
}

/** Date de naissance changée : les vaccins pas encore faits suivent. */
export async function recalerVaccins(contexte, idEnfant, ancienne, nouvelle) {
  const lignes = datesRecalees(vaccinsDe(idEnfant), ancienne, nouvelle);
  const resultats = await Promise.all(lignes.map((l) => contexte.supabase.from('vaccins')
    .update({ prevu_le: l.prevu_le }).eq('id', l.id)));
  for (const r of resultats) if (r.error) console.error('Enfants : date de vaccin non recalculée', r.error);
}


// =============================================================
//  PANNEAUX
// =============================================================
const question = (texte, pour) => h('label', { class: 'en-panneau-question en-panneau-etiquette', for: pour }, texte);
const champTexte = (id, max, valeur, exemple) => {
  const champ = h('input', {
    type: 'text', id, maxlength: max, autocomplete: 'off', autocapitalize: 'sentences', enterkeyhint: 'done',
    class: 'en-panneau-champ', placeholder: exemple,
  });
  champ.value = valeur || '';
  champ.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); champ.blur(); } });
  return champ;
};
const champDate = (id, valeur, attributs = {}) => {
  const champ = h('input', { type: 'date', id, class: 'en-panneau-champ', ...attributs });
  champ.value = valeur || '';
  return champ;
};
const annuler = (fermer) => h('button', { type: 'button', class: 'bouton discret large', onclick: () => fermer() }, 'Annuler');

/** Nouveau rendez-vous dans le Calendrier, relié aux vaccins donnés (ou sans vaccin). */
function panneauRendezVous(contexte, e, groupe, rafraichir) {
  const { supabase, message } = contexte;
  const moi = contexte.utilisateur.id;
  const auj = aujourdhui();
  // Les vaccins du groupe qui n'ont pas déjà un rendez-vous à venir.
  const cibles = groupe
    ? groupe.restants.filter((v) => etatVaccin(v, etat.evenements.get(v.evenement_id)) !== 'planifie')
    : [];
  const medecin = medecinDe(e);
  const lieuPropose = medecin && medecin.adresse
    ? (medecin.adresse.includes(' · ') ? medecin.adresse : `${medecin.nom} · ${medecin.adresse}`).slice(0, 200)
    : '';
  const personnes = [...etat.membres].sort((a, b) => (b.user_id === moi) - (a.user_id === moi))
    .map((m) => ({ id: m.user_id, nom: m.prenom_affiche || (m.user_id === moi ? 'Moi' : 'Autre') }));
  let qui = null;
  let rappel = RAPPEL_PAR_DEFAUT;

  ouvrirPanneau('Nouveau rendez-vous', (fermer) => {
    const titre = champTexte('en-rdv-titre', 120, `Rendez-vous ${e.prenom}`, 'Ex. : Rendez-vous');
    const date = champDate('en-rdv-date', groupe && groupe.date > auj ? groupe.date : '', { min: auj });
    const heure = h('input', { type: 'time', id: 'en-rdv-heure', class: 'en-panneau-champ' });
    const lieu = champTexte('en-rdv-lieu', 200, lieuPropose, 'Adresse, cabinet, consultation…');
    const creer = h('button', { type: 'button', class: 'bouton principal large' }, 'Ajouter au Calendrier');

    creer.addEventListener('click', async () => {
      if (!titre.value.trim()) return message('Écris un titre.', 'erreur');
      if (!date.value) return message('Choisis la date.', 'erreur');
      if (date.value < aujourdhui()) return message('Choisis une date à venir.', 'erreur');
      if (!heure.value) return message('Choisis l’heure.', 'erreur');
      creer.disabled = true;
      creer.textContent = 'Enregistrement…';
      if (await creerRendezVous(contexte, e, cibles, {
        titre: titre.value.trim(), date: date.value, heure: heureCourte(heure.value), lieu: lieu.value.trim(), qui, rappel,
      })) {
        fermer();
        message('Rendez-vous ajouté au Calendrier ✅', 'succes');
        await rafraichir();
      } else {
        creer.disabled = false;
        creer.textContent = 'Ajouter au Calendrier';
      }
    });

    return [
      h('h3', { class: 'en-panneau-titre' }, groupe ? `Planifier les vaccins · ${groupe.nom}` : 'Nouveau rendez-vous'),
      cibles.length ? h('p', { class: 'petit en-panneau-note' }, cibles.map((v) => v.nom).join(', ')) : null,
      h('div', { class: 'en-panneau-grille' },
        h('div', {}, question('Date', 'en-rdv-date'), date),
        h('div', {}, question('Heure', 'en-rdv-heure'), heure)),
      question('Titre', 'en-rdv-titre'),
      titre,
      h('p', { class: 'petit en-panneau-note' }, 'Il s’affiche sur l’écran verrouillé avec le rappel : garde un titre neutre.'),
      question('Lieu (facultatif)', 'en-rdv-lieu'),
      lieu,
      h('p', { class: 'en-panneau-question' }, `Pour qui${nbsp}?`),
      puces([...personnes, { id: null, nom: 'Tous les deux' }], qui, (v) => { qui = v; }),
      h('p', { class: 'en-panneau-question' }, 'Rappel'),
      puces(RAPPELS, rappel, (v) => { rappel = v; }),
      creer,
      annuler(fermer),
    ];
  });
}

async function creerRendezVous(contexte, e, cibles, r) {
  const { supabase, message } = contexte;
  const ids = cibles.map((v) => v.id);
  if (ids.length) {
    // Relu juste avant : l'autre téléphone a pu planifier la même chose.
    try { await charger(contexte); } catch (err) { message(texteErreur(err), 'erreur'); return false; }
    const occupes = etat.vaccins.filter((v) => ids.includes(v.id)
      && ['planifie', 'fait'].includes(etatVaccin(v, etat.evenements.get(v.evenement_id))));
    if (occupes.length || !etat.vaccins.some((v) => ids.includes(v.id))) {
      message('Ces vaccins ont changé sur l’autre téléphone : ferme, puis regarde la fiche.', 'erreur');
      return false;
    }
  }
  const { data, error } = await supabase.from('evenements').insert({
    titre: r.titre, categorie: CATEGORIE_RDV, pour_qui: r.qui, enfants_ids: [e.id],
    journee_entiere: false, date_debut: r.date, date_fin: r.date, heure_debut: r.heure, heure_fin: null,
    lieu: r.lieu, notes: '', repetition: null, repetition_fin: null, annee_naissance: null, rappel: r.rappel || null,
  }).select('id').single();
  if (error) { message(texteErreur(error), 'erreur'); return false; }
  if (!ids.length) return true;
  const lien = await supabase.from('vaccins').update({ evenement_id: data.id }).in('id', ids).select('id');
  if (lien.error || !lien.data.length) {
    // Sans lien, le vaccin resterait « à prévoir » : on retire le rendez-vous et on le dit.
    await supabase.from('evenements').delete().eq('id', data.id);
    message(lien.error ? texteErreur(lien.error) : 'Ces vaccins n’existent plus.', 'erreur');
    return false;
  }
  return true;
}

/** « Fait le… » pour un âge entier, avec la possibilité de décocher un vaccin reporté. */
function panneauFait(contexte, e, groupe, rafraichir) {
  const { supabase, message } = contexte;
  const auj = aujourdhui();
  const ev = groupe.evenement;
  let propose = auj;
  if (groupe.etat === 'a_completer') propose = '';      // la vraie date est dans le carnet
  else if (ev && ev.date_debut < auj) propose = ev.date_debut;

  ouvrirPanneau(`Vaccins faits : ${groupe.nom}`, (fermer) => {
    const date = champDate('en-fait-date', propose, { max: auj, min: e.naissance });
    const cases = groupe.restants.map((v) => {
      const coche = h('input', { type: 'checkbox', class: 'en-mo-case' });
      coche.checked = v.modele !== 'rotavirus-3' || groupe.restants.length === 1 || groupe.etat !== 'a_completer';
      return { v, coche };
    });
    const note = h('p', { class: 'petit en-panneau-note' },
      groupe.etat === 'a_completer' ? 'Les vaccins décochés restent à compléter.' : 'Les vaccins décochés restent à prévoir.');
    note.hidden = cases.length < 2;
    const valider = h('button', { type: 'button', class: 'bouton principal large' }, 'Enregistrer');

    valider.addEventListener('click', async () => {
      const oui = cases.filter((c) => c.coche.checked).map((c) => c.v.id);
      const non = cases.filter((c) => !c.coche.checked && c.v.evenement_id
        && etat.evenements.has(c.v.evenement_id) && rdvPasse(etat.evenements.get(c.v.evenement_id))).map((c) => c.v.id);
      if (!oui.length) return message('Coche au moins un vaccin.', 'erreur');
      if (!date.value) return message('Choisis la date.', 'erreur');
      if (date.value > aujourdhui()) return message('Cette date est dans le futur.', 'erreur');
      if (e.naissance && date.value < e.naissance) return message('Cette date est avant la naissance.', 'erreur');
      valider.disabled = true;
      const { data, error } = await supabase.from('vaccins').update({ fait_le: date.value }).in('id', oui).select('id');
      if (error || !data.length) {
        valider.disabled = false;
        return message(error ? texteErreur(error) : 'Ces vaccins n’existent plus.', 'erreur');
      }
      // Reporté : le rendez-vous passé ne compte plus, le vaccin redevient « à prévoir ».
      if (non.length) {
        const suite = await supabase.from('vaccins').update({ evenement_id: null }).in('id', non);
        if (suite.error) message(texteErreur(suite.error), 'erreur');
      }
      fermer();
      message(oui.length > 1 ? `${oui.length} vaccins notés ✅` : 'Vaccin noté ✅', 'succes');
      await rafraichir();
    });

    return [
      h('h3', { class: 'en-panneau-titre' }, `Vaccins · ${groupe.nom}`),
      question(groupe.etat === 'a_completer' ? 'Fait le (date du carnet)' : 'Fait le', 'en-fait-date'),
      date,
      h('ul', { class: 'en-mo-liste en-va-cases' }, cases.map(({ v, coche }) => h('li', {},
        h('label', { class: 'en-va-case' }, coche, h('span', {}, nomComplet(v)))))),
      note,
      valider,
      annuler(fermer),
    ];
  });
}

/** Ajouter un vaccin à la main (v = null), ou modifier une ligne. */
function panneauVaccin(contexte, e, v, rafraichir) {
  const { supabase, message } = contexte;
  const auj = aujourdhui();
  ouvrirPanneau(v ? `Modifier : ${v.nom}` : 'Ajouter un vaccin', (fermer) => {
    const nom = champTexte('en-va-nom', 80, v && v.nom, 'Ex. : Grippe');
    const dose = champTexte('en-va-dose', 40, v && v.dose, 'Ex. : 1re dose');
    const prevu = champDate('en-va-prevu', v && v.prevu_le, { min: e.naissance });
    const fait = champDate('en-va-fait', v && v.fait_le, { min: e.naissance, max: auj });
    const effacer = h('button', {
      type: 'button', class: 'en-va-effacer', onclick: () => { fait.value = ''; effacer.hidden = true; },
    }, 'Pas encore fait');
    effacer.hidden = !fait.value;
    fait.addEventListener('input', () => { effacer.hidden = !fait.value; });
    const note = v ? noteVaccin(v) : '';
    const rdv = v ? etat.evenements.get(v.evenement_id) : null;
    const valider = h('button', { type: 'button', class: 'bouton principal large' }, v ? 'Enregistrer' : 'Ajouter');

    valider.addEventListener('click', async () => {
      if (!nom.value.trim()) return message('Écris le nom du vaccin.', 'erreur');
      if (prevu.validity.badInput || fait.validity.badInput) return message('Une date n’est pas complète.', 'erreur');
      if (fait.value && fait.value > aujourdhui()) return message('La date «\u00a0Fait le\u00a0» est dans le futur.', 'erreur');
      if ([prevu.value, fait.value].some((d) => d && d < e.naissance)) return message('Une date est avant la naissance.', 'erreur');
      const donnees = {
        nom: nom.value.trim(), dose: dose.value.trim(), prevu_le: prevu.value || null, fait_le: fait.value || null,
      };
      valider.disabled = true;
      const { data, error } = v
        ? await supabase.from('vaccins').update(donnees).eq('id', v.id).select('id')
        : await supabase.from('vaccins').insert({ enfant_id: e.id, ...donnees }).select('id');
      if (error || !data.length) {
        valider.disabled = false;
        return message(error ? texteErreur(error) : 'Ce vaccin n’existe plus.', 'erreur');
      }
      fermer();
      message(v ? 'Vaccin enregistré ✅' : 'Vaccin ajouté ✅', 'succes');
      await rafraichir();
    });

    return [
      h('h3', { class: 'en-panneau-titre' }, v ? 'Modifier le vaccin' : 'Ajouter un vaccin'),
      note ? h('p', { class: 'petit en-panneau-note' }, note) : null,
      h('div', { class: 'en-panneau-grille' },
        h('div', {}, question('Vaccin', 'en-va-nom'), nom),
        h('div', {}, question('Dose', 'en-va-dose'), dose)),
      h('div', { class: 'en-panneau-grille' },
        h('div', {}, question('Prévu vers le', 'en-va-prevu'), prevu),
        h('div', {}, question('Fait le', 'en-va-fait'), fait, effacer)),
      rdv && calendrierActif(contexte)
        ? h('a', { class: 'en-lien-contact', href: `#/calendrier/${rdv.id}` }, `📅 Rendez-vous ${quandCourt(rdv)} ›`) : null,
      valider,
      v ? h('button', {
        type: 'button', class: 'bouton discret large',
        onclick: () => { fermer(); supprimerVaccin(contexte, v, rafraichir); },
      }, '🗑️ Supprimer le vaccin') : annuler(fermer),
    ];
  });
}

async function supprimerVaccin(contexte, v, rafraichir) {
  const suite = v.evenement_id ? '\n\nSon rendez-vous reste dans le Calendrier.' : '';
  if (!confirm(`Supprimer «${nbsp}${nomComplet(v)}${nbsp}»${nbsp}?${suite}`)) return;
  const { error } = await contexte.supabase.from('vaccins').delete().eq('id', v.id);
  if (error) return contexte.message(texteErreur(error), 'erreur');
  await rafraichir();
}


// =============================================================
//  SUR LA FICHE — VACCINS
// =============================================================
/** Les boutons d'un âge : Planifier, Voir le rendez-vous, Fait le… */
function boutonsGroupe(contexte, e, g, rafraichir) {
  const agenda = calendrierActif(contexte);
  const proche = !g.date || ecartJours(aujourdhui(), g.date) <= PLANIFIABLE_JOURS;
  if (g.etat === 'fait' || (g.etat === 'plus_tard' && !proche)) return null;
  const planifier = (texte, principal) => (agenda ? h('button', {
    type: 'button', class: `bouton${principal ? ' principal' : ''}`, onclick: () => panneauRendezVous(contexte, e, g, rafraichir),
  }, texte) : null);
  const fait = (principal) => h('button', {
    type: 'button', class: `bouton${principal ? ' principal' : ''}`, onclick: () => panneauFait(contexte, e, g, rafraichir),
  }, 'Fait le…');
  let boutons;
  if (g.etat === 'a_confirmer') boutons = [planifier('Replanifier', false), fait(true)];
  else if (g.etat === 'planifie') {
    boutons = [agenda ? h('a', { class: 'bouton', href: `#/calendrier/${g.evenement.id}` }, 'Voir le RDV') : null, fait(false)];
  } else if (g.etat === 'a_completer') boutons = [fait(false)];
  else boutons = [planifier('📅 Planifier', g.etat === 'a_prevoir'), fait(false)];
  return h('div', { class: 'en-va-boutons' }, boutons);
}

/** Ce qu'on dit sous le nom de l'âge. */
function quandGroupe(g) {
  if (g.etat === 'planifie') return `Rendez-vous ${quandCourt(g.evenement)}`;
  if (g.etat === 'a_confirmer') return `Rendez-vous passé (${quandCourt(g.evenement)})`;
  if (g.etat === 'fait') return '';
  return versDate(g.date);
}

export function blocVaccins(e, contexte, redessiner) {
  const bloc = (...contenu) => h('div', { class: 'en-va-bloc' }, ...contenu);
  if (e.a_naitre) {
    return bloc(titreSection('Vaccins'), h('section', { class: 'carte en-va-attente' },
      h('span', { class: 'ip-rond', 'aria-hidden': 'true' }, '💉'),
      h('span', { class: 'petit' }, 'Ils seront proposés après la naissance, avec les vraies dates.')));
  }
  const vaccins = vaccinsDe(e.id);
  const adresse = `#/enfants/${e.id}/vaccins`;
  if (!vaccins.length) {
    return bloc(titreSection('Vaccins'), h('a', {
      class: 'carte en-medecin-vide', href: `#/enfants/${e.id}/${e.naissance ? 'proposer' : 'modifier'}`,
    },
      h('span', { class: 'ip-rond', 'aria-hidden': 'true' }, '💉'),
      h('span', { class: 'en-medecin-choisir' }, e.naissance ? 'Préparer la liste des vaccins' : 'Ajouter d’abord la date de naissance'),
      h('span', { class: 'ip-fleche', 'aria-hidden': 'true' }, '›')));
  }

  const rafraichir = relecture(contexte, redessiner);
  const faits = vaccins.filter((v) => v.fait_le).length;
  const g = groupePresse(groupesDe(e));
  const aCompleter = vaccins.filter((v) => etatVaccin(v, etat.evenements.get(v.evenement_id)) === 'a_completer').length;
  let pied = 'Tous les vaccins';
  if (aCompleter) pied = `${aCompleter} à compléter d’après le carnet`;
  return bloc(
    titreSection('Vaccins', `${faits}/${vaccins.length} faits`),
    h('section', { class: 'carte en-va-carte' },
      g ? h('a', { class: 'en-va-prochain', href: adresse },
        h('span', { class: 'ip-rond', 'aria-hidden': 'true' }, '💉'),
        h('span', { class: 'en-va-texte' },
          h('span', { class: 'en-va-titre' }, h('span', { class: 'en-va-nom' }, g.nom), pilule(g.etat)),
          h('span', { class: 'en-va-detail' }, quandGroupe(g)),
          h('span', { class: 'en-va-detail' }, g.restants.map((v) => v.nom).join(', ')))) : null,
      g ? boutonsGroupe(contexte, e, g, rafraichir) : null,
      h('a', { class: `en-va-pied${g ? '' : ' seul'}`, href: adresse },
        h('span', {}, pied), h('span', { class: 'ip-fleche', 'aria-hidden': 'true' }, '›'))));
}


// =============================================================
//  SUR LA FICHE — RENDEZ-VOUS
// =============================================================
const passesOuverts = new Set();   // « Passés » déplié, gardé tant que l'app reste ouverte

function rendezVousDe(e) {
  const auj = aujourdhui();
  const relies = new Set(vaccinsDe(e.id).map((v) => v.evenement_id).filter(Boolean));
  const aVenir = [];
  const passes = [];
  for (const ev of etat.evenements.values()) {
    const concerne = ev.categorie === CATEGORIE_RDV && (ev.enfants_ids || []).includes(e.id);
    if (!concerne && !relies.has(ev.id)) continue;
    if (ev.repetition) {
      const fois = occurrences(ev, auj, decaler(auj, RDV_A_VENIR_JOURS))[0];
      if (fois) aVenir.push({ ev, jour: fois.debut });
      else passes.push({ ev, jour: ev.repetition_fin || ev.date_debut });
    } else (rdvPasse(ev) ? passes : aVenir).push({ ev, jour: ev.date_debut });
  }
  const cle = (x) => `${x.jour} ${x.ev.journee_entiere ? '' : heureCourte(x.ev.heure_debut)}`;
  aVenir.sort((a, b) => cle(a).localeCompare(cle(b)));
  passes.sort((a, b) => cle(b).localeCompare(cle(a)));
  return { aVenir, passes };
}

function ligneRendezVous(e, { ev, jour }, passe) {
  const vaccins = vaccinsDe(e.id).filter((v) => v.evenement_id === ev.id);
  return h('a', { class: `en-rdv-ligne${passe ? ' passe' : ''}`, href: `#/calendrier/${ev.id}${ev.repetition ? `/${jour}` : ''}` },
    h('span', { class: 'en-va-texte' },
      h('span', { class: 'en-rdv-quand' }, `${quandCourt(ev, jour)}${ev.repetition ? ' ↻' : ''}`),
      h('span', { class: 'en-va-detail' }, ev.titre),
      vaccins.length ? h('span', { class: 'en-va-detail' }, `💉 ${vaccins.map((v) => v.nom).join(', ')}`) : null),
    h('span', { class: 'ip-fleche', 'aria-hidden': 'true' }, '›'));
}

export function blocRendezVous(e, contexte, redessiner) {
  if (!calendrierActif(contexte)) return null;
  const { aVenir, passes } = rendezVousDe(e);
  const ouvert = passesOuverts.has(e.id);
  return h('div', { class: 'en-va-bloc' },
    titreSection('Rendez-vous'),
    h('section', { class: 'carte en-va-carte' },
      aVenir.map((x) => ligneRendezVous(e, x, false)),
      h('button', {
        type: 'button', class: 'en-mo-plus en-rdv-plus',
        onclick: () => panneauRendezVous(contexte, e, null, relecture(contexte, redessiner)),
      }, '+ Rendez-vous'),
      passes.length ? h('button', {
        type: 'button', class: 'en-va-pied', 'aria-expanded': ouvert ? 'true' : 'false',
        onclick: () => { if (ouvert) passesOuverts.delete(e.id); else passesOuverts.add(e.id); redessiner(); },
      }, h('span', {}, `Passés (${passes.length})`),
        h('span', { class: `ip-fleche en-va-chevron${ouvert ? ' ouvert' : ''}`, 'aria-hidden': 'true' }, '›')) : null,
      ouvert ? passes.map((x) => ligneRendezVous(e, x, true)) : null));
}


// =============================================================
//  SUR LA FICHE — ANNIVERSAIRE
// =============================================================
const cleRefus = (e) => `enfants-anniversaire-non-${e.id}`;   // « Non merci », sur ce téléphone
const refuse = (e) => { try { return localStorage.getItem(cleRefus(e)) === '1'; } catch (err) { return false; } };

/** Déjà dans le Calendrier ? (même jour et même année de naissance, ou son prénom dans le titre) */
function anniversaireExiste(e) {
  const prenom = sansAccents(e.prenom);
  return [...etat.evenements.values()].some((ev) => ev.categorie === CATEGORIE_ANNIVERSAIRE
    && (sansAccents(ev.titre).split(/[^a-z0-9-]+/).includes(prenom)
      || (ev.date_debut.slice(5) === e.naissance.slice(5) && ev.annee_naissance === Number(e.naissance.slice(0, 4)))));
}

/** Le prochain anniversaire (un 29 février attend l'année bissextile, comme dans le Calendrier). */
function prochainAnniversaire(naissance) {
  const [a0, m, j] = naissance.split('-').map(Number);
  const auj = aujourdhui();
  for (let a = Math.max(a0 + 1, Number(auj.slice(0, 4))); ; a += 1) {
    const date = `${a}${naissance.slice(4)}`;
    if (date >= auj && new Date(a, m - 1, j).getDate() === j) return date;
  }
}

export function carteAnniversaire(e, contexte, redessiner) {
  if (!calendrierActif(contexte) || !e.naissance || refuse(e) || anniversaireExiste(e)) return null;
  const { supabase, message } = contexte;
  const date = prochainAnniversaire(e.naissance);
  const de = /^[aeiouàâäéèêëîïôöùûü]/i.test(e.prenom) ? 'd’' : 'de ';
  const non = h('button', { type: 'button', class: 'bouton' }, 'Non merci');
  const oui = h('button', { type: 'button', class: 'bouton principal' }, 'Ajouter');
  non.addEventListener('click', () => {
    try { localStorage.setItem(cleRefus(e), '1'); } catch (err) { /* sans importance */ }
    redessiner();
  });
  oui.addEventListener('click', async () => {
    oui.disabled = true;
    non.disabled = true;
    // Relu juste avant : l'autre téléphone a pu l'ajouter.
    try { await charger(contexte); } catch (err) {
      oui.disabled = false;
      non.disabled = false;
      return message(texteErreur(err), 'erreur');
    }
    if (!anniversaireExiste(e)) {
      const { error } = await supabase.from('evenements').insert({
        titre: `Anniversaire ${de}${e.prenom}`, categorie: CATEGORIE_ANNIVERSAIRE, pour_qui: null, enfants_ids: [],
        journee_entiere: true, date_debut: date, date_fin: date, heure_debut: null, heure_fin: null, lieu: '', notes: '',
        repetition: 'annee', repetition_fin: null, annee_naissance: Number(e.naissance.slice(0, 4)), rappel: 'veille',
      });
      if (error) {
        oui.disabled = false;
        non.disabled = false;
        return message(texteErreur(error), 'erreur');
      }
    }
    message('Anniversaire ajouté au Calendrier 🎂', 'succes');
    await relecture(contexte, redessiner)();
  });
  return h('section', { class: 'carte en-anniversaire' },
    h('div', { class: 'en-anniversaire-texte' },
      h('span', { class: 'ip-rond', 'aria-hidden': 'true' }, '🎂'),
      h('span', { class: 'en-va-texte' },
        h('span', { class: 'en-va-nom' }, `Ajouter son anniversaire au Calendrier${nbsp}?`),
        h('span', { class: 'en-va-detail' }, `Chaque année, à partir du ${dateLongue(date, false)}, avec un rappel la veille.`))),
    h('div', { class: 'en-deux' }, non, oui));
}


// =============================================================
//  ÉCRAN — TOUS LES VACCINS
// =============================================================
const faitsOuverts = new Set();

export async function afficherVaccins(zone, contexte, id) {
  chargerStyle();
  return suivre(zone, contexte, (racine, redessiner) => {
    const e = trouver(id);
    if (!e) { introuvable(racine); return null; }
    if (e.a_naitre || !e.naissance) {
      racine.replaceChildren(h('div', {}, enteteFiche(e.prenom, `enfants/${id}`),
        h('div', { class: 'carte ip-vide' }, h('p', { class: 'ip-vide-titre' }, 'Pas encore de vaccins'),
          h('p', { class: 'petit' }, 'Ils seront proposés d’après la date de naissance.'))));
      return null;
    }
    const rafraichir = relecture(contexte, redessiner);
    const liste = groupesDe(e);
    const total = vaccinsDe(id).length;
    const nombreFaits = vaccinsDe(id).filter((v) => v.fait_le).length;
    const ouverts = liste.filter((g) => g.etat !== 'fait');
    const faits = liste.filter((g) => g.etat === 'fait');
    // Ce qui reste d'abord ouvert ; les âges terminés se déplient.
    const montrerFaits = faitsOuverts.has(id) || !ouverts.length;

    const ligne = (v) => ligneGlissable({
      classe: 'en-va-ligne',
      contenu: [
        h('span', { class: 'en-va-texte' },
          h('span', { class: 'en-va-vaccin' }, v.nom, v.dose ? h('span', { class: 'en-va-dose' }, ` ${v.dose}`) : null),
          !v.fait_le && noteVaccin(v) && etatVaccin(v, etat.evenements.get(v.evenement_id)) !== 'a_completer' ? h('span', { class: 'en-va-detail' }, noteVaccin(v)) : null),
        v.fait_le ? h('span', { class: 'en-va-fait' }, `✓${nbsp}${dateCourte(v.fait_le)}`) : null,
      ],
      actions: [{ texte: 'Supprimer', classe: 'supprimer', onclick: () => supprimerVaccin(contexte, v, rafraichir) }],
      onAppui: () => panneauVaccin(contexte, e, v, rafraichir),
    });
    const groupe = (g) => h('section', { class: 'en-va-groupe' },
      h('div', { class: 'en-va-tete' },
        h('span', { class: 'en-va-texte' },
          h('span', { class: 'en-va-nom' }, g.nom),
          quandGroupe(g) ? h('span', { class: 'en-va-detail' }, quandGroupe(g)) : null),
        pilule(g.etat)),
      h('ul', { class: 'glisse-liste' }, g.vaccins.map(ligne)),
      boutonsGroupe(contexte, e, g, rafraichir));

    racine.replaceChildren(h('div', { class: 'en-va' },
      enteteFiche(e.prenom, `enfants/${id}`),
      h('h2', { class: 'en-cl-grand-titre' }, 'Vaccins'),
      h('p', { class: 'petit en-va-intro' },
        `${total ? `${nombreFaits} sur ${total} faits. ` : ''}Dates indicatives : le médecin et le carnet de santé font foi.`),
      total ? null : h('div', { class: 'carte ip-vide' },
        h('p', { class: 'ip-vide-titre' }, 'Aucun vaccin pour l’instant'),
        h('p', { class: 'petit' }, 'Pars du calendrier officiel, ou ajoute-les un par un.'),
        h('a', { class: 'bouton principal large', href: `#/enfants/${id}/proposer` }, 'Voir le calendrier proposé')),
      ouverts.map(groupe),
      faits.length && ouverts.length ? h('button', {
        type: 'button', class: 'carte en-va-pied en-va-faits', 'aria-expanded': montrerFaits ? 'true' : 'false',
        onclick: () => { if (montrerFaits) faitsOuverts.delete(id); else faitsOuverts.add(id); redessiner(); },
      }, h('span', {}, `Déjà faits (${faits.reduce((n, g) => n + g.vaccins.length, 0)})`),
        h('span', { class: `ip-fleche en-va-chevron${montrerFaits ? ' ouvert' : ''}`, 'aria-hidden': 'true' }, '›')) : null,
      montrerFaits ? faits.map(groupe) : null,
      h('button', { type: 'button', class: 'bouton large', onclick: () => panneauVaccin(contexte, e, null, rafraichir) }, '+ Ajouter un vaccin'),
      total ? h('a', { class: 'en-lien-avatars', href: `#/enfants/${id}/proposer` }, 'Ajouter depuis le calendrier officiel ›') : null));
    return null;
  });
}


// =============================================================
//  ÉCRAN — LE CALENDRIER OFFICIEL À AJUSTER
// =============================================================
export async function afficherProposer(zone, contexte, id) {
  const { supabase, message } = contexte;
  chargerStyle();
  const racine = h('div', { class: 'en-ecran' }, h('p', { class: 'chargement' }, 'Chargement…'));
  zone.append(racine);
  try {
    await charger(contexte);
  } catch (err) {
    console.error(err);
    racine.replaceChildren(h('p', { class: 'vide' }, 'Impossible de charger le calendrier. Vérifie ta connexion.'));
    return;
  }
  const e = trouver(id);
  if (!e) return introuvable(racine);
  if (e.a_naitre || !e.naissance) return aller(`enfants/${id}`, true);

  const premiere = !vaccinsDe(id).length;      // liste vide : coché d'office
  const ancien = estAncienCalendrier(e.naissance);
  const connus = new Set(vaccinsDe(id).map((v) => v.modele).filter(Boolean));
  const choix = [];
  const boutonAjouter = h('button', { type: 'button', class: 'bouton principal' });
  const boutonAnnuler = h('button', { type: 'button', class: 'bouton' }, 'Annuler');
  const compter = () => {
    const n = choix.filter((c) => c.coche.checked).length;
    boutonAjouter.textContent = `Ajouter ${n || ''}${n ? nbsp : ''}vaccin${n > 1 ? 's' : ''}`;
    boutonAjouter.disabled = !n;
  };

  const sections = calendrierPour(e.naissance).map((etape) => {
    const restants = etape.vaccins.filter((v) => !connus.has(v.modele));
    if (!restants.length) return null;
    return h('section', {},
      titreSection(etape.nom, versDate(etape.date)),
      h('div', { class: 'en-mo-carte' }, h('ul', { class: 'en-mo-liste' }, restants.map((v) => {
        const coche = h('input', { type: 'checkbox', class: 'en-mo-case' });
        coche.checked = premiere && v.coche;
        coche.addEventListener('change', compter);
        choix.push({ coche, donnees: { enfant_id: id, nom: v.nom, dose: v.dose, modele: v.modele, prevu_le: etape.date } });
        return h('li', { class: 'en-va-choix' }, h('label', { class: 'en-va-case' }, coche,
          h('span', { class: 'en-va-texte' },
            h('span', { class: 'en-va-vaccin' }, v.nom, h('span', { class: 'en-va-dose' }, ` ${v.dose}`)),
            v.note && !(ancien && etape.date < aujourdhui() && v.coche) ? h('span', { class: 'en-va-detail' }, v.note) : null)));
      }))));
  }).filter(Boolean);

  const quitter = () => aller(`enfants/${id}/vaccins`, true);
  boutonAnnuler.addEventListener('click', () => (premiere ? aller(`enfants/${id}`, true) : quitter()));
  boutonAjouter.addEventListener('click', async () => {
    boutonAjouter.disabled = true;
    boutonAjouter.textContent = 'Enregistrement…';
    // Relu juste avant : l'autre téléphone a pu ajouter les mêmes vaccins.
    try { await charger(contexte); } catch (err) { console.error(err); }
    const deja = new Set(vaccinsDe(id).map((v) => v.modele));
    const lignes = choix.filter((c) => c.coche.checked && !deja.has(c.donnees.modele)).map((c) => c.donnees);
    if (lignes.length) {
      const { error } = await supabase.from('vaccins').insert(lignes);
      if (error) {
        compter();
        return message(error.code === '23505' ? 'Ces vaccins viennent d’être ajoutés sur l’autre téléphone.' : texteErreur(error), 'erreur');
      }
      message(`${pluriel(lignes.length, 'vaccin')} ajouté${lignes.length > 1 ? 's' : ''} ✅`, 'succes');
    } else message('Ces vaccins sont déjà dans la liste.');
    quitter();
  });

  const source = h('a', { href: SOURCE_LIEN, target: '_blank', rel: 'noopener' }, 'vaccination-info.be');
  racine.replaceChildren(h('div', { class: 'en-mo' },
    h('a', {
      class: 'ip-retour', href: `#/enfants/${id}`,
      onclick: (ev) => { ev.preventDefault(); boutonAnnuler.click(); },
    }, premiere ? '‹ Fiche' : '‹ Vaccins'),
    h('h2', { class: 'en-cl-grand-titre' }, 'Calendrier des vaccins'),
    h('p', { class: 'petit en-mo-intro' },
      ancien
        ? 'Ancien calendrier, d’avant novembre 2026. Garde ce qui figure dans le carnet : tu recopieras les dates ensuite, rien n’est noté comme fait. '
        : 'Décoche ce qui ne la concerne pas. Les dates sont indicatives : le médecin fixe les vraies. ',
      'Source : ', source, `, vérifié le ${SOURCE_VERIFIEE}.`),
    sections.length ? sections : h('div', { class: 'carte ip-vide' }, h('p', { class: 'ip-vide-titre' }, 'Tout le calendrier est déjà ajouté')),
    h('div', { class: 'en-mo-barre' }, boutonAnnuler, boutonAjouter)));
  compter();
}
