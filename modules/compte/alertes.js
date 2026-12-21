// =============================================================
//  ALERTES (notifications) — étape 5.4
// =============================================================
//  Page « Mon compte › 🔔 Alertes ».   Adresse : #/compte/alertes
//
//  - « Activer les alertes » : l'iPhone demande l'autorisation,
//    puis ce téléphone est inscrit (table abonnements_push, via la
//    fonction abonnement_push_enregistrer de 05c-alertes.sql).
//  - « Envoyer une alerte test » : la fonction serveur alerte-test
//    envoie une alerte à CE téléphone seulement.
//  - « Désactiver sur ce téléphone » : il est retiré de la liste.
//  - « Mes appareils » : là où mes alertes arrivent.
//  - « Mes alertes » : quelles alertes je reçois, à quelle heure,
//    le week-end, titres ou seulement le nombre (table
//    reglages_alertes, script 05d-alertes-reglages.sql). Valable
//    pour tous mes appareils ; chaque changement est enregistré
//    tout de suite.
//
//  Sur iPhone, les alertes ne fonctionnent que dans l'app
//  installée sur l'écran d'accueil (pas dans Safari).
//
//  Les alertes sont envoyées toutes les 5 minutes, à l'heure de
//  Bruxelles, par la fonction serveur « alertes-envoi » (étape 5.5).
//  « ⏰ Rappel de tâche » (colonne rappel_tache_actif) : script
//  11-rappels-taches.sql (refonte R7).
//  « 🥫 Bientôt périmé » (colonne perime_actif, éteint par défaut) :
//  script 12b-stocks-alerte.sql (étape 7.1d) ; la ligne n'est
//  montrée que si le module Stock / Placards est actif.
//
//  Les textes affichés sont écrits directement ici : pour en
//  changer un, cherche la phrase dans ce fichier et modifie-la.
// =============================================================

import { h, vider } from '../../core/ui.js';
import { VAPID_CLE_PUBLIQUE } from '../../core/config.js';

// Temps d'attente maximum du petit programme de fond (sw.js).
const ATTENTE_MAX_MS = 10000;

// ---------- Réglages de départ (mêmes valeurs que 05d-alertes-reglages.sql)
const DEFAUTS = {
  resume_actif: true, confie_actif: true, veille_actif: true, rappel_actif: true, rappel_tache_actif: true,
  perime_actif: false,
  heure_resume: '07:30', heure_veille: '20:00', weekend: false, afficher_titres: true,
};
const COLONNES_REGLAGES = Object.keys(DEFAUTS).join(', ');

/** Heures proposées, par pas de 15 minutes : de 'HH:MM' à 'HH:MM'. */
function heuresEntre(debut, fin) {
  const liste = [];
  const [h0, m0] = debut.split(':').map(Number);
  const [h1, m1] = fin.split(':').map(Number);
  for (let t = h0 * 60 + m0; t <= h1 * 60 + m1; t += 15) {
    liste.push(`${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`);
  }
  return liste;
}
// Doivent rester dans les limites de la base (05d : résumé 04:00-11:45, veille 15:00-22:45).
const HEURES_RESUME = heuresEntre('04:00', '11:45');
const HEURES_VEILLE = heuresEntre('15:00', '22:45');

// ---------- Ce que sait faire cet appareil -------------------------
const ua = navigator.userAgent;
const EST_IPAD = /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
const EST_IOS = EST_IPAD || /iPhone|iPod/.test(ua);
const EST_MOBILE = EST_IOS || /Android/.test(ua);
const ICI = EST_MOBILE ? 'ce téléphone' : 'cet ordinateur';
const ICI_MAJ = EST_MOBILE ? 'Ce téléphone' : 'Cet ordinateur';

function estInstallee() {
  return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
}
function alertesPossibles() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

/** Nom court de l'appareil, enregistré avec l'inscription. */
function nomAppareil() {
  if (EST_IPAD) return 'iPad';
  if (/iPhone|iPod/.test(ua)) return 'iPhone';
  if (/Android/.test(ua)) return 'Android';
  const nav = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'navigateur';
  const systeme = /Windows/.test(ua) ? 'Windows' : /Macintosh/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Ordinateur';
  return `${systeme} · ${nav}`;
}

// ---------- Outils -------------------------------------------------
function versB64(tampon) {
  let t = '';
  for (const o of new Uint8Array(tampon)) t += String.fromCharCode(o);
  return btoa(t).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
function deB64(texte) {
  const b = texte.replaceAll('-', '+').replaceAll('_', '/').padEnd(Math.ceil(texte.length / 4) * 4, '=');
  return Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
}

/** Ajoute des éléments en ignorant les vides (jamais « null » affiché). */
function ajouter(zone, ...elements) {
  zone.append(...elements.filter((e) => e !== null && e !== undefined && e !== false));
}

const deux = (n) => String(n).padStart(2, '0');

/** « à l'instant », « aujourd'hui à 17:42 », « hier à 08:10 », « le lun. 14 déc. à 09:00 » */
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

/** Le petit programme de fond (sw.js), prêt à l'emploi. */
async function programmeDeFond() {
  if (!(await navigator.serviceWorker.getRegistration('./'))) {
    await navigator.serviceWorker.register('sw.js', { scope: './', updateViaCache: 'none' });
  }
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise((_, refus) => setTimeout(() => refus(new Error('Le programme des alertes ne démarre pas. Ferme l’app et rouvre-la.')), ATTENTE_MAX_MS)),
  ]);
}

/** L'inscription de cet appareil chez Apple/Google (ou null). */
async function inscriptionIci() {
  const reg = await navigator.serviceWorker.getRegistration('./');
  return reg ? reg.pushManager.getSubscription() : null;
}

/** Vrai si l'inscription a été faite avec la clé d'envoi actuelle. */
function memeCle(inscription) {
  const cle = inscription.options && inscription.options.applicationServerKey;
  if (!cle) return true;
  const a = new Uint8Array(cle);
  const b = deB64(VAPID_CLE_PUBLIQUE);
  return a.length === b.length && a.every((o, i) => o === b[i]);
}

/** Message d'erreur lisible renvoyé par la fonction serveur. */
async function texteErreurFonction(erreur) {
  try {
    const corps = await erreur.context.json();
    if (corps && typeof corps.erreur === 'string') return { texte: corps.erreur, statut: erreur.context.status };
  } catch (_) { /* pas de réponse lisible */ }
  return { texte: 'Envoi impossible. Vérifie ta connexion internet.', statut: 0 };
}

function chargerStyle() {
  if (document.querySelector('link[data-module="compte"]')) return;
  document.head.append(h('link', { rel: 'stylesheet', href: 'modules/compte/style.css', 'data-module': 'compte' }));
}

let nettoyagePrecedent = null;


export async function afficherAlertes(zone, contexte) {
  chargerStyle();
  if (nettoyagePrecedent) nettoyagePrecedent();
  const { supabase, message } = contexte;
  const moi = contexte.utilisateur.id;
  const stockActif = (contexte.modules || []).some((m) => m.id === 'stocks');

  let appareils = [];          // mes inscriptions (toutes)
  let endpointIci = null;      // l'adresse d'envoi de cet appareil, si inscrite chez Apple
  let occupe = false;
  let reglages = { ...DEFAUTS };   // mes réglages d'alertes
  let reglagesOk = true;           // faux si la base ne les a pas donnés

  const zoneIci = h('section', { class: 'carte al-carte' });
  const zoneReglages = h('div', {});
  const zoneAppareils = h('div', {});
  const zoneBas = h('div', {});

  zone.append(h('div', { class: 'al' },
    h('a', { class: 'al-retour', href: '#/compte' }, '‹ Mon compte'),
    h('h2', { class: 'al-titre-page' }, 'Alertes'),
    zoneIci, zoneReglages, zoneAppareils, zoneBas));

  const actifIci = () => !!endpointIci && appareils.some((a) => a.endpoint === endpointIci);

  // ---------- Dessin -------------------------------------------
  function etat(icone, texte, classe = '') {
    return h('p', { class: `al-etat ${classe}`.trim() },
      h('span', { class: 'al-etat-icone', 'aria-hidden': 'true' }, icone), texte);
  }

  function dessiner() {
    vider(zoneIci);
    vider(zoneAppareils);
    vider(zoneBas);

    // 1) Appareil qui ne peut pas recevoir d'alertes
    if (EST_IOS && !estInstallee()) {
      ajouter(zoneIci,
        etat('📲', 'À ouvrir depuis l’écran d’accueil'),
        h('p', { class: 'al-texte' },
          'Sur iPhone, les alertes ne fonctionnent que dans l’app installée sur l’écran d’accueil, pas dans Safari.'),
        h('ol', { class: 'al-etapes' },
          h('li', {}, 'Ferme Safari.'),
          h('li', {}, 'Ouvre l’app « Famille » depuis l’écran d’accueil.'),
          h('li', {}, 'Reviens ici : Mon compte › Alertes.')),
        h('p', { class: 'petit al-note' },
          'Pas encore d’icône ? Dans Safari : bouton Partager › « Sur l’écran d’accueil ».'));
    } else if (!alertesPossibles()) {
      ajouter(zoneIci,
        etat('🚫', 'Alertes impossibles ici'),
        h('p', { class: 'al-texte' }, 'Ce navigateur ne permet pas de recevoir les alertes de l’app.'));

    // 2) Alertes bloquées dans les réglages
    } else if (Notification.permission === 'denied') {
      ajouter(zoneIci,
        etat('🔕', 'Alertes bloquées', 'bloque'),
        h('p', { class: 'al-texte' },
          `Les alertes de l’app ont été refusées sur ${ICI}. Pour les débloquer :`),
        EST_IOS
          ? h('p', { class: 'al-chemin' }, 'Réglages › Notifications › Famille › Autoriser les notifications')
          : h('p', { class: 'al-chemin' }, 'Cadenas à gauche de l’adresse › Notifications › Autoriser'),
        h('p', { class: 'petit al-note' }, 'Puis reviens ici et touche « Activer les alertes ».'));

    // 3) Pas encore activées ici
    } else if (!actifIci()) {
      ajouter(zoneIci,
        etat('🔔', `Pas activées sur ${ICI}`),
        h('p', { class: 'al-texte' },
          'Les alertes arrivent même quand l’app est fermée, comme un message.'),
        h('button', {
          type: 'button', class: 'bouton principal large al-bouton', disabled: occupe, onclick: activer,
        }, occupe ? 'Activation…' : 'Activer les alertes'),
        EST_IOS
          ? h('p', { class: 'petit al-note' }, 'L’iPhone va te demander l’autorisation : touche « Autoriser ».')
          : null);

    // 4) Activées ici
    } else {
      ajouter(zoneIci,
        etat('✅', `Activées sur ${ICI}`, 'actif'),
        h('button', {
          type: 'button', class: 'bouton principal large al-bouton', disabled: occupe, onclick: tester,
        }, occupe ? 'Envoi…' : 'Envoyer une alerte test'),
        h('p', { class: 'petit al-note' },
          'Sur l’écran verrouillé, les alertes restent courtes : jamais de notes.'));
      zoneBas.append(h('button', {
        type: 'button', class: 'bouton discret large al-desactiver', disabled: occupe, onclick: desactiver,
      }, `Désactiver sur ${ICI}`));
    }

    // Mes appareils (seulement s'il y en a)
    if (appareils.length) {
      zoneAppareils.append(h('section', { class: 'carte al-carte al-appareils' },
        h('h3', { class: 'al-sous-titre' }, 'Mes appareils'),
        h('ul', { class: 'al-liste' }, ...appareils.map(ligneAppareil))));
    }
  }

  function ligneAppareil(a) {
    const ici = a.endpoint === endpointIci;
    const mobile = /iPhone|iPad|Android/.test(a.appareil);
    return h('li', { class: 'al-ligne' },
      h('span', { class: 'al-ligne-icone', 'aria-hidden': 'true' }, mobile ? '📱' : '💻'),
      h('span', { class: 'al-ligne-texte' },
        h('span', { class: 'al-ligne-nom' },
          a.appareil || 'Appareil',
          ici ? h('span', { class: 'al-badge' }, ICI_MAJ) : null),
        h('span', { class: 'al-ligne-detail' },
          a.derniere_alerte ? `Dernière alerte ${quand(a.derniere_alerte)}` : `Activées ${quand(a.cree_le)}`)),
      ici ? null : h('button', {
        type: 'button', class: 'al-retirer', disabled: occupe, onclick: () => retirer(a),
      }, 'Retirer'));
  }

  // ---------- Mes alertes (réglages) ---------------------------
  /** Interrupteur « on / off » (dessiné en CSS). */
  function interrupteur(actif, libelle, auChangement) {
    return h('button', {
      type: 'button', class: `al-interrupteur${actif ? ' actif' : ''}`,
      role: 'switch', 'aria-checked': actif ? 'true' : 'false', 'aria-label': libelle,
      onclick: () => auChangement(!actif),
    });
  }

  /** Une alerte : icône, nom, explication, interrupteur et (si activée) l'heure. */
  function ligneReglage({ icone, nom, detail, cle, cleHeure, heures }) {
    const actif = reglages[cle];
    return h('div', { class: 'al-reglage' },
      h('div', { class: 'al-reglage-tete' },
        h('span', { class: 'al-ligne-icone', 'aria-hidden': 'true' }, icone),
        h('span', { class: 'al-ligne-texte' },
          h('span', { class: 'al-reglage-nom' }, nom),
          h('span', { class: 'al-ligne-detail' }, detail)),
        interrupteur(actif, nom, (v) => enregistrer({ [cle]: v }))),
      actif && cleHeure
        ? h('div', { class: 'al-heure' },
            h('span', {}, 'Heure'),
            h('select', {
              class: 'al-select-heure', 'aria-label': `Heure : ${nom}`,
              onchange: (ev) => enregistrer({ [cleHeure]: ev.target.value }),
            }, heures.map((t) => h('option', { value: t, selected: t === reglages[cleHeure] }, t))))
        : null);
  }

  function dessinerReglages() {
    vider(zoneReglages);
    if (!reglagesOk) {
      ajouter(zoneReglages, h('section', { class: 'carte al-carte' },
        h('h3', { class: 'al-sous-titre' }, 'Mes alertes'),
        h('p', { class: 'al-texte' }, 'Réglages indisponibles pour le moment. Vérifie ta connexion internet puis reviens ici.')));
      return;
    }
    const titres = reglages.afficher_titres;
    ajouter(zoneReglages,
      h('section', { class: 'carte al-carte al-reglages' },
        h('h3', { class: 'al-sous-titre' }, 'Mes alertes'),
        h('p', { class: 'petit al-sous-note' }, 'Valable pour tous tes appareils. Heures de Bruxelles.'),
        ligneReglage({
          icone: '☀️', nom: 'Résumé du matin', cle: 'resume_actif', cleHeure: 'heure_resume', heures: HEURES_RESUME,
          detail: 'Tâches du jour et en retard, événements du jour. Rien à dire = pas d’alerte.',
        }),
        ligneReglage({
          icone: '👉', nom: 'Tâche confiée', cle: 'confie_actif',
          detail: 'Tout de suite, quand quelqu’un te confie une tâche.',
        }),
        ligneReglage({
          icone: '❗', nom: 'Veille au soir', cle: 'veille_actif', cleHeure: 'heure_veille', heures: HEURES_VEILLE,
          detail: 'Tâches importantes du lendemain.',
        }),
        ligneReglage({
          icone: '📅', nom: 'Rappel d’événement', cle: 'rappel_actif',
          detail: 'Avant un événement, si tu as choisi un rappel dessus (15 min, 1 h ou la veille).',
        }),
        ligneReglage({
          icone: '⏰', nom: 'Rappel de tâche', cle: 'rappel_tache_actif',
          detail: 'À l’heure choisie sur une tâche (le jour même, la veille…). Coupé\u00a0: les tâches importantes restent dans la veille au soir.',
        }),
        // (seulement si le module Stock / Placards est actif)
        stockActif
          ? ligneReglage({
            icone: '🥫', nom: 'Bientôt périmé', cle: 'perime_actif',
            detail: reglages.resume_actif || !reglages.perime_actif
              ? 'Une ligne dans le résumé du matin\u00a0: produits du stock qui périment dans 7\u00a0jours ou moins.'
              : 'Une ligne dans le résumé du matin… qui est coupé\u00a0: allume-le pour la recevoir.',
          })
          : null),
      h('section', { class: 'carte al-carte al-reglages' },
        h('div', { class: 'al-reglage' },
          h('div', { class: 'al-reglage-tete' },
            h('span', { class: 'al-ligne-icone', 'aria-hidden': 'true' }, '🗓️'),
            h('span', { class: 'al-ligne-texte' },
              h('span', { class: 'al-reglage-nom' }, 'Aussi le week-end'),
              h('span', { class: 'al-ligne-detail' },
                'Résumé et veille pour le samedi et le dimanche. Les rappels et les tâches confiées partent toujours.')),
            interrupteur(reglages.weekend, 'Aussi le week-end', (v) => enregistrer({ weekend: v })))),
        h('div', { class: 'al-reglage' },
          h('div', { class: 'al-reglage-nom al-reglage-seul' }, 'Sur l’écran verrouillé'),
          h('div', { class: 'al-segments', role: 'group', 'aria-label': 'Sur l’écran verrouillé' },
            [[true, 'Afficher les titres'], [false, 'Seulement le nombre']].map(([valeur, texte]) => h('button', {
              type: 'button', class: `al-segment${titres === valeur ? ' actif' : ''}`,
              'aria-pressed': titres === valeur ? 'true' : 'false',
              onclick: () => { if (titres !== valeur) enregistrer({ afficher_titres: valeur }); },
            }, texte))),
          h('p', { class: 'petit al-note-segments' },
            titres
              ? 'Les titres s’affichent (ex. « ❗ Appeler la crèche »). Les notes ne s’affichent jamais.'
              : 'Seulement des nombres (ex. « 2 tâches aujourd’hui · 1 événement »). Rien de lisible sur l’écran verrouillé.'))));
  }

  /** Enregistre tout de suite ; en cas d'échec, on revient à l'état d'avant. */
  async function enregistrer(changement) {
    const avant = { ...reglages };
    Object.assign(reglages, changement);
    dessinerReglages();
    const { error } = await supabase.from('reglages_alertes')
      .upsert({ user_id: moi, ...changement }, { onConflict: 'user_id' });
    if (error) {
      console.error('Alertes : réglage non enregistré', error);
      reglages = avant;
      dessinerReglages();
      message(`Réglage non enregistré : ${error.message}`, 'erreur');
    }
  }

  // ---------- Lecture ------------------------------------------
  async function charger() {
    // Mes réglages (si la base ne répond pas : on le dit, sans bloquer le reste).
    const lecture = await supabase.from('reglages_alertes')
      .select(COLONNES_REGLAGES).eq('user_id', moi).maybeSingle();
    reglagesOk = !lecture.error;
    if (lecture.error) console.error('Alertes : réglages illisibles', lecture.error);
    else if (lecture.data) {
      reglages = { ...DEFAUTS, ...lecture.data };
      reglages.heure_resume = String(reglages.heure_resume).slice(0, 5);
      reglages.heure_veille = String(reglages.heure_veille).slice(0, 5);
    }

    const { data, error } = await supabase.from('abonnements_push')
      .select('id, endpoint, appareil, derniere_alerte, cree_le')
      .eq('user_id', moi)
      .order('cree_le', { ascending: false });
    if (error) throw error;
    appareils = data || [];
    let inscription = null;
    if (alertesPossibles()) {
      try { inscription = await inscriptionIci(); } catch (_) { inscription = null; }
    }
    endpointIci = inscription ? inscription.endpoint : null;
    // L'appareil de cet écran en premier.
    appareils.sort((a, b) => (b.endpoint === endpointIci) - (a.endpoint === endpointIci));
  }

  async function recharger() {
    try {
      await charger();
    } catch (e) {
      message(e.message, 'erreur');
    }
    dessiner();
    dessinerReglages();
  }

  // ---------- Actions ------------------------------------------
  async function activer() {
    if (occupe) return;
    occupe = true;
    dessiner();
    try {
      // L'autorisation doit être demandée tout de suite après l'appui.
      const autorisation = await Notification.requestPermission();
      if (autorisation !== 'granted') {
        message(autorisation === 'denied' ? 'Alertes refusées.' : 'Il faut toucher « Autoriser ».', 'erreur');
        return;
      }
      const reg = await programmeDeFond();
      let inscription = await reg.pushManager.getSubscription();
      if (inscription && !memeCle(inscription)) {
        await inscription.unsubscribe();
        inscription = null;
      }
      if (!inscription) {
        inscription = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: deB64(VAPID_CLE_PUBLIQUE),
        });
      }
      const { error } = await supabase.rpc('abonnement_push_enregistrer', {
        p_endpoint: inscription.endpoint,
        p_p256dh: versB64(inscription.getKey('p256dh')),
        p_auth: versB64(inscription.getKey('auth')),
        p_appareil: nomAppareil(),
      });
      if (error) throw error;
      message('Alertes activées ✅', 'succes');
    } catch (e) {
      console.error('Alertes : activation impossible', e);
      message(`Activation impossible : ${e.message}`, 'erreur');
    } finally {
      occupe = false;
      await recharger();
    }
  }

  async function tester() {
    if (occupe || !endpointIci) return;
    occupe = true;
    dessiner();
    try {
      const { error } = await supabase.functions.invoke('alerte-test', { body: { endpoint: endpointIci } });
      if (error) {
        const { texte } = await texteErreurFonction(error);
        message(texte, 'erreur');
      } else {
        message('Alerte envoyée ✅ Elle arrive dans quelques secondes.', 'succes');
      }
    } catch (e) {
      message('Envoi impossible. Vérifie ta connexion internet.', 'erreur');
    } finally {
      occupe = false;
      await recharger();
    }
  }

  async function desactiver() {
    if (occupe || !endpointIci) return;
    if (!confirm(`Désactiver les alertes sur ${ICI} ?\n\n${ICI_MAJ} ne recevra plus aucune alerte. Tu pourras les réactiver à tout moment.`)) return;
    occupe = true;
    dessiner();
    try {
      const { error } = await supabase.from('abonnements_push').delete().eq('endpoint', endpointIci);
      if (error) throw error;
      const inscription = await inscriptionIci();
      if (inscription) await inscription.unsubscribe();
      message('Alertes désactivées', 'succes');
    } catch (e) {
      message(e.message, 'erreur');
    } finally {
      occupe = false;
      await recharger();
    }
  }

  async function retirer(appareil) {
    if (occupe) return;
    if (!confirm(`Retirer « ${appareil.appareil || 'Appareil'} » ?\n\nCet appareil ne recevra plus tes alertes. Pour les y remettre, il faudra les réactiver depuis cet appareil.`)) return;
    occupe = true;
    dessiner();
    const { error } = await supabase.from('abonnements_push').delete().eq('id', appareil.id);
    if (error) message(error.message, 'erreur');
    else message('Appareil retiré', 'succes');
    occupe = false;
    await recharger();
  }

  // ---------- Premier affichage --------------------------------
  zoneIci.append(h('p', { class: 'chargement al-chargement' }, 'Chargement…'));
  try {
    await charger();
    dessiner();
    dessinerReglages();
  } catch (e) {
    vider(zoneIci);
    zoneIci.append(h('p', { class: 'vide' }, 'Impossible de charger les alertes. Vérifie ta connexion.'));
    message(e.message, 'erreur');
  }

  // Retour dans l'app (par exemple après un passage dans les
  // Réglages de l'iPhone) : on relit l'état.
  const auRetour = () => {
    if (document.visibilityState !== 'visible' || occupe || !zoneIci.isConnected) return;
    recharger();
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
