// =============================================================
//  PETIT PROGRAMME DE FOND (« service worker ») — étape 5.4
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
//    { "titre": "…", "texte": "…", "lien": "#/taches" }
// =============================================================

// Titre affiché si une alerte arrive sans contenu lisible.
const TITRE_PAR_DEFAUT = 'Piret Boomer Family';

// Nouvelle version : elle remplace l'ancienne tout de suite.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (evenement) => evenement.waitUntil(self.clients.claim()));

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
    data: { lien: typeof contenu.lien === 'string' && contenu.lien.startsWith('#/') ? contenu.lien : '' },
  };
  if (typeof contenu.groupe === 'string' && contenu.groupe) options.tag = contenu.groupe;
  evenement.waitUntil(self.registration.showNotification(titre, options));
});

// On touche une alerte : on ouvre l'app (ou on la ramène devant)
// sur la page indiquée.
self.addEventListener('notificationclick', (evenement) => {
  evenement.notification.close();
  const adresse = new URL(`./${evenement.notification.data?.lien || ''}`, self.registration.scope).href;
  evenement.waitUntil((async () => {
    const fenetres = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const fenetre of fenetres) {
      if (!fenetre.url.startsWith(self.registration.scope)) continue;
      await fenetre.focus();
      if (fenetre.url !== adresse && 'navigate' in fenetre) {
        try { await fenetre.navigate(adresse); } catch (_) { /* l'app reste où elle est */ }
      }
      return;
    }
    await self.clients.openWindow(adresse);
  })());
});
