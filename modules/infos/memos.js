// =============================================================
//  INFOS PRATIQUES — ONGLET « INFOS » (mémos et fiches Wi-Fi)
// =============================================================
//  - Mémo : titre, texte, catégorie, épinglé (en haut de la liste).
//  - Fiche Wi-Fi : nom du réseau, mot de passe masqué
//    (« Afficher » / « Copier »), QR code pour les invités (ils
//    visent le code avec l'appareil photo de leur téléphone).
//  Plusieurs fiches Wi-Fi possibles (maison, invités…).
//
//  Base de données : table « infos » (genre 'memo' ou 'wifi').
//  Ouvert par module.js (adresses #/infos/memos…).
// =============================================================

import { h, vider } from '../../core/ui.js';
import { ligneGlissable, fermerLigneOuverte } from '../../core/glisser.js';
import {
  aller, barreOnglets, noterOnglet, correspond, barreRecherche, enteteFiche, titreSection,
  texteGrandissant, ajusterTexte, pucesCategories, interrupteur, copier, RAPPEL_SECURITE,
} from './commun.js';


// -------------------------------------------------------------
//  RÉGLAGES
// -------------------------------------------------------------
//  CATEGORIES (des mémos) : même règle que pour les contacts
//  (ne change pas l'« id » d'une catégorie existante).
// -------------------------------------------------------------
export const CATEGORIES = [
  { id: 'maison',        icone: '🏠', nom: 'Maison' },
  { id: 'enfants',       icone: '👶', nom: 'Enfants' },
  { id: 'administratif', icone: '🏛️', nom: 'Administratif' },
  { id: 'sante',         icone: '🩺', nom: 'Santé' },
  { id: 'voiture',       icone: '🚗', nom: 'Voiture' },
  { id: 'divers',        icone: '📦', nom: 'Divers' },
];

// Sécurité du Wi-Fi (sert au QR code). « WPA » convient à presque
// toutes les box (WPA, WPA2 et WPA3).
const SECURITES = [
  { id: 'WPA', nom: 'WPA' },
  { id: 'WEP', nom: 'WEP' },
  { id: 'nopass', nom: 'Ouvert' },
];

// Bibliothèque libre qui fabrique le QR code (version figée,
// chargée seulement quand on affiche un QR code).
const QR_BIBLIOTHEQUE = 'https://cdn.jsdelivr.net/npm/qrcode-generator@2.0.4/dist/qrcode.mjs';

const COLONNES = 'id, genre, titre, texte, categorie, epingle, wifi_reseau, wifi_mot_de_passe, wifi_securite, wifi_cache, cree_le';
const MASQUE = '••••••••';


// -------------------------------------------------------------
//  Petits outils
// -------------------------------------------------------------
const categorie = (id) => CATEGORIES.find((c) => c.id === id) || CATEGORIES[CATEGORIES.length - 1];
const trierParTitre = (a, b) => a.titre.localeCompare(b.titre, 'fr', { sensitivity: 'base' });
const octets = (t) => new TextEncoder().encode(t).length;
const iconeDe = (i) => (i.genre === 'wifi' ? '📶' : categorie(i.categorie).icone);
const premiereLigne = (t) => String(t || '').split('\n').map((l) => l.trim()).find(Boolean) || '';

function texteRecherche(i) {
  return [i.titre, i.texte, i.genre === 'wifi' ? `wifi wi-fi ${i.wifi_reseau}` : categorie(i.categorie).nom].join(' ');
}

const etat = {
  infos: [],
  charge: false,
  recherche: '',
  filtre: 'tout',     // 'tout', 'wifi' ou un id de catégorie
  defilement: 0,
};
let nettoyagePrecedent = null;

async function chargerInfos(supabase) {
  const { data, error } = await supabase.from('infos').select(COLONNES).order('titre');
  if (error) throw error;
  etat.infos = data;
  etat.charge = true;
}
function memoriser(ligne) {
  const i = etat.infos.findIndex((x) => x.id === ligne.id);
  if (i >= 0) etat.infos[i] = ligne;
  else etat.infos.push(ligne);
}


export async function afficherMemos(zone, contexte, premier, second) {
  if (nettoyagePrecedent) nettoyagePrecedent();
  if (premier === 'nouveau') return afficherFormulaire(zone, contexte, null, second === 'wifi' ? 'wifi' : 'memo');
  if (premier && second === 'modifier') return afficherFormulaire(zone, contexte, premier);
  if (premier) return afficherApercu(zone, contexte, premier);
  return afficherListe(zone, contexte);
}


// =============================================================
//  ÉCRAN 1 — LA LISTE
// =============================================================
async function afficherListe(zone, contexte) {
  const { supabase, message } = contexte;
  noterOnglet('memos');

  const recherche = barreRecherche({
    placeholder: 'Rechercher une info…',
    valeur: etat.recherche,
    etiquettePlus: 'Nouveau mémo ou Wi-Fi',
    onRecherche: (v) => { etat.recherche = v; dessiner(); },
    onPlus: () => { etat.defilement = window.scrollY; aller(`infos/memos/nouveau${etat.filtre === 'wifi' ? '/wifi' : ''}`); },
  });
  const zoneFiltres = h('div', { class: 'ip-puces', role: 'group', 'aria-label': 'Catégories' });
  const zoneListe = h('div', { class: 'ip-liste' });
  const zoneBas = h('div', {});
  zone.append(barreOnglets('memos'), recherche.element, zoneFiltres, zoneListe, zoneBas);

  const dansFiltre = (i) => etat.filtre === 'tout'
    || (etat.filtre === 'wifi' ? i.genre === 'wifi' : (i.genre === 'memo' && categorie(i.categorie).id === etat.filtre));

  function dessiner() {
    if (!zoneListe.isConnected) return;
    fermerLigneOuverte();

    const choix = [];
    if (etat.infos.some((i) => i.genre === 'wifi')) choix.push({ id: 'wifi', nom: '📶 Wi-Fi' });
    for (const c of CATEGORIES) {
      if (etat.infos.some((i) => i.genre === 'memo' && categorie(i.categorie).id === c.id)) choix.push({ id: c.id, nom: `${c.icone} ${c.nom}` });
    }
    if (etat.filtre !== 'tout' && !choix.some((c) => c.id === etat.filtre)) etat.filtre = 'tout';
    vider(zoneFiltres);
    if (choix.length > 1) {
      for (const c of [{ id: 'tout', nom: 'Tout' }, ...choix]) {
        zoneFiltres.append(h('button', {
          type: 'button',
          class: `ip-puce${c.id === etat.filtre ? ' actif' : ''}`,
          'aria-pressed': c.id === etat.filtre ? 'true' : 'false',
          onclick: () => { etat.filtre = c.id; dessiner(); },
        }, c.nom));
      }
    }

    vider(zoneListe);
    vider(zoneBas);
    if (!etat.infos.length) {
      zoneListe.append(h('div', { class: 'carte ip-vide' },
        h('p', { class: 'ip-vide-titre' }, 'Aucune info pour l’instant'),
        h('p', { class: 'petit' }, 'Touche + pour noter le jour des poubelles, le réglage de la chaudière, ou le Wi-Fi pour les invités.')));
      return;
    }
    const visibles = etat.infos.filter(dansFiltre).filter((i) => correspond(texteRecherche(i), etat.recherche));
    if (!visibles.length) {
      zoneListe.append(h('p', { class: 'vide ip-aucun' }, etat.recherche.trim()
        ? `Aucune info ne correspond à «\u00a0${etat.recherche.trim()}\u00a0».`
        : 'Aucune info dans cette catégorie.'));
      return;
    }

    const section = (titre, liste) => {
      if (!liste.length) return;
      zoneListe.append(h('section', { class: 'ip-section' },
        titreSection(titre, liste.length),
        h('ul', { class: 'glisse-liste' }, liste.sort(trierParTitre).map(ligneInfo))));
    };
    section('📌 Épinglés', visibles.filter((i) => i.epingle));
    section('📶 Wi-Fi', visibles.filter((i) => !i.epingle && i.genre === 'wifi'));
    for (const c of CATEGORIES) {
      section(`${c.icone} ${c.nom}`, visibles.filter((i) => !i.epingle && i.genre === 'memo' && categorie(i.categorie).id === c.id));
    }
    zoneBas.append(h('p', { class: 'petit centre ip-astuce' },
      'Astuce : touche une ligne pour la lire, fais-la glisser vers la gauche pour modifier ou supprimer.'));
  }

  function ligneInfo(i) {
    const detail = i.genre === 'wifi'
      ? `Réseau ${i.wifi_reseau}${i.wifi_securite === 'nopass' ? ' · ouvert' : ''}`
      : premiereLigne(i.texte);
    const li = ligneGlissable({
      classe: 'ip-ligne',
      contenu: [
        h('span', { class: 'ip-rond', 'aria-hidden': 'true' }, iconeDe(i)),
        h('span', { class: 'ip-texte' },
          h('span', { class: 'ip-nom' }, i.titre),
          detail ? h('span', { class: 'ip-details' }, detail) : null),
        h('span', { class: 'ip-fleche', 'aria-hidden': 'true' }, '›'),
      ],
      actions: [
        { texte: 'Modifier', onclick: () => { etat.defilement = window.scrollY; aller(`infos/memos/${i.id}/modifier`); } },
        { texte: 'Supprimer', classe: 'supprimer', onclick: () => supprimer(i) },
      ],
      onAppui: () => { etat.defilement = window.scrollY; aller(`infos/memos/${i.id}`); },
    });
    return li;
  }

  async function supprimer(i) {
    if (!confirm(`Supprimer «\u00a0${i.titre}\u00a0» ?`)) return;
    const { error } = await supabase.from('infos').delete().eq('id', i.id);
    if (error) return message(error.message, 'erreur');
    etat.infos = etat.infos.filter((x) => x.id !== i.id);
    dessiner();
    message(`«\u00a0${i.titre}\u00a0» supprimé`, 'succes');
  }

  // ---------- Chargement et synchro en direct -----------------
  let minuteur = null;
  function rechargerBientot() {
    clearTimeout(minuteur);
    minuteur = setTimeout(async () => {
      try {
        await chargerInfos(supabase);
        dessiner();
      } catch (e) {
        console.error('Infos pratiques : rechargement impossible', e);
      }
    }, 300);
  }

  const revenir = etat.defilement;
  etat.defilement = 0;
  if (etat.charge) {
    dessiner();
    requestAnimationFrame(() => window.scrollTo(0, revenir));
    chargerInfos(supabase).then(dessiner).catch((e) => console.error('Infos pratiques : rechargement impossible', e));
  } else {
    zoneListe.append(h('p', { class: 'chargement' }, 'Chargement…'));
    try {
      await chargerInfos(supabase);
      dessiner();
    } catch (e) {
      vider(zoneListe);
      zoneListe.append(h('p', { class: 'vide' }, 'Impossible de charger les infos. Vérifie ta connexion.'));
      message(e.message, 'erreur');
    }
  }

  const canal = supabase
    .channel('infos-memos')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'infos' }, rechargerBientot)
    .subscribe((etatCanal) => {
      if (etatCanal === 'CHANNEL_ERROR' || etatCanal === 'TIMED_OUT') {
        console.warn('Infos pratiques : synchro en direct indisponible', etatCanal);
      }
    });
  const auRetour = () => { if (document.visibilityState === 'visible') rechargerBientot(); };
  document.addEventListener('visibilitychange', auRetour);

  function nettoyer() {
    supabase.removeChannel(canal);
    document.removeEventListener('visibilitychange', auRetour);
    window.removeEventListener('hashchange', nettoyer);
    clearTimeout(minuteur);
    nettoyagePrecedent = null;
  }
  window.addEventListener('hashchange', nettoyer);
  nettoyagePrecedent = nettoyer;
}


// =============================================================
//  ÉCRAN 2 — LIRE UN MÉMO OU UNE FICHE WI-FI
// =============================================================
async function lireInfo(supabase, id) {
  let i = etat.infos.find((x) => x.id === id) || null;
  if (!i) {
    const { data } = await supabase.from('infos').select(COLONNES).eq('id', id).maybeSingle();
    i = data || null;
  }
  return i;
}

function introuvable(zone) {
  zone.append(h('div', { class: 'carte' },
    h('p', {}, 'Cette info n’existe plus (elle a peut-être été supprimée sur l’autre téléphone).'),
    h('a', { class: 'bouton large', href: '#/infos/memos' }, '‹ Retour aux infos')));
}

async function afficherApercu(zone, contexte, id) {
  const { supabase, message } = contexte;
  const i = await lireInfo(supabase, id);
  if (!i) return introuvable(zone);
  const wifi = i.genre === 'wifi';

  // ---------- Épingle -----------------------------------------
  const epingle = h('button', {
    type: 'button', class: `ip-etoile ip-epingle${i.epingle ? ' actif' : ''}`,
    'aria-pressed': i.epingle ? 'true' : 'false',
    'aria-label': i.epingle ? 'Ne plus épingler' : 'Épingler en haut de la liste',
  }, '📌');
  epingle.addEventListener('click', async () => {
    const valeur = !i.epingle;
    const { error } = await supabase.from('infos').update({ epingle: valeur }).eq('id', i.id);
    if (error) return message(error.message, 'erreur');
    i.epingle = valeur;
    memoriser(i);
    epingle.classList.toggle('actif', valeur);
    epingle.setAttribute('aria-pressed', valeur ? 'true' : 'false');
    epingle.setAttribute('aria-label', valeur ? 'Ne plus épingler' : 'Épingler en haut de la liste');
    message(valeur ? 'Épinglé en haut de la liste 📌' : 'N’est plus épinglé', 'succes');
  });

  const pilule = wifi ? '📶 Wi-Fi' : `${categorie(i.categorie).icone} ${categorie(i.categorie).nom}`;
  zone.append(
    enteteFiche('Infos', 'infos/memos', `infos/memos/${i.id}/modifier`),
    h('div', { class: 'ip-fiche-entete' },
      h('span', { class: 'ip-grand-rond', 'aria-hidden': 'true' }, iconeDe(i)),
      h('div', { class: 'ip-fiche-titres' },
        h('h2', { class: 'ip-fiche-titre' }, i.titre),
        h('span', { class: 'ip-pilule' }, pilule)),
      epingle));

  if (!wifi) {
    zone.append(h('div', {},
      h('section', { class: 'carte ip-memo-texte' },
        i.texte ? h('p', { class: 'ip-texte-long' }, i.texte) : h('p', { class: 'petit' }, 'Pas de texte.')),
      i.texte
        ? h('button', {
          type: 'button', class: 'bouton large ip-copier-tout',
          onclick: async () => {
            const ok = await copier(i.texte);
            message(ok ? 'Texte copié 📋' : 'Copie refusée par le téléphone.', ok ? 'succes' : 'erreur');
          },
        }, '📋 Copier le texte')
        : null));
    return;
  }

  // ---------- Fiche Wi-Fi -------------------------------------
  const valeurMotDePasse = h('span', { class: 'ip-detail-valeur ip-mot-de-passe' }, MASQUE);
  const boutonAfficher = h('button', { type: 'button', class: 'ip-mini-bouton' }, 'Afficher');
  let visible = false;
  boutonAfficher.addEventListener('click', () => {
    visible = !visible;
    valeurMotDePasse.textContent = visible ? i.wifi_mot_de_passe : MASQUE;
    valeurMotDePasse.classList.toggle('visible', visible);
    boutonAfficher.textContent = visible ? 'Masquer' : 'Afficher';
  });
  const boutonCopier = (texte, quoi) => h('button', {
    type: 'button', class: 'ip-mini-bouton',
    onclick: async () => {
      if (await copier(texte)) message(`${quoi} copié 📋`, 'succes');
      else message('Copie refusée par le téléphone.', 'erreur');
    },
  }, 'Copier');

  const ouvert = i.wifi_securite === 'nopass';
  const lignes = [
    h('div', { class: 'ip-detail-ligne ip-detail-wifi' },
      h('div', { class: 'ip-detail-lien' },
        h('span', { class: 'ip-detail-nom' }, 'Nom du réseau'),
        h('span', { class: 'ip-detail-valeur' }, i.wifi_reseau)),
      boutonCopier(i.wifi_reseau, 'Nom du réseau')),
    ouvert
      ? h('div', { class: 'ip-detail-ligne ip-detail-wifi' },
        h('div', { class: 'ip-detail-lien' },
          h('span', { class: 'ip-detail-nom' }, 'Mot de passe'),
          h('span', { class: 'ip-detail-valeur' }, 'Aucun (réseau ouvert)')))
      : h('div', { class: 'ip-detail-ligne ip-detail-wifi' },
        h('div', { class: 'ip-detail-lien' },
          h('span', { class: 'ip-detail-nom' }, 'Mot de passe'),
          valeurMotDePasse),
        boutonAfficher,
        boutonCopier(i.wifi_mot_de_passe, 'Mot de passe')),
  ];
  const infosEnPlus = [];
  if (!ouvert) infosEnPlus.push(`Sécurité ${i.wifi_securite}`);
  if (i.wifi_cache) infosEnPlus.push('réseau masqué');
  if (infosEnPlus.length) {
    lignes.push(h('div', { class: 'ip-detail-ligne' },
      h('div', { class: 'ip-detail-lien' },
        h('span', { class: 'ip-detail-nom' }, 'Réglages'),
        h('span', { class: 'ip-detail-valeur' }, infosEnPlus.join(' · ')))));
  }
  if (i.texte) {
    lignes.push(h('div', { class: 'ip-detail-bloc' },
      h('span', { class: 'ip-detail-nom' }, '📝 Note'),
      h('span', { class: 'ip-detail-valeur ip-texte-long' }, i.texte)));
  }

  // QR code : caché tant qu'on ne le demande pas (il contient le mot de passe).
  const zoneQr = h('div', { class: 'ip-qr', hidden: true });
  const boutonQr = h('button', { type: 'button', class: 'bouton large principal ip-bouton-qr' }, '📷 Afficher le QR code pour les invités');
  boutonQr.addEventListener('click', async () => {
    if (!zoneQr.hidden) {
      zoneQr.hidden = true;
      boutonQr.textContent = '📷 Afficher le QR code pour les invités';
      return;
    }
    boutonQr.disabled = true;
    try {
      vider(zoneQr);
      zoneQr.append(
        await dessinQr(texteQrWifi(i)),
        h('p', { class: 'petit centre ip-qr-aide' },
          'Les invités ouvrent l’appareil photo de leur téléphone, visent ce code, puis touchent «\u00a0Rejoindre le réseau\u00a0».'));
      zoneQr.hidden = false;
      boutonQr.textContent = 'Masquer le QR code';
    } catch (e) {
      console.error('Infos pratiques : QR code impossible', e);
      message('QR code indisponible (vérifie ta connexion).', 'erreur');
    } finally {
      boutonQr.disabled = false;
    }
  });

  zone.append(h('section', { class: 'carte ip-details-carte' }, lignes), boutonQr, zoneQr);
}

// -------------------------------------------------------------
//  QR code du Wi-Fi (format reconnu par l'appareil photo de
//  l'iPhone et d'Android) : WIFI:T:WPA;S:<réseau>;P:<mot de passe>;;
// -------------------------------------------------------------
const echapperQr = (t) => String(t || '').replace(/([\\;,:"])/g, '\\$1');
function texteQrWifi(i) {
  const ouvert = i.wifi_securite === 'nopass';
  return `WIFI:T:${i.wifi_securite};S:${echapperQr(i.wifi_reseau)};${ouvert ? '' : `P:${echapperQr(i.wifi_mot_de_passe)};`}${i.wifi_cache ? 'H:true;' : ''};`;
}

let bibliothequeQr = null;
async function dessinQr(texte) {
  if (!bibliothequeQr) {
    const mod = await import(QR_BIBLIOTHEQUE);
    bibliothequeQr = mod.default || mod.qrcode;
    // Accents (ex. « Réseau-Été ») : écrits en UTF-8, comme le lit l'iPhone.
    bibliothequeQr.stringToBytes = (s) => Array.from(new TextEncoder().encode(s));
  }
  const qr = bibliothequeQr(0, 'M');
  qr.addData(texte, 'Byte');
  qr.make();
  const n = qr.getModuleCount();
  const marge = 4;
  let trace = '';
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (qr.isDark(r, c)) trace += `M${c + marge} ${r + marge}h1v1h-1z`;
    }
  }
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  const taille = n + marge * 2;
  for (const [cle, valeur] of Object.entries({
    viewBox: `0 0 ${taille} ${taille}`, class: 'ip-qr-dessin', role: 'img', 'aria-label': 'QR code du Wi-Fi',
    'shape-rendering': 'crispEdges',
  })) svg.setAttribute(cle, valeur);
  const fond = document.createElementNS(NS, 'rect');
  fond.setAttribute('width', String(taille));
  fond.setAttribute('height', String(taille));
  fond.setAttribute('fill', '#fff');
  const chemin = document.createElementNS(NS, 'path');
  chemin.setAttribute('d', trace);
  chemin.setAttribute('fill', '#000');
  svg.append(fond, chemin);
  return svg;
}


// =============================================================
//  ÉCRAN 3 — AJOUTER / MODIFIER UN MÉMO OU UNE FICHE WI-FI
// =============================================================
async function afficherFormulaire(zone, contexte, id, genreDepart = 'memo') {
  const { supabase, message } = contexte;

  let existant = null;
  if (id) {
    existant = await lireInfo(supabase, id);
    if (!existant) return introuvable(zone);
  }
  const depart = existant || {
    genre: genreDepart, titre: '', texte: '',
    categorie: CATEGORIES.some((c) => c.id === etat.filtre) ? etat.filtre : 'maison',
    epingle: false, wifi_reseau: '', wifi_mot_de_passe: '', wifi_securite: 'WPA', wifi_cache: false,
  };
  let genre = depart.genre;
  let choixCategorie = categorie(depart.categorie).id;
  let epingle = Boolean(depart.epingle);
  let securite = SECURITES.some((s) => s.id === depart.wifi_securite) ? depart.wifi_securite : 'WPA';
  let cache = Boolean(depart.wifi_cache);
  let modifie = false;

  // ---------- Mémo | Wi-Fi (seulement pour un nouveau) --------
  const boutonMemo = h('button', { type: 'button', class: 'ip-segment' }, '📝 Mémo');
  const boutonWifi = h('button', { type: 'button', class: 'ip-segment' }, '📶 Wi-Fi');
  const choixGenre = h('div', { class: 'ip-segments ip-genres', role: 'group', 'aria-label': 'Sorte d’info' }, boutonMemo, boutonWifi);
  boutonMemo.addEventListener('click', () => { genre = 'memo'; modifie = true; dessinerGenre(); });
  boutonWifi.addEventListener('click', () => { genre = 'wifi'; modifie = true; dessinerGenre(); });

  // ---------- Titre -------------------------------------------
  const champTitre = h('input', {
    type: 'text', id: 'info-titre', maxlength: 80, autocomplete: 'off',
    autocapitalize: 'sentences', enterkeyhint: 'done',
  });
  champTitre.value = depart.titre;
  champTitre.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); champTitre.blur(); } });
  champTitre.addEventListener('input', () => champTitre.classList.remove('ip-champ-erreur'));

  // ---------- Mémo --------------------------------------------
  const zoneCategories = pucesCategories(CATEGORIES, choixCategorie, (v) => { choixCategorie = v; modifie = true; });
  const champTexte = texteGrandissant({
    id: 'info-texte', rows: 5, maxlength: 5000,
    placeholder: 'Ex. : sacs bleus le mardi soir, verre le 1er jeudi du mois…',
  }, depart.genre === 'memo' ? depart.texte : '');
  const carteMemo = h('section', { class: 'carte ip-carte ip-champs' },
    h('label', {}, 'Catégorie'),
    zoneCategories,
    h('label', { for: 'info-texte' }, 'Texte'),
    champTexte);

  // ---------- Wi-Fi -------------------------------------------
  const champReseau = h('input', {
    type: 'text', id: 'info-reseau', maxlength: 32, autocomplete: 'off', autocapitalize: 'off',
    spellcheck: 'false', enterkeyhint: 'done', placeholder: 'Nom affiché dans la liste des Wi-Fi',
  });
  champReseau.value = depart.wifi_reseau || '';
  // Mot de passe : champ texte masqué (pas « mot de passe », pour
  // que l'iPhone ne propose pas de l'enregistrer dans le trousseau).
  const champMotDePasse = h('input', {
    type: 'text', id: 'info-mot-de-passe', class: 'ip-masque', maxlength: 64, autocomplete: 'off',
    autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'done',
  });
  champMotDePasse.value = depart.wifi_mot_de_passe || '';
  const boutonVoir = h('button', { type: 'button', class: 'ip-mini-bouton ip-voir' }, 'Afficher');
  boutonVoir.addEventListener('click', () => {
    const masque = champMotDePasse.classList.toggle('ip-masque');
    boutonVoir.textContent = masque ? 'Afficher' : 'Masquer';
  });
  for (const champ of [champReseau, champMotDePasse]) {
    champ.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); champ.blur(); } });
    champ.addEventListener('input', () => champ.classList.remove('ip-champ-erreur'));
  }
  const zoneSecurite = h('div', { class: 'ip-segments', role: 'group', 'aria-label': 'Sécurité' });
  const phraseSecurite = h('p', { class: 'petit ip-phrase' });
  const blocMotDePasse = h('div', {},
    h('label', { for: 'info-mot-de-passe' }, 'Mot de passe'),
    h('div', { class: 'ip-ligne-mdp' }, champMotDePasse, boutonVoir));
  function dessinerSecurite() {
    vider(zoneSecurite);
    for (const s of SECURITES) {
      zoneSecurite.append(h('button', {
        type: 'button', class: `ip-segment${s.id === securite ? ' actif' : ''}`,
        'aria-pressed': s.id === securite ? 'true' : 'false',
        onclick: () => { securite = s.id; modifie = true; dessinerSecurite(); },
      }, s.nom));
    }
    blocMotDePasse.hidden = securite === 'nopass';
    champMotDePasse.placeholder = securite === 'WEP' ? 'Clé WEP' : '8 caractères ou plus';
    phraseSecurite.textContent = securite === 'nopass'
      ? 'Réseau ouvert : pas de mot de passe.'
      : (securite === 'WEP' ? 'WEP : ancien réglage, rare aujourd’hui.' : 'WPA convient à presque toutes les box.');
  }
  const ligneCache = interrupteur('Réseau masqué', cache, (v) => { cache = v; modifie = true; });
  const champNoteWifi = texteGrandissant({
    id: 'info-note-wifi', rows: 2, maxlength: 5000, placeholder: 'Ex. : box dans le salon, Wi-Fi invités…',
  }, depart.genre === 'wifi' ? depart.texte : '');
  const carteWifi = h('section', { class: 'carte ip-carte ip-champs' },
    h('label', { for: 'info-reseau' }, 'Nom du réseau'),
    champReseau,
    blocMotDePasse,
    h('label', {}, 'Sécurité'),
    zoneSecurite,
    phraseSecurite,
    ligneCache,
    h('label', { for: 'info-note-wifi' }, 'Note'),
    champNoteWifi);

  const ligneEpingle = interrupteur('📌 Épingler en haut de la liste', epingle, (v) => { epingle = v; modifie = true; });
  const titreFormulaire = h('h2', { class: 'ip-formulaire-titre' });

  function dessinerGenre() {
    const w = genre === 'wifi';
    boutonMemo.classList.toggle('actif', !w);
    boutonWifi.classList.toggle('actif', w);
    boutonMemo.setAttribute('aria-pressed', w ? 'false' : 'true');
    boutonWifi.setAttribute('aria-pressed', w ? 'true' : 'false');
    carteMemo.hidden = w;
    carteWifi.hidden = !w;
    champTitre.placeholder = w ? 'Facultatif (ex. : Wi-Fi maison)' : 'Ex. : Poubelles, chaudière, école…';
    // Les zones de texte qui viennent d'apparaître reprennent leur hauteur.
    requestAnimationFrame(() => [champTexte, champNoteWifi].forEach(ajusterTexte));
    titreFormulaire.textContent = existant
      ? (w ? 'Modifier le Wi-Fi' : 'Modifier le mémo')
      : (w ? 'Nouveau Wi-Fi' : 'Nouveau mémo');
  }

  // ---------- Enregistrer / annuler ---------------------------
  const boutonEnregistrer = h('button', { type: 'button', class: 'bouton principal' }, existant ? 'Enregistrer' : 'Ajouter');
  const boutonAnnuler = h('button', { type: 'button', class: 'bouton' }, 'Annuler');
  const quitter = (idFiche) => (idFiche ? aller(`infos/memos/${idFiche}`, true) : aller('infos/memos', true));
  boutonAnnuler.addEventListener('click', () => {
    if (modifie && !confirm('Abandonner les modifications ?')) return;
    quitter(existant && existant.id);
  });
  function refuser(champ, texte) {
    message(texte, 'erreur');
    champ.classList.add('ip-champ-erreur');
    champ.focus();
  }

  boutonEnregistrer.addEventListener('click', async () => {
    let titre = champTitre.value.trim();
    let donnees;
    if (genre === 'wifi') {
      const reseau = champReseau.value.trim();
      const motDePasse = securite === 'nopass' ? '' : champMotDePasse.value;
      if (!reseau) return refuser(champReseau, 'Écris le nom du réseau Wi-Fi.');
      if (octets(reseau) > 32) return refuser(champReseau, 'Ce nom de réseau est trop long (32 caractères au plus, accents comptés double).');
      if (securite === 'WPA' && (motDePasse.length < 8 || motDePasse.length > 64)) {
        return refuser(champMotDePasse, 'Un mot de passe WPA fait de 8 à 64 caractères.');
      }
      if (securite === 'WEP' && !motDePasse) return refuser(champMotDePasse, 'Écris la clé WEP.');
      if (!titre) titre = `Wi-Fi ${reseau}`.slice(0, 80);
      donnees = {
        genre, titre, texte: champNoteWifi.value.trim(), categorie: 'maison', epingle,
        wifi_reseau: reseau, wifi_mot_de_passe: motDePasse, wifi_securite: securite, wifi_cache: cache,
      };
    } else {
      if (!titre) return refuser(champTitre, 'Écris un titre.');
      donnees = {
        genre, titre, texte: champTexte.value.trim(), categorie: choixCategorie, epingle,
        wifi_reseau: '', wifi_mot_de_passe: '', wifi_securite: 'WPA', wifi_cache: false,
      };
    }
    boutonEnregistrer.disabled = true;
    boutonEnregistrer.textContent = 'Enregistrement…';
    const requete = existant
      ? supabase.from('infos').update(donnees).eq('id', existant.id)
      : supabase.from('infos').insert(donnees);
    const { data, error } = await requete.select(COLONNES).single();
    if (error) {
      boutonEnregistrer.disabled = false;
      boutonEnregistrer.textContent = existant ? 'Enregistrer' : 'Ajouter';
      return message(`Impossible d’enregistrer : ${error.message}`, 'erreur');
    }
    memoriser(data);
    modifie = false;
    message(existant ? 'Enregistré ✅' : (genre === 'wifi' ? 'Wi-Fi ajouté ✅' : 'Mémo ajouté ✅'), 'succes');
    quitter(data.id);
  });

  async function supprimerInfo() {
    if (!confirm(`Supprimer «\u00a0${existant.titre}\u00a0» ?`)) return;
    const { error } = await supabase.from('infos').delete().eq('id', existant.id);
    if (error) return message(error.message, 'erreur');
    etat.infos = etat.infos.filter((x) => x.id !== existant.id);
    message(`«\u00a0${existant.titre}\u00a0» supprimé`, 'succes');
    quitter(null);
  }

  // ---------- Mise en page ------------------------------------
  const formulaire = h('div', { class: 'ip-formulaire' },
    h('a', {
      class: 'ip-retour',
      href: existant ? `#/infos/memos/${existant.id}` : '#/infos/memos',
      onclick: (ev) => { ev.preventDefault(); boutonAnnuler.click(); },
    }, existant ? '‹ Retour' : '‹ Infos'),
    titreFormulaire,
    existant ? null : choixGenre,
    h('section', { class: 'carte ip-carte ip-champs' },
      h('label', { for: 'info-titre' }, 'Titre'),
      champTitre,
      ligneEpingle),
    carteMemo,
    carteWifi,
    h('p', { class: 'petit ip-rappel' }, `🔒 ${RAPPEL_SECURITE}`),
    existant
      ? h('button', { type: 'button', class: 'bouton discret large ip-supprimer', onclick: supprimerInfo },
        existant.genre === 'wifi' ? '🗑️ Supprimer le Wi-Fi' : '🗑️ Supprimer le mémo')
      : null,
    h('div', { class: 'ip-barre-bas' }, boutonAnnuler, boutonEnregistrer));
  formulaire.addEventListener('input', () => { modifie = true; });
  formulaire.addEventListener('change', () => { modifie = true; });

  dessinerGenre();
  dessinerSecurite();
  zone.append(formulaire);
  if (!existant) (genre === 'wifi' ? champReseau : champTitre).focus();
}
