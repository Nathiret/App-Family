// =============================================================
//  NOTIFICATIONS 🔔 (refonte R6)
// =============================================================
//  - Panneau qui glisse depuis la DROITE quand on touche la cloche
//    (le menu ☰ vient de la gauche) : historique des alertes des
//    30 derniers jours, groupé par jour ; non lues en gras avec un
//    point rouge ; toucher = ouvre la bonne page et la marque lue ;
//    glisser à gauche = Supprimer ; « Tout marquer comme lu ».
//  - Pastille rouge sur la cloche et nombre sur l'icône de l'app :
//    notifications NOUVELLES (ni vues ni lues). Ouvrir le panneau
//    les marque « vues » : pastille et nombre disparaissent, le gras
//    reste.
//  - Fermer : toucher le voile, glisser le panneau vers la droite,
//    ✕ ou touche Échap.
//
//  Les notifications sont écrites par la base (script
//  supabase/10-notifications.sql) ; l'app ne peut que les lire, les
//  marquer et les supprimer. Chacun ne voit que les siennes.
// =============================================================

import { h, vider, message, icone } from './ui.js';
import { ligneGlissable, fermerLigneOuverte } from './glisser.js';

// ---------- Réglages ----------------------------------------------
const NOMBRE_MAX = 300;                // notifications chargées au plus
const PASTILLE_MAX = 9;                // au-delà : « 9+ »
const ICONE_PAR_DEFAUT = '🔔';
const LIEN_REGLAGES = '#/compte/alertes';
const TEXTE_REGLAGES = '🔔 Réglages des alertes';
const DISTANCE_FERMETURE = 70;         // glissé vers la droite (px) pour fermer

const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet',
  'août', 'septembre', 'octobre', 'novembre', 'décembre'];

const ADRESSE_VALIDE = /^#\/[A-Za-z0-9/_-]{0,200}$/;
const NUMERO_VALIDE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// ---------- État ---------------------------------------------------
let supabase = null;
let moi = null;
let pastille = null;       // pastille rouge de la cloche
let panneau = null;
let zoneListe = null;
let boutonToutLire = null;
let liste = [];            // notifications chargées
let ouvert = false;
let minuterie = null;
const adressesOuvertes = new Set();   // « #/notifications/<id> » déjà traitées

// ---------- Outils -------------------------------------------------
const deuxChiffres = (n) => String(n).padStart(2, '0');
const cleJour = (d) => `${d.getFullYear()}-${deuxChiffres(d.getMonth() + 1)}-${deuxChiffres(d.getDate())}`;

function titreJour(d) {
  const aujourdhui = new Date();
  const hier = new Date(aujourdhui.getFullYear(), aujourdhui.getMonth(), aujourdhui.getDate() - 1);
  if (cleJour(d) === cleJour(aujourdhui)) return 'Aujourd’hui';
  if (cleJour(d) === cleJour(hier)) return 'Hier';
  const jour = d.getDate() === 1 ? '1er' : String(d.getDate());
  const annee = d.getFullYear() !== aujourdhui.getFullYear() ? ` ${d.getFullYear()}` : '';
  const nom = JOURS[d.getDay()];
  return `${nom[0].toUpperCase()}${nom.slice(1)} ${jour}\u00A0${MOIS[d.getMonth()]}${annee}`;
}

/** Sépare l'icône du début du titre (« 🩺 Dentiste » → 🩺 + Dentiste). */
function separerIcone(titre) {
  const m = /^([\p{Extended_Pictographic}\u2600-\u27BF][\uFE0F\u200D\p{Extended_Pictographic}\p{Emoji_Modifier}]*)\s+(.+)$/su.exec(titre || '');
  return m ? { icone: m[1], texte: m[2] } : { icone: ICONE_PAR_DEFAUT, texte: titre || '' };
}

const estNouvelle = (n) => !n.vue_le && !n.lue_le;

/** Nombre sur l'icône de l'app (iPhone : réglage « Pastilles »). */
async function reglerIconeApp(nombre) {
  try {
    if (!('setAppBadge' in navigator)) return;
    if (nombre > 0) await navigator.setAppBadge(nombre);
    else await navigator.clearAppBadge();
  } catch (_) { /* l'appareil refuse : sans importance */ }
}

function afficherPastille(nombre) {
  if (!pastille) return;
  pastille.textContent = nombre > PASTILLE_MAX ? `${PASTILLE_MAX}+` : String(nombre);
  pastille.hidden = nombre <= 0;
  pastille.closest('button')?.setAttribute('aria-label',
    nombre > 0 ? `Notifications : ${nombre} nouvelle${nombre > 1 ? 's' : ''}` : 'Notifications');
}

// ---------- Pastille de la cloche ---------------------------------
/** Relit le nombre de notifications nouvelles (pastille + icône de l'app). */
export async function majCloche() {
  if (!supabase) return;
  if (ouvert) {
    // Panneau ouvert : tout ce qui arrive est vu tout de suite.
    await recharger();
    return;
  }
  const { count, error } = await supabase
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .is('vue_le', null)
    .is('lue_le', null);
  if (error) { console.warn('Notifications : nombre indisponible', error.message); return; }
  afficherPastille(count || 0);
  reglerIconeApp(count || 0);
}

function majPlusTard() {
  clearTimeout(minuterie);
  minuterie = setTimeout(majCloche, 300);
}

// ---------- Ouvrir une page demandée par une alerte ---------------
/** Note qu'une adresse « #/notifications/<id> » a été traitée. */
export function noterOuverte(adresse) {
  adressesOuvertes.add(adresse);
}

/** Va à une adresse demandée par le programme de fond (sw.js). */
export function ouvrirAdresse(adresse) {
  if (typeof adresse !== 'string' || !ADRESSE_VALIDE.test(adresse)) return;
  if (adressesOuvertes.has(adresse)) return;
  fermerNotifications();
  if (location.hash !== adresse) location.hash = adresse;
}

/**
 * Marque une notification lue et renvoie la page à ouvrir
 * (null si elle n'existe plus).
 */
export async function lireNotification(id) {
  if (!supabase || !NUMERO_VALIDE.test(id || '')) return null;
  const { data, error } = await supabase
    .from('notifications')
    .update({ lue_le: new Date().toISOString() })
    .eq('id', id)
    .select('lien')
    .maybeSingle();
  if (error) throw error;
  majPlusTard();
  return data && ADRESSE_VALIDE.test(data.lien) ? data.lien : null;
}

// ---------- Le panneau --------------------------------------------
export async function ouvrirNotifications() {
  if (!panneau) return;
  document.body.classList.remove('menu-ouvert');
  document.querySelector('.tiroir')?.setAttribute('aria-hidden', 'true');
  ouvert = true;
  document.body.classList.add('notif-ouvert');
  panneau.setAttribute('aria-hidden', 'false');
  panneau.scrollTop = 0;
  zoneListe.scrollTop = 0;
  if (!liste.length) {
    vider(zoneListe);
    zoneListe.append(h('p', { class: 'notif-chargement' }, 'Chargement…'));
  }
  await recharger();
}

export function fermerNotifications() {
  if (!panneau || !ouvert) return;
  ouvert = false;
  fermerLigneOuverte();
  document.body.classList.remove('notif-ouvert');
  panneau.setAttribute('aria-hidden', 'true');
  panneau.style.transform = '';
}

/** Recharge la liste et marque tout comme « vu » (panneau ouvert). */
async function recharger() {
  const { data, error } = await supabase
    .from('notifications')
    .select('id, genre, titre, texte, lien, cree_le, vue_le, lue_le')
    .order('cree_le', { ascending: false })
    .limit(NOMBRE_MAX);
  if (error) {
    vider(zoneListe);
    zoneListe.append(h('p', { class: 'notif-chargement' }, 'Notifications indisponibles. Vérifie ta connexion.'));
    return;
  }
  liste = data || [];
  dessiner();
  if (!ouvert) return;
  // Vues : la pastille et le nombre sur l'icône s'effacent.
  afficherPastille(0);
  reglerIconeApp(0);
  if (liste.some(estNouvelle)) {
    const maintenant = new Date().toISOString();
    for (const n of liste) if (!n.vue_le) n.vue_le = maintenant;
    const { error: e } = await supabase
      .from('notifications')
      .update({ vue_le: maintenant })
      .is('vue_le', null);
    if (e) console.warn('Notifications : « vues » non enregistrées', e.message);
  }
}

function dessiner() {
  fermerLigneOuverte();
  vider(zoneListe);
  boutonToutLire.hidden = !liste.some((n) => !n.lue_le);

  if (!liste.length) {
    zoneListe.append(
      h('div', { class: 'notif-vide' },
        h('span', { class: 'notif-vide-icone', 'aria-hidden': 'true' }, icone('cloche', 34)),
        h('p', { class: 'notif-vide-titre' }, 'Aucune notification'),
        h('p', { class: 'petit' }, 'Les alertes des 30\u00A0derniers jours apparaîtront ici.'))
    );
  } else {
    let jour = null;
    let ul = null;
    for (const n of liste) {
      const d = new Date(n.cree_le);
      if (cleJour(d) !== jour) {
        jour = cleJour(d);
        ul = h('ul', { class: 'glisse-liste notif-liste' });
        zoneListe.append(h('section', { class: 'notif-jour' },
          h('h3', { class: 'notif-jour-titre' }, titreJour(d)), ul));
      }
      ul.append(ligneNotification(n, d));
    }
  }
  zoneListe.append(h('a', { class: 'notif-reglages', href: LIEN_REGLAGES, onclick: fermerNotifications },
    h('span', {}, TEXTE_REGLAGES), icone('chevron', 18)));
}

function ligneNotification(n, d) {
  const { icone: emoji, texte: titre } = separerIcone(n.titre);
  const heure = `${deuxChiffres(d.getHours())}:${deuxChiffres(d.getMinutes())}`;
  return ligneGlissable({
    classe: n.lue_le ? 'notif-ligne' : 'notif-ligne notif-non-lue',
    contenu: [
      h('span', { class: 'notif-icone', 'aria-hidden': 'true' }, emoji),
      h('span', { class: 'notif-corps' },
        h('span', { class: 'notif-titre' }, titre),
        n.texte ? h('span', { class: 'notif-texte' }, n.texte) : null),
      h('span', { class: 'notif-droite' },
        h('span', { class: 'notif-heure' }, heure),
        n.lue_le ? null : h('span', { class: 'notif-point', 'aria-label': 'Non lue' })),
    ],
    actions: [{ texte: 'Supprimer', classe: 'supprimer', onclick: () => supprimer(n) }],
    onAppui: () => toucher(n),
  });
}

function toucher(n) {
  if (!n.lue_le) {
    n.lue_le = new Date().toISOString();
    supabase.from('notifications').update({ lue_le: n.lue_le }).eq('id', n.id)
      .then(({ error }) => { if (error) console.warn('Notifications : « lue » non enregistrée', error.message); });
  }
  fermerNotifications();
  dessiner();
  if (ADRESSE_VALIDE.test(n.lien) && location.hash !== n.lien) location.hash = n.lien;
}

async function supprimer(n) {
  liste = liste.filter((x) => x.id !== n.id);
  dessiner();
  const { error } = await supabase.from('notifications').delete().eq('id', n.id);
  if (error) {
    message('Suppression impossible. Vérifie ta connexion.', 'erreur');
    await recharger();
  }
}

async function toutLire() {
  const maintenant = new Date().toISOString();
  for (const n of liste) if (!n.lue_le) n.lue_le = maintenant;
  dessiner();
  const { error } = await supabase.from('notifications').update({ lue_le: maintenant }).is('lue_le', null);
  if (error) {
    message('Impossible de tout marquer comme lu. Vérifie ta connexion.', 'erreur');
    await recharger();
  }
}

// Glisser le panneau vers la droite pour le fermer (sauf si une
// ligne est ouverte : le geste la referme d'abord).
function activerGlisserPourFermer() {
  let depart = null;
  let horizontal = null;
  panneau.addEventListener('pointerdown', (ev) => {
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    if (panneau.querySelector('.glisse-ligne.ouvert')) { depart = null; return; }
    depart = { x: ev.clientX, y: ev.clientY };
    horizontal = null;
  });
  panneau.addEventListener('pointermove', (ev) => {
    if (!depart) return;
    const dx = ev.clientX - depart.x;
    const dy = ev.clientY - depart.y;
    if (horizontal === null) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      horizontal = dx > 0 && Math.abs(dx) > Math.abs(dy);
      if (!horizontal) { depart = null; return; }
      panneau.classList.add('glisse');
    }
    panneau.style.transform = `translateX(${Math.max(0, dx)}px)`;
  });
  const fin = (ev) => {
    if (!depart) return;
    const dx = ev.clientX - depart.x;
    if (horizontal) {
      panneau.classList.remove('glisse');
      if (dx > DISTANCE_FERMETURE) fermerNotifications();
      else panneau.style.transform = '';
    }
    depart = null;
    horizontal = null;
  };
  panneau.addEventListener('pointerup', fin);
  panneau.addEventListener('pointercancel', fin);
}

// ---------- Démarrage ---------------------------------------------
/**
 * À appeler une fois l'app affichée.
 *  - client   : connexion Supabase
 *  - user_id  : personne connectée
 *  - cloche   : bouton de la cloche (dans l'en-tête)
 *  - racine   : où placer le panneau
 */
export function demarrerNotifications({ client, userId, cloche, racine }) {
  supabase = client;
  moi = userId;

  cloche.classList.add('cloche');
  pastille = h('span', { class: 'cloche-pastille', 'aria-hidden': 'true', hidden: true }, '');
  cloche.append(pastille);
  cloche.addEventListener('click', () => (ouvert ? fermerNotifications() : ouvrirNotifications()));

  boutonToutLire = h('button', { type: 'button', class: 'notif-tout-lire', onclick: toutLire }, 'Tout marquer comme lu');
  zoneListe = h('div', { class: 'notif-contenu' });
  panneau = h('aside', { class: 'panneau-notif', 'aria-hidden': 'true', 'aria-label': 'Notifications' },
    h('div', { class: 'notif-entete' },
      h('h2', { class: 'notif-titre-panneau' }, 'Notifications'),
      h('button', { type: 'button', class: 'notif-fermer', 'aria-label': 'Fermer', onclick: fermerNotifications }, '✕')),
    h('div', { class: 'notif-barre' }, boutonToutLire),
    zoneListe);
  racine.append(panneau);
  activerGlisserPourFermer();

  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') fermerNotifications(); });
  window.addEventListener('hashchange', () => { if (ouvert) fermerNotifications(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') majCloche();
  });

  // Synchro en direct : une alerte arrive, une notification est lue
  // sur un autre appareil…
  supabase.channel('notifications-cloche')
    .on('postgres_changes',
      { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${moi}` },
      majPlusTard)
    .subscribe();

  majCloche();
}

/** Messages du programme de fond (sw.js). */
export function ecouterProgrammeDeFond() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.addEventListener('message', (ev) => {
    const d = ev.data || {};
    if (d.type === 'ouvrir') ouvrirAdresse(d.adresse);
    else if (d.type === 'notification-recue') majPlusTard();
  });
  try { navigator.serviceWorker.startMessages(); } catch (_) { /* ancien navigateur */ }
  // App ouverte en touchant une alerte : y a-t-il une page à ouvrir ?
  navigator.serviceWorker.ready
    .then((reg) => reg.active?.postMessage({ type: 'demande-lien' }))
    .catch(() => {});
}
