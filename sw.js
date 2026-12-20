// =============================================================
//  PETIT PROGRAMME DE FOND (« service worker ») — étapes 5.4 et R6
// =============================================================
//  Rôle UNIQUE : recevoir les alertes (notifications), même
//  quand l'app est fermée, et ouvrir la bonne page quand on
//  touche une alerte.
//
//  Il ne garde AUCUNE page en mémoire (pas de cache) : l'app
//  est toujours chargée depuis internet, comme avant. Il n'y a
//  donc aucun risque de rester bloqué sur une ancienne version.
//
//  Le contenu d'une alerte (envoyé chiffré par Supabase) :
//    { "titre": "…", "texte": "…", "lien": "#/taches",
//      "groupe": "…", "id": "<numéro de la notification>",
//      "badge": 2 }
//  - id    : toucher l'alerte passe par « #/notifications/<id> » :
//            l'app la marque lue puis ouvre la bonne page.
//  - badge : nombre affiché sur l'icône de l'app (0 = effacé).
// =============================================================

// Titre affiché si une alerte arrive sans contenu lisible.
const TITRE_PAR_DEFAUT = 'Piret Boomer Family';

// Une adresse demandée par une alerte touchée reste disponible
// quelques secondes pour l'app qui démarre (voir « demande-lien »).
const ATTENTE_LIEN_MS = 60000;

const NUMERO_VALIDE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

let lienEnAttente = null;   // { adresse: '#/…', quand: horodatage }

// Nouvelle version : elle remplace l'ancienne tout de suite.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (evenement) => evenement.waitUntil(self.clients.claim()));

/** Nombre sur l'icône de l'app (si l'appareil le permet). */
async function reglerPastille(nombre) {
  try {
    if (!('setAppBadge' in self.navigator)) return;
    if (nombre > 0) await self.navigator.setAppBadge(nombre);
    else await self.navigator.clearAppBadge();
  } catch (_) { /* l'appareil refuse : sans importance */ }
}

/** Fenêtres de l'app ouvertes (au premier plan ou en arrière-plan). */
async function fenetresDeLApp() {
  const fenetres = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  return fenetres.filter((f) => f.url.startsWith(self.registration.scope));
}

// Une alerte arrive : on l'affiche (l'iPhone exige qu'une alerte
// soit TOUJOURS affichée, sinon il coupe les alertes de l'app).
self.addEventListener('push', (evenement) => {
  let contenu = {};
  try {
    contenu = evenement.data ? evenement.data.json() : {};
  } catch (_) {
    contenu = { texte: evenement.data ? evenement.data.text() : '' };
  }
  const titre = typeof contenu.titre === 'string' && contenu.titre ? contenu.titre : TITRE_PAR_DEFAUT;
  const options = {
    body: typeof contenu.texte === 'string' ? contenu.texte : '',
    icon: 'icones/icone-192.png',
    badge: 'icones/icone-192.png',
    data: {
      lien: typeof contenu.lien === 'string' && contenu.lien.startsWith('#/') ? contenu.lien : '',
      id: typeof contenu.id === 'string' && NUMERO_VALIDE.test(contenu.id) ? contenu.id : '',
    },
  };
  if (typeof contenu.groupe === 'string' && contenu.groupe) options.tag = contenu.groupe;

  const travaux = [self.registration.showNotification(titre, options)];
  if (Number.isInteger(contenu.badge)) travaux.push(reglerPastille(contenu.badge));
  // L'app ouverte met sa cloche à jour tout de suite.
  travaux.push(fenetresDeLApp().then((fenetres) => {
    for (const f of fenetres) f.postMessage({ type: 'notification-recue' });
  }).catch(() => {}));
  evenement.waitUntil(Promise.all(travaux));
});

// On touche une alerte : on ramène l'app devant (ou on l'ouvre)
// sur la page indiquée.
//  - App déjà ouverte (même en arrière-plan) : on lui demande de
//    changer de page elle-même (message « ouvrir »). Changer
//    l'adresse depuis ici ne marche pas toujours sur iPhone.
//  - App fermée : on l'ouvre directement à la bonne adresse ; en
//    plus, l'adresse reste disponible 1 minute si l'iPhone ouvre
//    l'app sur sa page d'accueil (l'app la demande au démarrage).
self.addEventListener('notificationclick', (evenement) => {
  evenement.notification.close();
  const donnees = evenement.notification.data || {};
  const adresse = donnees.id ? `#/notifications/${donnees.id}` : (donnees.lien || '#/');
  evenement.waitUntil((async () => {
    const fenetres = await fenetresDeLApp();
    if (fenetres.length) {
      const fenetre = fenetres[0];
      lienEnAttente = null;
      try { await fenetre.focus(); } catch (_) { /* déjà devant */ }
      fenetre.postMessage({ type: 'ouvrir', adresse });
      return;
    }
    lienEnAttente = { adresse, quand: Date.now() };
    await self.clients.openWindow(new URL(`./${adresse}`, self.registration.scope).href);
  })());
});

// L'app qui démarre demande s'il y a une page à ouvrir.
self.addEventListener('message', (evenement) => {
  if (evenement.data?.type !== 'demande-lien') return;
  const attente = lienEnAttente;
  lienEnAttente = null;
  if (attente && Date.now() - attente.quand < ATTENTE_LIEN_MS && evenement.source) {
    evenement.source.postMessage({ type: 'ouvrir', adresse: attente.adresse });
  }
});
