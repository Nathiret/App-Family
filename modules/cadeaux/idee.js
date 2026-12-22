// =============================================================
//  CADEAUX — UNE IDÉE (fiche et formulaire)
// =============================================================
//  - Fiche : statut Idée | Acheté | Offert (enregistré dès
//    l'appui), prix, lien, notes, interrupteur « Montrer à … ».
//    Une idée qu'on me montre est en lecture seule.
//  - Formulaire : ajouter ou modifier. « Moi » dans « Pour qui »
//    propose d'en faire un souhait.
//  Adresses : #/cadeaux/idees/nouveau, …/<id>, …/<id>/modifier
// =============================================================

import { h } from '../../core/ui.js';
import { aller, enteteFiche, texteGrandissant, interrupteur } from '../infos/commun.js';
import {
  etat, charger, suivre, nbsp, personneDe, trouverPersonne, idPersonne, colonnesPersonne, pourMoi, estSurprise, prenomDe, rondPersonne,
  occasion, nomOccasion, choixOccasion, STATUTS, lirePrix, textePrix, lireLien, champTexte, champLien, carteDetails,
  introuvable, texteErreur, memeNom,
} from './commun.js';
import { changerStatut, supprimerIdee } from './idees.js';

// Même phrase pour une idée supprimée ou recachée (aucun indice).
const PLUS_DISPONIBLE = 'Cette idée n’est plus disponible.';
const NOM_MAX = 40;   // même limite que la base


// =============================================================
//  LA FICHE
// =============================================================
export async function afficherIdee(zone, contexte, id) {
  const { supabase, message } = contexte;

  await suivre(zone, contexte, function dessiner(racine) {
    const x = etat.idees.find((i) => i.id === id);
    if (!x) return introuvable(racine, PLUS_DISPONIBLE, 'cadeaux/idees');
    const p = personneDe(x);
    const lecture = pourMoi(x);
    const souhait = x.souhait_id ? etat.souhaits.find((s) => s.id === x.souhait_id) : null;
    const passer = async (statut) => { if (statut !== x.statut) { await changerStatut(contexte, x, statut); dessiner(racine); } };

    // ---------- Statut ----------------------------------------
    const statuts = h('div', { class: 'ip-segments cd-statuts', role: 'group', 'aria-label': 'Statut' },
      STATUTS.map((s) => h('button', {
        type: 'button', class: `ip-segment${s.id === x.statut ? ' actif' : ''}`,
        'aria-pressed': s.id === x.statut ? 'true' : 'false', disabled: lecture,
        onclick: () => passer(s.id),
      }, s.nom)));

    // ---------- Souhait marqué « reçu » entre-temps -----------
    const recu = souhait && souhait.recu_le && x.statut !== 'offert'
      ? h('section', { class: 'carte cd-avis' },
        h('span', {}, 'Souhait marqué comme reçu'),
        h('button', { type: 'button', class: 'ip-mini-bouton', onclick: () => passer('offert') }, 'Passer en Offert'))
      : null;

    // ---------- Montrer ou cacher -----------------------------
    let visibilite = null;
    if (lecture) {
      visibilite = h('p', { class: 'petit ip-rappel' }, '👀 On te montre cette idée : tu peux la lire, pas la modifier.');
    } else if (x.souhait_id) {
      visibilite = h('p', { class: 'petit ip-rappel' }, estSurprise(x)
        ? `🤫 Souhait réservé : ${p.nom} ne peut pas le voir.`
        : `🎁 Souhait de ${p.nom}, réservé par ${prenomDe(x.cree_par)}.`);
    } else if (estSurprise(x)) {
      const phrase = h('p', { class: 'petit ip-phrase' }, phraseVisible(p, x.visible));
      visibilite = h('section', { class: 'carte ip-carte cd-visibilite' },
        interrupteur(`Montrer à ${p.nom}`, x.visible, async (v) => {
          const { data, error } = await supabase.from('cadeaux').update({ visible: v }).eq('id', x.id).select('id');
          if (error || !data.length) {
            message(error ? texteErreur(error) : PLUS_DISPONIBLE, 'erreur');
            return dessiner(racine);
          }
          x.visible = v;
          phrase.textContent = phraseVisible(p, v);
          message(v ? `${p.nom} peut voir cette idée` : `Idée cachée à ${p.nom}`, 'succes');
        }), phrase);
    }

    racine.replaceChildren(...[
      enteteFiche('Idées', 'cadeaux/idees', lecture ? null : `cadeaux/idees/${x.id}/modifier`),
      h('div', { class: 'ip-fiche-entete' },
        h('span', { class: 'ip-grand-rond', 'aria-hidden': 'true' }, occasion(x.occasion).icone),
        h('div', { class: 'ip-fiche-titres' },
          h('h2', { class: 'ip-fiche-titre' }, x.titre),
          h('div', { class: 'cd-pilules' },
            h('span', { class: 'ip-pilule' }, lecture ? 'Pour toi' : `Pour ${p.nom}`),
            h('span', { class: 'ip-pilule' }, `${occasion(x.occasion).nom}${x.annee ? ` ${x.annee}` : ''}`)))),
      statuts,
      recu,
      carteDetails(x),
      visibilite,
      souhait ? h('a', { class: 'cd-lien', href: `#/cadeaux/souhaits/${souhait.id}` }, 'Voir le souhait d’origine ›') : null,
      lecture ? null : h('button', {
        type: 'button', class: 'bouton discret large ip-supprimer',
        onclick: async () => { if (await supprimerIdee(contexte, x)) aller('cadeaux/idees', true); },
      }, x.souhait_id ? 'Annuler la réservation' : '🗑️ Supprimer l’idée'),
    ].filter(Boolean));
  });
}

const phraseVisible = (p, visible) => (visible
  ? `${p.nom} voit tout${nbsp}: titre, prix, statut, lien et notes.`
  : `${p.nom} ne sait pas que cette idée existe.`);


// =============================================================
//  LE FORMULAIRE
// =============================================================
export async function afficherFormulaireIdee(zone, contexte, id) {
  const { supabase, message } = contexte;
  const racine = h('div', {}, h('p', { class: 'chargement' }, 'Chargement…'));
  zone.append(racine);
  try {
    await charger(contexte);
  } catch (e) {
    if (!racine.isConnected) return;
    return introuvable(racine, 'Impossible de charger les cadeaux. Vérifie ta connexion.', 'cadeaux/idees');
  }
  if (!racine.isConnected) return;

  const existant = id ? etat.idees.find((x) => x.id === id && !pourMoi(x)) : null;
  if (id && !existant) return introuvable(racine, PLUS_DISPONIBLE, 'cadeaux/idees');
  const reservation = Boolean(existant && existant.souhait_id);
  let personne = existant ? personneDe(existant) : null;
  let visible = Boolean(existant && existant.visible);
  let modifie = false;
  let enCours = false;

  // ---------- Champs ------------------------------------------
  const champTitre = champTexte({ id: 'idee-titre', maxlength: 120, autocapitalize: 'sentences', placeholder: 'Ex. : Un puzzle en bois' }, existant && existant.titre);
  const champPrix = champTexte({ id: 'idee-prix', maxlength: 16, inputmode: 'decimal', placeholder: 'Facultatif' }, existant ? textePrix(existant) : '');
  const champAdresse = champLien('idee-lien', existant && existant.lien);
  const champNotes = texteGrandissant({ id: 'idee-notes', rows: 2, maxlength: 2000, placeholder: 'Taille, couleur, magasin…' }, existant && existant.notes);
  const choix = existant ? { occasion: existant.occasion, annee: existant.annee } : { occasion: 'noel', annee: null };
  const occasions = choixOccasion(choix, { anneeChoisie: Boolean(existant), onChange: () => { modifie = true; } });
  occasions.pour(personne);

  // ---------- Pour qui ----------------------------------------
  const zonePersonnes = h('div', { class: 'ip-categories', role: 'group', 'aria-label': 'Pour qui' });
  const zoneAjout = h('div', { class: 'cd-ajout-personne', hidden: true });
  const zoneMoi = h('div', { class: 'cd-pour-moi', hidden: true });
  const zoneVisible = h('div', {});

  function choisirPersonne(p) {
    personne = p;
    visible = false;                       // la base recache l'idée : l'écran le montre tout de suite
    if (existant && p.id === idPersonne(existant)) visible = existant.visible;
    modifie = true;
    zoneAjout.hidden = true;
    if (!p.moi) occasions.pour(p);
    dessinerPersonnes();
  }
  function dessinerPersonnes() {
    const possibles = etat.personnes.filter((p) => !p.moi);
    const moi = etat.personnes.find((p) => p.moi);
    if (!existant && moi) possibles.push(moi);
    zonePersonnes.replaceChildren(
      ...possibles.map((p) => h('button', {
        type: 'button', class: `ip-puce${personne && p.id === personne.id ? ' actif' : ''}`,
        'aria-pressed': personne && p.id === personne.id ? 'true' : 'false',
        onclick: () => choisirPersonne(p),
      }, p.moi ? 'Moi' : p.nom)),
      h('button', {
        type: 'button', class: 'ip-puce cd-puce-ajout',
        onclick: () => { zoneAjout.hidden = false; champNom.focus(); },
      }, '+ Autre personne'));

    const cEstMoi = Boolean(personne && personne.moi);
    zoneMoi.hidden = !cEstMoi;
    suite.hidden = cEstMoi;
    boutonEnregistrer.disabled = cEstMoi;

    const autre = personne && personne.genre === 'adulte' && !personne.moi;
    const change = Boolean(existant) && personne && personne.id !== idPersonne(existant);
    zoneVisible.replaceChildren();
    if (!autre) return;
    const phrase = h('p', { class: 'petit ip-phrase' }, phraseVisible(personne, visible));
    if (change) {
      // La base remet toujours l'idée en « cachée » quand la personne change.
      zoneVisible.append(h('p', { class: 'petit ip-rappel' },
        `🤫 L’idée sera cachée à ${personne.nom}. Tu pourras la montrer ensuite, depuis sa fiche.`));
      return;
    }
    zoneVisible.append(h('section', { class: 'carte ip-carte cd-visibilite' },
      interrupteur(`Montrer à ${personne.nom}`, visible, (v) => {
        visible = v;
        modifie = true;
        phrase.textContent = phraseVisible(personne, v);
      }), phrase));
  }

  // ---------- Ajouter une personne à la liste libre -----------
  const champNom = champTexte({ id: 'idee-personne', maxlength: NOM_MAX, autocapitalize: 'words', placeholder: 'Ex. : Mamie, parrain…', 'aria-label': 'Nom de la personne' }, '');
  const boutonNom = h('button', { type: 'button', class: 'ip-mini-bouton', onclick: ajouterPersonne }, 'Ajouter');
  champNom.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') ajouterPersonne(); });
  zoneAjout.append(champNom, boutonNom);
  async function ajouterPersonne() {
    const nom = champNom.value.trim();
    if (!nom || boutonNom.disabled) return;
    const deja = etat.personnes.find((p) => memeNom(p.nom, nom));
    if (deja) {
      champNom.value = '';
      if (deja.moi && existant) return message('Une idée ne peut pas passer à ton nom.', 'erreur');
      return choisirPersonne(deja);
    }
    boutonNom.disabled = true;
    const { data, error } = await supabase.from('personnes_cadeaux').insert({ nom }).select('id, nom').single();
    boutonNom.disabled = false;
    if (error) return message(texteErreur(error), 'erreur');
    const p = { genre: 'libre', colonne: 'personne_id', id: data.id, nom: data.nom, moi: false };
    etat.personnes.push(p);
    champNom.value = '';
    choisirPersonne(p);
  }

  // ---------- « Moi » : plutôt un souhait ---------------------
  zoneMoi.append(
    h('p', {}, `Une idée pour toi, c’est un souhait${nbsp}: ajoute-la à ta liste.`),
    h('button', {
      type: 'button', class: 'bouton principal large',
      onclick: () => {
        etat.brouillon = { titre: champTitre.value.trim(), prix: champPrix.value, lien: champAdresse.value, notes: champNotes.value };
        etat.liste = 'moi';
        aller('cadeaux/souhaits/nouveau', true);
      },
    }, 'En faire un souhait'));

  // ---------- Enregistrer / annuler ---------------------------
  const texteBouton = existant ? 'Enregistrer' : 'Ajouter';
  const boutonEnregistrer = h('button', { type: 'button', class: 'bouton principal' }, texteBouton);
  const boutonAnnuler = h('button', { type: 'button', class: 'bouton' }, 'Annuler');
  const quitter = () => aller(existant ? `cadeaux/idees/${existant.id}` : 'cadeaux/idees', true);
  boutonAnnuler.addEventListener('click', () => {
    if (enCours || (modifie && !confirm(`Abandonner les modifications${nbsp}?`))) return;
    quitter();
  });
  function refuser(champ, texte) {
    message(texte, 'erreur');
    champ.classList.add('ip-champ-erreur');
    champ.focus();
  }
  boutonEnregistrer.addEventListener('click', async () => {
    if (enCours) return;
    const titre = champTitre.value.trim();
    if (!titre) return refuser(champTitre, 'Écris ton idée.');
    if (!personne) return message('Choisis pour qui est cette idée.', 'erreur');
    const centimes = lirePrix(champPrix.value);
    if (Number.isNaN(centimes)) return refuser(champPrix, 'Écris le prix en chiffres, par exemple 25 ou 25,50.');
    const lien = lireLien(champAdresse.value);
    if (lien === null) return refuser(champAdresse, 'Ce lien n’est pas une adresse de site valable.');

    enCours = true;
    boutonEnregistrer.disabled = true;
    boutonAnnuler.disabled = true;
    boutonEnregistrer.textContent = 'Enregistrement…';
    const donnees = {
      ...colonnesPersonne(personne), titre, occasion: choix.occasion, annee: choix.annee, lien,
      prix: centimes === null ? null : centimes / 100, notes: champNotes.value.trim(), visible,
    };
    const table = supabase.from('cadeaux');
    const { data, error } = await (existant ? table.update(donnees).eq('id', existant.id) : table.insert(donnees)).select('id');
    if (error || !data.length) {
      enCours = false;
      boutonEnregistrer.disabled = false;
      boutonAnnuler.disabled = false;
      boutonEnregistrer.textContent = texteBouton;
      return message(error ? texteErreur(error) : PLUS_DISPONIBLE, 'erreur');
    }
    if (existant) Object.assign(existant, donnees);
    message(existant ? 'Idée enregistrée ✅' : 'Idée ajoutée ✅', 'succes');
    if (racine.isConnected) quitter();
  });

  // ---------- Mise en page ------------------------------------
  const suite = h('div', {},
    h('section', { class: 'carte ip-carte ip-champs' },
      h('label', {}, 'Occasion'), occasions.zoneOccasions,
      h('label', {}, 'Année'), occasions.zoneAnnees),
    h('section', { class: 'carte ip-carte ip-champs' },
      h('div', { class: 'cd-prix' }, h('label', { for: 'idee-prix' }, 'Prix estimé (€)'), champPrix),
      h('label', { for: 'idee-lien' }, 'Lien'), champAdresse,
      h('label', { for: 'idee-notes' }, 'Notes'), champNotes),
    zoneVisible);
  if (reservation) {
    zoneVisible.append(h('p', { class: 'petit ip-rappel' }, estSurprise(existant)
      ? `🤫 Souhait réservé : ${personne.nom} ne peut pas le voir.` : `🎁 Souhait réservé pour ${personne.nom}.`));
  } else dessinerPersonnes();

  const formulaire = h('div', { class: 'ip-formulaire' },
    h('a', {
      class: 'ip-retour', href: existant ? `#/cadeaux/idees/${existant.id}` : '#/cadeaux/idees',
      onclick: (ev) => { ev.preventDefault(); boutonAnnuler.click(); },
    }, existant ? '‹ Fiche' : '‹ Idées'),
    h('h2', { class: 'ip-formulaire-titre' }, existant ? 'Modifier l’idée' : 'Nouvelle idée'),
    h('section', { class: 'carte ip-carte ip-champs' },
      h('label', { for: 'idee-titre' }, 'Idée'), champTitre,
      h('label', {}, 'Pour qui'),
      reservation ? h('p', { class: 'cd-fixe' }, `${personne.nom} (souhait réservé)`) : [zonePersonnes, zoneAjout, zoneMoi]),
    suite,
    h('div', { class: 'ip-barre-bas' }, boutonAnnuler, boutonEnregistrer));
  formulaire.addEventListener('input', () => { modifie = true; });
  racine.replaceChildren(formulaire);
  if (!existant) champTitre.focus();
}
