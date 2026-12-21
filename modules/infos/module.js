// =============================================================
//  MODULE « INFOS PRATIQUES »
// =============================================================
//  Trois onglets :
//  - Contacts : médecin, crèche, artisans, urgences… avec les
//    boutons Appeler, SMS, E-mail et Waze (ce fichier) ;
//  - Infos    : mémos et fiches Wi-Fi avec QR code (memos.js) ;
//  - Fichiers : PDF et photos (étape 7.2c, à venir).
//  Le dernier onglet ouvert est gardé sur ce téléphone.
//
//  Base de données : tables « contacts », « infos », « documents »
//  et stockage privé « documents » (script
//  supabase/13-infos-pratiques.sql).
//  Rangé sous « Maison et Infos » (modules/registre.js, GROUPES).
//
//  JAMAIS ici : codes d'alarme ou de digicode, pièces d'identité,
//  IBAN et codes bancaires (rappelé dans les formulaires).
//
//  Les textes affichés sont écrits directement ici (et dans
//  memos.js) : pour en changer un, cherche la phrase et modifie-la.
// =============================================================

import { h, vider } from '../../core/ui.js';
import { ligneGlissable, fermerLigneOuverte } from '../../core/glisser.js';
import {
  chargerStyle, aller, barreOnglets, dernierOnglet, noterOnglet, correspond, barreRecherche,
  enteteFiche, titreSection, texteGrandissant, pucesCategories, interrupteur, avecPoints,
  RAPPEL_SECURITE,
} from './commun.js';


// -------------------------------------------------------------
//  RÉGLAGES
// -------------------------------------------------------------
//  CATEGORIES (des contacts) : tu peux changer le NOM, l'ICÔNE et
//  l'ordre des lignes. Ne change PAS l'« id » d'une catégorie
//  existante (ses contacts passeraient dans « Divers »). Pour en
//  ajouter une : copie une ligne et donne-lui un nouvel id
//  (minuscules, sans espace ni accent, tirets permis).
//  Les catégories des mémos sont en haut de memos.js.
// -------------------------------------------------------------
export const CATEGORIES = [
  { id: 'sante',         icone: '🩺', nom: 'Santé' },
  { id: 'enfants',       icone: '👶', nom: 'Enfants' },
  { id: 'artisans',      icone: '🔧', nom: 'Artisans' },
  { id: 'administratif', icone: '🏛️', nom: 'Administratif' },
  { id: 'urgences',      icone: '🚨', nom: 'Urgences' },
  { id: 'divers',        icone: '📦', nom: 'Divers' },
];

// WhatsApp : indicatif ajouté aux numéros écrits sans indicatif
// (« 0470 12 34 56 » → 32 470 12 34 56). En Belgique, seuls les
// numéros de GSM (04…) ont WhatsApp : un numéro fixe n'a pas de
// bouton WhatsApp. Un numéro étranger (+33…, 0033…) est pris tel quel.
const INDICATIF_PAYS = '32';
const DEBUT_GSM = '4';

// Recherche d'adresses (Photon, basé sur OpenStreetMap : même
// service que le Lieu du calendrier). Les résultats proches de
// Lasne passent en premier, puis la Belgique avant le reste.
const ADRESSES_URL = 'https://photon.komoot.io/api/';
const ADRESSES_CENTRE = { lat: 50.6667, lon: 4.4833 };
const ADRESSES_MIN_LETTRES = 3;

const COLONNES = 'id, nom, categorie, telephone1, libelle1, telephone2, libelle2, email, adresse, notes, favori, cree_le';

// Mêmes règles que la base (13-infos-pratiques.sql).
const TELEPHONE_VALIDE = /^[0-9+ ().\/-]{0,30}$/;
const EMAIL_VALIDE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;


// -------------------------------------------------------------
//  Petits outils
// -------------------------------------------------------------
const categorie = (id) => CATEGORIES.find((c) => c.id === id) || CATEGORIES[CATEGORIES.length - 1];
const trierParNom = (a, b) => a.nom.localeCompare(b.nom, 'fr', { sensitivity: 'base' });

/** Numéro pour les liens tel: / sms: (chiffres et « + » du début seulement). */
function numeroComposable(tel) {
  const t = String(tel || '').trim();
  return (t.startsWith('+') ? '+' : '') + t.replace(/\D/g, '');
}
const lienAppel = (tel) => `tel:${numeroComposable(tel)}`;
const lienSms = (tel) => `sms:${numeroComposable(tel)}`;

/** Numéro au format WhatsApp (« 32470123456 »), ou null si ce n'est pas un GSM. */
function numeroWhatsApp(tel) {
  const t = String(tel || '').trim();
  const chiffres = t.replace(/\D/g, '');
  let international;
  if (t.startsWith('+')) international = chiffres;
  else if (chiffres.startsWith('00')) international = chiffres.slice(2);
  else if (chiffres.startsWith('0')) international = INDICATIF_PAYS + chiffres.slice(1);
  else return null;
  if (international.length < 8 || international.length > 15) return null;
  if (international.startsWith(INDICATIF_PAYS) && !international.slice(INDICATIF_PAYS.length).startsWith(DEBUT_GSM)) return null;
  return international;
}
const lienWhatsApp = (numero) => `https://wa.me/${numero}`;

/** Ce qu'on donne à Waze / Plans : l'adresse seule si c'est « Nom · adresse ». */
function adressePourCarte(adresse) {
  const morceaux = String(adresse || '').split(' · ');
  return morceaux[morceaux.length - 1].trim();
}
const lienWaze = (adresse) => `https://waze.com/ul?q=${encodeURIComponent(adressePourCarte(adresse))}&navigate=yes`;
const lienPlans = (adresse) => `https://maps.apple.com/?q=${encodeURIComponent(adressePourCarte(adresse))}`;

/** Résultat Photon → { titre, detail, valeur } (même règle que le calendrier). */
function lireAdresse(f) {
  const p = (f && f.properties) || {};
  const rue = [p.street || (p.type === 'street' ? p.name : ''), p.housenumber].filter(Boolean).join(' ');
  const ville = [p.postcode, p.city || p.town || p.village || p.locality || p.county].filter(Boolean).join(' ');
  const adresse = [rue, ville].filter(Boolean).join(', ');
  const nom = p.name && p.name !== p.street && p.type !== 'street' ? p.name : '';
  if (!nom && !adresse) return null;
  const titre = nom || rue || ville;
  const detail = nom ? adresse : ville;
  return { titre, detail, valeur: nom && adresse ? `${nom} · ${adresse}` : (nom || adresse), pays: p.countrycode || '' };
}

/** Tout le texte d'un contact, pour la recherche. */
function texteRecherche(c) {
  return [c.nom, categorie(c.categorie).nom, c.libelle1, c.telephone1, numeroComposable(c.telephone1),
    c.libelle2, c.telephone2, numeroComposable(c.telephone2), c.email, c.adresse, c.notes].join(' ');
}


// -------------------------------------------------------------
//  Données gardées en mémoire entre deux écrans
// -------------------------------------------------------------
const etat = {
  contacts: [],
  charge: false,
  recherche: '',
  filtre: 'tout',     // 'tout' ou un id de catégorie
  defilement: 0,
};
let nettoyagePrecedent = null;

async function chargerContacts(supabase) {
  const { data, error } = await supabase.from('contacts').select(COLONNES).order('nom');
  if (error) throw error;
  etat.contacts = data;
  etat.charge = true;
}

function memoriser(ligne) {
  const i = etat.contacts.findIndex((c) => c.id === ligne.id);
  if (i >= 0) etat.contacts[i] = ligne;
  else etat.contacts.push(ligne);
}


export default {
  id: 'infos',
  nom: 'Infos pratiques',
  icone: '📇',
  icone_svg: 'icones/modules/infos.svg',
  ordre: 7,

  async afficher(zone, contexte) {
    chargerStyle();
    if (nettoyagePrecedent) nettoyagePrecedent();
    const [, onglet, premier, second] = location.hash.replace(/^#\/?/, '').split('/');
    const choisi = onglet || dernierOnglet();

    if (choisi === 'memos') {
      const { afficherMemos } = await import('./memos.js');
      return afficherMemos(zone, contexte, premier, second);
    }
    if (choisi === 'fichiers') return afficherFichiers(zone);

    // Contacts
    if (premier === 'nouveau') return afficherFormulaire(zone, contexte, null);
    if (premier && second === 'modifier') return afficherFormulaire(zone, contexte, premier);
    if (premier) return afficherFiche(zone, contexte, premier);
    return afficherListe(zone, contexte);
  },
};


// =============================================================
//  ONGLET « FICHIERS » (construit à l'étape 7.2c)
// =============================================================
function afficherFichiers(zone) {
  noterOnglet('fichiers');
  zone.append(
    barreOnglets('fichiers'),
    h('div', { class: 'carte ip-vide' },
      h('p', { class: 'ip-vide-titre' }, '📄 Bientôt'),
      h('p', { class: 'petit' }, 'Les contrats, factures et autres PDF ou photos arrivent à la prochaine étape.')));
}


// =============================================================
//  ÉCRAN 1 — LA LISTE DES CONTACTS
// =============================================================
async function afficherListe(zone, contexte) {
  const { supabase, message } = contexte;
  noterOnglet('contacts');

  const recherche = barreRecherche({
    placeholder: 'Rechercher un contact…',
    valeur: etat.recherche,
    etiquettePlus: 'Nouveau contact',
    onRecherche: (v) => { etat.recherche = v; dessiner(); },
    onPlus: () => { etat.defilement = window.scrollY; aller('infos/contacts/nouveau'); },
  });
  const zoneFiltres = h('div', { class: 'ip-puces', role: 'group', 'aria-label': 'Catégories' });
  const zoneListe = h('div', { class: 'ip-liste' });
  const zoneBas = h('div', {});
  zone.append(barreOnglets('contacts'), recherche.element, zoneFiltres, zoneListe, zoneBas);

  function dessiner() {
    if (!zoneListe.isConnected) return;
    fermerLigneOuverte();

    // Filtres : seulement les catégories qui ont des contacts (dès 2).
    const presentes = CATEGORIES.filter((c) => etat.contacts.some((x) => categorie(x.categorie).id === c.id));
    if (etat.filtre !== 'tout' && !presentes.some((c) => c.id === etat.filtre)) etat.filtre = 'tout';
    vider(zoneFiltres);
    if (presentes.length > 1) {
      for (const c of [{ id: 'tout', nom: 'Tout' }, ...presentes.map((x) => ({ id: x.id, nom: `${x.icone} ${x.nom}` }))]) {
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
    if (!etat.contacts.length) {
      zoneListe.append(h('div', { class: 'carte ip-vide' },
        h('p', { class: 'ip-vide-titre' }, 'Aucun contact pour l’instant'),
        h('p', { class: 'petit' }, 'Touche + pour ajouter le pédiatre, la crèche, le plombier…')));
      return;
    }

    const visibles = etat.contacts
      .filter((c) => etat.filtre === 'tout' || categorie(c.categorie).id === etat.filtre)
      .filter((c) => correspond(texteRecherche(c), etat.recherche));
    if (!visibles.length) {
      zoneListe.append(h('p', { class: 'vide ip-aucun' }, etat.recherche.trim()
        ? `Aucun contact ne correspond à «\u00a0${etat.recherche.trim()}\u00a0».`
        : 'Aucun contact dans cette catégorie.'));
      return;
    }

    // Favoris en haut, puis une section par catégorie.
    const favoris = visibles.filter((c) => c.favori).sort(trierParNom);
    if (favoris.length) {
      zoneListe.append(h('section', { class: 'ip-section' },
        titreSection('★ Favoris', favoris.length),
        h('ul', { class: 'glisse-liste' }, favoris.map((c) => ligneContact(c, true)))));
    }
    for (const cat of CATEGORIES) {
      const liste = visibles.filter((c) => !c.favori && categorie(c.categorie).id === cat.id).sort(trierParNom);
      if (!liste.length) continue;
      zoneListe.append(h('section', { class: 'ip-section' },
        titreSection(`${cat.icone} ${cat.nom}`, liste.length),
        h('ul', { class: 'glisse-liste' }, liste.map((c) => ligneContact(c, false)))));
    }
    zoneBas.append(h('p', { class: 'petit centre ip-astuce' },
      'Astuce : touche 📞 pour appeler tout de suite, le nom pour voir la fiche, et fais glisser la ligne vers la gauche pour modifier ou supprimer.'));
  }

  // ---------- Une ligne ---------------------------------------
  function ligneContact(c, dansFavoris) {
    const cat = categorie(c.categorie);
    const tel = c.telephone1 || c.telephone2;
    const libelle = c.telephone1 ? c.libelle1 : c.libelle2;
    const details = avecPoints([
      dansFavoris ? cat.nom : null,
      tel ? `${libelle ? `${libelle} ` : ''}${tel}` : (c.email || null),
      !tel && !c.email && c.adresse ? `📍 ${c.adresse}` : null,
    ]);

    let cible = null;   // endroit touché : 📞 ou le reste de la ligne
    const li = ligneGlissable({
      classe: 'ip-ligne',
      contenu: [
        h('span', { class: 'ip-rond', 'aria-hidden': 'true' }, cat.icone),
        h('span', { class: 'ip-texte' },
          h('span', { class: 'ip-nom' }, c.nom),
          details.length ? h('span', { class: 'ip-details' }, details) : null),
        tel ? h('span', { class: 'ip-appel', 'data-action': 'appeler', 'aria-hidden': 'true' }, '📞') : null,
      ],
      actions: [
        { texte: 'Modifier', onclick: () => { etat.defilement = window.scrollY; aller(`infos/contacts/${c.id}/modifier`); } },
        { texte: 'Supprimer', classe: 'supprimer', onclick: () => supprimer(c) },
      ],
      onAppui: () => {
        const action = cible && cible.closest ? cible.closest('[data-action]') : null;
        if (action && action.dataset.action === 'appeler') {
          location.href = lienAppel(tel);
          return;
        }
        etat.defilement = window.scrollY;
        aller(`infos/contacts/${c.id}`);
      },
    });
    li.addEventListener('pointerdown', (ev) => { cible = ev.target; }, true);
    li.addEventListener('keydown', () => { cible = null; }, true);
    const bouton = li.querySelector('.glisse-avant');
    if (bouton) bouton.setAttribute('aria-label', `${c.nom}${tel ? `, ${tel}` : ''}. Touche pour voir la fiche.`);
    return li;
  }

  async function supprimer(c) {
    if (!confirm(`Supprimer le contact «\u00a0${c.nom}\u00a0» ?`)) return;
    const { error } = await supabase.from('contacts').delete().eq('id', c.id);
    if (error) return message(error.message, 'erreur');
    etat.contacts = etat.contacts.filter((x) => x.id !== c.id);
    dessiner();
    message(`«\u00a0${c.nom}\u00a0» supprimé`, 'succes');
  }

  // ---------- Chargement et synchro en direct -----------------
  let minuteur = null;
  function rechargerBientot() {
    clearTimeout(minuteur);
    minuteur = setTimeout(async () => {
      try {
        await chargerContacts(supabase);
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
    chargerContacts(supabase).then(dessiner).catch((e) => console.error('Infos pratiques : rechargement impossible', e));
  } else {
    zoneListe.append(h('p', { class: 'chargement' }, 'Chargement…'));
    try {
      await chargerContacts(supabase);
      dessiner();
    } catch (e) {
      vider(zoneListe);
      zoneListe.append(h('p', { class: 'vide' }, 'Impossible de charger les contacts. Vérifie ta connexion.'));
      message(e.message, 'erreur');
    }
  }

  const canal = supabase
    .channel('infos-contacts')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'contacts' }, rechargerBientot)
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
//  ÉCRAN 2 — LA FICHE D'UN CONTACT (lecture)
// =============================================================
async function lireContact(supabase, id) {
  let c = etat.contacts.find((x) => x.id === id) || null;
  if (!c) {
    const { data } = await supabase.from('contacts').select(COLONNES).eq('id', id).maybeSingle();
    c = data || null;
  }
  return c;
}

function introuvable(zone) {
  zone.append(h('div', { class: 'carte' },
    h('p', {}, 'Ce contact n’existe plus (il a peut-être été supprimé sur l’autre téléphone).'),
    h('a', { class: 'bouton large', href: '#/infos/contacts' }, '‹ Retour aux contacts')));
}

async function afficherFiche(zone, contexte, id) {
  const { supabase, message } = contexte;
  const c = await lireContact(supabase, id);
  if (!c) return introuvable(zone);
  const cat = categorie(c.categorie);
  const premierTel = c.telephone1 || c.telephone2;
  // WhatsApp : le premier numéro qui est un GSM.
  const whatsapp = numeroWhatsApp(c.telephone1) || numeroWhatsApp(c.telephone2);

  // ---------- Étoile « favori » -------------------------------
  const etoile = h('button', {
    type: 'button', class: `ip-etoile${c.favori ? ' actif' : ''}`,
    'aria-pressed': c.favori ? 'true' : 'false',
    'aria-label': c.favori ? 'Retirer des favoris' : 'Ajouter aux favoris',
  }, c.favori ? '★' : '☆');
  etoile.addEventListener('click', async () => {
    const valeur = !c.favori;
    const { error } = await supabase.from('contacts').update({ favori: valeur }).eq('id', c.id);
    if (error) return message(error.message, 'erreur');
    c.favori = valeur;
    memoriser(c);
    etoile.textContent = valeur ? '★' : '☆';
    etoile.classList.toggle('actif', valeur);
    etoile.setAttribute('aria-pressed', valeur ? 'true' : 'false');
    etoile.setAttribute('aria-label', valeur ? 'Retirer des favoris' : 'Ajouter aux favoris');
    message(valeur ? 'Ajouté aux favoris ★' : 'Retiré des favoris', 'succes');
  });

  // ---------- Les 5 boutons d'action --------------------------
  const action = (icone, texte, href, nouvelOnglet) => (href
    ? h('a', { class: 'ip-action', href, ...(nouvelOnglet ? { target: '_blank', rel: 'noopener' } : {}) },
      h('span', { class: 'ip-action-icone', 'aria-hidden': 'true' }, icone), h('span', {}, texte))
    : h('span', { class: 'ip-action inactif', 'aria-hidden': 'true' },
      h('span', { class: 'ip-action-icone' }, icone), h('span', {}, texte)));
  const actions = h('div', { class: 'ip-actions' },
    action('📞', 'Appeler', premierTel ? lienAppel(premierTel) : null),
    action('💬', 'SMS', premierTel ? lienSms(premierTel) : null),
    action('📲', 'WhatsApp', whatsapp ? lienWhatsApp(whatsapp) : null, true),
    action('✉️', 'E-mail', c.email ? `mailto:${c.email}` : null),
    action('🚗', 'Waze', c.adresse ? lienWaze(c.adresse) : null, true));

  // ---------- Lignes de détail --------------------------------
  const lignes = [];
  const ligneTel = (tel, libelle, defaut) => h('div', { class: 'ip-detail-ligne' },
    h('a', { class: 'ip-detail-lien', href: lienAppel(tel) },
      h('span', { class: 'ip-detail-nom' }, libelle || defaut),
      h('span', { class: 'ip-detail-valeur ip-detail-tel' }, tel)),
    h('a', { class: 'ip-detail-mini', href: lienSms(tel), 'aria-label': `SMS au ${tel}` }, '💬'),
    h('a', { class: 'ip-detail-mini', href: lienAppel(tel), 'aria-label': `Appeler le ${tel}` }, '📞'));
  if (c.telephone1) lignes.push(ligneTel(c.telephone1, c.libelle1, c.telephone2 ? 'Téléphone 1' : 'Téléphone'));
  if (c.telephone2) lignes.push(ligneTel(c.telephone2, c.libelle2, c.telephone1 ? 'Téléphone 2' : 'Téléphone'));
  if (c.email) {
    lignes.push(h('div', { class: 'ip-detail-ligne' },
      h('a', { class: 'ip-detail-lien', href: `mailto:${c.email}` },
        h('span', { class: 'ip-detail-nom' }, 'E-mail'),
        h('span', { class: 'ip-detail-valeur ip-detail-tel' }, c.email))));
  }
  if (c.adresse) {
    lignes.push(h('div', { class: 'ip-detail-bloc' },
      h('span', { class: 'ip-detail-nom' }, '📍 Adresse'),
      h('span', { class: 'ip-detail-valeur' }, c.adresse),
      h('div', { class: 'ip-boutons-carte' },
        h('a', { class: 'bouton principal ip-bouton-carte', href: lienWaze(c.adresse), target: '_blank', rel: 'noopener' }, '🚗 Waze'),
        h('a', { class: 'bouton ip-bouton-carte', href: lienPlans(c.adresse), target: '_blank', rel: 'noopener' }, '🗺️ Plans'))));
  }
  if (c.notes) {
    lignes.push(h('div', { class: 'ip-detail-bloc' },
      h('span', { class: 'ip-detail-nom' }, '📝 Notes'),
      h('span', { class: 'ip-detail-valeur ip-texte-long' }, c.notes)));
  }

  // (h('div') ignore les « null » : un append direct les écrirait.)
  zone.append(h('div', {},
    enteteFiche('Contacts', 'infos/contacts', `infos/contacts/${c.id}/modifier`),
    h('div', { class: 'ip-fiche-entete' },
      h('span', { class: 'ip-grand-rond', 'aria-hidden': 'true' }, cat.icone),
      h('div', { class: 'ip-fiche-titres' },
        h('h2', { class: 'ip-fiche-titre' }, c.nom),
        h('span', { class: 'ip-pilule' }, `${cat.icone} ${cat.nom}`)),
      etoile),
    actions,
    lignes.length
      ? h('section', { class: 'carte ip-details-carte' }, lignes)
      : h('p', { class: 'petit centre' }, 'Aucun numéro, e-mail ni adresse pour l’instant. Touche «\u00a0Modifier\u00a0» pour en ajouter.'),
    (premierTel || c.email)
      ? h('button', { type: 'button', class: 'bouton large ip-vcard', onclick: () => ajouterAuxContactsIphone(c, message) },
        '👤 Ajouter à mes contacts iPhone')
      : null));
}

// -------------------------------------------------------------
//  « Ajouter à mes contacts iPhone » : fabrique une carte de
//  contact (.vcf) et la propose au partage de l'iPhone (choisir
//  « Contacts »). Si le partage n'existe pas (ordinateur), le
//  fichier est téléchargé.
// -------------------------------------------------------------
function echapperVcard(t) {
  return String(t || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
}
function carteVcf(c) {
  const lignes = ['BEGIN:VCARD', 'VERSION:3.0', `FN:${echapperVcard(c.nom)}`, `N:${echapperVcard(c.nom)};;;;`];
  let n = 0;
  for (const [tel, libelle] of [[c.telephone1, c.libelle1], [c.telephone2, c.libelle2]]) {
    if (!tel) continue;
    n += 1;
    lignes.push(`item${n}.TEL;TYPE=VOICE:${tel}`);
    if (libelle) lignes.push(`item${n}.X-ABLabel:${echapperVcard(libelle)}`);
  }
  if (c.email) lignes.push(`EMAIL;TYPE=INTERNET:${c.email}`);
  if (c.adresse) lignes.push(`ADR;TYPE=WORK:;;${echapperVcard(adressePourCarte(c.adresse))};;;;`);
  if (c.notes) lignes.push(`NOTE:${echapperVcard(c.notes)}`);
  lignes.push('END:VCARD');
  return `${lignes.join('\r\n')}\r\n`;
}

async function ajouterAuxContactsIphone(c, message) {
  const nomFichier = `${c.nom.replace(/[^\p{L}\p{N} _.-]/gu, '').trim() || 'Contact'}.vcf`;
  const fichier = new File([carteVcf(c)], nomFichier, { type: 'text/vcard' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [fichier] })) {
      await navigator.share({ files: [fichier] });
      return;
    }
  } catch (e) {
    if (e && e.name === 'AbortError') return;   // partage annulé : rien à dire
    console.warn('Infos pratiques : partage impossible', e);
  }
  const url = URL.createObjectURL(fichier);
  const lien = h('a', { href: url, download: nomFichier });
  document.body.append(lien);
  lien.click();
  lien.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  message('Carte de contact téléchargée.', 'succes');
}


// =============================================================
//  ÉCRAN 3 — AJOUTER / MODIFIER UN CONTACT
// =============================================================
async function afficherFormulaire(zone, contexte, id) {
  const { supabase, message } = contexte;

  let existant = null;
  if (id) {
    existant = await lireContact(supabase, id);
    if (!existant) return introuvable(zone);
  }
  if (!etat.charge) chargerContacts(supabase).catch(() => {});   // pour les adresses déjà utilisées
  const depart = existant || {
    nom: '', categorie: etat.filtre !== 'tout' ? etat.filtre : 'divers',
    telephone1: '', libelle1: '', telephone2: '', libelle2: '', email: '', adresse: '', notes: '', favori: false,
  };
  let choixCategorie = categorie(depart.categorie).id;
  let favori = Boolean(depart.favori);
  let modifie = false;

  // ---------- Nom ---------------------------------------------
  const champNom = h('input', {
    type: 'text', id: 'contact-nom', maxlength: 80, autocomplete: 'off',
    autocapitalize: 'words', enterkeyhint: 'done', placeholder: 'Ex. : Dr Martin, crèche, plombier…',
  });
  champNom.value = depart.nom;
  champNom.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); champNom.blur(); } });

  const zoneCategories = pucesCategories(CATEGORIES, choixCategorie, (v) => { choixCategorie = v; modifie = true; });
  const ligneFavori = interrupteur('★ Favori (en haut de la liste)', favori, (v) => { favori = v; modifie = true; });

  // ---------- Téléphones --------------------------------------
  function champsTelephone(n, tel, libelle) {
    const champTel = h('input', {
      type: 'tel', id: `contact-tel${n}`, inputmode: 'tel', maxlength: 30, autocomplete: 'off',
      enterkeyhint: 'done', placeholder: n === 1 ? '02 123 45 67' : 'Autre numéro',
      'aria-label': `Téléphone ${n}`,
    });
    champTel.value = tel || '';
    const champLibelle = h('input', {
      type: 'text', maxlength: 20, autocomplete: 'off', autocapitalize: 'sentences', enterkeyhint: 'done',
      placeholder: n === 1 ? 'Cabinet…' : 'Urgences…', 'aria-label': `Étiquette du téléphone ${n}`,
    });
    champLibelle.value = libelle || '';
    for (const champ of [champTel, champLibelle]) {
      champ.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); champ.blur(); } });
    }
    champTel.addEventListener('input', () => champTel.classList.remove('ip-champ-erreur'));
    return { champTel, champLibelle, ligne: h('div', { class: 'ip-ligne-tel' }, champTel, champLibelle) };
  }
  const tel1 = champsTelephone(1, depart.telephone1, depart.libelle1);
  const tel2 = champsTelephone(2, depart.telephone2, depart.libelle2);
  const blocTel2 = h('div', { class: 'ip-bloc-tel2' }, h('label', { for: 'contact-tel2' }, 'Téléphone 2'), tel2.ligne);
  const boutonTel2 = h('button', { type: 'button', class: 'ip-lien-ajout' }, '+ Ajouter un 2e numéro');
  blocTel2.hidden = !(depart.telephone2 || depart.libelle2);
  boutonTel2.hidden = !blocTel2.hidden;
  boutonTel2.addEventListener('click', () => { blocTel2.hidden = false; boutonTel2.hidden = true; tel2.champTel.focus(); });

  // ---------- E-mail ------------------------------------------
  const champEmail = h('input', {
    type: 'email', id: 'contact-email', inputmode: 'email', maxlength: 254, autocomplete: 'off',
    autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'done', placeholder: 'nom@exemple.be',
  });
  champEmail.value = depart.email || '';
  champEmail.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); champEmail.blur(); } });
  champEmail.addEventListener('input', () => champEmail.classList.remove('ip-champ-erreur'));

  // ---------- Adresse (même recherche que le calendrier) ------
  const champAdresse = h('input', {
    type: 'text', id: 'contact-adresse', maxlength: 200, autocomplete: 'off',
    autocapitalize: 'sentences', enterkeyhint: 'done', placeholder: 'Rue, cabinet, magasin…',
  });
  champAdresse.value = depart.adresse || '';
  const zonePropositions = h('div', { class: 'ip-propositions', hidden: true });
  const noteAdresse = h('p', { class: 'petit ip-note' },
    'Les adresses viennent d’un service extérieur (à partir de 3 lettres).');
  let minuteurAdresses = null;
  let requeteAdresses = null;
  let numeroRecherche = 0;

  function fermerPropositions() {
    zonePropositions.hidden = true;
    clearTimeout(minuteurAdresses);
    if (requeteAdresses) requeteAdresses.abort();
    numeroRecherche += 1;
  }
  champAdresse.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') { ev.preventDefault(); champAdresse.blur(); }
    if (ev.key === 'Escape') fermerPropositions();
  });

  /** Adresses des autres contacts (déjà utilisées). */
  function adressesUtilisees(texte) {
    const vus = new Set();
    const liste = [];
    for (const c of etat.contacts) {
      const a = (c.adresse || '').trim();
      if (!a || vus.has(a.toLowerCase()) || (existant && c.id === existant.id)) continue;
      vus.add(a.toLowerCase());
      if (texte && !a.toLowerCase().includes(texte.toLowerCase())) continue;
      liste.push(a);
    }
    return liste.slice(0, 4);
  }
  function choisirAdresse(valeur) {
    champAdresse.value = valeur;
    modifie = true;
    fermerPropositions();
  }
  function dessinerPropositions(texte, adresses, attribution) {
    vider(zonePropositions);
    const deja = texte ? adressesUtilisees(texte) : [];
    const ligneChoix = (icone, titre, detail, valeur) => h('button', {
      type: 'button', class: 'ip-proposition',
      onpointerdown: (e) => e.preventDefault(),   // le champ garde le focus jusqu'au choix
      onclick: () => choisirAdresse(valeur),
    }, h('span', { class: 'ip-proposition-icone', 'aria-hidden': 'true' }, icone),
    h('span', { class: 'ip-proposition-texte' },
      h('span', { class: 'ip-proposition-titre' }, titre),
      detail ? h('span', { class: 'ip-proposition-detail' }, detail) : null));
    if (deja.length) {
      zonePropositions.append(h('div', { class: 'ip-proposition-section' }, 'Déjà utilisées'),
        ...deja.map((a) => {
          const [nom, ...reste] = a.split(' · ');
          return ligneChoix('🕘', nom, reste.join(' · '), a);
        }));
    }
    if (adresses.length) {
      zonePropositions.append(h('div', { class: 'ip-proposition-section' }, 'Adresses'),
        ...adresses.map((a) => ligneChoix('📍', a.titre, a.detail, a.valeur)));
    }
    if (attribution && adresses.length) zonePropositions.append(h('div', { class: 'ip-proposition-attribution' }, 'Adresses © OpenStreetMap'));
    zonePropositions.hidden = !deja.length && !adresses.length;
  }
  async function chercherAdresses(texte) {
    const numero = ++numeroRecherche;
    if (requeteAdresses) requeteAdresses.abort();
    requeteAdresses = new AbortController();
    try {
      const url = `${ADRESSES_URL}?q=${encodeURIComponent(texte)}&limit=10&lang=fr&lat=${ADRESSES_CENTRE.lat}&lon=${ADRESSES_CENTRE.lon}`;
      const reponse = await fetch(url, { signal: requeteAdresses.signal });
      if (!reponse.ok) throw new Error(`HTTP ${reponse.status}`);
      const donnees = await reponse.json();
      if (numero !== numeroRecherche || document.activeElement !== champAdresse) return;
      const vus = new Set();
      const adresses = (donnees.features || []).map(lireAdresse).filter((a) => {
        if (!a || vus.has(a.valeur)) return false;
        vus.add(a.valeur);
        return true;
      });
      adresses.sort((a, b) => (b.pays === 'BE') - (a.pays === 'BE'));   // la Belgique d'abord
      dessinerPropositions(texte, adresses.slice(0, 5), true);
    } catch (e) {
      if (e.name !== 'AbortError') console.warn('Infos pratiques : recherche d’adresses indisponible', e);
    }
  }
  function majPropositions() {
    const texte = champAdresse.value.trim();
    clearTimeout(minuteurAdresses);
    dessinerPropositions(texte, [], false);
    if (texte.length >= ADRESSES_MIN_LETTRES) {
      minuteurAdresses = setTimeout(() => chercherAdresses(texte), 300);
    } else {
      if (requeteAdresses) requeteAdresses.abort();
      numeroRecherche += 1;
    }
  }
  champAdresse.addEventListener('input', majPropositions);
  champAdresse.addEventListener('focus', majPropositions);
  champAdresse.addEventListener('blur', () => setTimeout(fermerPropositions, 150));

  // ---------- Notes -------------------------------------------
  const champNotes = texteGrandissant({
    id: 'contact-notes', rows: 2, maxlength: 2000, placeholder: 'Horaires, numéro de patient, remarques…',
  }, depart.notes);

  // ---------- Enregistrer / annuler ---------------------------
  const boutonEnregistrer = h('button', { type: 'button', class: 'bouton principal' }, existant ? 'Enregistrer' : 'Ajouter');
  const boutonAnnuler = h('button', { type: 'button', class: 'bouton' }, 'Annuler');
  const quitter = (idFiche) => (idFiche ? aller(`infos/contacts/${idFiche}`, true) : aller('infos/contacts', true));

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
    const nom = champNom.value.trim();
    if (!nom) return refuser(champNom, 'Écris le nom du contact.');
    let t1 = tel1.champTel.value.trim();
    let l1 = tel1.champLibelle.value.trim();
    let t2 = tel2.champTel.value.trim();
    let l2 = tel2.champLibelle.value.trim();
    for (const [t, champ] of [[t1, tel1.champTel], [t2, tel2.champTel]]) {
      if (!TELEPHONE_VALIDE.test(t)) {
        return refuser(champ, 'Un numéro ne peut contenir que des chiffres, des espaces et + . / - ( ).');
      }
    }
    // Un seul numéro écrit dans la 2e case : il passe en premier.
    if (!t1 && t2) { t1 = t2; l1 = l2 || l1; t2 = ''; l2 = ''; }
    if (!t2) l2 = '';
    if (!t1 && !t2) { l1 = ''; }
    const email = champEmail.value.trim().toLowerCase();
    if (email && !EMAIL_VALIDE.test(email)) return refuser(champEmail, 'Cette adresse e-mail ne semble pas complète.');

    const donnees = {
      nom,
      categorie: choixCategorie,
      telephone1: t1,
      libelle1: l1,
      telephone2: t2,
      libelle2: l2,
      email,
      adresse: champAdresse.value.trim(),
      notes: champNotes.value.trim(),
      favori,
    };
    boutonEnregistrer.disabled = true;
    boutonEnregistrer.textContent = 'Enregistrement…';
    const requete = existant
      ? supabase.from('contacts').update(donnees).eq('id', existant.id)
      : supabase.from('contacts').insert(donnees);
    const { data, error } = await requete.select(COLONNES).single();
    if (error) {
      boutonEnregistrer.disabled = false;
      boutonEnregistrer.textContent = existant ? 'Enregistrer' : 'Ajouter';
      return message(`Impossible d’enregistrer : ${error.message}`, 'erreur');
    }
    memoriser(data);
    modifie = false;
    message(existant ? 'Contact enregistré ✅' : 'Contact ajouté ✅', 'succes');
    quitter(data.id);
  });

  async function supprimerContact() {
    if (!confirm(`Supprimer le contact «\u00a0${existant.nom}\u00a0» ?`)) return;
    const { error } = await supabase.from('contacts').delete().eq('id', existant.id);
    if (error) return message(error.message, 'erreur');
    etat.contacts = etat.contacts.filter((c) => c.id !== existant.id);
    message(`«\u00a0${existant.nom}\u00a0» supprimé`, 'succes');
    quitter(null);
  }

  // ---------- Mise en page ------------------------------------
  const formulaire = h('div', { class: 'ip-formulaire' },
    h('a', {
      class: 'ip-retour',
      href: existant ? `#/infos/contacts/${existant.id}` : '#/infos/contacts',
      onclick: (ev) => { ev.preventDefault(); boutonAnnuler.click(); },
    }, existant ? '‹ Fiche' : '‹ Contacts'),
    h('h2', { class: 'ip-formulaire-titre' }, existant ? 'Modifier le contact' : 'Nouveau contact'),

    h('section', { class: 'carte ip-carte ip-champs' },
      h('label', { for: 'contact-nom' }, 'Nom'),
      champNom,
      h('label', {}, 'Catégorie'),
      zoneCategories,
      ligneFavori),

    h('section', { class: 'carte ip-carte ip-champs' },
      h('label', { for: 'contact-tel1' }, 'Téléphone'),
      tel1.ligne,
      blocTel2,
      boutonTel2,
      h('label', { for: 'contact-email' }, 'E-mail'),
      champEmail),

    h('section', { class: 'carte ip-carte ip-champs' },
      h('label', { for: 'contact-adresse' }, 'Adresse'),
      champAdresse,
      zonePropositions,
      noteAdresse,
      h('label', { for: 'contact-notes' }, 'Notes'),
      champNotes),

    h('p', { class: 'petit ip-rappel' }, `🔒 ${RAPPEL_SECURITE}`),

    existant
      ? h('button', { type: 'button', class: 'bouton discret large ip-supprimer', onclick: supprimerContact }, '🗑️ Supprimer le contact')
      : null,

    h('div', { class: 'ip-barre-bas' }, boutonAnnuler, boutonEnregistrer));
  formulaire.addEventListener('input', () => { modifie = true; });
  formulaire.addEventListener('change', () => { modifie = true; });

  zone.append(formulaire);
  if (!existant) champNom.focus();
}
