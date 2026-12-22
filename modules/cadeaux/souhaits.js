// =============================================================
//  CADEAUX — LES SOUHAITS (listes, fiche, formulaire, réserver)
// =============================================================
//  - Chacun tient SA liste ; les deux parents tiennent celles des
//    enfants.
//  - « Réserver » crée une idée reliée au souhait. Celui qui tient
//    la liste ne le sait pas : la base ne lui envoie rien, et
//    l'écran n'affiche donc JAMAIS « réservé » ni « pas réservé »
//    sur sa propre liste.
//  - Dans la liste de l'autre adulte, rien ne dit ce que j'ai
//    réservé (il peut regarder l'écran) : c'est sur la fiche.
//  Adresses : #/cadeaux/souhaits[/nouveau | /<id>[/modifier]]
// =============================================================

import { h } from '../../core/ui.js';
import { ligneGlissable, fermerLigneOuverte } from '../../core/glisser.js';
import { aller, enteteFiche, texteGrandissant, avecPoints } from '../infos/commun.js';
import {
  etat, charger, suivre, barreOnglets, enteteDepliable, nbsp, personneDe, colonnesPersonne, prenomDe, rondPersonne,
  choixOccasion, prixDe, lirePrix, textePrix, siteDe, lireLien, champTexte, champLien, carteDetails,
  introuvable, texteErreur, ouvrirPanneau, aujourdhui, nomsAutres,
} from './commun.js';
import { supprimerIdee } from './idees.js';

const PLUS_DISPONIBLE = 'Ce souhait n’est plus dans la liste.';

const famille = () => etat.personnes.filter((p) => p.genre !== 'libre');
/** Est-ce que je tiens cette liste ? (la mienne, ou celle d'un enfant) */
const jeTiens = (p) => p.moi || p.genre === 'enfant';
const listeActuelle = () => famille().find((p) => (etat.liste === 'moi' ? p.moi : p.id === etat.liste)) || famille()[0];
const reservationDe = (s) => etat.idees.find((x) => x.souhait_id === s.id) || null;

async function changerRecu(contexte, s, recu) {
  const recu_le = recu ? aujourdhui() : null;
  const { data, error } = await contexte.supabase.from('souhaits').update({ recu_le }).eq('id', s.id).select('id');
  if (error || !data.length) {
    contexte.message(error ? texteErreur(error) : PLUS_DISPONIBLE, 'erreur');
    return;
  }
  s.recu_le = recu_le;
  contexte.message(recu ? 'Souhait reçu 🎉' : 'Remis dans la liste', 'succes');
}

async function supprimerSouhait(contexte, s) {
  // (Une réservation visible ici = souhait d'un enfant : connue des deux parents.)
  const suite = s.enfant_id && reservationDe(s) ? ` Il est réservé${nbsp}: l’idée restera dans l’onglet Idées.` : '';
  if (!confirm(`Supprimer le souhait «${nbsp}${s.titre}${nbsp}»${nbsp}?${suite}`)) return false;
  const { error } = await contexte.supabase.from('souhaits').delete().eq('id', s.id);
  if (error) { contexte.message(texteErreur(error), 'erreur'); return false; }
  etat.souhaits = etat.souhaits.filter((x) => x.id !== s.id);
  contexte.message('Souhait supprimé', 'succes');
  return true;
}


// =============================================================
//  LES LISTES
// =============================================================
export async function afficherSouhaits(zone, contexte) {
  const revenir = etat.defilement;
  etat.defilement = 0;
  const partir = (adresse) => { etat.defilement = window.scrollY; aller(adresse); };
  let premier = true;
  let glissePuces = 0;

  await suivre(zone, contexte, function dessiner(racine) {
    fermerLigneOuverte();
    const p = listeActuelle();
    const tenue = jeTiens(p);
    const liste = etat.souhaits.filter((s) => personneDe(s).id === p.id);
    const enCours = liste.filter((s) => !s.recu_le);
    const recus = liste.filter((s) => s.recu_le).sort((a, b) => (a.recu_le < b.recu_le ? 1 : -1));

    const puces = h('div', { class: 'ip-puces cd-listes', role: 'group', 'aria-label': 'Liste de' },
      famille().map((x) => h('button', {
        type: 'button', class: `ip-puce${x.id === p.id ? ' actif' : ''}`, 'aria-pressed': x.id === p.id ? 'true' : 'false',
        onclick: () => { etat.liste = x.moi ? 'moi' : x.id; etat.recusOuverts = false; glissePuces = puces.scrollLeft; dessiner(racine); },
      }, x.moi ? 'Ma liste' : x.nom)));

    function ligne(s) {
      const reserve = s.enfant_id ? reservationDe(s) : null;   // jamais pour un adulte
      return ligneGlissable({
        classe: `ip-ligne cd-ligne${s.recu_le ? ' cd-recu' : ''}`,
        contenu: [
          h('span', { class: 'ip-rond', 'aria-hidden': 'true' }, s.recu_le ? '🎉' : '⭐'),
          h('span', { class: 'ip-texte' }, h('span', { class: 'ip-nom' }, s.titre),
            h('span', { class: 'ip-details' }, avecPoints([prixDe(s), s.lien ? siteDe(s.lien) : null, s.notes ? s.notes.split('\n')[0] : null]))),
          reserve && !s.recu_le ? h('span', { class: 'cd-statut achete' }, 'Réservé') : null,
          h('span', { class: 'ip-fleche', 'aria-hidden': 'true' }, '›'),
        ],
        actions: tenue ? [
          { texte: s.recu_le ? 'Pas reçu' : 'Reçu', classe: 'cd-action-statut', onclick: async () => { await changerRecu(contexte, s, !s.recu_le); dessiner(racine); } },
          { texte: 'Modifier', onclick: () => partir(`cadeaux/souhaits/${s.id}/modifier`) },
          { texte: 'Supprimer', classe: 'supprimer', onclick: async () => { if (await supprimerSouhait(contexte, s)) dessiner(racine); } },
        ] : [],
        onAppui: () => partir(`cadeaux/souhaits/${s.id}`),
      });
    }

    const vide = h('div', { class: 'carte ip-vide' },
      h('p', { class: 'ip-vide-titre' }, p.moi ? 'Ta liste est vide' : `Aucun souhait pour ${p.nom}`),
      h('p', { class: 'petit' }, tenue ? 'Touche + pour ajouter un souhait.' : `${p.nom} remplit sa liste depuis son téléphone.`));

    const autres = nomsAutres();
    // Phrase toujours identique : elle ne dit rien d'une vraie réservation.
    const aide = p.moi
      ? (autres ? `${autres} voit ta liste et peut réserver un souhait sans que tu le saches.` : null)
      : tenue ? 'Vous tenez cette liste à deux.' : 'Touche un souhait pour le réserver.';

    racine.replaceChildren(...[
      barreOnglets('souhaits', aller),
      h('div', { class: 'cd-barre-listes' }, puces, h('button', {
        type: 'button', class: `bouton principal ip-plus${tenue ? '' : ' cd-invisible'}`, 'aria-label': 'Nouveau souhait', disabled: !tenue,
        onclick: () => partir('cadeaux/souhaits/nouveau'),
      })),
      h('div', { class: 'ip-liste' },
        enCours.length ? h('section', { class: 'ip-section' }, h('ul', { class: 'glisse-liste' }, enCours.map(ligne))) : vide,
        recus.length ? h('section', { class: 'ip-section' },
          enteteDepliable('Reçus', recus.length, etat.recusOuverts, () => { etat.recusOuverts = !etat.recusOuverts; dessiner(racine); }),
          etat.recusOuverts ? h('ul', { class: 'glisse-liste' }, recus.map(ligne)) : null) : null,
        aide ? h('p', { class: 'petit centre ip-astuce' }, aide) : null),
    ]);
    puces.scrollLeft = glissePuces;
    if (premier) {
      premier = false;
      if (revenir) requestAnimationFrame(() => window.scrollTo(0, revenir));
    }
  });
}


// =============================================================
//  LA FICHE D'UN SOUHAIT
// =============================================================
export async function afficherSouhait(zone, contexte, id) {
  await suivre(zone, contexte, function dessiner(racine) {
    const s = etat.souhaits.find((x) => x.id === id);
    if (!s) return introuvable(racine, PLUS_DISPONIBLE, 'cadeaux/souhaits');
    const p = personneDe(s);
    const tenue = jeTiens(p);
    const idee = p.moi ? null : reservationDe(s);

    let reservation = null;
    if (idee) {
      reservation = h('section', { class: 'carte ip-carte' },
        h('p', { class: 'cd-reserve' }, `🎁 Réservé par ${prenomDe(idee.cree_par)}`),
        h('div', { class: 'cd-deux' },
          h('button', {
            type: 'button', class: 'bouton',
            onclick: async () => { if (await supprimerIdee(contexte, idee)) dessiner(racine); },
          }, 'Annuler'),
          h('a', { class: 'bouton', href: `#/cadeaux/idees/${idee.id}` }, 'Voir l’idée')));
    } else if (!p.moi && !s.recu_le) {
      reservation = h('button', {
        type: 'button', class: 'bouton principal large cd-reserver', onclick: () => reserver(contexte, s, p, () => dessiner(racine)),
      }, '🎁 Réserver');
    }

    racine.replaceChildren(...[
      enteteFiche('Souhaits', 'cadeaux/souhaits', tenue ? `cadeaux/souhaits/${s.id}/modifier` : null),
      h('div', { class: 'ip-fiche-entete' },
        rondPersonne(p, 64),
        h('div', { class: 'ip-fiche-titres' },
          h('h2', { class: 'ip-fiche-titre' }, s.titre),
          h('div', { class: 'cd-pilules' },
            h('span', { class: 'ip-pilule' }, p.moi ? 'Mon souhait' : `Souhait de ${p.nom}`),
            s.recu_le ? h('span', { class: 'cd-statut achete' }, 'Reçu') : null))),
      carteDetails(s),
      reservation,
      tenue ? h('button', {
        type: 'button', class: 'bouton large cd-recu-bouton', onclick: async () => { await changerRecu(contexte, s, !s.recu_le); dessiner(racine); },
      }, s.recu_le ? 'Remettre dans la liste' : '✓ Marquer comme reçu') : null,
      tenue ? h('button', {
        type: 'button', class: 'bouton discret large ip-supprimer',
        onclick: async () => { if (await supprimerSouhait(contexte, s)) aller('cadeaux/souhaits', true); },
      }, '🗑️ Supprimer le souhait') : null,
    ].filter(Boolean));
  });
}

/** Panneau « pour quelle occasion ? », puis création de l'idée reliée. */
function reserver(contexte, s, p, apres) {
  const { supabase, message } = contexte;
  const choix = { occasion: 'noel', annee: null };
  const occasions = choixOccasion(choix);
  occasions.pour(p);
  const bouton = h('button', { type: 'button', class: 'bouton principal large' }, 'Réserver');
  const fermer = ouvrirPanneau(`Réserver «${nbsp}${s.titre}${nbsp}»`, h('div', { class: 'ip-champs' },
    h('label', {}, 'Occasion'), occasions.zoneOccasions,
    h('label', {}, 'Année'), occasions.zoneAnnees,
    h('p', { class: 'petit ip-note' }, p.genre === 'adulte'
      ? `🤫 ${p.nom} ne le saura pas. Tu le retrouveras dans tes idées.`
      : 'Vous le retrouverez tous les deux dans les idées.'),
    bouton));
  bouton.addEventListener('click', async () => {
    bouton.disabled = true;
    const { error } = await supabase.from('cadeaux').insert({
      ...colonnesPersonne(p), titre: s.titre, lien: s.lien, prix: s.prix, occasion: choix.occasion, annee: choix.annee, souhait_id: s.id,
    }).select('id');
    if (error) {
      message(texteErreur(error), 'erreur');
      bouton.disabled = false;
      if (error.code !== '23505' && error.code !== 'P0001') return;
    } else message('Souhait réservé 🎁', 'succes');
    fermer();
    try { await charger(contexte); } catch (e) { console.error(e); }
    apres();
  });
}


// =============================================================
//  LE FORMULAIRE
// =============================================================
export async function afficherFormulaireSouhait(zone, contexte, id) {
  const { supabase, message } = contexte;
  const racine = h('div', {}, h('p', { class: 'chargement' }, 'Chargement…'));
  zone.append(racine);
  try {
    await charger(contexte);
  } catch (e) {
    if (!racine.isConnected) return;
    return introuvable(racine, 'Impossible de charger les souhaits. Vérifie ta connexion.', 'cadeaux/souhaits');
  }
  if (!racine.isConnected) return;

  const existant = id ? etat.souhaits.find((s) => s.id === id && jeTiens(personneDe(s))) : null;
  if (id && !existant) return introuvable(racine, PLUS_DISPONIBLE, 'cadeaux/souhaits');
  const brouillon = existant ? null : etat.brouillon;
  etat.brouillon = null;
  const tenues = famille().filter(jeTiens);
  let personne = existant ? personneDe(existant) : (tenues.find((p) => p.id === listeActuelle().id) || tenues[0]);
  let modifie = Boolean(brouillon);
  let enCours = false;

  const depart = existant || brouillon || {};
  const champTitre = champTexte({ id: 'souhait-titre', maxlength: 120, autocapitalize: 'sentences', placeholder: 'Ex. : Un livre de cuisine' }, depart.titre);
  const champPrix = champTexte({ id: 'souhait-prix', maxlength: 16, inputmode: 'decimal', placeholder: 'Facultatif' },
    existant ? textePrix(existant) : depart.prix);
  const champAdresse = champLien('souhait-lien', depart.lien);
  const champNotes = texteGrandissant({ id: 'souhait-notes', rows: 2, maxlength: 2000, placeholder: 'Taille, couleur, modèle…' }, depart.notes);

  const zoneListes = h('div', { class: 'ip-categories', role: 'group', 'aria-label': 'Liste de' });
  function dessinerListes() {
    zoneListes.replaceChildren(...tenues.map((p) => h('button', {
      type: 'button', class: `ip-puce${p.id === personne.id ? ' actif' : ''}`, 'aria-pressed': p.id === personne.id ? 'true' : 'false',
      onclick: () => { personne = p; modifie = true; dessinerListes(); },
    }, p.moi ? 'Ma liste' : p.nom)));
  }
  dessinerListes();

  const texteBouton = existant ? 'Enregistrer' : 'Ajouter';
  const boutonEnregistrer = h('button', { type: 'button', class: 'bouton principal' }, texteBouton);
  const boutonAnnuler = h('button', { type: 'button', class: 'bouton' }, 'Annuler');
  const quitter = () => aller(existant ? `cadeaux/souhaits/${existant.id}` : 'cadeaux/souhaits', true);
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
    if (!titre) return refuser(champTitre, 'Écris ton souhait.');
    const centimes = lirePrix(champPrix.value);
    if (Number.isNaN(centimes)) return refuser(champPrix, 'Écris le prix en chiffres, par exemple 25 ou 25,50.');
    const lien = lireLien(champAdresse.value);
    if (lien === null) return refuser(champAdresse, 'Ce lien n’est pas une adresse de site valable.');

    enCours = true;
    boutonEnregistrer.disabled = true;
    boutonAnnuler.disabled = true;
    boutonEnregistrer.textContent = 'Enregistrement…';
    const donnees = { titre, lien, prix: centimes === null ? null : centimes / 100, notes: champNotes.value.trim() };
    const table = supabase.from('souhaits');
    const { data, error } = await (existant
      ? table.update(donnees).eq('id', existant.id)
      : table.insert({ ...donnees, [personne.colonne]: personne.id })).select('id');
    if (error || !data.length) {
      enCours = false;
      boutonEnregistrer.disabled = false;
      boutonAnnuler.disabled = false;
      boutonEnregistrer.textContent = texteBouton;
      return message(error ? texteErreur(error) : PLUS_DISPONIBLE, 'erreur');
    }
    if (existant) Object.assign(existant, donnees);
    else etat.liste = personne.moi ? 'moi' : personne.id;
    message(existant ? 'Souhait enregistré ✅' : 'Souhait ajouté ✅', 'succes');
    if (racine.isConnected) quitter();
  });

  const formulaire = h('div', { class: 'ip-formulaire' },
    h('a', {
      class: 'ip-retour', href: existant ? `#/cadeaux/souhaits/${existant.id}` : '#/cadeaux/souhaits',
      onclick: (ev) => { ev.preventDefault(); boutonAnnuler.click(); },
    }, existant ? '‹ Fiche' : '‹ Souhaits'),
    h('h2', { class: 'ip-formulaire-titre' }, existant ? 'Modifier le souhait' : 'Nouveau souhait'),
    h('section', { class: 'carte ip-carte ip-champs' },
      h('label', { for: 'souhait-titre' }, 'Souhait'), champTitre,
      existant ? null : [h('label', {}, 'Dans quelle liste'), zoneListes]),
    h('section', { class: 'carte ip-carte ip-champs' },
      h('div', { class: 'cd-prix' }, h('label', { for: 'souhait-prix' }, 'Prix estimé (€)'), champPrix),
      h('label', { for: 'souhait-lien' }, 'Lien'), champAdresse,
      h('label', { for: 'souhait-notes' }, 'Notes'), champNotes),
    h('div', { class: 'ip-barre-bas' }, boutonAnnuler, boutonEnregistrer));
  formulaire.addEventListener('input', () => { modifie = true; });
  racine.replaceChildren(formulaire);
  if (!existant && !brouillon) champTitre.focus();
}
