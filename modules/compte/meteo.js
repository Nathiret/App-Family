// =============================================================
//  PAGE « MON COMPTE › VILLE DE LA MÉTÉO »   (#/compte/meteo)
// =============================================================
//  Une seule ville pour toute la famille (rangée dans la table
//  « foyer », jamais dans le code) : la météo du tableau de bord
//  est celle de cette ville. On tape le nom, on touche la bonne
//  proposition (Belgique d'abord), c'est enregistré.
// =============================================================

import { h, vider } from '../../core/ui.js';
import { villeDuFoyer, chercherVilles, oublierMeteo, meteoDuFoyer } from '../../core/meteo.js';

const LETTRES_MIN = 2;

export async function afficherMeteo(zone, contexte) {
  const { supabase, membre, message } = contexte;
  const foyerId = membre.foyer_id;

  zone.append(
    h('a', { class: 'al-retour', href: '#/compte' }, '‹ Mon compte'),
    h('h2', { class: 'al-titre-page' }, 'Ville de la météo')
  );

  const actuelle = h('div', { class: 'carte al-carte' });
  const champ = h('input', {
    type: 'search', id: 'meteo-ville', placeholder: 'Ex.\u00A0: Uccle', autocomplete: 'off',
    autocapitalize: 'words', enterkeyhint: 'search', maxlength: 80,
  });
  const propositions = h('ul', { class: 'meteo-liste' });
  const recherche = h('form', {
    class: 'carte al-carte',
    onsubmit: (ev) => { ev.preventDefault(); chercher(); },
  },
  h('label', { for: 'meteo-ville', class: 'meteo-etiquette' }, 'Choisir une ville'),
  h('div', { class: 'meteo-ligne' },
    champ,
    h('button', { type: 'submit', class: 'bouton principal meteo-chercher' }, 'Chercher')),
  propositions);
  zone.append(actuelle, recherche,
    h('p', { class: 'petit meteo-note' },
      'La même ville pour toute la famille. Seule la position de la commune est envoyée au service météo (Open-Meteo), rien d’autre.'));

  async function dessinerActuelle() {
    vider(actuelle);
    let lieu = null;
    try {
      lieu = await villeDuFoyer(supabase, foyerId);
    } catch (e) {
      console.error(e);
      actuelle.append(h('p', { class: 'al-texte' },
        'La ville ne peut pas encore être enregistrée : le script SQL de la météo (07-meteo.sql) n’a pas été lancé dans Supabase.'));
      return;
    }
    if (!lieu) {
      actuelle.append(h('p', { class: 'al-texte' }, 'Aucune ville choisie : la météo n’apparaît pas encore sur le tableau de bord.'));
      return;
    }
    const temps = h('span', { class: 'meteo-temps' });
    actuelle.append(
      h('div', { class: 'meteo-actuelle' },
        h('span', { class: 'meteo-actuelle-icone', 'aria-hidden': 'true' }, '🌤️'),
        h('span', { class: 'meteo-actuelle-texte' },
          h('strong', {}, lieu.ville),
          temps),
        h('button', { type: 'button', class: 'meteo-retirer', onclick: retirer }, 'Retirer'))
    );
    meteoDuFoyer(supabase, foyerId).then((t) => { temps.textContent = t ? `Maintenant\u00A0: ${t}` : ''; })
      .catch(() => { temps.textContent = 'Météo momentanément indisponible'; });
  }

  async function enregistrer(valeurs) {
    const { error } = await supabase.from('foyer').update(valeurs).eq('id', foyerId);
    if (error) throw error;
    oublierMeteo();
  }

  async function retirer() {
    if (!confirm('Retirer la ville\u00A0? La météo disparaîtra du tableau de bord.')) return;
    try {
      await enregistrer({ meteo_ville: null, meteo_lat: null, meteo_lon: null });
      message('Ville retirée', 'succes');
      dessinerActuelle();
    } catch (e) {
      console.error(e);
      message('La ville n’a pas pu être retirée.', 'erreur');
    }
  }

  async function chercher() {
    const texte = champ.value.trim();
    vider(propositions);
    if (texte.length < LETTRES_MIN) {
      message(`Tape au moins ${LETTRES_MIN} lettres.`, 'erreur');
      return;
    }
    propositions.append(h('li', { class: 'meteo-vide' }, 'Recherche…'));
    let villes = [];
    try {
      villes = await chercherVilles(texte);
    } catch (e) {
      console.error(e);
      vider(propositions);
      propositions.append(h('li', { class: 'meteo-vide' }, 'Recherche impossible pour le moment (connexion\u00A0?).'));
      return;
    }
    vider(propositions);
    if (!villes.length) {
      propositions.append(h('li', { class: 'meteo-vide' }, `Aucune ville trouvée pour «\u00A0${texte}\u00A0».`));
      return;
    }
    for (const v of villes) {
      propositions.append(h('li', {},
        h('button', {
          type: 'button', class: 'meteo-proposition',
          onclick: async () => {
            try {
              await enregistrer({ meteo_ville: v.nom.slice(0, 80), meteo_lat: v.lat, meteo_lon: v.lon });
              message(`Météo de ${v.nom} ✅`, 'succes');
              champ.value = '';
              vider(propositions);
              dessinerActuelle();
            } catch (e) {
              console.error(e);
              message('La ville n’a pas pu être enregistrée.', 'erreur');
            }
          },
        },
        h('span', { class: 'meteo-proposition-nom' }, v.nom),
        h('span', { class: 'meteo-proposition-detail' }, v.detail))));
    }
  }

  await dessinerActuelle();
}
