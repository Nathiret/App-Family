// =============================================================
//  MODULE « MON COMPTE »
// =============================================================
//  - Affiche le compte connecté
//  - Permet de changer son mot de passe
//  - Bouton de déconnexion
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
    if ((contexte.modules || []).some((m) => m.id === 'calendrier')) {
      liens.push(ligneLien('📲', 'Calendrier de l’iPhone', '#/compte/calendrier-iphone'));
    }
    const lienMeteo = ligneLien('🌤️', 'Ville de la météo', '#/compte/meteo');
    liens.push(lienMeteo);
    liens.push(ligneLien('🙂', 'Avatars', '#/compte/avatars'));
    // Nom de la ville à droite (si elle est choisie).
    import('../../core/meteo.js')
      .then(({ villeDuFoyer }) => villeDuFoyer(contexte.supabase, membre.foyer_id))
      .then((lieu) => {
        if (lieu) lienMeteo.querySelector('.compte-lien-fleche').before(h('span', { class: 'compte-lien-detail' }, lieu.ville));
      })
      .catch(() => { /* pas encore de ville ou script SQL pas lancé */ });
    if (liens.length) zone.append(h('nav', { class: 'carte compte-liens', 'aria-label': 'Réglages' }, ...liens));

    zone.append(
      h('div', { class: 'carte' },
        h('h3', {}, 'Mes informations'),
        h('p', {}, h('strong', {}, 'Prénom affiché : '), membre.prenom_affiche || '—'),
        h('p', {}, h('strong', {}, 'E-mail : '), utilisateur.email),
        h('p', {}, h('strong', {}, 'Rôle : '), membre.role === 'admin' ? 'Administrateur' : 'Membre')
      )
    );

    const champ1 = h('input', { type: 'password', id: 'mdp1', autocomplete: 'new-password', required: true });
    const champ2 = h('input', { type: 'password', id: 'mdp2', autocomplete: 'new-password', required: true });
    const bouton = h('button', { type: 'submit', class: 'bouton principal large' }, 'Changer le mot de passe');

    zone.append(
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
        h('h3', {}, 'Changer mon mot de passe'),
        h('label', { for: 'mdp1' }, `Nouveau mot de passe (${LONGUEUR_MINIMALE} caractères minimum)`),
        champ1,
        h('label', { for: 'mdp2' }, 'Confirmer le nouveau mot de passe'),
        champ2,
        bouton
      )
    );

    zone.append(
      h('button', {
        class: 'bouton discret large',
        onclick: async () => { await seDeconnecter(); location.replace(location.pathname); },
      }, 'Se déconnecter')
    );
  },
};
