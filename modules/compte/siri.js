// =============================================================
//  SIRI → COURSES — étape 5.6
// =============================================================
//  Page « Mon compte › 🎙️ Siri ».   Adresse : #/compte/siri
//
//  « Dis Siri, ajoute aux courses » → Siri demande « Quel article ? »
//  → les articles arrivent dans la liste de courses, dans leur rayon
//  habituel, et apparaissent aussitôt sur l'autre téléphone.
//
//  Fonctionnement :
//   - Le raccourci « Ajoute aux courses » (app Raccourcis de
//     l'iPhone) envoie la phrase à la fonction serveur
//     « siri-courses », avec le CODE SECRET de ce téléphone (pas
//     d'e-mail ni de mot de passe dans le raccourci).
//   - Cette page gère MES codes (table codes_siri, script
//     05f-siri.sql) : un par téléphone ; créer, copier, renommer,
//     désactiver / réactiver, supprimer. Le code est toujours tiré
//     au hasard par la base.
//   - Un code désactivé ou supprimé : le raccourci répond aussitôt
//     « Ce raccourci n'est plus autorisé ».
//
//  Les textes affichés sont écrits directement ici : pour en
//  changer un, cherche la phrase dans ce fichier et modifie-la.
// =============================================================

import { h, vider } from '../../core/ui.js';
import { SUPABASE_URL } from '../../core/config.js';

// ---------- Réglages (mêmes valeurs que 05f-siri.sql) ---------------
const ARTICLES_MAX = 10;   // articles par phrase
const CODES_MAX = 10;      // codes par personne
const NOM_MAX = 40;        // longueur du nom d'un code

// Nom exact du raccourci = ce qu'on dit à Siri.
const NOM_RACCOURCI = 'Ajoute aux courses';

const ADRESSE_FONCTION = `${SUPABASE_URL}/functions/v1/siri-courses`;
const COLONNES = 'id, nom, code, actif, derniere_utilisation, cree_le';

// ---------- Outils -------------------------------------------------
const deux = (n) => String(n).padStart(2, '0');

/** « à l'instant », « aujourd'hui à 17:42 », « hier à 08:10 », « le lun. 14 déc. à 09:00 » */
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
  if (document.querySelector('link[data-module="compte"]')) return;
  document.head.append(h('link', { rel: 'stylesheet', href: 'modules/compte/style.css', 'data-module': 'compte' }));
}

let nettoyagePrecedent = null;


export async function afficherSiri(zone, contexte) {
  chargerStyle();
  if (nettoyagePrecedent) nettoyagePrecedent();
  const { supabase, message } = contexte;
  const moi = contexte.utilisateur.id;
  const prenom = (contexte.membre && contexte.membre.prenom_affiche) || '';
  const nomParDefaut = (prenom ? `iPhone de ${prenom}` : 'iPhone').slice(0, NOM_MAX);

  let codes = [];
  let ouvert = null;            // id du code dont les actions sont affichées
  let occupe = false;
  let aideOuverte = null;       // null = choisi automatiquement
  let nomNouveau = nomParDefaut;

  const zoneCodes = h('section', { class: 'carte al-carte siri-carte' });
  const zoneAide = h('div', {});

  zone.append(h('div', { class: 'al siri' },
    h('a', { class: 'al-retour', href: '#/compte' }, '‹ Mon compte'),
    h('h2', { class: 'al-titre-page' }, 'Siri'),

    h('section', { class: 'carte al-carte' },
      h('p', { class: 'al-texte siri-intro' },
        `Dis « Dis Siri, ${NOM_RACCOURCI.toLowerCase()} ». Siri demande « Quel article ? » : réponds par exemple « du lait, 6 œufs et 2 kg de pommes ».`),
      h('ul', { class: 'siri-points' },
        h('li', {}, 'Dis « et » entre les articles.'),
        h('li', {}, `${ARTICLES_MAX} articles au maximum à la fois.`),
        h('li', {}, 'Chaque article va dans son rayon habituel et apparaît aussitôt sur l’autre téléphone.'),
        h('li', {}, 'Un article déjà sur la liste n’est pas ajouté deux fois.'))),

    zoneCodes,
    zoneAide));

  // ---------- Dessin -------------------------------------------
  function dessiner() {
    vider(zoneCodes);
    zoneCodes.append(
      h('h3', { class: 'al-sous-titre' }, 'Mes codes Siri'),
      h('p', { class: 'petit siri-sous-note' },
        'Un code par téléphone : il remplace l’e-mail et le mot de passe dans le raccourci. Ne le partage pas.'));

    if (codes.length) {
      zoneCodes.append(h('ul', { class: 'al-liste siri-liste' }, ...codes.map(ligneCode)));
    }

    if (codes.length < CODES_MAX) {
      const champ = h('input', {
        type: 'text', id: 'siri-nouveau-nom', class: 'siri-champ-nom', maxlength: NOM_MAX,
        value: nomNouveau, autocomplete: 'off', enterkeyhint: 'done',
        oninput: (ev) => { nomNouveau = ev.target.value; },
        onkeydown: (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); creer(); } },
      });
      zoneCodes.append(h('div', { class: `siri-nouveau${codes.length ? '' : ' seul'}` },
        h('label', { for: 'siri-nouveau-nom', class: 'siri-etiquette' },
          codes.length ? 'Nouveau code pour' : 'Créer un code pour'),
        h('div', { class: 'siri-nouveau-ligne' },
          champ,
          h('button', {
            type: 'button', class: 'bouton principal siri-creer', disabled: occupe, onclick: creer,
          }, 'Créer'))));
    } else {
      zoneCodes.append(h('p', { class: 'petit siri-plein' },
        `${CODES_MAX} codes au maximum : supprimes-en un pour en créer un autre.`));
    }

    dessinerAide();
  }

  function ligneCode(c) {
    const estOuvert = c.id === ouvert;
    const detail = c.derniere_utilisation
      ? `Utilisé ${quand(c.derniere_utilisation)}`
      : `Pas encore utilisé · créé ${quand(c.cree_le)}`;

    const tete = h('button', {
      type: 'button', class: 'siri-tete', 'aria-expanded': estOuvert ? 'true' : 'false',
      onclick: () => { ouvert = estOuvert ? null : c.id; dessiner(); },
    },
      h('span', { class: 'al-ligne-icone', 'aria-hidden': 'true' }, c.actif ? '🎙️' : '🔇'),
      h('span', { class: 'al-ligne-texte' },
        h('span', { class: 'al-ligne-nom' },
          h('span', { class: 'siri-nom-texte' }, c.nom || 'Sans nom'),
          c.actif ? null : h('span', { class: 'al-badge siri-badge-off' }, 'Désactivé')),
        h('span', { class: 'al-ligne-detail' }, detail)),
      h('span', { class: `siri-chevron${estOuvert ? ' ouvert' : ''}`, 'aria-hidden': 'true' }));

    if (!estOuvert) return h('li', { class: 'siri-ligne' }, tete);

    const champNom = h('input', {
      type: 'text', class: 'siri-champ-nom', maxlength: NOM_MAX, value: c.nom || '',
      placeholder: 'Ex. iPhone', autocomplete: 'off', enterkeyhint: 'done',
      'aria-label': 'Nom du code',
      onchange: (ev) => renommer(c, ev.target.value),
      onkeydown: (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); ev.target.blur(); } },
    });

    return h('li', { class: 'siri-ligne ouvert' },
      tete,
      h('div', { class: 'siri-detail' },
        h('div', { class: 'siri-detail-nom' }, h('span', { class: 'siri-etiquette' }, 'Nom'), champNom),
        h('button', {
          type: 'button', class: 'bouton principal large siri-copier', disabled: !c.actif,
          onclick: (ev) => copier(c.code, 'Code copié ✅', ev.currentTarget),
        }, 'Copier le code'),
        h('p', { class: 'petit siri-note' },
          c.actif
            ? `Se termine par « …${c.code.slice(-4)} ». À coller dans le raccourci, champ « code ».`
            : 'Désactivé : le raccourci de ce téléphone répond « plus autorisé » tant que tu ne le réactives pas.'),
        h('div', { class: 'siri-actions' },
          h('button', {
            type: 'button', class: 'bouton siri-action', disabled: occupe, onclick: () => basculer(c),
          }, c.actif ? 'Désactiver' : 'Réactiver'),
          h('button', {
            type: 'button', class: 'bouton siri-action siri-supprimer', disabled: occupe, onclick: () => supprimer(c),
          }, 'Supprimer'))));
  }

  function dessinerAide() {
    vider(zoneAide);
    // Ouverte d'office tant qu'aucun code n'a jamais servi.
    const ouverte = aideOuverte ?? !codes.some((c) => c.derniere_utilisation);
    const details = h('details', { class: 'carte al-carte siri-aide', open: ouverte },
      h('summary', {}, 'Installer le raccourci sur l’iPhone'),
      h('ol', { class: 'siri-etapes' },
        h('li', {}, 'Ci-dessus : crée un code pour ce téléphone.'),
        h('li', {}, 'Ouvre l’app Raccourcis et touche « + » (nouveau raccourci).'),
        h('li', {}, 'Ajoute l’action « Demander une entrée », avec la question : ', h('strong', {}, 'Quel article ?')),
        h('li', {}, 'Ajoute l’action « Obtenir le contenu de l’URL » et remplace l’adresse par celle‑ci :',
          h('button', {
            type: 'button', class: 'bouton siri-petit-bouton',
            onclick: (ev) => copier(ADRESSE_FONCTION, 'Adresse copiée ✅', ev.currentTarget),
          }, 'Copier l’adresse')),
        h('li', {}, 'Touche la petite flèche de cette action, puis : Méthode ', h('strong', {}, 'POST'), ', Corps de la requête ', h('strong', {}, 'JSON'), '.'),
        h('li', {}, '« Ajouter nouveau champ » › Texte : clé ', h('strong', {}, 'code'), ', valeur : ton code (« Copier le code » ci‑dessus).'),
        h('li', {}, 'Encore « Ajouter nouveau champ » › Texte : clé ', h('strong', {}, 'texte'), ', valeur : la variable « Entrée indiquée » (barre au-dessus du clavier).'),
        h('li', {}, 'Ajoute l’action « Afficher le contenu » : elle doit contenir « Contenu de l’URL ».'),
        h('li', {}, 'Nomme le raccourci ', h('strong', {}, NOM_RACCOURCI), '.'),
        h('li', {}, `Essaie : « Dis Siri, ${NOM_RACCOURCI.toLowerCase()} ». La première fois, choisis « Toujours autoriser ».`)),
      h('p', { class: 'petit siri-aide-note' },
        'Nouveau téléphone ? Supprime l’ancien code ici et crée-en un nouveau pour lui.'));
    details.addEventListener('toggle', () => { aideOuverte = details.open; });
    zoneAide.append(details);
  }

  // ---------- Lecture ------------------------------------------
  async function charger() {
    const { data, error } = await supabase.from('codes_siri')
      .select(COLONNES)
      .eq('user_id', moi)
      .order('cree_le', { ascending: true });
    if (error) throw error;
    codes = data || [];
    if (ouvert && !codes.some((c) => c.id === ouvert)) ouvert = null;
  }

  async function recharger() {
    try {
      await charger();
    } catch (e) {
      message(e.message, 'erreur');
    }
    dessiner();
  }

  // ---------- Actions ------------------------------------------
  async function creer() {
    if (occupe) return;
    occupe = true;
    dessiner();
    // Le code est toujours tiré au hasard par la base.
    const { data, error } = await supabase.from('codes_siri')
      .insert({ nom: nomNouveau.trim() || null })
      .select(COLONNES)
      .single();
    occupe = false;
    if (error) {
      message(error.message, 'erreur');
      await recharger();
      return;
    }
    codes.push(data);
    ouvert = data.id;
    aideOuverte = true;
    nomNouveau = nomParDefaut;
    message('Code créé ✅ Touche « Copier le code ».', 'succes');
    dessiner();
  }

  async function renommer(c, valeur) {
    const nom = valeur.trim().slice(0, NOM_MAX) || null;
    if (nom === c.nom) return;
    const { error } = await supabase.from('codes_siri').update({ nom }).eq('id', c.id);
    if (error) {
      message(`Nom non enregistré : ${error.message}`, 'erreur');
    } else {
      c.nom = nom;
      message('Nom enregistré', 'succes');
    }
    dessiner();
  }

  async function basculer(c) {
    if (occupe) return;
    occupe = true;
    dessiner();
    const { error } = await supabase.from('codes_siri').update({ actif: !c.actif }).eq('id', c.id);
    occupe = false;
    if (error) {
      message(error.message, 'erreur');
    } else {
      c.actif = !c.actif;
      message(c.actif ? 'Code réactivé ✅' : 'Code désactivé : le raccourci ne fonctionne plus.', 'succes');
    }
    dessiner();
  }

  async function supprimer(c) {
    if (occupe) return;
    if (!confirm(`Supprimer le code « ${c.nom || 'Sans nom'} » ?\n\nLe raccourci qui l’utilise cessera aussitôt de fonctionner. Pour le remettre en marche, il faudra créer un nouveau code et le coller dans le raccourci.`)) return;
    occupe = true;
    dessiner();
    const { error } = await supabase.from('codes_siri').delete().eq('id', c.id);
    occupe = false;
    if (error) {
      message(error.message, 'erreur');
    } else {
      codes = codes.filter((x) => x.id !== c.id);
      if (ouvert === c.id) ouvert = null;
      message('Code supprimé', 'succes');
    }
    dessiner();
  }

  /** Copie un texte ; si l'iPhone refuse, le montre déjà sélectionné sous le bouton. */
  async function copier(texte, reussite, bouton) {
    try {
      await navigator.clipboard.writeText(texte);
      message(reussite, 'succes');
    } catch (e) {
      const ancien = bouton.parentElement.querySelector('.siri-champ-copie');
      if (ancien) ancien.remove();
      const champ = h('input', { type: 'text', readonly: true, class: 'siri-champ-copie', value: texte, 'aria-label': 'Texte à copier' });
      bouton.after(champ);
      champ.focus();
      champ.select();
      message('Copie impossible : sélectionne le texte et copie-le.', 'erreur');
    }
  }

  // ---------- Premier affichage --------------------------------
  zoneCodes.append(h('p', { class: 'chargement al-chargement' }, 'Chargement…'));
  try {
    await charger();
    dessiner();
  } catch (e) {
    vider(zoneCodes);
    zoneCodes.append(h('p', { class: 'vide' }, 'Impossible de charger les codes Siri. Vérifie ta connexion.'));
    message(e.message, 'erreur');
  }

  // Retour dans l'app (par exemple après un essai avec Siri) : on
  // relit, pour mettre à jour « Utilisé … » (sauf pendant une saisie).
  const auRetour = () => {
    if (document.visibilityState !== 'visible' || occupe || !zoneCodes.isConnected) return;
    if (zone.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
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
