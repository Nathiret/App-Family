// =============================================================
//  MODULE « MON COMPTE »
// =============================================================
//  - Affiche le compte connecté
//  - Permet de changer son mot de passe
//  - Bouton de déconnexion
// =============================================================

import { h } from '../../core/ui.js';
import { changerMotDePasse, seDeconnecter } from '../../core/auth.js';

const LONGUEUR_MINIMALE = 10;

export default {
  id: 'compte',
  nom: 'Mon compte',
  icone: '👤',
  ordre: 99,   // tout en bas du menu

  async afficher(zone, contexte) {
    const { utilisateur, membre, message } = contexte;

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
