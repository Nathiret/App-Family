// =============================================================
//  CARNET DE MAISON — UNE INTERVENTION (fiche et formulaire)
// =============================================================
//  - Fiche : date, équipement, artisan (avec 📞), coût, notes,
//    photos et factures (fichiers d'Infos pratiques reliés).
//  - Formulaire : ajouter, modifier, ou « Compléter » un entretien
//    coché dans Tâches (une seule intervention par entretien :
//    la base refuse un doublon).
//  Adresses : #/carnet/historique/nouveau[/<équipement> | /maison],
//  …/completer/<tâche>, …/<id>, …/<id>/modifier, …/<id>/fichiers/…
// =============================================================

import { h } from '../../core/ui.js';
import { aller, enteteFiche, texteGrandissant, RAPPEL_SECURITE } from '../infos/commun.js';
import { afficherFichierRelie, oublierDocuments, dateLongue, aujourdhui } from '../infos/fichiers.js';
import { lienAppel } from '../infos/module.js';
import {
  nbsp, categorie, etat as etatCarnet, chargerEquipements, noterNettoyage, ecouter,
} from './module.js';
import {
  MAISON, COLONNES_INTERVENTION, etat, chargerHistorique, chargerPersonnes, memoriserIntervention, supprimerIntervention,
  equipementDe, contactDe, iconeDe, jourFait, faitPar, enCentimes, euros,
} from './historique.js';
import { puce, puceDate } from './formulaire.js';
import { sectionFichiers, afficherChoix } from './fichiers-relies.js';

// Catégorie des contacts proposée en premier dans « Artisan ».
const CATEGORIE_ARTISANS = 'artisans';

const COUT_MAX = 9999999999;   // en centimes (limite de la base)


// -------------------------------------------------------------
//  Petits outils
// -------------------------------------------------------------
/** « 185 », « 185,5 », « 1 250,50 € » → centimes (null si vide, NaN si illisible). */
function lireCout(texte) {
  const propre = String(texte || '').replace(/[\s\u00a0\u202f€]/g, '').replace(',', '.');
  if (!propre) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(propre)) return NaN;
  const centimes = Math.round(parseFloat(propre) * 100);
  return centimes > COUT_MAX ? NaN : centimes;
}
const texteCout = (cout) => {
  if (cout === null || cout === undefined) return '';
  const c = enCentimes(cout);
  return c % 100 === 0 ? String(c / 100) : (c / 100).toFixed(2).replace('.', ',');
};
function hier() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Tout ce qu'il faut pour afficher une intervention, relu dans la base. */
async function charger(supabase) {
  await Promise.all([chargerHistorique(supabase), chargerPersonnes(supabase), chargerEquipements(supabase)]);
}
const trouver = (id) => etat.interventions.find((i) => i.id === id) || null;
async function lireIntervention(supabase, id) {
  await charger(supabase);
  return trouver(id);
}

function introuvable(zone, texte = 'Cette intervention n’existe plus (elle a peut-être été supprimée sur l’autre téléphone).') {
  zone.append(h('div', { class: 'carte' },
    h('p', {}, texte),
    h('a', { class: 'bouton large', href: '#/carnet/historique' }, '‹ Retour à l’historique')));
}

/** Description de l'intervention pour les écrans de fichiers. */
function lienIntervention(x) {
  const e = equipementDe(x);
  return {
    id: x.id,
    nom: x.titre,
    colonne: 'intervention_id',
    adresse: `carnet/historique/${x.id}`,
    categorieFichier: e && categorie(e.categorie).id === 'voiture' ? 'voiture' : 'factures',
  };
}

export async function afficherFichier(zone, contexte, id, premier, second) {
  const adresse = location.hash;
  const x = await lireIntervention(contexte.supabase, id);
  if (location.hash !== adresse) return;
  if (!x) return introuvable(zone);
  if (premier === 'choisir') return afficherChoix(zone, contexte, lienIntervention(x));
  return afficherFichierRelie(zone, contexte, lienIntervention(x), premier, second);
}


// =============================================================
//  ÉCRAN — LA FICHE
// =============================================================
export async function afficherFiche(zone, contexte, id) {
  const { supabase } = contexte;
  const adresse = location.hash;
  let x = await lireIntervention(supabase, id);
  if (location.hash !== adresse) return;   // on a changé d'écran pendant la lecture
  if (!x) return introuvable(zone);
  const infosActif = (contexte.modules || []).some((m) => m.id === 'infos');

  const page = h('div', {});
  const fichiers = sectionFichiers(contexte, lienIntervention(x), 'Photos, facture, attestation… rien pour l’instant.');
  zone.append(page);

  const ligne = (nom, valeur, href = null, droite = null) => h('div', { class: 'ip-detail-ligne' },
    h(href ? 'a' : 'div', { class: 'ip-detail-lien', href },
      h('span', { class: 'ip-detail-nom' }, nom),
      h('span', { class: `ip-detail-valeur${href ? ' ip-detail-tel' : ''}` }, valeur)),
    droite);

  function dessiner() {
    if (!page.isConnected) return;
    const e = equipementDe(x);
    const c = contactDe(x);
    const tel = c && (c.telephone1 || c.telephone2);
    const tache = x.tache_id ? etat.taches.find((t) => t.id === x.tache_id) : null;
    // (h('div') ignore les « null » : un append direct les écrirait.)
    page.replaceChildren(h('div', {},
      enteteFiche('Historique', 'carnet/historique', `carnet/historique/${x.id}/modifier`),
      h('div', { class: 'ip-fiche-entete' },
        h('span', { class: 'ip-grand-rond', 'aria-hidden': 'true' }, iconeDe(x)),
        h('div', { class: 'ip-fiche-titres' },
          h('h2', { class: 'ip-fiche-titre' }, x.titre),
          h('span', { class: 'ip-pilule' }, tache ? `✓ Entretien ${faitPar(tache)}` : dateLongue(x.jour)))),
      h('section', { class: 'carte ip-details-carte' },
        ligne('Date', dateLongue(x.jour)),
        e ? ligne('Équipement', e.nom, `#/carnet/${e.id}`, h('span', { class: 'ip-fleche', 'aria-hidden': 'true' }, '›'))
          : ligne('Équipement', MAISON.nom),
        c ? ligne('Artisan', c.nom, infosActif ? `#/infos/contacts/${c.id}` : null,
          tel ? h('a', { class: 'ip-detail-mini', href: lienAppel(tel), 'aria-label': `Appeler ${c.nom}` }, '📞') : null) : null,
        x.cout === null || x.cout === undefined ? null : ligne('Coût', euros(enCentimes(x.cout))),
        x.notes ? h('div', { class: 'ip-detail-bloc' },
          h('span', { class: 'ip-detail-nom' }, '📝 Notes'),
          h('span', { class: 'ip-detail-valeur ip-texte-long' }, x.notes)) : null),
      fichiers.element,
      h('div', { class: 'carnet-fin' },
        h('button', {
          type: 'button', class: 'bouton discret large ip-supprimer',
          onclick: async () => { if (await supprimerIntervention(contexte, x)) aller('carnet/historique', true); },
        }, '🗑️ Supprimer l’intervention'))));
  }

  // ---------- Synchro en direct -------------------------------
  async function actualiser() {
    try {
      const recent = await lireIntervention(supabase, id);
      if (!page.isConnected) return;
      if (!recent) { page.replaceChildren(); introuvable(page); return; }
      x = recent;
      dessiner();
      await fichiers.lire();
    } catch (err) {
      console.error('Carnet de maison : rechargement impossible', err);
    }
  }
  noterNettoyage(ecouter(supabase, 'carnet-intervention', ['interventions', 'documents', 'contacts', 'equipements'], actualiser));

  dessiner();
  fichiers.lire();
}


// =============================================================
//  ÉCRAN — AJOUTER / MODIFIER / COMPLÉTER
// =============================================================
/** « source » : { id } (modifier), { idTache } (compléter) ou { equipement } (nouvelle). */
export async function afficherFormulaire(zone, contexte, source) {
  const { supabase, message } = contexte;
  const adresse = location.hash;
  await charger(supabase);
  if (location.hash !== adresse) return;

  let existant = null;
  let tache = null;
  if (source.id) {
    existant = trouver(source.id);
    if (!existant) return introuvable(zone);
  } else if (source.idTache) {
    // Déjà complété (ex. sur l'autre téléphone) : on ouvre sa fiche.
    const deja = etat.interventions.find((i) => i.tache_id === source.idTache);
    if (deja) return aller(`carnet/historique/${deja.id}`, true);
    tache = etat.taches.find((t) => t.id === source.idTache) || null;
    if (!tache) return introuvable(zone, 'Cet entretien n’est plus dans l’historique (il a peut-être été décoché ou supprimé).');
  }
  const connu = etatCarnet.equipements.some((e) => e.id === source.equipement);
  const depart = existant || {
    titre: tache ? tache.titre : '',
    jour: tache ? jourFait(tache) : aujourdhui(),
    equipement_id: tache ? tache.equipement_id : connu ? source.equipement : null,
    contact_id: null, cout: null, notes: '',
  };
  let jour = depart.jour;
  let modifie = false;

  // ---------- Titre, coût, notes ------------------------------
  const champTexte = (attributs, valeur) => {
    const champ = h('input', { type: 'text', autocomplete: 'off', enterkeyhint: 'done', ...attributs });
    champ.value = valeur;
    champ.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); champ.blur(); } });
    champ.addEventListener('input', () => champ.classList.remove('ip-champ-erreur'));
    return champ;
  };
  const champTitre = champTexte({
    id: 'intervention-titre', maxlength: 120, autocapitalize: 'sentences', placeholder: 'Ex. : Remplacement du circulateur',
  }, depart.titre);
  const champCout = champTexte({
    id: 'intervention-cout', maxlength: 16, inputmode: 'decimal', placeholder: 'Facultatif',
  }, texteCout(depart.cout));
  const champNotes = texteGrandissant({
    id: 'intervention-notes', rows: 2, maxlength: 2000, placeholder: 'Pièces changées, conseils, prochain contrôle…',
  }, depart.notes);

  // ---------- Date --------------------------------------------
  const zoneDates = h('div', { class: 'ip-dates', role: 'group', 'aria-label': 'Date' });
  const autreDate = puceDate('Date de l’intervention', (v) => {
    if (v > aujourdhui()) {
      message('Cette date n’est pas encore passée. Pour prévoir un entretien, passe par la fiche de l’équipement.', 'erreur');
      dessinerDates();
      return;
    }
    choisirJour(v);
  });
  function choisirJour(v) { jour = v; modifie = true; dessinerDates(); }
  function dessinerDates() {
    const auj = aujourdhui();
    const veille = hier();
    zoneDates.replaceChildren(
      puce('Aujourd’hui', jour === auj, () => choisirJour(auj)),
      puce('Hier', jour === veille, () => choisirJour(veille)),
      autreDate(jour, jour !== auj && jour !== veille));
  }
  dessinerDates();

  // ---------- Équipement --------------------------------------
  const option = (valeur, texte) => h('option', { value: valeur }, texte);
  const nomEquipement = (e) => `${categorie(e.categorie).icone} ${e.nom}`;
  const parNom = (a, b) => a.nom.localeCompare(b.nom, 'fr', { sensitivity: 'base', numeric: true });
  const actuels = etatCarnet.equipements.filter((e) => !e.retire_le).sort(parNom);
  const anciens = etatCarnet.equipements.filter((e) => e.retire_le).sort(parNom);
  const choixEquipement = h('select', { id: 'intervention-equipement' },
    option('', `${MAISON.icone} ${MAISON.nom}`),
    actuels.map((e) => option(e.id, nomEquipement(e))),
    anciens.length ? h('optgroup', { label: 'Anciens équipements' }, anciens.map((e) => option(e.id, nomEquipement(e)))) : null);
  choixEquipement.value = depart.equipement_id || '';

  // ---------- Artisan (un contact d'Infos pratiques) ----------
  const artisans = etat.contacts.filter((c) => c.categorie === CATEGORIE_ARTISANS).sort(parNom);
  const autres = etat.contacts.filter((c) => c.categorie !== CATEGORIE_ARTISANS).sort(parNom);
  const groupe = (label, liste) => (liste.length
    ? h('optgroup', { label }, liste.map((c) => option(c.id, c.nom))) : null);
  const choixArtisan = h('select', { id: 'intervention-artisan' },
    option('', 'Aucun'), groupe('Artisans', artisans), groupe('Autres contacts', autres));
  choixArtisan.value = depart.contact_id || '';

  // ---------- Enregistrer / annuler ---------------------------
  const texteBouton = existant || tache ? 'Enregistrer' : 'Ajouter';
  const boutonEnregistrer = h('button', { type: 'button', class: 'bouton principal' }, texteBouton);
  const boutonAnnuler = h('button', { type: 'button', class: 'bouton' }, 'Annuler');
  const quitter = (id) => aller(id ? `carnet/historique/${id}` : 'carnet/historique', true);
  let enCours = false;

  boutonAnnuler.addEventListener('click', () => {
    if (enCours) return;
    if (modifie && !confirm('Abandonner les modifications ?')) return;
    quitter(existant && existant.id);
  });

  function refuser(champ, texte) {
    message(texte, 'erreur');
    champ.classList.add('ip-champ-erreur');
    champ.focus();
  }

  boutonEnregistrer.addEventListener('click', async () => {
    if (enCours) return;
    const titre = champTitre.value.trim();
    if (!titre) return refuser(champTitre, 'Écris ce qui a été fait.');
    const centimes = lireCout(champCout.value);
    if (Number.isNaN(centimes)) return refuser(champCout, 'Écris le coût en chiffres, par exemple 185 ou 185,50.');

    enCours = true;
    boutonEnregistrer.disabled = true;
    boutonAnnuler.disabled = true;
    boutonEnregistrer.textContent = 'Enregistrement…';
    const donnees = {
      titre,
      jour,
      equipement_id: choixEquipement.value || null,
      contact_id: choixArtisan.value || null,
      cout: centimes === null ? null : centimes / 100,
      notes: champNotes.value.trim(),
      ...(tache ? { tache_id: tache.id } : {}),
    };
    const table = supabase.from('interventions');
    const { data, error } = await (existant ? table.update(donnees).eq('id', existant.id) : table.insert(donnees))
      .select(COLONNES_INTERVENTION).single();
    if (error) {
      if (tache && error.code === '23505') {
        // Complété entre-temps sur l'autre téléphone.
        message('Cet entretien vient d’être complété sur l’autre téléphone.');
        return quitter(null);
      }
      enCours = false;
      boutonEnregistrer.disabled = false;
      boutonAnnuler.disabled = false;
      boutonEnregistrer.textContent = texteBouton;
      return message(`Impossible d’enregistrer : ${error.message}`, 'erreur');
    }
    memoriserIntervention(data);
    if (existant && data.titre !== existant.titre) oublierDocuments();   // étiquette « 🔧 … » des fichiers
    modifie = false;
    message(existant ? 'Intervention enregistrée ✅' : tache ? 'Entretien complété ✅' : 'Intervention ajoutée ✅', 'succes');
    quitter(data.id);
  });

  // ---------- Mise en page ------------------------------------
  const formulaire = h('div', { class: 'ip-formulaire' },
    h('a', {
      class: 'ip-retour', href: existant ? `#/carnet/historique/${existant.id}` : '#/carnet/historique',
      onclick: (ev) => { ev.preventDefault(); boutonAnnuler.click(); },
    }, existant ? '‹ Fiche' : '‹ Historique'),
    h('h2', { class: 'ip-formulaire-titre' },
      existant ? 'Modifier l’intervention' : tache ? 'Compléter l’entretien' : 'Nouvelle intervention'),
    tache ? h('p', { class: 'carnet-info-faite' }, `✓ ${faitPar(tache).replace(/^f/, 'F')} le ${dateLongue(jourFait(tache))}`) : null,

    h('section', { class: 'carte ip-carte ip-champs carnet-champs' },
      h('label', { for: 'intervention-titre' }, 'Ce qui a été fait'),
      champTitre,
      h('label', {}, 'Date'),
      zoneDates,
      h('label', { for: 'intervention-equipement' }, 'Équipement'),
      choixEquipement),

    h('section', { class: 'carte ip-carte ip-champs carnet-champs' },
      h('div', { class: 'carnet-deux carnet-artisan-cout' },
        h('div', {}, h('label', { for: 'intervention-artisan' }, 'Artisan'), choixArtisan),
        h('div', {}, h('label', { for: 'intervention-cout' }, 'Coût (€)'), champCout)),
      artisans.length ? null : h('p', { class: 'petit ip-note' },
        'Pour choisir un artisan ici, ajoute-le dans Infos pratiques › Contacts. Sinon, écris son nom dans les notes.'),
      h('label', { for: 'intervention-notes' }, 'Notes'),
      champNotes),

    existant ? null : h('p', { class: 'petit ip-rappel' }, '📎 Tu pourras ajouter les photos et la facture juste après, sur la fiche.'),
    h('p', { class: 'petit ip-rappel' }, `🔒 ${RAPPEL_SECURITE}`),

    existant
      ? h('button', {
        type: 'button', class: 'bouton discret large ip-supprimer',
        onclick: async () => { if (!enCours && await supprimerIntervention(contexte, existant)) quitter(null); },
      }, '🗑️ Supprimer l’intervention')
      : null,

    h('div', { class: 'ip-barre-bas' }, boutonAnnuler, boutonEnregistrer));
  formulaire.addEventListener('input', () => { modifie = true; });
  formulaire.addEventListener('change', () => { modifie = true; });
  zone.append(formulaire);
  if (!existant && !tache) champTitre.focus();
}
