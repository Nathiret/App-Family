// =============================================================
//  CALENDRIER DE L'IPHONE (abonnement Apple Calendrier) — étape 5.3
// =============================================================
//  Page « Mon compte › 📲 Calendrier de l'iPhone ».
//  Adresses :
//    #/compte/calendrier-iphone          (lien « ‹ Mon compte »)
//    #/compte/calendrier-iphone/agenda   (ouverte depuis l'agenda :
//                                         lien « ‹ Calendrier »)
//
//  - Chaque personne a SA propre adresse secrète (table
//    flux_calendrier), qui donne tous les événements du foyer.
//  - « S'abonner sur cet iPhone » ouvre l'app Calendrier de l'iPhone.
//  - « Changer d'adresse » : l'ancienne cesse aussitôt de fonctionner.
//  - « Dernière lecture par l'iPhone » : remplie par la fonction
//    serveur calendrier-ics à chaque fois que l'iPhone relit.
//
//  Le calendrier lui-même est fabriqué côté Supabase :
//  supabase/05b-flux-calendrier.sql + supabase/fonctions/calendrier-ics.
//
//  Les textes affichés sont écrits directement ici : pour en
//  changer un, cherche la phrase dans ce fichier et modifie-la.
// =============================================================

import { h, vider } from '../../core/ui.js';
import { SUPABASE_URL } from '../../core/config.js';

const ADRESSE_FONCTION = `${SUPABASE_URL}/functions/v1/calendrier-ics`;

/** Adresses de l'abonnement : https (à copier) et webcal (bouton). */
function adresses(jeton) {
  const https = `${ADRESSE_FONCTION}?jeton=${jeton}`;
  return { https, webcal: https.replace(/^https:/, 'webcal:') };
}

const deux = (n) => String(n).padStart(2, '0');

/** « à l'instant », « aujourd'hui à 17:42 », « hier à 08:10 », « le lun. 14 déc. à 09:00 » */
function quand(texteDate) {
  const d = new Date(texteDate);
  if (Number.isNaN(d.getTime())) return '';
  const maintenant = new Date();
  if (maintenant - d < 60 * 1000) return 'à l’instant';
  const heure = `${deux(d.getHours())}:${deux(d.getMinutes())}`;
  const jour = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const ecart = Math.round((jour(maintenant) - jour(d)) / 86400000);
  if (ecart === 0) return `aujourd’hui à ${heure}`;
  if (ecart === 1) return `hier à ${heure}`;
  const options = { weekday: 'short', day: 'numeric', month: 'short' };
  if (d.getFullYear() !== maintenant.getFullYear()) options.year = 'numeric';
  return `le ${d.toLocaleDateString('fr-BE', options)} à ${heure}`;
}

function chargerStyle() {
  if (document.querySelector('link[data-module="calendrier"]')) return;
  document.head.append(h('link', { rel: 'stylesheet', href: 'modules/calendrier/style.css', 'data-module': 'calendrier' }));
}

let nettoyagePrecedent = null;


export async function afficherAbonnement(zone, contexte, { depuisAgenda = false } = {}) {
  chargerStyle();
  if (nettoyagePrecedent) nettoyagePrecedent();
  const { supabase, message } = contexte;
  const moi = contexte.utilisateur.id;

  let flux = null;            // { jeton, dernier_acces } ou null
  let occupe = false;

  const zoneAdresse = h('div', { class: 'abo-adresse' });
  const zoneChanger = h('div', {});

  zone.append(h('div', { class: 'abo' },
    depuisAgenda
      ? h('a', { class: 'cal-retour', href: '#/calendrier' }, '‹ Calendrier')
      : h('a', { class: 'cal-retour', href: '#/compte' }, '‹ Mon compte'),
    h('h2', { class: 'cal-formulaire-titre' }, 'Calendrier de l’iPhone'),

    h('section', { class: 'carte cal-carte' },
      h('p', { class: 'abo-intro' },
        'Retrouve les événements du foyer dans l’app Calendrier de ton iPhone, à côté de tes autres agendas.'),
      h('ul', { class: 'abo-points' },
        h('li', {}, 'Sens unique : on ajoute et on modifie ici, l’iPhone suit.'),
        h('li', {}, 'L’iPhone relit le calendrier de lui-même : une modification peut mettre un moment à y apparaître.')),
      zoneAdresse),

    zoneChanger));

  // ---------- Dessin -------------------------------------------
  function dessiner() {
    vider(zoneAdresse);
    vider(zoneChanger);

    if (!flux) {
      zoneAdresse.append(
        h('button', {
          type: 'button', class: 'bouton principal large abo-bouton', disabled: occupe,
          onclick: creer,
        }, 'Créer mon adresse d’abonnement'),
        h('p', { class: 'petit abo-etat' }, 'Une adresse secrète, rien qu’à toi, sera créée.'));
      return;
    }

    const { https, webcal } = adresses(flux.jeton);
    zoneAdresse.append(
      h('a', { class: 'bouton principal large abo-bouton', href: webcal }, '📅 S’abonner sur cet iPhone'),
      h('button', { type: 'button', class: 'bouton large abo-bouton abo-copier', onclick: () => copier(https) },
        'Copier l’adresse'),
      h('p', { class: 'petit abo-etat' },
        flux.dernier_acces
          ? `Lue par l’iPhone ${quand(flux.dernier_acces)}`
          : 'Pas encore lue par un iPhone.'));

    zoneChanger.append(
      h('details', { class: 'carte cal-carte abo-aide' },
        h('summary', {}, 'Si le bouton ne fonctionne pas'),
        h('ol', {},
          h('li', {}, 'Touche « Copier l’adresse ».'),
          h('li', {}, 'Sur l’iPhone : Réglages › Apps › Calendrier › Comptes calendrier › Ajouter un compte › Autre › Ajouter un calendrier avec abonnement.'),
          h('li', {}, 'Colle l’adresse, puis touche « Suivant » et « Enregistrer ».'))),

      h('section', { class: 'carte cal-carte' },
        h('h3', { class: 'abo-titre' }, 'Adresse personnelle'),
        h('p', { class: 'petit abo-texte' },
          'Elle donne accès à tous les événements du foyer : ne la partage pas. Chaque personne a la sienne, depuis son propre compte.'),
        h('button', {
          type: 'button', class: 'bouton discret large abo-changer', disabled: occupe,
          onclick: changer,
        }, 'Changer d’adresse')));
  }

  // ---------- Actions ------------------------------------------
  async function charger() {
    const { data, error } = await supabase.from('flux_calendrier')
      .select('jeton, dernier_acces')
      .eq('user_id', moi)
      .maybeSingle();
    if (error) throw error;
    flux = data;
  }

  async function creer() {
    if (occupe) return;
    occupe = true;
    dessiner();
    // Le jeton est toujours tiré au hasard par la base.
    const { data, error } = await supabase.from('flux_calendrier')
      .insert({ user_id: moi })
      .select('jeton, dernier_acces')
      .single();
    occupe = false;
    if (error) {
      // Déjà créée (par exemple depuis un autre appareil) : on relit.
      try { await charger(); } catch (e) { /* on garde le message ci-dessous */ }
      if (!flux) message(error.message, 'erreur');
    } else {
      flux = data;
      message('Adresse créée ✅', 'succes');
    }
    dessiner();
  }

  async function changer() {
    if (occupe || !flux) return;
    if (!confirm('Changer d’adresse ?\n\nL’adresse actuelle cessera aussitôt de fonctionner : le calendrier abonné sur l’iPhone ne sera plus mis à jour.\n\nIl faudra ensuite le supprimer sur l’iPhone et s’abonner à la nouvelle adresse.')) return;
    occupe = true;
    dessiner();
    const { error } = await supabase.from('flux_calendrier').delete().eq('user_id', moi);
    if (error) {
      occupe = false;
      message(error.message, 'erreur');
      return dessiner();
    }
    flux = null;
    const { data, error: erreurAjout } = await supabase.from('flux_calendrier')
      .insert({ user_id: moi })
      .select('jeton, dernier_acces')
      .single();
    occupe = false;
    if (erreurAjout) {
      try { await charger(); } catch (e) { /* rien */ }
      if (!flux) message(erreurAjout.message, 'erreur');
    } else {
      flux = data;
      message('Nouvelle adresse créée ✅', 'succes');
    }
    dessiner();
  }

  async function copier(texte) {
    try {
      await navigator.clipboard.writeText(texte);
      message('Adresse copiée ✅', 'succes');
    } catch (e) {
      // Copie refusée : on montre l'adresse, déjà sélectionnée.
      const champ = h('input', { type: 'text', readonly: true, class: 'abo-champ', value: texte, 'aria-label': 'Adresse d’abonnement' });
      const ancien = zoneAdresse.querySelector('.abo-champ');
      if (ancien) ancien.remove();
      zoneAdresse.append(champ);
      champ.focus();
      champ.select();
      message('Copie impossible : sélectionne l’adresse et copie-la.', 'erreur');
    }
  }

  // ---------- Premier affichage --------------------------------
  zoneAdresse.append(h('p', { class: 'chargement abo-chargement' }, 'Chargement…'));
  try {
    await charger();
    dessiner();
  } catch (e) {
    vider(zoneAdresse);
    zoneAdresse.append(h('p', { class: 'vide' }, 'Impossible de charger l’adresse. Vérifie ta connexion.'));
    message(e.message, 'erreur');
  }

  // Retour dans l'app (par exemple après l'abonnement dans
  // Calendrier) : on relit, pour mettre à jour « Dernière lecture ».
  const auRetour = async () => {
    if (document.visibilityState !== 'visible' || occupe || !zoneAdresse.isConnected) return;
    try {
      await charger();
      dessiner();
    } catch (e) {
      console.error('Calendrier de l’iPhone : rechargement impossible', e);
    }
  };
  document.addEventListener('visibilitychange', auRetour);

  function nettoyer() {
    document.removeEventListener('visibilitychange', auRetour);
    window.removeEventListener('hashchange', nettoyer);
    nettoyagePrecedent = null;
  }
  window.addEventListener('hashchange', nettoyer);
  nettoyagePrecedent = nettoyer;
}
