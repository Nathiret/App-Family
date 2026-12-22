// =============================================================
//  CARNET DE MAISON — ONGLET « HISTORIQUE »
// =============================================================
//  Par année, le plus récent d'abord :
//  - les INTERVENTIONS (réparation, révision, travaux…) avec leur
//    coût, l'artisan, des notes et des fichiers ;
//  - les ENTRETIENS FAITS : les tâches reliées à un équipement et
//    cochées dans Tâches s'affichent toutes seules. Les toucher
//    = « Compléter » (coût, artisan, facture) : cela crée une
//    intervention reliée à la tâche, affichée à sa place.
//  Filtre par équipement ou « Maison en général ». Les totaux
//  comptent seulement ce qui est affiché. Aucun lien avec le Budget.
//  Fiche et formulaire d'une intervention : intervention.js.
// =============================================================

import { h, vider } from '../../core/ui.js';
import { ligneGlissable, fermerLigneOuverte } from '../../core/glisser.js';
import { aller, correspond, barreRecherche, titreSection, avecPoints } from '../infos/commun.js';
import { dateLongue, oublierDocuments } from '../infos/fichiers.js';
import {
  nbsp, categorie, etat as etatCarnet, chargerEquipements, noterNettoyage, ecouter, barreOnglets,
} from './module.js';

// Nom et icône de ce qui n'est relié à aucun équipement.
export const MAISON = { icone: '🏠', nom: 'Maison en général' };

const COLONNES = 'id, titre, jour, equipement_id, contact_id, cout, notes, tache_id, cree_le';


// -------------------------------------------------------------
//  Montants (en centimes, pour des totaux exacts)
// -------------------------------------------------------------
const FORMAT_EUROS = new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR' });
export const enCentimes = (cout) => Math.round(Number(cout) * 100);
export const euros = (centimes) => FORMAT_EUROS.format(centimes / 100);
const aUnCout = (x) => x.cout !== null && x.cout !== undefined;

/** Total en centimes, ou null si aucun coût n'est noté. */
export function totalCentimes(liste) {
  const avecCout = liste.filter(aUnCout);
  return avecCout.length ? avecCout.reduce((t, x) => t + enCentimes(x.cout), 0) : null;
}

/** « 2 interventions », « 1 entretien fait » (seulement ce qui existe). */
export function nombres(liste) {
  const entretiens = liste.filter((x) => x.tache_id).length;
  const interventions = liste.length - entretiens;
  return [
    interventions ? `${interventions}${nbsp}intervention${interventions > 1 ? 's' : ''}` : null,
    entretiens ? `${entretiens}${nbsp}entretien${entretiens > 1 ? 's' : ''} fait${entretiens > 1 ? 's' : ''}` : null,
  ].filter(Boolean);
}


// -------------------------------------------------------------
//  Données gardées en mémoire entre deux écrans
// -------------------------------------------------------------
export const etat = {
  interventions: [],
  taches: [],              // entretiens faits
  contacts: [],
  prenoms: new Map(),      // user_id → prénom
  avecFichiers: new Set(), // interventions qui ont au moins un fichier
  charge: false,
  recherche: '',
  filtre: 'tout',          // 'tout', 'maison' ou l'id d'un équipement
  defilement: 0,
};
/** Ouvrir l'historique d'un seul équipement (depuis sa fiche). */
export function filtrerHistorique(idEquipement) {
  etat.filtre = idEquipement;
  etat.recherche = '';
  etat.defilement = 0;
}

const lire = async (requete) => {
  const { data, error } = await requete;
  if (error) throw error;
  return data;
};

/** Interventions et entretiens faits. */
export async function chargerHistorique(supabase) {
  const [interventions, taches] = await Promise.all([
    lire(supabase.from('interventions').select(COLONNES)),
    lire(supabase.from('taches').select('id, titre, echeance, fait_le, fait_par, equipement_id')
      .eq('fait', true).not('equipement_id', 'is', null)),
  ]);
  etat.interventions = interventions;
  etat.taches = taches;
}

/** Contacts (artisans) et prénoms. */
export async function chargerPersonnes(supabase) {
  const [contacts, membres] = await Promise.all([
    lire(supabase.from('contacts').select('id, nom, categorie, telephone1, telephone2').order('nom')),
    lire(supabase.from('membres').select('user_id, prenom_affiche')),
  ]);
  etat.contacts = contacts;
  etat.prenoms = new Map(membres.map((m) => [m.user_id, m.prenom_affiche]));
}

async function chargerFichiersRelies(supabase) {
  try {
    const liens = await lire(supabase.from('documents').select('id, intervention_id').not('intervention_id', 'is', null));
    etat.avecFichiers = new Set(liens.map((d) => d.intervention_id));
  } catch (e) {
    console.warn('Carnet de maison : fichiers des interventions indisponibles', e);
  }
}

async function toutCharger(supabase) {
  await Promise.all([
    chargerHistorique(supabase), chargerPersonnes(supabase), chargerEquipements(supabase), chargerFichiersRelies(supabase),
  ]);
  etat.charge = true;
}

export function memoriserIntervention(ligne) {
  const i = etat.interventions.findIndex((x) => x.id === ligne.id);
  if (i >= 0) etat.interventions[i] = ligne;
  else etat.interventions.push(ligne);
}
export { COLONNES as COLONNES_INTERVENTION };

/** Jour (heure du téléphone) où la tâche a été cochée. */
export function jourFait(t) {
  const d = new Date(t.fait_le);
  if (!t.fait_le || Number.isNaN(d.getTime())) return t.echeance;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
/** « 12 mars », « 22 déc. » (l'année est le titre de la section). */
function jourCourt(texte) {
  const [a, m, j] = texte.split('-').map(Number);
  const texteJour = new Date(a, m - 1, j, 12).toLocaleDateString('fr-BE', { day: 'numeric', month: 'short' });
  return j === 1 ? texteJour.replace(/^1 /, '1er ') : texteJour;
}
/** « fait par Nathan » */
export function faitPar(t) {
  const prenom = t && etat.prenoms.get(t.fait_par);
  return prenom ? `fait par ${prenom}` : 'fait';
}

/** Tout l'historique, le plus récent d'abord. Un entretien complété
 *  n'apparaît qu'une fois : son intervention remplace la tâche. */
export function evenements() {
  const completees = new Set(etat.interventions.map((i) => i.tache_id).filter(Boolean));
  return [
    ...etat.interventions.map((i) => ({ ...i, genre: 'intervention', ordre: i.cree_le })),
    ...etat.taches.filter((t) => !completees.has(t.id)).map((t) => ({
      genre: 'entretien', id: t.id, titre: t.titre, jour: jourFait(t), equipement_id: t.equipement_id,
      contact_id: null, cout: null, notes: '', tache_id: t.id, ordre: t.fait_le,
    })),
  ].sort((a, b) => String(b.jour).localeCompare(String(a.jour)) || String(b.ordre).localeCompare(String(a.ordre)));
}

export const equipementDe = (x) => etatCarnet.equipements.find((e) => e.id === x.equipement_id) || null;
export const contactDe = (x) => etat.contacts.find((c) => c.id === x.contact_id) || null;
export const iconeDe = (x) => { const e = equipementDe(x); return e ? categorie(e.categorie).icone : MAISON.icone; };


// -------------------------------------------------------------
//  Supprimer une intervention
// -------------------------------------------------------------
export async function supprimerIntervention({ supabase, message }, x) {
  const suite = x.tache_id ? '\nL’entretien fait restera dans l’historique, sans ces détails.' : '';
  if (!confirm(`Supprimer «${nbsp}${x.titre}${nbsp}» de l’historique${nbsp}?\nSes fichiers restent dans Infos pratiques.${suite}`)) return false;
  const { error } = await supabase.from('interventions').delete().eq('id', x.id);
  if (error) { message(`Impossible de supprimer : ${error.message}`, 'erreur'); return false; }
  etat.interventions = etat.interventions.filter((i) => i.id !== x.id);
  oublierDocuments();
  message(`«${nbsp}${x.titre}${nbsp}» supprimé`, 'succes');
  return true;
}


// =============================================================
//  ÉCRAN — L'HISTORIQUE
// =============================================================
export async function afficherHistorique(zone, contexte) {
  const { supabase, message } = contexte;

  const recherche = barreRecherche({
    placeholder: 'Rechercher dans l’historique…',
    valeur: etat.recherche,
    etiquettePlus: 'Ajouter une intervention',
    onRecherche: (v) => { etat.recherche = v; dessiner(); },
    onPlus: () => {
      etat.defilement = window.scrollY;
      aller(`carnet/historique/nouveau${etat.filtre === 'tout' ? '' : `/${etat.filtre}`}`);
    },
  });
  const zoneFiltres = h('div', { class: 'ip-puces', role: 'group', 'aria-label': 'Équipements' });
  const zoneListe = h('div', { class: 'ip-liste' });
  zone.append(barreOnglets('historique'), recherche.element, zoneFiltres, zoneListe);

  function dessiner() {
    if (!zoneListe.isConnected) return;
    fermerLigneOuverte();
    const tous = evenements();

    // ---------- Filtres : ce qui a un historique (dès 2) ------
    const equipements = etatCarnet.equipements
      .filter((e) => e.id === etat.filtre || tous.some((x) => x.equipement_id === e.id))
      .sort((a, b) => a.nom.localeCompare(b.nom, 'fr', { sensitivity: 'base', numeric: true }));
    const choix = equipements.map((e) => ({ id: e.id, nom: `${categorie(e.categorie).icone} ${e.nom}` }));
    if (etat.filtre === 'maison' || tous.some((x) => !x.equipement_id)) choix.push({ id: 'maison', nom: `${MAISON.icone} ${MAISON.nom}` });
    if (etat.filtre !== 'tout' && !choix.some((c) => c.id === etat.filtre)) etat.filtre = 'tout';
    const defilement = zoneFiltres.scrollLeft;
    vider(zoneFiltres);
    if (choix.length > 1 || etat.filtre !== 'tout') {
      for (const c of [{ id: 'tout', nom: 'Tout' }, ...choix]) {
        zoneFiltres.append(h('button', {
          type: 'button', class: `ip-puce${c.id === etat.filtre ? ' actif' : ''}`,
          'aria-pressed': c.id === etat.filtre ? 'true' : 'false',
          onclick: () => { etat.filtre = c.id; dessiner(); },
        }, c.nom));
      }
      zoneFiltres.scrollLeft = defilement;
      // La puce choisie reste visible (ex. en venant d'une fiche).
      const active = zoneFiltres.querySelector('.actif');
      const cadre = zoneFiltres.getBoundingClientRect();
      const place = active.getBoundingClientRect();
      if (place.right > cadre.right || place.left < cadre.left) zoneFiltres.scrollLeft += place.left - cadre.left - 16;
    }

    // ---------- Liste par année -------------------------------
    vider(zoneListe);
    const cherche = etat.recherche.trim();
    const duFiltre = tous.filter((x) => etat.filtre === 'tout'
      || (etat.filtre === 'maison' ? !x.equipement_id : x.equipement_id === etat.filtre));
    const visibles = duFiltre.filter((x) => {
      const e = equipementDe(x);
      const c = contactDe(x);
      return correspond([x.titre, x.notes, e ? e.nom : MAISON.nom, c ? c.nom : '', dateLongue(x.jour)].join(' '), cherche);
    });

    if (!visibles.length) {
      zoneListe.append(cherche && duFiltre.length
        ? h('p', { class: 'vide ip-aucun' }, `Rien ne correspond à «${nbsp}${cherche}${nbsp}».`)
        : h('div', { class: 'carte ip-vide' },
          h('p', { class: 'ip-vide-titre' }, 'Rien dans l’historique pour l’instant'),
          h('p', { class: 'petit' }, 'Touche + pour noter une réparation, une révision ou des travaux. Les entretiens cochés dans Tâches s’ajoutent tout seuls.')));
      return;
    }

    // Un équipement choisi : son total, toutes années confondues.
    if (etat.filtre !== 'tout') {
      const total = totalCentimes(visibles);
      zoneListe.append(h('div', { class: 'carte carnet-total' },
        h('span', { class: 'carnet-total-texte' },
          h('span', { class: 'carnet-total-titre' }, 'Coût total'),
          h('span', { class: 'petit' }, nombres(visibles).join(' · '))),
        h('span', { class: `carnet-cout${total === null ? ' aucun' : ''}` }, total === null ? 'Aucun coût noté' : euros(total))));
    }

    const annees = [...new Set(visibles.map((x) => String(x.jour).slice(0, 4)))];
    for (const annee of annees) {
      const liste = visibles.filter((x) => String(x.jour).startsWith(annee));
      const total = totalCentimes(liste);
      zoneListe.append(h('section', { class: 'ip-section' },
        h('div', { class: 'carnet-annee' },
          titreSection(annee, liste.length),
          total === null ? null : h('span', { class: 'carnet-annee-total' }, euros(total))),
        h('ul', { class: 'glisse-liste' }, liste.map(ligne))));
    }
    zoneListe.append(h('p', { class: 'petit centre ip-astuce' },
      'Astuce : touche une ligne pour la voir ou la compléter, et fais glisser une intervention vers la gauche pour la modifier ou la supprimer.'));
  }

  // ---------- Une ligne ---------------------------------------
  function ligne(x) {
    const e = equipementDe(x);
    const c = contactDe(x);
    const tache = x.tache_id ? etat.taches.find((t) => t.id === x.tache_id) : null;
    const aCompleter = x.genre === 'entretien';
    // 1re ligne : date, qui l'a fait ; 2e ligne : équipement, artisan.
    const quand = avecPoints([
      jourCourt(x.jour),
      x.tache_id ? `✓ ${faitPar(tache)}` : null,
      !aCompleter && etat.avecFichiers.has(x.id) ? '📎' : null,
      x.notes ? '📝' : null,
    ]);
    const quoi = avecPoints([
      aCompleter ? h('span', { class: 'carnet-completer' }, 'Compléter') : null,
      etat.filtre === 'tout' ? (e ? e.nom : MAISON.nom) : null,
      c ? c.nom : null,
    ]);
    const garderPlace = () => { etat.defilement = window.scrollY; };
    const li = ligneGlissable({
      classe: 'ip-ligne',
      contenu: [
        h('span', { class: 'ip-rond', 'aria-hidden': 'true' }, iconeDe(x)),
        h('span', { class: 'ip-texte' },
          h('span', { class: 'ip-nom' }, x.titre),
          h('span', { class: 'ip-details' }, quand),
          quoi.length ? h('span', { class: 'ip-details' }, quoi) : null),
        aUnCout(x) ? h('span', { class: 'carnet-cout' }, euros(enCentimes(x.cout))) : null,
        h('span', { class: 'ip-fleche', 'aria-hidden': 'true' }, '›'),
      ],
      actions: aCompleter ? [] : [
        { texte: 'Modifier', onclick: () => { garderPlace(); aller(`carnet/historique/${x.id}/modifier`); } },
        { texte: 'Supprimer', classe: 'supprimer', onclick: async () => { if (await supprimerIntervention(contexte, x)) dessiner(); } },
      ],
      onAppui: () => {
        garderPlace();
        aller(aCompleter ? `carnet/historique/completer/${x.id}` : `carnet/historique/${x.id}`);
      },
    });
    return li;
  }

  // ---------- Chargement et synchro en direct -----------------
  async function recharger() {
    try {
      await toutCharger(supabase);
      dessiner();
    } catch (e) {
      console.error('Carnet de maison : rechargement impossible', e);
    }
  }
  noterNettoyage(ecouter(supabase, 'carnet-historique',
    ['interventions', 'taches', 'equipements', 'contacts', 'documents'], recharger));

  const revenir = etat.defilement;
  etat.defilement = 0;
  if (etat.charge) {
    dessiner();
    requestAnimationFrame(() => window.scrollTo(0, revenir));
    recharger();
    return;
  }
  zoneListe.append(h('p', { class: 'chargement' }, 'Chargement…'));
  try {
    await toutCharger(supabase);
    dessiner();
  } catch (e) {
    vider(zoneListe);
    zoneListe.append(h('p', { class: 'vide' }, 'Impossible de charger l’historique. Vérifie ta connexion.'));
    message(e.message, 'erreur');
  }
}
