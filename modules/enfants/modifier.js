// =============================================================
//  ENFANTS — MODIFIER UNE FICHE
// =============================================================
//  Prénom, date (de naissance ou prévue) et médecin (un contact
//  d'Infos pratiques, catégorie Santé en premier).
//  Pour un bébé de moins d'un an, « Finalement pas encore née » corrige une
//  naissance confirmée par erreur.
// =============================================================

import { h } from '../../core/ui.js';
import { signalerChangementAvatars } from '../../core/avatar.js';
import { aller, interrupteur, sansAccents } from '../infos/commun.js';
import {
  charger, etat, trouver, introuvable, texteErreur, aujourdhui, dansAnnees,
  ERREUR_CORRIGIBLE_ANS, DATE_PREVUE_MAX_ANS,
} from './commun.js';
import { recalerVaccins } from './sante.js';
import { recalerMesureNaissance } from './croissance.js';

const CATEGORIE_MEDECINS = 'sante';   // catégorie des contacts proposée en premier

export async function afficherModifier(zone, contexte, id) {
  const { supabase, message } = contexte;
  const racine = h('div', { class: 'en-ecran' }, h('p', { class: 'chargement' }, 'Chargement…'));
  zone.append(racine);
  try {
    await charger(contexte);   // toujours relu : on part de la dernière version
  } catch (e) {
    console.error(e);
    racine.replaceChildren(h('p', { class: 'vide' }, 'Impossible de charger la fiche. Vérifie ta connexion.'));
    return;
  }
  const e = trouver(id);
  if (!e) return introuvable(racine);
  const infosActif = (contexte.modules || []).some((m) => m.id === 'infos');
  let aNaitre = Boolean(e.a_naitre);
  let modifie = false;

  // ---------- Prénom ------------------------------------------
  const champPrenom = h('input', {
    type: 'text', id: 'en-prenom', maxlength: 40, autocomplete: 'off', autocapitalize: 'words', enterkeyhint: 'done',
  });
  champPrenom.value = e.prenom;
  champPrenom.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); champPrenom.blur(); } });

  // ---------- Date --------------------------------------------
  const etiquetteDate = h('label', { for: 'en-date' });
  const champDate = h('input', { type: 'date', id: 'en-date' });
  champDate.value = e.naissance || '';
  const noteDate = h('p', { class: 'petit ip-note' }, 'Remets ici la date prévue.');
  function majDate() {
    etiquetteDate.textContent = aNaitre ? 'Date prévue' : 'Date de naissance';
    champDate.max = aNaitre ? dansAnnees(DATE_PREVUE_MAX_ANS) : aujourdhui();
    noteDate.hidden = !(aNaitre && !e.a_naitre);
  }
  majDate();

  // Naissance confirmée par erreur : seulement pour un tout-petit déjà « né ».
  const corrigible = !e.a_naitre && e.naissance && e.naissance >= dansAnnees(-ERREUR_CORRIGIBLE_ANS);
  const lignePasNee = corrigible
    ? interrupteur('Finalement pas encore née', false, (v) => { aNaitre = v; modifie = true; majDate(); })
    : null;

  for (const champ of [champPrenom, champDate]) {
    champ.addEventListener('input', () => champ.classList.remove('ip-champ-erreur'));
  }

  // ---------- Médecin -----------------------------------------
  const parNom = (a, b) => a.nom.localeCompare(b.nom, 'fr', { sensitivity: 'base' });
  const option = (valeur, texte) => h('option', { value: valeur }, texte);
  const groupe = (nom, liste) => (liste.length ? h('optgroup', { label: nom }, liste.map((c) => option(c.id, c.nom))) : null);
  const medecins = etat.contacts.filter((c) => c.categorie === CATEGORIE_MEDECINS).sort(parNom);
  const autres = etat.contacts.filter((c) => c.categorie !== CATEGORIE_MEDECINS).sort(parNom);
  const choixMedecin = h('select', { id: 'en-medecin' },
    option('', 'Aucun'), groupe('Santé', medecins), groupe('Autres contacts', autres));
  choixMedecin.value = e.medecin_id || '';

  // ---------- Enregistrer / annuler ---------------------------
  const boutonAnnuler = h('button', { type: 'button', class: 'bouton' }, 'Annuler');
  const boutonEnregistrer = h('button', { type: 'button', class: 'bouton principal' }, 'Enregistrer');
  const quitter = () => aller(`enfants/${e.id}`, true);
  const peutQuitter = () => !modifie || confirm('Abandonner les modifications ?');
  boutonAnnuler.addEventListener('click', () => { if (peutQuitter()) quitter(); });

  function refuser(champ, texte) {
    message(texte, 'erreur');
    champ.classList.add('ip-champ-erreur');
    champ.focus();
  }

  boutonEnregistrer.addEventListener('click', async () => {
    const prenom = champPrenom.value.trim();
    if (!prenom) return refuser(champPrenom, 'Écris le prénom.');
    if (etat.enfants.some((x) => x.id !== e.id && sansAccents(x.prenom) === sansAccents(prenom))) {
      return refuser(champPrenom, `${prenom} existe déjà.`);
    }
    if (champDate.validity.badInput) return refuser(champDate, 'Cette date n’est pas complète.');
    const naissance = champDate.value || null;
    if (naissance && !aNaitre && naissance > aujourdhui()) {
      return refuser(champDate, 'La date de naissance ne peut pas être dans le futur.');
    }
    if (naissance && aNaitre && naissance > dansAnnees(DATE_PREVUE_MAX_ANS)) {
      return refuser(champDate, 'La date prévue est trop loin : vérifie l’année.');
    }
    if (naissance && naissance < (aNaitre ? dansAnnees(-1) : '1900-01-01')) {
      return refuser(champDate, 'Vérifie l’année de la date.');
    }
    const donnees = { prenom, naissance, medecin_id: choixMedecin.value || null };
    // « a_naitre » n'est envoyé que s'il change : une naissance confirmée
    // entre-temps sur l'autre téléphone n'est pas annulée.
    if (aNaitre !== Boolean(e.a_naitre)) donnees.a_naitre = aNaitre;

    boutonEnregistrer.disabled = true;
    boutonEnregistrer.textContent = 'Enregistrement…';
    const { data, error } = await supabase.from('enfants').update(donnees)
      .eq('id', e.id).eq('a_naitre', Boolean(e.a_naitre)).select('id');
    if (error || !data || !data.length) {
      boutonEnregistrer.disabled = false;
      boutonEnregistrer.textContent = 'Enregistrer';
      return message(error ? texteErreur(error) : 'La fiche a changé sur l’autre téléphone : annule, puis recommence.', 'erreur');
    }
    await recalerVaccins(contexte, e.id, e.naissance, naissance);
    await recalerMesureNaissance(contexte, e.id, e.naissance, naissance);
    Object.assign(e, donnees);
    signalerChangementAvatars();
    message('Fiche enregistrée ✅', 'succes');
    quitter();
  });

  // ---------- Mise en page ------------------------------------
  const formulaire = h('div', { class: 'ip-formulaire' },
    h('a', {
      class: 'ip-retour', href: `#/enfants/${e.id}`,
      onclick: (ev) => { ev.preventDefault(); boutonAnnuler.click(); },
    }, '‹ Fiche'),
    h('h2', { class: 'ip-formulaire-titre' }, 'Modifier la fiche'),
    h('section', { class: 'carte ip-carte ip-champs en-champs' },
      h('label', { for: 'en-prenom' }, 'Prénom'),
      champPrenom,
      etiquetteDate,
      champDate,
      noteDate,
      lignePasNee),
    h('section', { class: 'carte ip-carte ip-champs en-champs' },
      h('label', { for: 'en-medecin' }, 'Médecin'),
      choixMedecin,
      medecins.length ? null : h('p', { class: 'petit ip-note' },
        'Pas encore de contact «\u00a0Santé\u00a0» : ajoute le médecin dans Infos pratiques, puis reviens le choisir ici.'),
      infosActif ? h('a', {
        class: 'en-lien-contact', href: '#/infos/contacts/nouveau',
        onclick: (ev) => { if (!peutQuitter()) ev.preventDefault(); },
      }, '+ Ajouter un contact') : null),
    h('div', { class: 'ip-barre-bas' }, boutonAnnuler, boutonEnregistrer));
  formulaire.addEventListener('input', () => { modifie = true; });
  formulaire.addEventListener('change', () => { modifie = true; });
  racine.replaceChildren(formulaire);
}
