// =============================================================
//  CARNET DE MAISON — AJOUTER / MODIFIER UN ÉQUIPEMENT
// =============================================================
//  - Photo : réduite dans le téléphone, envoyée seulement au
//    moment d'enregistrer (rien n'est envoyé si on annule).
//  - Garantie : « 2 ans » et « 5 ans » se calculent depuis la date
//    d'achat ; la date de fin exacte est toujours affichée.
//  Ouvert par module.js (#/carnet/nouveau, #/carnet/<id>/modifier).
// =============================================================

import { h } from '../../core/ui.js';
import { aller, texteGrandissant, pucesCategories, sansAccents, RAPPEL_SECURITE } from '../infos/commun.js';
import {
  preparerPhoto, manqueDePlace, demanderLiens, dateLongue, dateCourte, aujourdhui, oublierDocuments,
} from '../infos/fichiers.js';
import {
  CATEGORIES, COLONNES, categorie, garantie, etat, memoriser, chargerEquipements,
} from './module.js';
import { lireEquipement, introuvable, supprimerEquipement, effacerPhotos } from './fiche.js';


// -------------------------------------------------------------
//  RÉGLAGES
// -------------------------------------------------------------
// Durées de garantie proposées (en années).
const GARANTIES = [2, 5];

// Photo : plus grand côté (px) et qualité, comme les recettes (~150 Ko).
const PHOTO_TAILLE = 1280;
const PHOTO_QUALITE = 0.8;

const STOCKAGE = 'documents';


/** « 2024-02-29 » + 2 ans → « 2026-02-28 ». */
function ajouterAnnees(texte, n) {
  const [a, m, j] = texte.split('-').map(Number);
  const dernier = new Date(Date.UTC(a + n, m, 0)).getUTCDate();
  return `${a + n}-${String(m).padStart(2, '0')}-${String(Math.min(j, dernier)).padStart(2, '0')}`;
}

/** Puce « 📅 … » avec le vrai champ date posé dessus (invisible). */
export function puceDate(etiquette, onChoix) {
  const champ = h('input', { type: 'date', class: 'ip-date-cachee', min: '1900-01-01', max: '2100-12-31', 'aria-label': etiquette });
  champ.addEventListener('click', () => {
    // Ordinateur : ouvrir le calendrier du navigateur.
    if (typeof champ.showPicker === 'function' && !/iPhone|iPad/.test(navigator.userAgent)) {
      try { champ.showPicker(); } catch (e) { /* déjà ouvert */ }
    }
  });
  champ.addEventListener('change', () => { if (champ.value) onChoix(champ.value); });
  return (date, actif) => {
    champ.value = date || '';
    return h('label', {
      class: `ip-puce ip-puce-grille ip-puce-date${actif ? ' actif' : ''}`,
      'aria-label': actif ? `${etiquette} : ${dateLongue(date)}. Toucher pour changer.` : etiquette,
    }, actif ? `📅 ${dateCourte(date)}` : '📅 Autre', champ);
  };
}
export const puce = (texte, actif, onclick) => h('button', {
  type: 'button', class: `ip-puce ip-puce-grille${actif ? ' actif' : ''}`, 'aria-pressed': actif ? 'true' : 'false', onclick,
}, texte);


export async function afficherFormulaire(zone, contexte, id) {
  const { supabase, message, membre } = contexte;

  let existant = null;
  if (id) {
    const adresse = location.hash;
    existant = await lireEquipement(supabase, id);
    if (location.hash !== adresse) return;   // on a changé d'écran pendant la lecture
    if (!existant) return introuvable(zone);
  }
  const depart = existant || {
    nom: '', categorie: etat.filtre !== 'tout' ? etat.filtre : 'divers', piece: '', marque: '', modele: '',
    numero_serie: '', date_achat: null, fin_garantie: null, magasin: '', notes: '', photo: null, vignette: null,
  };
  let choixCategorie = categorie(depart.categorie).id;
  let modifie = false;

  // ---------- Champs de texte ---------------------------------
  function champTexte(cle, maxlength, placeholder, attributs = {}) {
    const champ = h('input', {
      type: 'text', id: `carnet-${cle}`, maxlength, placeholder, autocomplete: 'off',
      autocapitalize: 'sentences', enterkeyhint: 'done', ...attributs,
    });
    champ.value = depart[cle] || '';
    champ.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); champ.blur(); } });
    champ.addEventListener('input', () => champ.classList.remove('ip-champ-erreur'));
    return champ;
  }
  const champNom = champTexte('nom', 80, 'Ex. : Chaudière, lave-linge…');
  const champPiece = champTexte('piece', 40, 'Ex. : Cuisine, cave…');
  const champMarque = champTexte('marque', 60, 'Marque', { autocapitalize: 'words' });
  const champModele = champTexte('modele', 60, 'Modèle', { autocapitalize: 'characters', spellcheck: 'false' });
  const champSerie = champTexte('numero_serie', 60, 'Sur l’étiquette de l’appareil', { autocapitalize: 'characters', spellcheck: 'false' });
  const champMagasin = champTexte('magasin', 80, 'Où l’as-tu acheté ?');
  const champNotes = texteGrandissant({
    id: 'carnet-notes', rows: 2, maxlength: 2000, placeholder: 'Réglages, pièces de rechange, remarques…',
  }, depart.notes);
  const zoneCategories = pucesCategories(CATEGORIES, choixCategorie, (v) => { choixCategorie = v; modifie = true; });

  // ---------- Pièces déjà utilisées (une ligne qui défile) ----
  const zonePieces = h('div', { class: 'ip-puces carnet-pieces', role: 'group', 'aria-label': 'Pièces déjà utilisées' });
  function dessinerPieces() {
    const comptes = new Map();
    for (const x of etat.equipements) {
      if (!x.piece) continue;
      const cle = sansAccents(x.piece);
      const deja = comptes.get(cle) || { nom: x.piece, n: 0 };
      deja.n += 1;
      if (/^\p{Lu}/u.test(x.piece)) deja.nom = x.piece;   // « Cuisine » plutôt que « cuisine »
      comptes.set(cle, deja);
    }
    const pieces = [...comptes.entries()].sort(([, a], [, b]) => b.n - a.n || a.nom.localeCompare(b.nom, 'fr'));
    const actuelle = sansAccents(champPiece.value);
    zonePieces.replaceChildren(...pieces.map(([cle, p]) => h('button', {
      type: 'button', class: `ip-puce${cle === actuelle ? ' actif' : ''}`, 'aria-pressed': cle === actuelle ? 'true' : 'false',
      onclick: () => {
        champPiece.value = cle === sansAccents(champPiece.value) ? '' : p.nom;
        modifie = true;
        marquerPiece();
      },
    }, p.nom)));
  }
  function marquerPiece() {
    const defilement = zonePieces.scrollLeft;
    dessinerPieces();
    zonePieces.scrollLeft = defilement;
  }
  champPiece.addEventListener('input', marquerPiece);
  dessinerPieces();
  if (!etat.charge) chargerEquipements(supabase).then(dessinerPieces).catch(() => {});

  // ---------- Date d'achat et garantie ------------------------
  let dateAchat = depart.date_achat || null;
  let finGarantie = depart.fin_garantie || null;
  // 'aucune', 'autre' ou un nombre d'années (calculé depuis l'achat).
  let choixGarantie = !finGarantie ? 'aucune'
    : (dateAchat && GARANTIES.find((n) => ajouterAnnees(dateAchat, n) === finGarantie)) || 'autre';

  const zoneAchat = h('div', { class: 'ip-dates', role: 'group', 'aria-label': 'Date d’achat' });
  const zoneGarantie = h('div', { class: 'ip-dates carnet-garanties', role: 'group', 'aria-label': 'Garantie' });
  const phraseGarantie = h('p', { class: 'petit ip-phrase', 'aria-live': 'polite' });
  const autreAchat = puceDate('Date d’achat', (v) => reglerAchat(v));
  const autreGarantie = puceDate('Fin de garantie', (v) => {
    finGarantie = v;
    choixGarantie = 'autre';
    modifie = true;
    dessinerDates();
  });

  function reglerAchat(v) {
    dateAchat = v;
    modifie = true;
    if (typeof choixGarantie === 'number') {
      // La durée choisie suit la date d'achat ; sans achat, on garde la date de fin.
      if (v) finGarantie = ajouterAnnees(v, choixGarantie);
      else choixGarantie = 'autre';
    }
    dessinerDates();
  }
  function choisirDuree(n) {
    if (!dateAchat) {
      message('Choisis d’abord la date d’achat : la garantie se calcule à partir d’elle.', 'erreur');
      return;
    }
    choixGarantie = n;
    finGarantie = ajouterAnnees(dateAchat, n);
    modifie = true;
    dessinerDates();
  }
  const garantieAvantAchat = () => Boolean(finGarantie && dateAchat && finGarantie < dateAchat);

  function dessinerDates() {
    const auj = aujourdhui();
    zoneAchat.replaceChildren(
      puce('Sans date', !dateAchat, () => reglerAchat(null)),
      puce('Aujourd’hui', dateAchat === auj, () => reglerAchat(auj)),
      autreAchat(dateAchat, Boolean(dateAchat) && dateAchat !== auj));
    zoneGarantie.replaceChildren(
      puce('Aucune', choixGarantie === 'aucune', () => {
        choixGarantie = 'aucune'; finGarantie = null; modifie = true; dessinerDates();
      }),
      ...GARANTIES.map((n) => puce(`${n}\u00a0ans`, choixGarantie === n, () => choisirDuree(n))),
      autreGarantie(finGarantie, choixGarantie === 'autre'));
    const g = garantie(finGarantie);
    phraseGarantie.classList.toggle('carnet-erreur', garantieAvantAchat());
    phraseGarantie.textContent = garantieAvantAchat()
      ? 'La garantie ne peut pas finir avant la date d’achat.'
      : g ? `${g.texte} (${g.reste})` : '';
    phraseGarantie.hidden = !phraseGarantie.textContent;
  }
  dessinerDates();

  // ---------- Photo -------------------------------------------
  let nouvellePhoto = null;                  // photo préparée, pas encore envoyée
  let garderPhoto = Boolean(depart.photo);   // la photo déjà enregistrée est gardée
  let apercuPhoto = null;                    // adresse de l'image affichée
  let preparation = false;
  const choixPhoto = h('input', { type: 'file', accept: 'image/*', class: 'ip-fichier-cache', tabindex: '-1', 'aria-hidden': 'true' });
  const zonePhoto = h('div', { class: 'ip-zone-fichier' });
  const oublierNouvelle = () => {
    if (nouvellePhoto) {
      URL.revokeObjectURL(nouvellePhoto.apercu);
      URL.revokeObjectURL(apercuPhoto);
    }
    nouvellePhoto = null;
    apercuPhoto = null;
  };

  function dessinerPhoto() {
    if (preparation) {
      zonePhoto.replaceChildren(h('div', { class: 'ip-choisir ip-choisir-attente' },
        h('span', { class: 'ip-choisir-icone', 'aria-hidden': 'true' }, '⏳'),
        h('span', { class: 'ip-choisir-texte' }, h('span', { class: 'ip-choisir-titre' }, 'Préparation de la photo…'))));
      return;
    }
    if (!nouvellePhoto && !garderPhoto) {
      zonePhoto.replaceChildren(h('button', { type: 'button', class: 'ip-choisir', onclick: () => choixPhoto.click() },
        h('span', { class: 'ip-choisir-icone', 'aria-hidden': 'true' }, '📷'),
        h('span', { class: 'ip-choisir-texte' },
          h('span', { class: 'ip-choisir-titre' }, 'Ajouter une photo'),
          h('span', { class: 'ip-choisir-detail' }, 'Facultatif'))));
      return;
    }
    zonePhoto.replaceChildren(
      h('div', { class: 'carnet-photo' }, apercuPhoto
        ? h('img', { class: 'carnet-photo-image', src: apercuPhoto, alt: 'Photo de l’équipement' })
        : h('span', { class: 'ip-apercu-attente', 'aria-hidden': 'true' }, '📷')),
      h('div', { class: 'carnet-photo-boutons' },
        h('button', { type: 'button', class: 'ip-mini-bouton', onclick: () => choixPhoto.click() }, '📷 Changer'),
        h('button', {
          type: 'button', class: 'ip-mini-bouton',
          onclick: () => {
            if (!confirm('Retirer la photo ?')) return;
            oublierNouvelle();
            garderPhoto = false;
            modifie = true;
            dessinerPhoto();
          },
        }, 'Retirer')));
  }
  choixPhoto.addEventListener('change', async () => {
    const fichier = (choixPhoto.files || [])[0];
    choixPhoto.value = '';
    if (!fichier) return;
    preparation = true;
    dessinerPhoto();
    try {
      const photo = await preparerPhoto(fichier, { cote: PHOTO_TAILLE, qualite: PHOTO_QUALITE, refus: 'Choisis une photo (pas un PDF).' });
      oublierNouvelle();
      nouvellePhoto = photo;
      apercuPhoto = URL.createObjectURL(photo.fichier);
      garderPhoto = false;
      modifie = true;
    } catch (e) {
      message(e.message, 'erreur');
    }
    preparation = false;
    dessinerPhoto();
  });
  dessinerPhoto();
  if (garderPhoto) {
    demanderLiens(supabase, [depart.photo]).then((urls) => {
      if (!garderPhoto || nouvellePhoto || !urls[depart.photo]) return;
      apercuPhoto = urls[depart.photo];
      if (!preparation) dessinerPhoto();
    }).catch((e) => console.warn('Carnet de maison : photo indisponible', e));
  }

  // ---------- Enregistrer / annuler ---------------------------
  const texteBouton = existant ? 'Enregistrer' : 'Ajouter';
  const boutonEnregistrer = h('button', { type: 'button', class: 'bouton principal' }, texteBouton);
  const boutonAnnuler = h('button', { type: 'button', class: 'bouton' }, 'Annuler');
  const quitter = (idFiche) => aller(idFiche ? `carnet/${idFiche}` : 'carnet', true);
  let enCours = false;

  boutonAnnuler.addEventListener('click', () => {
    if (enCours) return;
    if (modifie && !confirm('Abandonner les modifications ?')) return;
    oublierNouvelle();
    quitter(existant && existant.id);
  });

  function echec(texte) {
    enCours = false;
    boutonEnregistrer.disabled = false;
    boutonAnnuler.disabled = false;
    boutonEnregistrer.textContent = texteBouton;
    message(texte, 'erreur');
  }

  boutonEnregistrer.addEventListener('click', async () => {
    if (enCours) return;
    if (preparation) { message('La photo se prépare encore, un instant…'); return; }
    const nom = champNom.value.trim();
    if (!nom) {
      message('Donne un nom à l’équipement.', 'erreur');
      champNom.classList.add('ip-champ-erreur');
      champNom.focus();
      return;
    }
    if (garantieAvantAchat()) {
      message('La garantie ne peut pas finir avant la date d’achat.', 'erreur');
      zoneGarantie.scrollIntoView({ block: 'center' });
      return;
    }
    enCours = true;
    boutonEnregistrer.disabled = true;
    boutonAnnuler.disabled = true;
    boutonEnregistrer.textContent = 'Enregistrement…';

    const donnees = {
      nom,
      categorie: choixCategorie,
      piece: champPiece.value.trim(),
      marque: champMarque.value.trim(),
      modele: champModele.value.trim(),
      numero_serie: champSerie.value.trim(),
      date_achat: dateAchat,
      fin_garantie: finGarantie,
      magasin: champMagasin.value.trim(),
      notes: champNotes.value.trim(),
    };

    // 1) la nouvelle photo (et sa vignette) dans le stockage
    const stockage = supabase.storage.from(STOCKAGE);
    let envoyees = [];
    if (nouvellePhoto) {
      const plein = await manqueDePlace(supabase, nouvellePhoto.taille + nouvellePhoto.vignette.size);
      if (plein) return echec(plein);
      boutonEnregistrer.textContent = 'Envoi de la photo…';
      const base = `${membre.foyer_id}/${crypto.randomUUID()}`;
      const options = { contentType: 'image/jpeg', upsert: false };
      const envoi = await stockage.upload(`${base}.jpg`, nouvellePhoto.fichier, options);
      if (envoi.error) return echec(`La photo n’a pas pu être envoyée : ${envoi.error.message}`);
      envoyees = [`${base}.jpg`];
      const envoiVignette = await stockage.upload(`${base}-vignette.jpg`, nouvellePhoto.vignette, options);
      if (envoiVignette.error) {
        effacerPhotos(supabase, envoyees);
        return echec(`La photo n’a pas pu être envoyée : ${envoiVignette.error.message}`);
      }
      envoyees.push(`${base}-vignette.jpg`);
      donnees.photo = envoyees[0];
      donnees.vignette = envoyees[1];
      boutonEnregistrer.textContent = 'Enregistrement…';
    } else if (!garderPhoto) {
      donnees.photo = null;
      donnees.vignette = null;
    }

    // 2) la fiche
    const table = supabase.from('equipements');
    const { data, error } = await (existant
      ? table.update(donnees).eq('id', existant.id)
      : table.insert(donnees)).select(COLONNES).single();
    if (error) {
      effacerPhotos(supabase, envoyees);
      return echec(`Impossible d’enregistrer : ${error.message}`);
    }

    // 3) l'ancienne photo, si elle a été changée ou retirée
    if (existant && depart.photo && data.photo !== depart.photo) effacerPhotos(supabase, [depart.photo, depart.vignette]);
    if (existant && data.nom !== depart.nom) oublierDocuments();   // étiquette « 🔧 … » des fichiers
    oublierNouvelle();
    memoriser(data);
    modifie = false;
    message(existant ? 'Équipement enregistré ✅' : 'Équipement ajouté ✅', 'succes');
    quitter(data.id);
  });

  // ---------- Mise en page ------------------------------------
  const colonne = (cle, texte, champ) => h('div', {}, h('label', { for: `carnet-${cle}` }, texte), champ);
  const formulaire = h('div', { class: 'ip-formulaire' },
    h('a', {
      class: 'ip-retour', href: existant ? `#/carnet/${existant.id}` : '#/carnet',
      onclick: (ev) => { ev.preventDefault(); boutonAnnuler.click(); },
    }, existant ? '‹ Fiche' : '‹ Équipements'),
    h('h2', { class: 'ip-formulaire-titre' }, existant ? 'Modifier l’équipement' : 'Nouvel équipement'),

    h('section', { class: 'carte ip-carte ip-champs' },
      h('label', { for: 'carnet-nom' }, 'Nom'),
      champNom,
      h('label', {}, 'Catégorie'),
      zoneCategories,
      h('label', { for: 'carnet-piece' }, 'Pièce'),
      champPiece,
      zonePieces),

    h('section', { class: 'carte ip-carte' }, zonePhoto, choixPhoto),

    h('section', { class: 'carte ip-carte ip-champs' },
      h('div', { class: 'carnet-deux' }, colonne('marque', 'Marque', champMarque), colonne('modele', 'Modèle', champModele)),
      h('label', { for: 'carnet-numero_serie' }, 'N° de série'),
      champSerie),

    h('section', { class: 'carte ip-carte ip-champs' },
      h('label', {}, 'Date d’achat'),
      zoneAchat,
      h('label', {}, 'Garantie'),
      zoneGarantie,
      phraseGarantie,
      h('label', { for: 'carnet-magasin' }, 'Magasin'),
      champMagasin),

    h('section', { class: 'carte ip-carte ip-champs' },
      h('label', { for: 'carnet-notes' }, 'Notes'),
      champNotes),

    h('p', { class: 'petit ip-rappel' }, `🔒 ${RAPPEL_SECURITE}`),

    existant
      ? h('button', {
        type: 'button', class: 'bouton discret large ip-supprimer',
        onclick: async () => { if (!enCours && await supprimerEquipement(contexte, existant)) { oublierNouvelle(); quitter(null); } },
      }, '🗑️ Supprimer l’équipement')
      : null,

    h('div', { class: 'ip-barre-bas' }, boutonAnnuler, boutonEnregistrer));
  formulaire.addEventListener('input', (ev) => { if (ev.target !== choixPhoto) modifie = true; });
  zone.append(formulaire);
}
