// =============================================================
//  MODULE « ENFANTS »
// =============================================================
//  Écrans, selon l'adresse :
//    #/enfants                 une carte par enfant (âge ou J-n)
//    #/enfants/<id>            la fiche : âge ou compte à rebours,
//                              « Elle est née ! », vaccins,
//                              rendez-vous, croissance, checklist, médecin
//    #/enfants/<id>/modifier   prénom, date, médecin (modifier.js)
//    #/enfants/<id>/checklist  checklist de naissance (checklist.js)
//    #/enfants/<id>/preparer   modèle à ajuster (checklist.js, modele.js)
//    #/enfants/<id>/vaccins    tous ses vaccins (sante.js)
//    #/enfants/<id>/proposer   calendrier officiel à ajuster (sante.js)
//    #/enfants/<id>/croissance courbe et mesures (croissance.js)
//    #/enfants/courses         articles bébé à envoyer aux Courses
//    #/enfants/<id>/courses    (le même, ouvert depuis une fiche ; courses-bebe.js)
//
//  Un enfant est « à naître » tant que la naissance n'est pas
//  confirmée avec « Elle est née ! » : une date prévue dépassée ne
//  suffit pas (colonne « a_naitre », supabase/16-famille.sql).
//
//  Réglages (J-21, J-42…) : en haut de commun.js.
//  Ajouter ou supprimer un enfant, régler son avatar : Mon compte ›
//  Avatars. Rangé sous « Maison et Infos » (modules/registre.js).
//
//  Les textes affichés sont écrits directement dans ces fichiers :
//  pour en changer un, cherche la phrase et modifie-la.
// =============================================================

import { h } from '../../core/ui.js';
import { avatar, signalerChangementAvatars } from '../../core/avatar.js';
import { enteteFiche, titreSection } from '../infos/commun.js';
import { lienAppel } from '../infos/module.js';
import {
  chargerStyle, arreterEcran, suivre, introuvable, texteErreur, etat, charger, trouver, medecinDe,
  age, joursAvant, compteCourt, compteLong, dateLongue, aujourdhui, dansAnnees, nbsp,
  PILULE_ORANGE_JOURS, BOUTON_VISIBLE_JOURS,
} from './commun.js';
import { carteChecklist } from './checklist.js';
import { carteAnniversaire, blocVaccins, blocRendezVous, alerteVaccins, recalerVaccins } from './sante.js';
import { blocCroissance } from './croissance.js';
import { lienCoursesBebe } from './courses-bebe.js';

/** Lien Waze (l'adresse seule si c'est « Nom · adresse »). */
function lienWaze(adresse) {
  const parties = String(adresse).split(' · ');
  return `https://waze.com/ul?q=${encodeURIComponent(parties[parties.length - 1].trim())}&navigate=yes`;
}

/** Avatar, un peu estompé tant que l'enfant n'est pas né. */
const portrait = (e, taille) => h('span', { class: `en-portrait${e.a_naitre ? ' en-a-naitre' : ''}` }, avatar(e, taille, e.rang));


// =============================================================
//  ÉCRAN 1 — UNE CARTE PAR ENFANT
// =============================================================
function carteEnfant(e) {
  const n = e.a_naitre ? joursAvant(e) : null;
  const proche = e.a_naitre && n !== null && n <= PILULE_ORANGE_JOURS;
  const principal = e.a_naitre
    ? h('span', { class: `en-pilule${proche ? ' orange' : ''}` }, compteCourt(n))
    : h('span', { class: 'en-age' }, age(e.naissance) || 'Date de naissance à ajouter');
  const detail = e.naissance ? `${e.a_naitre ? 'Prévue le ' : 'Née le '}${dateLongue(e.naissance, false)}` : null;
  const alerte = alerteVaccins(e);
  return h('a', { class: 'carte en-carte', href: `#/enfants/${e.id}` },
    portrait(e, 64),
    h('span', { class: 'en-carte-texte' },
      h('span', { class: 'en-carte-nom' }, e.prenom),
      principal,
      detail ? h('span', { class: 'en-carte-detail' }, detail) : null,
      alerte ? h('span', { class: 'en-pilule en-carte-alerte orange' }, alerte) : null),
    h('span', { class: 'ip-fleche', 'aria-hidden': 'true' }, '›'));
}

function dessinerListe(racine, contexte) {
  if (!etat.enfants.length) {
    racine.replaceChildren(h('div', { class: 'carte ip-vide' },
      h('p', { class: 'ip-vide-titre' }, 'Aucun enfant pour l’instant'),
      h('p', { class: 'petit' }, 'Ajoute un enfant avec sa date de naissance, ou la date prévue.'),
      h('a', { class: 'bouton principal large', href: '#/compte/avatars/ajouter' }, 'Ajouter un enfant')));
    return;
  }
  racine.replaceChildren(
    h('div', { class: 'en-cartes' }, etat.enfants.map(carteEnfant)),
    h('div', {}, lienCoursesBebe(contexte)),
    h('a', { class: 'en-lien-avatars', href: '#/compte/avatars' }, 'Avatars et ajout d’un enfant ›'));
}


// =============================================================
//  ÉCRAN 2 — LA FICHE
// =============================================================
function carteMedecin(e, infosActif) {
  const c = medecinDe(e);
  if (!c) {
    return h('a', { class: 'carte en-medecin-vide', href: `#/enfants/${e.id}/modifier` },
      h('span', { class: 'ip-rond', 'aria-hidden': 'true' }, '🩺'),
      h('span', { class: 'en-medecin-choisir' }, 'Choisir le médecin'),
      h('span', { class: 'ip-fleche', 'aria-hidden': 'true' }, '›'));
  }
  const tel = c.telephone1 || c.telephone2;
  const contenu = [
    h('span', { class: 'ip-rond', 'aria-hidden': 'true' }, '🩺'),
    h('span', { class: 'ip-texte' },
      h('span', { class: 'ip-nom' }, c.nom),
      tel || c.adresse ? null : h('span', { class: 'ip-details' }, 'Ni numéro ni adresse dans ce contact')),
    infosActif ? h('span', { class: 'ip-fleche', 'aria-hidden': 'true' }, '›') : null,
  ];
  const boutons = [
    tel ? h('a', { class: 'bouton', href: lienAppel(tel) }, '📞 Appeler') : null,
    c.adresse ? h('a', { class: 'bouton', href: lienWaze(c.adresse), target: '_blank', rel: 'noopener' }, '🚗 Waze') : null,
  ].filter(Boolean);
  return h('section', { class: 'carte en-medecin' },
    infosActif
      ? h('a', { class: 'en-medecin-ligne', href: `#/infos/contacts/${c.id}` }, contenu)
      : h('div', { class: 'en-medecin-ligne' }, contenu),
    boutons.length ? h('div', { class: 'en-medecin-boutons' }, boutons) : null);
}

/** « Elle est née ! » : le bouton, puis la carte de confirmation. */
function blocNaissance(e, contexte, redessiner) {
  const { supabase, message } = contexte;
  const n = joursAvant(e);
  const visible = n !== null && n <= BOUTON_VISIBLE_JOURS;
  const zone = h('div', { class: 'en-naissance' });

  const bouton = h('button', {
    type: 'button', class: `bouton large ${visible ? 'principal' : 'en-bouton-discret'}`,
  }, `👶 Elle est née${nbsp}!`);

  const champ = h('input', { type: 'date', id: 'en-jour', max: aujourdhui(), min: dansAnnees(-1) });
  champ.value = aujourdhui();
  const non = h('button', { type: 'button', class: 'bouton' }, 'Annuler');
  const oui = h('button', { type: 'button', class: 'bouton principal' }, 'Confirmer');
  const carte = h('section', { class: 'carte en-confirmer', hidden: true },
    h('h3', {}, `${e.prenom} est née${nbsp}?`),
    h('div', { class: 'ip-champs' }, h('label', { for: 'en-jour' }, 'Date de naissance'), champ),
    h('p', { class: 'petit en-confirmer-note' }, 'Son âge remplacera le compte à rebours, et elle apparaîtra sur le tableau de bord.'),
    h('div', { class: 'en-deux' }, non, oui));

  const montrer = (ouvert) => { carte.hidden = !ouvert; bouton.hidden = ouvert; };
  bouton.addEventListener('click', () => {
    champ.max = aujourdhui();
    champ.value = aujourdhui();
    montrer(true);
    carte.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });
  non.addEventListener('click', () => { montrer(false); redessiner(); });

  oui.addEventListener('click', async () => {
    const jour = champ.value;
    if (!jour) return message('Choisis la date de naissance.', 'erreur');
    if (jour > aujourdhui()) return message('La date de naissance ne peut pas être dans le futur.', 'erreur');
    if (jour < dansAnnees(-1)) return message('Vérifie l’année de la date de naissance.', 'erreur');
    oui.disabled = true;
    non.disabled = true;
    oui.textContent = 'Enregistrement…';
    // Une seule modification : la vraie date ET la fin de « à naître ».
    const { data, error } = await supabase.from('enfants')
      .update({ naissance: jour, a_naitre: false }).eq('id', e.id).eq('a_naitre', true).select('id');
    if (error) {
      oui.disabled = false;
      non.disabled = false;
      oui.textContent = 'Confirmer';
      return message(texteErreur(error), 'erreur');
    }
    montrer(false);
    if (data && data.length) {
      await recalerVaccins(contexte, e.id, e.naissance, jour);
      Object.assign(trouver(e.id) || e, { naissance: jour, a_naitre: false });   // (la liste a pu être relue entre-temps)
      signalerChangementAvatars();
      message(`Bienvenue ${e.prenom}${nbsp}! 🎉`, 'succes');
    } else {
      message('La naissance a déjà été confirmée sur l’autre téléphone.');
      try { await charger(contexte); } catch (err) { console.error(err); }
    }
    redessiner();
  });

  zone.append(bouton, carte);
  return { element: zone, ouvert: () => !carte.hidden };
}

function dessinerFiche(racine, contexte, id, redessiner) {
  const e = trouver(id);
  if (!e) { introuvable(racine); return null; }
  const infosActif = (contexte.modules || []).some((m) => m.id === 'infos');
  const n = e.a_naitre ? joursAvant(e) : null;
  const naissance = e.a_naitre ? blocNaissance(e, contexte, redessiner) : null;

  // (h('div') ignore les « null » : un append direct les écrirait.)
  racine.replaceChildren(h('div', {},
    enteteFiche('Enfants', 'enfants', `enfants/${e.id}/modifier`),
    h('div', { class: 'ip-fiche-entete' },
      portrait(e, 76),
      h('div', { class: 'ip-fiche-titres' },
        h('h2', { class: 'ip-fiche-titre' }, e.prenom),
        h('span', { class: 'ip-pilule' }, e.a_naitre ? 'À naître' : (age(e.naissance) || 'Âge inconnu')))),

    e.a_naitre
      ? h('section', { class: 'carte en-compte' },
        h('div', { class: `en-compte-grand${n !== null && n <= PILULE_ORANGE_JOURS ? ' orange' : ''}` }, compteCourt(n)),
        h('div', { class: 'en-compte-long' }, compteLong(n)),
        e.naissance ? h('div', { class: 'en-compte-date' }, `Prévue le ${dateLongue(e.naissance)}`) : null)
      : h('section', { class: 'carte ip-details-carte' },
        h('div', { class: 'ip-detail-ligne' }, h('div', { class: 'ip-detail-lien' },
          h('span', { class: 'ip-detail-nom' }, 'Date de naissance'),
          h('span', { class: 'ip-detail-valeur' }, e.naissance ? dateLongue(e.naissance) : 'À ajouter avec «\u00a0Modifier\u00a0»')))),
    naissance ? naissance.element : null,
    e.a_naitre ? null : carteAnniversaire(e, contexte, redessiner),
    // Avant la naissance, la checklist passe en premier.
    e.a_naitre ? carteChecklist(e) : null,
    blocVaccins(e, contexte, redessiner),
    blocRendezVous(e, contexte, redessiner),
    blocCroissance(e, contexte, redessiner),
    e.a_naitre ? null : carteChecklist(e),

    titreSection('Médecin'),
    carteMedecin(e, infosActif),
    lienCoursesBebe(contexte, e.id)));
  return naissance ? naissance.ouvert : null;
}


// ---------- Le module ------------------------------------------
export default {
  id: 'enfants',
  nom: 'Enfants',
  icone: '👧',
  icone_svg: 'icones/modules/enfants.svg',
  ordre: 7,

  async afficher(zone, contexte) {
    chargerStyle();
    arreterEcran();
    const [, id, action] = location.hash.replace(/^#\/?/, '').split('/');
    if (id === 'courses') return (await import('./courses-bebe.js')).afficherCoursesBebe(zone, contexte);
    if (id && action === 'courses') return (await import('./courses-bebe.js')).afficherCoursesBebe(zone, contexte, id);
    if (id && action === 'croissance') return (await import('./croissance.js')).afficherCroissance(zone, contexte, id);
    if (id && action === 'modifier') return (await import('./modifier.js')).afficherModifier(zone, contexte, id);
    if (id && action === 'checklist') return (await import('./checklist.js')).afficherChecklist(zone, contexte, id);
    if (id && action === 'preparer') return (await import('./checklist.js')).afficherPreparer(zone, contexte, id);
    if (id && action === 'vaccins') return (await import('./sante.js')).afficherVaccins(zone, contexte, id);
    if (id && action === 'proposer') return (await import('./sante.js')).afficherProposer(zone, contexte, id);
    if (id) return suivre(zone, contexte, (racine, redessiner) => dessinerFiche(racine, contexte, id, redessiner));
    return suivre(zone, contexte, (racine) => dessinerListe(racine, contexte));
  },
};
