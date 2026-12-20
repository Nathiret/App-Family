// =============================================================
//  MODULE « MON COMPTE »
// =============================================================
//  - Affiche le compte connecté
//  - Page « Changer mon mot de passe » (sous-page #/compte/mot-de-passe)
//  - Bouton de déconnexion (discret, en bas)
//  - Lien « 🔔 Alertes » (notifications : page modules/compte/alertes.js)
//  - Lien « 🎙️ Siri » (raccourcis Siri : courses, tâche, agenda,
//    programme du jour ; codes des raccourcis, page
//    modules/compte/siri.js ; seulement si le module Courses, Tâches
//    ou Calendrier est actif)
//  - Lien « 📲 Calendrier de l'iPhone » (abonnement Apple
//    Calendrier, page fournie par le module Calendrier :
//    modules/calendrier/abonnement.js)
//
//  - Lien « 🌤️ Ville de la météo » (ville du tableau de bord,
//    commune à la famille : page modules/compte/meteo.js)
//  - Lien « 🙂 Avatars » (visage de chaque membre de la famille, et
//    « Ajouter un membre » : page modules/compte/avatars.js)
//
//  Adresses :
//    #/compte                            la page du compte
//    #/compte/mot-de-passe               changer son mot de passe
//    #/compte/alertes                    les alertes
//    #/compte/siri                       Siri (raccourcis de l'iPhone)
//    #/compte/calendrier-iphone[/agenda] le calendrier de l'iPhone
//    #/compte/meteo                      la ville de la météo
//    #/compte/avatars[/ajouter]          les avatars, ajouter un membre
// =============================================================

import { h } from '../../core/ui.js';
import { changerMotDePasse, seDeconnecter } from '../../core/auth.js';

const LONGUEUR_MINIMALE = 10;

function chargerStyle() {
  if (document.querySelector('link[data-module="compte"]')) return;
  document.head.append(h('link', { rel: 'stylesheet', href: 'modules/compte/style.css', 'data-module': 'compte' }));
}

/** Une ligne de lien « icône  texte  › ». */
function ligneLien(icone, texte, adresse) {
  return h('a', { class: 'compte-lien', href: adresse },
    h('span', { class: 'compte-lien-icone', 'aria-hidden': 'true' }, icone),
    h('span', { class: 'compte-lien-texte' }, texte),
    h('span', { class: 'compte-lien-fleche', 'aria-hidden': 'true' }));
}

/** Titre de section en petites majuscules (comme dans les autres écrans). */
function titreSection(texte) {
  return h('h2', { class: 'compte-section-titre' }, texte);
}

/** Une ligne « nom  valeur » de la carte d'informations. */
function ligneInfo(nom, valeur) {
  return h('div', { class: 'compte-info' },
    h('span', { class: 'compte-info-nom' }, nom),
    h('span', { class: 'compte-info-valeur' }, valeur));
}

/** Sous-page « Changer mon mot de passe ». */
function afficherMotDePasse(zone, message) {
  const champ1 = h('input', { type: 'password', id: 'mdp1', autocomplete: 'new-password', required: true });
  const champ2 = h('input', { type: 'password', id: 'mdp2', autocomplete: 'new-password', required: true });
  const bouton = h('button', { type: 'submit', class: 'bouton principal large' }, 'Changer le mot de passe');
  zone.append(
    h('a', { class: 'al-retour', href: '#/compte' }, '‹ Mon compte'),
    h('h2', { class: 'al-titre-page' }, 'Changer mon mot de passe'),
    h('form', {
      class: 'carte',
      onsubmit: async (ev) => {
        ev.preventDefault();
        if (champ1.value.length < LONGUEUR_MINIMALE) {
          return message(`Le mot de passe doit faire au moins ${LONGUEUR_MINIMALE} caractères.`, 'erreur');
        }
        if (champ1.value !== champ2.value) {
          return message('Les deux mots de passe ne sont pas identiques.', 'erreur');
        }
        bouton.disabled = true;
        try {
          await changerMotDePasse(champ1.value);
          champ1.value = '';
          champ2.value = '';
          message('Mot de passe changé ✅', 'succes');
        } catch (e) {
          message(e.message, 'erreur');
        } finally {
          bouton.disabled = false;
        }
      },
    },
      h('label', { for: 'mdp1' }, `Nouveau mot de passe (${LONGUEUR_MINIMALE} caractères minimum)`),
      champ1,
      h('label', { for: 'mdp2' }, 'Confirmer le nouveau mot de passe'),
      champ2,
      bouton
    )
  );
}

export default {
  id: 'compte',
  nom: 'Mon compte',
  icone: '👤',
  ordre: 99,   // tout en bas du menu

  async afficher(zone, contexte) {
    const { utilisateur, membre, message } = contexte;
    chargerStyle();

    // Sous-page « Calendrier de l'iPhone » (chargée seulement si le
    // module Calendrier est présent : sinon, retour à la page du compte).
    const [, sousPage, origine] = location.hash.replace(/^#\/?/, '').split('/');
    if (sousPage === 'meteo') {
      const { afficherMeteo } = await import('./meteo.js');
      return afficherMeteo(zone, contexte);
    }
    if (sousPage === 'avatars') {
      const page = await import('./avatars.js');
      return origine === 'ajouter' ? page.afficherAjouterMembre(zone, contexte) : page.afficherAvatars(zone, contexte);
    }
    if (sousPage === 'mot-de-passe') return afficherMotDePasse(zone, message);
    if (sousPage === 'alertes') {
      const { afficherAlertes } = await import('./alertes.js');
      return afficherAlertes(zone, contexte);
    }
    // Siri sert aux courses, aux tâches et à l'agenda.
    const siriActif = (contexte.modules || []).some((m) => ['courses', 'taches', 'calendrier'].includes(m.id));
    if (sousPage === 'siri' && siriActif) {
      const { afficherSiri } = await import('./siri.js');
      return afficherSiri(zone, contexte);
    }
    if (sousPage === 'calendrier-iphone') {
      try {
        const { afficherAbonnement } = await import('../calendrier/abonnement.js');
        return await afficherAbonnement(zone, contexte, { depuisAgenda: origine === 'agenda' });
      } catch (e) {
        console.error('Calendrier de l’iPhone indisponible', e);
        location.replace('#/compte');
        return;
      }
    }

    // Réglages.
    const liens = [ligneLien('🔔', 'Alertes', '#/compte/alertes')];
    if (siriActif) liens.push(ligneLien('🎙️', 'Siri', '#/compte/siri'));
    let lienCalendrier = null;
    if ((contexte.modules || []).some((m) => m.id === 'calendrier')) {
      lienCalendrier = ligneLien('📲', 'Calendrier de l’iPhone', '#/compte/calendrier-iphone');
      liens.push(lienCalendrier);
    }
    const lienMeteo = ligneLien('🌤️', 'Ville de la météo', '#/compte/meteo');
    liens.push(lienMeteo);
    liens.push(ligneLien('🙂', 'Avatars', '#/compte/avatars'));
    // Petite valeur à droite d'un lien (ville choisie, « ✅ abonné »).
    const ajouterDetail = (lien, texte) => {
      lien.querySelector('.compte-lien-fleche').before(h('span', { class: 'compte-lien-detail' }, texte));
    };
    import('../../core/meteo.js')
      .then(({ villeDuFoyer }) => villeDuFoyer(contexte.supabase, membre.foyer_id))
      .then((lieu) => { if (lieu) ajouterDetail(lienMeteo, lieu.ville); })
      .catch(() => { /* pas encore de ville ou script SQL pas lancé */ });
    if (lienCalendrier) {
      Promise.resolve(contexte.supabase.from('flux_calendrier').select('user_id').maybeSingle())
        .then(({ data }) => {
          if (data) lienCalendrier.querySelector('.compte-lien-texte').append(h('span', { class: 'compte-lien-sous' }, '✅ abonné'));
        })
        .catch(() => { /* pas d'adresse d'abonnement */ });
    }

    zone.append(
      titreSection('Réglages'),
      h('nav', { class: 'carte compte-liens', 'aria-label': 'Réglages' }, ...liens),
      titreSection('Mes informations'),
      h('div', { class: 'carte compte-infos' },
        ligneInfo('Prénom affiché', membre.prenom_affiche || '—'),
        ligneInfo('E-mail', utilisateur.email),
        ligneInfo('Rôle', membre.role === 'admin' ? 'Administrateur' : 'Membre')
      ),
      titreSection('Sécurité'),
      h('nav', { class: 'carte compte-liens', 'aria-label': 'Sécurité' },
        ligneLien('🔑', 'Changer mon mot de passe', '#/compte/mot-de-passe')),
      h('button', {
        class: 'compte-deconnexion',
        onclick: async () => { await seDeconnecter(); location.replace(location.pathname); },
      }, 'Se déconnecter')
    );
  },
};
