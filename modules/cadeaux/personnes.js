// =============================================================
//  CADEAUX — LA LISTE LIBRE DES PERSONNES
// =============================================================
//  Grands-parents, parrain, amis… Les adultes et les enfants du
//  foyer sont proposés d'office : ils ne sont pas dans cette liste.
//  Supprimer une personne supprime aussi ses idées.
//  Adresse : #/cadeaux/personnes
// =============================================================

import { h } from '../../core/ui.js';
import { ligneGlissable, fermerLigneOuverte } from '../../core/glisser.js';
import { enteteFiche } from '../infos/commun.js';
import { etat, charger, suivre, nbsp, champTexte, texteErreur, memeNom, rondPersonne } from './commun.js';

export async function afficherPersonnes(zone, contexte) {
  const { supabase, message } = contexte;
  let renommee = null;   // personne en cours de changement de nom
  let zoneListe = null;

  const champ = champTexte({ maxlength: 40, autocapitalize: 'words', placeholder: 'Ajouter une personne…', 'aria-label': 'Nom de la personne' }, '');
  champ.classList.add('ip-recherche');
  const bouton = h('button', { type: 'button', class: 'bouton principal cd-bouton-nom', onclick: enregistrer }, 'Ajouter');
  const annuler = h('button', { type: 'button', class: 'cd-lien cd-annuler-nom', hidden: true, onclick: () => preparer(null) }, 'Ne pas changer le nom');
  champ.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') enregistrer(); });

  function preparer(p) {
    renommee = p;
    champ.value = p ? p.nom : '';
    bouton.textContent = p ? 'Renommer' : 'Ajouter';
    annuler.hidden = !p;
    if (p) { window.scrollTo(0, 0); champ.focus(); }
  }

  async function enregistrer() {
    const nom = champ.value.trim();
    if (!nom || bouton.disabled) return;
    const deja = etat.personnes.find((p) => memeNom(p.nom, nom) && p !== renommee && !(renommee && p.id === renommee.id));
    if (deja) return message(`${deja.nom} est déjà dans la liste.`, 'erreur');
    bouton.disabled = true;
    const table = supabase.from('personnes_cadeaux');
    const { data, error } = await (renommee ? table.update({ nom }).eq('id', renommee.id) : table.insert({ nom })).select('id');
    bouton.disabled = false;
    if (error || !data.length) return message(error ? texteErreur(error) : 'Cette personne n’est plus dans la liste.', 'erreur');
    message(renommee ? 'Nom changé ✅' : `${nom} ajouté à la liste ✅`, 'succes');
    preparer(null);
    await relire();
  }

  async function supprimer(p) {
    // Nombre exact au moment de confirmer (l'autre a pu en ajouter).
    const { count, error: erreurNombre } = await supabase.from('cadeaux').select('id', { count: 'exact', head: true }).eq('personne_id', p.id);
    if (erreurNombre) return message(texteErreur(erreurNombre), 'erreur');
    const suite = count ? (count === 1 ? ' Son idée de cadeau sera supprimée aussi.' : ` Ses ${count} idées de cadeaux seront supprimées aussi.`) : '';
    if (!confirm(`Supprimer ${p.nom} de la liste${nbsp}?${suite}`)) return;
    const { error } = await supabase.from('personnes_cadeaux').delete().eq('id', p.id);
    if (error) return message(texteErreur(error), 'erreur');
    if (renommee && renommee.id === p.id) preparer(null);
    message(`${p.nom} supprimé de la liste`, 'succes');
    await relire();
  }

  async function relire() {
    try { await charger(contexte); } catch (e) { console.error(e); }
    dessinerListe();
  }

  await suivre(zone, contexte, (racine) => {
    if (!zoneListe) {
      zoneListe = h('div', { class: 'ip-liste' });
      racine.replaceChildren(enteteFiche('Idées', 'cadeaux/idees', null),
        h('h2', { class: 'ip-formulaire-titre' }, 'Personnes'),
        h('div', { class: 'ip-ajout ip-formulaire' }, champ, bouton), annuler, zoneListe);
    }
    dessinerListe();
  });

  function dessinerListe() {
    fermerLigneOuverte();
    const libres = etat.personnes.filter((p) => p.genre === 'libre');
    const foyer = etat.personnes.filter((p) => p.genre !== 'libre').map((p) => p.nom).join(', ');
    zoneListe.replaceChildren(
      libres.length
        ? h('ul', { class: 'glisse-liste' }, libres.map((p) => {
          const n = etat.idees.filter((x) => x.personne_id === p.id).length;
          return ligneGlissable({
            classe: 'ip-ligne',
            contenu: [rondPersonne(p), h('span', { class: 'ip-texte' }, h('span', { class: 'ip-nom' }, p.nom),
              h('span', { class: 'ip-details' }, n ? `${n} idée${n > 1 ? 's' : ''}` : 'Aucune idée'))],
            actions: [
              { texte: 'Renommer', onclick: () => preparer(p) },
              { texte: 'Supprimer', classe: 'supprimer', onclick: () => supprimer(p) },
            ],
            onAppui: () => preparer(p),
          });
        }))
        : h('div', { class: 'carte ip-vide' }, h('p', { class: 'ip-vide-titre' }, 'La liste est vide'),
          h('p', { class: 'petit' }, 'Ajoute les grands-parents, un parrain, une amie…')),
      h('p', { class: 'petit centre ip-astuce' }, `Toujours proposés${nbsp}: ${foyer}.`,
        libres.length ? ' Touche un nom pour le changer, fais-le glisser vers la gauche pour le supprimer.' : ''));
  }
}
