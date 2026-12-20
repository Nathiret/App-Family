// =============================================================
//  DÉMARRAGE DE L'APPLICATION
// =============================================================
//  1. Personne n'est connecté  → écran de connexion
//  2. Connecté mais pas relié à un foyer → message d'explication
//  3. Connecté et membre du foyer → l'app (menu + modules)
// =============================================================

import { NOM_APP } from './config.js';
import { supabase } from './supabase.js';
import { h, vider, message, icone } from './ui.js';
import { avatar, chargerFamille } from './avatar.js';
import { sessionActuelle, seConnecter, seDeconnecter, chargerMembre, surChangementConnexion } from './auth.js';
import { chargerModules, listeModules, construireMenu, demarrerNavigation, allerA } from './navigation.js';
import { demarrerNotifications, ecouterProgrammeDeFond, fermerNotifications } from './notifications.js';

const racine = document.getElementById('app');

async function demarrer() {
  document.title = NOM_APP;
  let session;
  try {
    session = await sessionActuelle();
  } catch (e) {
    return afficherErreurGenerale(e);
  }
  if (!session) return afficherConnexion();

  let membre;
  try {
    membre = await chargerMembre(session.user.id);
  } catch (e) {
    return afficherErreurGenerale(e);
  }
  if (!membre) return afficherSansFoyer(session.user);

  await chargerModules();
  afficherApplication(session.user, membre);
}

// ---------- Écran de connexion ----------------------------------
function afficherConnexion() {
  vider(racine);
  const champEmail = h('input', {
    type: 'email', id: 'email', autocomplete: 'username', inputmode: 'email',
    autocapitalize: 'off', required: true, placeholder: 'prenom@exemple.be',
  });
  const champMdp = h('input', {
    type: 'password', id: 'mdp', autocomplete: 'current-password', required: true,
  });
  const bouton = h('button', { type: 'submit', class: 'bouton principal large' }, 'Se connecter');

  const formulaire = h('form', {
    class: 'carte connexion',
    onsubmit: async (ev) => {
      ev.preventDefault();
      bouton.disabled = true;
      bouton.textContent = 'Connexion…';
      try {
        await seConnecter(champEmail.value, champMdp.value);
        await demarrer();
      } catch (e) {
        message(e.message, 'erreur');
        bouton.disabled = false;
        bouton.textContent = 'Se connecter';
      }
    },
  },
    h('img', { src: 'icones/icone-192.png', alt: '', class: 'logo' }),
    h('h1', {}, NOM_APP),
    h('label', { for: 'email' }, 'E-mail'),
    champEmail,
    h('label', { for: 'mdp' }, 'Mot de passe'),
    champMdp,
    bouton,
    h('p', { class: 'petit centre' }, "Mot de passe oublié ? Demande à l'administrateur de l'app.")
  );
  racine.append(h('main', { class: 'page-connexion' }, formulaire));
}

// ---------- Compte non relié à un foyer -------------------------
function afficherSansFoyer(utilisateur) {
  vider(racine);
  racine.append(
    h('main', { class: 'page-connexion' },
      h('div', { class: 'carte' },
        h('h1', {}, 'Compte pas encore activé'),
        h('p', {}, `Le compte ${utilisateur.email} existe, mais il n'est relié à aucun foyer.`),
        h('p', {}, "Demande à l'administrateur de l'app de te relier au foyer."),
        h('button', { class: 'bouton large', onclick: async () => { await seDeconnecter(); recommencer(); } }, 'Se déconnecter')
      )
    )
  );
}

// ---------- Erreur générale -------------------------------------
function afficherErreurGenerale(e) {
  console.error(e);
  vider(racine);
  racine.append(
    h('main', { class: 'page-connexion' },
      h('div', { class: 'carte erreur' },
        h('h1', {}, 'Oups'),
        h('p', {}, "L'app n'a pas pu démarrer. Vérifie ta connexion internet puis réessaie."),
        h('p', { class: 'petit' }, e.message || String(e)),
        h('button', { class: 'bouton large', onclick: () => location.reload() }, 'Réessayer')
      )
    )
  );
}

// ---------- L'application ---------------------------------------
function afficherApplication(utilisateur, membre) {
  vider(racine);

  const titre = h('h1', { class: 'titre-ecran' }, '');
  const menu = h('nav', { class: 'menu', 'aria-label': 'Menu principal' });
  // Voile derrière le menu (gauche) et le panneau 🔔 (droite) : le toucher ferme les deux.
  const voile = h('div', { class: 'voile', onclick: () => { fermerMenu(); fermerNotifications(); } });
  // Menu latéral : bloc famille (→ tableau de bord) en haut, modules au milieu,
  // carte « Mon compte » en bas (pas de bouton Se déconnecter ici : il est dans Mon compte).
  const prenom = membre.prenom_affiche || utilisateur.email || '';
  const initiale = ([...prenom][0] || '?').toUpperCase();
  // Rond de la carte « Mon compte » : l'initiale d'abord, puis le vrai avatar dès qu'il est lu.
  const rondCompte = h('span', { class: 'avatar-rond', 'aria-hidden': 'true' }, initiale);
  function majAvatarMenu() {
    chargerFamille(supabase, utilisateur.id).then(({ adultes }) => {
      const moi = adultes.find((a) => a.moi);
      if (!moi) return;
      vider(rondCompte);
      rondCompte.classList.add('avatar-dessine');
      rondCompte.append(avatar(moi, 44, 0));
    }).catch((e) => console.warn('Menu : avatar indisponible', e));
  }
  const tiroir = h('aside', { class: 'tiroir', 'aria-hidden': 'true' },
    h('a', { class: 'tiroir-entete', href: '#/accueil', 'data-id': 'accueil', onclick: fermerMenu },
      h('span', { class: 'tiroir-logo', 'aria-hidden': 'true' },
        h('img', { src: 'icones/modules/famille.svg', alt: '', width: 30, height: 30 })),
      h('span', { class: 'tiroir-textes' },
        h('span', { class: 'tiroir-nom' }, NOM_APP),
        h('span', { class: 'tiroir-sous' }, 'Tableau de bord'))
    ),
    menu,
    h('a', { class: 'carte-compte', href: '#/compte', 'data-id': 'compte', onclick: fermerMenu },
      rondCompte,
      h('span', { class: 'tiroir-textes' },
        h('span', { class: 'tiroir-nom' }, prenom),
        h('span', { class: 'tiroir-sous' }, 'Mon compte · réglages')),
      icone('chevron', 20)
    )
  );

  function ouvrirMenu() {
    fermerNotifications();
    document.body.classList.add('menu-ouvert');
    tiroir.setAttribute('aria-hidden', 'false');
  }
  function fermerMenu() {
    document.body.classList.remove('menu-ouvert');
    tiroir.setAttribute('aria-hidden', 'true');
  }

  // En-tête : ☰ + 🏠 à gauche, titre (avec l'icône du module) au centre, cloche à droite.
  // La cloche ouvre le panneau des notifications (core/notifications.js), avec sa pastille rouge.
  const cloche = h('button', { type: 'button', class: 'entete-bouton', 'aria-label': 'Notifications' }, icone('cloche'));
  const entete = h('header', { class: 'entete' },
    h('div', { class: 'entete-gauche' },
      h('button', { class: 'entete-bouton', 'aria-label': 'Ouvrir le menu', onclick: ouvrirMenu }, icone('menu')),
      h('a', { class: 'entete-bouton entete-lien-accueil', href: '#/accueil', 'aria-label': 'Tableau de bord' }, icone('maison'))
    ),
    titre,
    h('div', { class: 'entete-droite' },
      cloche
    )
  );
  const ecran = h('main', { class: 'ecran', id: 'ecran' });

  racine.append(entete, voile, tiroir, ecran);
  construireMenu(menu, fermerMenu);
  majAvatarMenu();
  document.addEventListener('avatars-changes', majAvatarMenu);
  demarrerNotifications({ client: supabase, userId: utilisateur.id, cloche, racine });

  // Ce que chaque module reçoit pour travailler :
  const contexte = {
    supabase,
    utilisateur,
    membre,
    foyer: membre.foyer,
    modules: listeModules(),
    allerA,
    message,
  };

  demarrerNavigation({ zoneEcran: ecran, zoneTitre: titre, zoneMenu: menu, zoneEntete: entete, contexte });
}

// Recharge proprement la page (retour à l'écran de connexion).
function recommencer() {
  location.replace(location.pathname + location.search);
}

// Si la session expire ou si on se déconnecte ailleurs : retour à la connexion.
surChangementConnexion((evenement) => {
  if (evenement === 'SIGNED_OUT') recommencer();
});

// Petit programme de fond (sw.js) : reçoit les alertes même app
// fermée. Il ne garde aucune page en mémoire (pas de cache).
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js', { scope: './', updateViaCache: 'none' })
    .catch((e) => console.error('Alertes : sw.js non enregistré', e));
  // Alerte touchée : le programme de fond demande d'ouvrir une page.
  ecouterProgrammeDeFond();
}

demarrer();
