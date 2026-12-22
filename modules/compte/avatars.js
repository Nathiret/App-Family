// =============================================================
//  PAGES « MON COMPTE › AVATARS » ET « AJOUTER UN MEMBRE »
// =============================================================
//    #/compte/avatars            régler l'avatar de chaque personne
//    #/compte/avatars/ajouter    ajouter un enfant à la famille
//
//  Les avatars sont rangés dans la base (colonne « avatar » de
//  « membres » et « enfants », script supabase/08-avatars.sql).
//  Chaque changement est enregistré tout de suite. Les deux parents
//  peuvent régler tous les avatars, y compris ceux des enfants.
//  Seul l'administrateur (rôle « admin ») voit « Supprimer ce membre »
//  (script supabase/09-suppression-membres.sql).
//
//  Les prénoms viennent de la base, jamais du code.
// =============================================================

import { h, vider } from '../../core/ui.js';
import {
  avatar, dessinAvatar, reglagesAvatar, chargerFamille, signalerChangementAvatars,
  ageEffectif, ageFixe, ageDepuisNaissance,
  AGES, COIFFURES, CHEVEUX, PEAUX, FONDS, VETEMENTS,
} from '../../core/avatar.js';

// ---------- Réglages -------------------------------------------
const PRENOM_MAX = 40;            // même limite que la base
const NAISSANCE_MAX_ANS_A_VENIR = 1;   // date prévue : jusqu'à un an dans le futur

// Dernière personne choisie (pour y revenir après un ajout).
let choixId = null;

const deux = (n) => String(n).padStart(2, '0');
const versTexte = (d) => `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`;
const nbsp = '\u00A0';

// ---------- Morceaux communs -----------------------------------

/** Pastille d'une couleur (ronde, entourée si choisie). */
function pastilleCouleur(couleur, choisie, auToucher) {
  return h('button', {
    type: 'button', class: `av-couleur${choisie ? ' choisi' : ''}`, 'aria-label': couleur, 'aria-pressed': choisie ? 'true' : 'false',
    onclick: auToucher,
  }, h('span', { class: 'av-couleur-rond' }));
}
function colorer(el, couleur) {
  el.querySelector('.av-couleur-rond').style.background = couleur;
  return el;
}

/** Petit visage cliquable (taille, coiffure). */
function vignette(reglages, libelle, choisie, auToucher) {
  const rond = h('span', { class: 'av-vignette-rond' }, dessinAvatar(reglages));
  return h('button', {
    type: 'button', class: `av-vignette${choisie ? ' choisi' : ''}`, 'aria-pressed': choisie ? 'true' : 'false', onclick: auToucher,
  }, rond, libelle ? h('span', { class: 'av-vignette-nom' }, libelle) : null);
}

/**
 * La carte de réglages (taille · âge, coiffure, cheveux, peau, barbe,
 * lunettes, fond). « lire() » renvoie la personne avec son avatar actuel,
 * « changer(nouvelAvatar) » reçoit l'avatar modifié (objet à ranger),
 * « redessiner() » est appelé pour mettre l'écran à jour.
 */
function carteReglages({ lire, changer }) {
  const carte = h('div', { class: 'carte av-reglages' });

  function section(titre, ...contenu) {
    return h('div', { class: 'av-section' }, h('div', { class: 'av-section-titre' }, titre), h('div', { class: 'av-ligne' }, ...contenu));
  }

  // Avatar enregistrable : on part de tous les réglages affichés ; l'âge
  // n'est gardé que s'il a été fixé à la main (sinon il suit la naissance).
  function avatarModifie(personne, modif) {
    const base = reglagesAvatar(personne, personne.rang || 0);
    if (!ageFixe(personne)) delete base.age;
    const nouveau = { ...base, ...modif };
    for (const cle of Object.keys(nouveau)) if (nouveau[cle] === undefined) delete nouveau[cle];
    return nouveau;
  }

  function dessiner() {
    vider(carte);
    const personne = lire();
    const r = reglagesAvatar(personne, personne.rang || 0);
    const age = ageEffectif(personne);
    const choisir = (modif) => changer(avatarModifie(personne, modif));

    // Taille · âge
    const ages = AGES.map((a) => vignette({
      ...r,
      age: a.id,
      coiffure: a.id === 'bebe' ? 'bebe' : (r.coiffure === 'bebe' ? 'court' : r.coiffure),
      barbe: r.barbe && (a.id === 'adulte' || a.id === 'ado'),
      lunettes: r.lunettes && a.id !== 'bebe',
    }, a.nom, age === a.id, () => choisir({ age: a.id })));
    const ageSection = section('Taille · âge', ...ages);
    if (ageFixe(personne) && personne.naissance) {
      ageSection.append(h('button', {
        type: 'button', class: 'av-lien',
        onclick: () => choisir({ age: undefined }),
      }, `Revenir à l’âge automatique (${AGES.find((a) => a.id === ageDepuisNaissance(personne.naissance)).nom})`));
    } else if (personne.naissance) {
      ageSection.append(h('p', { class: 'petit av-note' }, `Réglé d’après la date de naissance${nbsp}: ${AGES.find((a) => a.id === age).nom}.`));
    }
    carte.append(ageSection);

    // Coiffure (pas pour un bébé)
    if (age !== 'bebe') {
      carte.append(section('Coiffure', ...COIFFURES.map((c) => vignette({ ...r, coiffure: c.id }, c.nom, r.coiffure === c.id, () => choisir({ coiffure: c.id })))));
    }
    // Couleurs
    carte.append(section('Cheveux', ...CHEVEUX.map((c) => colorer(pastilleCouleur(c, r.cheveux === c, () => choisir({ cheveux: c })), c))));
    carte.append(section('Peau', ...PEAUX.map((c) => colorer(pastilleCouleur(c, r.peau === c, () => choisir({ peau: c })), c))));

    // Barbe · Lunettes
    const options = [];
    if (age === 'adulte' || age === 'ado') {
      options.push(h('button', {
        type: 'button', class: `av-puce${r.barbe ? ' choisi' : ''}`, 'aria-pressed': r.barbe ? 'true' : 'false',
        onclick: () => choisir({ barbe: !r.barbe }),
      }, 'Barbe'));
    }
    if (age !== 'bebe') {
      options.push(h('button', {
        type: 'button', class: `av-puce${r.lunettes ? ' choisi' : ''}`, 'aria-pressed': r.lunettes ? 'true' : 'false',
        onclick: () => choisir({ lunettes: !r.lunettes }),
      }, '👓 Lunettes'));
    }
    if (options.length) carte.append(section(age === 'adulte' || age === 'ado' ? 'Barbe · Lunettes' : 'Lunettes', ...options));

    // Vêtements
    carte.append(section('Vêtements', ...VETEMENTS.map((c) => colorer(pastilleCouleur(c, r.haut === c, () => choisir({ haut: c })), c))));

    // Fond
    carte.append(section('Fond', ...FONDS.map((f) => colorer(pastilleCouleur(f.fond, r.fond === f.fond, () => choisir({ fond: f.fond })), f.fond))));
  }

  return { el: carte, dessiner };
}

// =============================================================
//  PAGE « AVATARS »
// =============================================================
export async function afficherAvatars(zone, contexte) {
  const { supabase, utilisateur, message } = contexte;
  // Supprimer un membre : réservé à l'administrateur du foyer (rôle « admin »,
  // réglé dans Supabase ; la base le vérifie aussi, script 09).
  const estAdmin = Boolean(contexte.membre && contexte.membre.role === 'admin');

  zone.append(
    h('a', { class: 'al-retour', href: '#/compte' }, '‹ Mon compte'),
    h('h2', { class: 'al-titre-page' }, 'Avatars'));

  let famille;
  try {
    famille = await chargerFamille(supabase, utilisateur.id);
  } catch (e) {
    console.error(e);
    zone.append(h('div', { class: 'carte al-carte' }, h('p', { class: 'al-texte' }, 'La famille n’a pas pu être lue. Vérifie ta connexion puis réessaie.')));
    return;
  }
  if (!famille.avatarsDisponibles) {
    zone.append(h('div', { class: 'carte al-carte' }, h('p', { class: 'al-texte' },
      'Les avatars ne peuvent pas encore être enregistrés : le script SQL des avatars (08-avatars.sql) n’a pas été lancé dans Supabase.')));
  }

  let courant = famille.tous.find((p) => p.id === choixId) || famille.tous[0];
  const rangee = h('div', { class: 'av-rangee' });
  const apercu = h('div', { class: 'av-apercu' });
  const reglages = carteReglages({
    lire: () => courant,
    changer: enregistrer,
  });
  const carteApercu = h('div', { class: 'carte av-carte' }, apercu, reglages.el);
  const zoneSuppr = h('div', { class: 'av-suppr' });
  let confirmationSuppr = false;
  zone.append(rangee, carteApercu, zoneSuppr);

  function dessinerRangee() {
    vider(rangee);
    for (const p of famille.tous) {
      const choisi = p === courant;
      rangee.append(h('button', {
        type: 'button', class: `av-membre${choisi ? ' choisi' : ''}`, 'aria-pressed': choisi ? 'true' : 'false',
        onclick: () => { courant = p; choixId = p.id; confirmationSuppr = false; dessinerTout(); },
      },
      h('span', { class: 'av-membre-rond' }, avatar(p, 46)),
      h('span', { class: 'av-membre-nom' }, p.moi ? 'Moi' : p.prenom)));
    }
    rangee.append(h('a', { class: 'av-membre av-ajouter', href: '#/compte/avatars/ajouter' },
      h('span', { class: 'av-ajouter-rond', 'aria-hidden': 'true' }),   // « + » dessiné en CSS (bien centré)
      h('span', { class: 'av-membre-nom' }, 'Ajouter')));
  }

  function dessinerApercu() {
    vider(apercu);
    apercu.append(h('span', { class: 'av-grand' }, avatar(courant, 92)));
  }

  // Suppression : seulement pour l'administrateur, jamais soi-même,
  // discrète, avec confirmation.
  function dessinerSuppression() {
    vider(zoneSuppr);
    if (!estAdmin || !courant || courant.moi) return;
    if (!confirmationSuppr) {
      zoneSuppr.append(h('button', {
        type: 'button', class: 'av-suppr-lien', onclick: () => { confirmationSuppr = true; dessinerSuppression(); },
      }, 'Supprimer ce membre'));
      return;
    }
    const supprimer = h('button', { type: 'button', class: 'bouton av-suppr-oui' }, 'Supprimer');
    const annuler = h('button', { type: 'button', class: 'bouton' }, 'Annuler');
    annuler.addEventListener('click', () => { confirmationSuppr = false; dessinerSuppression(); });
    supprimer.addEventListener('click', () => supprimerMembre(supprimer, annuler));
    zoneSuppr.append(
      h('p', { class: 'av-suppr-texte' }, courant.genre === 'enfant'
        ? `Supprimer ${courant.prenom}${nbsp}? Cette personne disparaîtra de la famille, du tableau de bord et des événements où elle était indiquée. Ses souhaits et les idées de cadeaux pour elle seront supprimés aussi. C’est définitif.`
        : `Supprimer ${courant.prenom}${nbsp}? Cette personne n’aura plus accès à l’app de la famille. Ses tâches, événements et dépenses restent, mais plus à son nom. Ses souhaits et les idées de cadeaux pour elle seront supprimés. C’est définitif (pour la réinviter, il faudra passer par Supabase).`),
      h('div', { class: 'av-suppr-boutons' }, annuler, supprimer));
  }

  async function supprimerMembre(boutonOui, boutonNon) {
    const cible = courant;
    boutonOui.disabled = true;
    boutonNon.disabled = true;
    const table = cible.genre === 'enfant' ? 'enfants' : 'membres';
    const { data, error } = await supabase.from(table).delete().eq('id', cible.id).select('id');
    if (error || !data || !data.length) {
      console.error(error || 'Aucune ligne supprimée');
      boutonOui.disabled = false;
      boutonNon.disabled = false;
      message(`${cible.prenom} n’a pas pu être supprimé(e).`, 'erreur');
      return;
    }
    famille.tous = famille.tous.filter((p) => p !== cible);
    famille.enfants = famille.enfants.filter((p) => p !== cible);
    famille.adultes = famille.adultes.filter((p) => p !== cible);
    courant = famille.tous[0];
    choixId = courant ? courant.id : null;
    confirmationSuppr = false;
    signalerChangementAvatars();
    message(`${cible.prenom} a été supprimé(e) de la famille.`, 'succes');
    dessinerTout();
  }

  function dessinerTout() {
    dessinerSuppression();
    dessinerRangee();
    dessinerApercu();
    reglages.dessiner();
  }

  async function enregistrer(nouvelAvatar) {
    const ancien = courant.avatar;
    courant.avatar = nouvelAvatar;      // l'écran suit tout de suite
    dessinerTout();
    const table = courant.genre === 'enfant' ? 'enfants' : 'membres';
    const { data, error } = await supabase.from(table).update({ avatar: nouvelAvatar }).eq('id', courant.id).select('id');
    if (error || !data || !data.length) {
      console.error(error || 'Aucune ligne modifiée');
      courant.avatar = ancien;          // retour à l'état d'avant
      dessinerTout();
      message('L’avatar n’a pas pu être enregistré.', 'erreur');
      return;
    }
    signalerChangementAvatars();
  }

  dessinerTout();
}

// =============================================================
//  PAGE « AJOUTER UN MEMBRE »
// =============================================================
export async function afficherAjouterMembre(zone, contexte) {
  const { supabase, utilisateur, message } = contexte;

  zone.append(
    h('a', { class: 'al-retour', href: '#/compte/avatars' }, '‹ Avatars'),
    h('h2', { class: 'al-titre-page av-titre-grand' }, 'Ajouter un membre'));

  let famille;
  try {
    famille = await chargerFamille(supabase, utilisateur.id);
  } catch (e) {
    console.error(e);
    zone.append(h('div', { class: 'carte al-carte' }, h('p', { class: 'al-texte' }, 'La famille n’a pas pu être lue. Vérifie ta connexion puis réessaie.')));
    return;
  }

  // Le nouveau membre : un enfant (les adultes ont un compte, créé depuis Supabase).
  const nouveau = { genre: 'enfant', prenom: '', naissance: '', avatar: null, rang: famille.tous.length };

  const grand = h('span', { class: 'av-grand' });
  const note = h('p', { class: 'petit av-note' });
  const champPrenom = h('input', {
    type: 'text', id: 'av-prenom', maxlength: PRENOM_MAX, autocomplete: 'off', autocapitalize: 'words', enterkeyhint: 'next',
  });
  const champNaissance = h('input', { type: 'date', id: 'av-naissance' });
  const limite = new Date();
  limite.setFullYear(limite.getFullYear() + NAISSANCE_MAX_ANS_A_VENIR);
  champNaissance.setAttribute('max', versTexte(limite));

  const reglages = carteReglages({
    lire: () => nouveau,
    changer: (a) => { nouveau.avatar = a; actualiser(); },
  });
  const zoneReglages = h('div', { class: 'av-deplie' }, reglages.el);
  zoneReglages.hidden = true;
  const boutonPersonnaliser = h('button', { type: 'button', class: 'av-lien av-personnaliser' }, 'Personnaliser l’avatar ›');
  boutonPersonnaliser.addEventListener('click', () => {
    zoneReglages.hidden = !zoneReglages.hidden;
    boutonPersonnaliser.textContent = zoneReglages.hidden ? 'Personnaliser l’avatar ›' : 'Masquer les réglages de l’avatar ⌃';
    if (!zoneReglages.hidden) reglages.dessiner();
  });

  function actualiser() {
    vider(grand);
    grand.append(avatar(nouveau, 92));
    const age = ageEffectif(nouveau);
    const nom = AGES.find((a) => a.id === age).nom;
    note.textContent = nouveau.naissance && !ageFixe(nouveau)
      ? `Taille · âge${nbsp}: ${nom}, réglé d’après la date de naissance.`
      : `Taille · âge${nbsp}: ${nom}.`;
    if (!zoneReglages.hidden) reglages.dessiner();
  }

  champPrenom.addEventListener('input', () => { nouveau.prenom = champPrenom.value; });
  champNaissance.addEventListener('input', () => { nouveau.naissance = champNaissance.value; actualiser(); });

  const carte = h('div', { class: 'carte av-carte' },
    h('div', { class: 'av-apercu' }, grand, boutonPersonnaliser),
    zoneReglages,
    h('div', { class: 'av-section' },
      h('label', { for: 'av-prenom', class: 'av-section-titre' }, 'Prénom'),
      champPrenom),
    h('div', { class: 'av-section' },
      h('label', { for: 'av-naissance', class: 'av-section-titre' }, 'Date de naissance (ou date prévue)'),
      champNaissance,
      note));

  const boutonAjouter = h('button', { type: 'button', class: 'bouton principal av-barre-bouton' }, 'Ajouter');
  const barre = h('div', { class: 'av-barre' },
    h('a', { class: 'bouton av-barre-bouton', href: '#/compte/avatars' }, 'Annuler'),
    boutonAjouter);

  zone.append(carte,
    h('p', { class: 'petit av-explication' },
      'Elle ou il apparaîtra sur le tableau de bord et dans «\u00A0Concerne\u00A0» du calendrier et du budget. Un enfant n’a pas de compte\u00A0: ce sont les parents qui règlent son avatar.'),
    barre);

  boutonAjouter.addEventListener('click', async () => {
    const prenom = champPrenom.value.trim();
    if (!prenom) {
      message('Écris le prénom.', 'erreur');
      champPrenom.focus();
      return;
    }
    const existe = famille.tous.some((p) => p.prenom.trim().toLowerCase() === prenom.toLowerCase());
    if (existe) {
      message(`${prenom} est déjà dans la famille.`, 'erreur');
      return;
    }
    boutonAjouter.disabled = true;
    try {
      const ordre = famille.enfants.reduce((max, e) => Math.max(max, e.ordre || 0), -1) + 1;
      const ligne = { prenom, naissance: champNaissance.value || null, ordre: Math.min(ordre, 99) };
      if (nouveau.avatar) ligne.avatar = nouveau.avatar;
      const { data, error } = await supabase.from('enfants').insert(ligne).select('id').single();
      if (error) throw error;
      choixId = data.id;
      signalerChangementAvatars();
      message(`${prenom} ajouté(e) à la famille ✅`, 'succes');
      location.hash = '#/compte/avatars';
    } catch (e) {
      console.error(e);
      boutonAjouter.disabled = false;
      message('Le membre n’a pas pu être ajouté.', 'erreur');
    }
  });

  actualiser();
}
