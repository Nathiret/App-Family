// =============================================================
//  ENFANTS — CROISSANCE : POIDS, TAILLE, PÉRIMÈTRE CRÂNIEN
// =============================================================
//    blocCroissance()            sur la fiche : les dernières mesures
//    #/enfants/<id>/croissance   la courbe et toutes les mesures
//
//  Une seule ligne par enfant et par jour (table « mesures »,
//  supabase/16-famille.sql). La base garde des grammes et des
//  millimètres ; l'écran montre des kg et des cm.
//
//  La courbe montre seulement les mesures notées : pas de
//  percentiles, pas d'avis. Le carnet de santé fait foi.
// =============================================================

import { h } from '../../core/ui.js';
import { ligneGlissable } from '../../core/glisser.js';
import { enteteFiche, titreSection } from '../infos/commun.js';
import {
  charger, etat, trouver, introuvable, suivre, texteErreur, chargerStyle,
  aujourdhui, dateCourte, dateLongue, ecartJours, plusMois, age, nbsp,
} from './commun.js';
import { ouvrirPanneau } from './panneau.js';

// -------------------------------------------------------------
//  RÉGLAGES
// -------------------------------------------------------------
//  « diviseur » : pour passer de la base (g, mm) à l'écran (kg, cm).
//  « min » et « max » : les limites de la base (fautes de frappe).
//  « ecartMin » : hauteur minimale du dessin, pour qu'une toute
//  petite différence ne ressemble pas à une montagne.
const TYPES = [
  { id: 'poids',     colonne: 'poids_g',      nom: 'Poids',     titre: 'Poids',             unite: 'kg', diviseur: 1000, min: 200, max: 200000, ecartMin: 1000, exemple: '3,45' },
  { id: 'taille',    colonne: 'taille_mm',    nom: 'Taille',    titre: 'Taille',            unite: 'cm', diviseur: 10,   min: 200, max: 2500,   ecartMin: 50,   exemple: '50' },
  { id: 'perimetre', colonne: 'perimetre_mm', nom: 'Périmètre', titre: 'Périmètre crânien', unite: 'cm', diviseur: 10,   min: 100, max: 800,    ecartMin: 20,   exemple: '34,5' },
];
const HAUTEUR_COURBE = 220;

let typeChoisi = 'poids';              // gardé tant que l'app reste ouverte

const mesuresDe = (idEnfant) => etat.mesures.filter((m) => m.enfant_id === idEnfant)
  .sort((a, b) => a.jour.localeCompare(b.jour));
const nombre = (n) => n.toLocaleString('fr-BE', { maximumFractionDigits: 3, useGrouping: false });
const valeur = (t, brut) => `${nombre(brut / t.diviseur)}${nbsp}${t.unite}`;
const ageLe = (e, jour) => (jour === e.naissance ? 'À la naissance' : age(e.naissance, jour));

function relecture(contexte, redessiner) {
  return async () => {
    try { await charger(contexte); } catch (err) { console.error(err); }
    redessiner();
  };
}

/** Date de naissance corrigée : la mesure de naissance suit. */
export async function recalerMesureNaissance(contexte, idEnfant, ancienne, nouvelle) {
  if (!ancienne || !nouvelle || ancienne === nouvelle) return;
  const m = mesuresDe(idEnfant).find((x) => x.jour === ancienne);
  if (!m) return;
  const { error } = await contexte.supabase.from('mesures').update({ jour: nouvelle }).eq('id', m.id);
  if (error) console.error('Enfants : mesure de naissance non déplacée', error);
}


// =============================================================
//  LIRE CE QUI EST ÉCRIT
// =============================================================
/**
 * « 3,45 », « 3.45 kg » ou « 3450 » → 3450 (grammes).
 * « 50,5 » → 505 (millimètres).
 * Renvoie { brut } (null si le champ est vide) ou { erreur }.
 */
export function lireMesure(t, texte) {
  const propre = String(texte || '').toLowerCase().replace(/\s/g, '').replace(',', '.');
  if (!propre) return { brut: null };
  const trouve = propre.match(/^(\d+(?:\.\d+)?)(kg|g|cm)?$/);
  if (!trouve) return { erreur: 'Pas compris' };
  const n = Number(trouve[1]);
  const unite = trouve[2];
  if (unite && (t.unite === 'cm') !== (unite === 'cm')) return { erreur: `À écrire en ${t.unite}` };
  // Sans unité, un poids de 200 ou plus est forcément en grammes.
  const enGrammes = t.unite === 'kg' && (unite === 'g' || (!unite && n >= 200));
  const brut = Math.round(enGrammes ? n : n * t.diviseur);
  if (brut < t.min || brut > t.max) return { erreur: 'À vérifier' };
  return { brut };
}


// =============================================================
//  PANNEAU — AJOUTER OU MODIFIER
// =============================================================
/** « m » : la mesure à modifier, ou null pour en ajouter une au jour donné. */
function panneauMesure(contexte, e, m, jourPropose, rafraichir) {
  const { supabase, message } = contexte;
  const naissance = !m && jourPropose === e.naissance;
  const titre = m ? 'Modifier la mesure' : (naissance ? 'Mesures de naissance' : 'Nouvelle mesure');

  ouvrirPanneau(titre, (fermer) => {
    const champJour = h('input', {
      type: 'date', id: 'en-cr-jour', class: 'en-panneau-champ', min: e.naissance, max: aujourdhui(),
    });
    champJour.value = m ? m.jour : jourPropose;
    const note = h('p', { class: 'petit en-panneau-note', hidden: true });
    const valider = h('button', { type: 'button', class: 'bouton principal large' }, m ? 'Enregistrer' : 'Ajouter');

    const champs = TYPES.map((t) => {
      const champ = h('input', {
        type: 'text', inputmode: 'decimal', id: `en-cr-${t.id}`, maxlength: 10, autocomplete: 'off',
        enterkeyhint: 'done', class: 'en-panneau-champ', placeholder: t.exemple, 'aria-describedby': `en-cr-lu-${t.id}`,
      });
      const lu = h('div', { class: 'en-cr-lu', id: `en-cr-lu-${t.id}`, 'aria-live': 'polite' });
      const ecrire = (brut) => {
        champ.value = brut ? nombre(brut / t.diviseur) : '';
        montrer();
      };
      // Sous le champ : exactement ce qui sera enregistré.
      function montrer() {
        const r = lireMesure(t, champ.value);
        lu.classList.toggle('erreur', Boolean(r.erreur));
        lu.textContent = r.erreur || (r.brut ? `= ${valeur(t, r.brut)}` : '');
      }
      champ.addEventListener('input', () => { c.repris = null; montrer(); });
      champ.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); champ.blur(); } });
      const c = { t, champ, lu, ecrire, repris: null };
      ecrire(m ? m[t.colonne] : null);
      return c;
    });

    // Déjà une mesure ce jour-là : on la complète, et ses valeurs s'affichent.
    let existante = null;
    function suivreJour() {
      for (const c of champs) if (c.repris !== null) { c.repris = null; c.ecrire(null); }
      existante = m ? null : mesuresDe(e.id).find((x) => x.jour === champJour.value) || null;
      note.hidden = !existante;
      note.textContent = existante ? 'Il y a déjà une mesure ce jour-là : tu la complètes.' : '';
      if (!existante) return;
      for (const c of champs) {
        const brut = existante[c.t.colonne];
        if (brut && !c.champ.value.trim()) { c.ecrire(brut); c.repris = brut; }
      }
    }
    champJour.addEventListener('change', suivreJour);
    suivreJour();

    valider.addEventListener('click', async () => {
      const jour = champJour.value;
      if (!jour) return message('Choisis la date.', 'erreur');
      if (jour > aujourdhui()) return message('La date est dans le futur.', 'erreur');
      if (jour < e.naissance) return message('La date est avant la naissance.', 'erreur');
      const donnees = { jour };
      for (const c of champs) {
        const r = lireMesure(c.t, c.champ.value);
        if (r.erreur) { c.champ.focus(); return message(`${c.t.titre} : vérifie le nombre.`, 'erreur'); }
        donnees[c.t.colonne] = r.brut;
      }
      if (!TYPES.some((t) => donnees[t.colonne])) return message('Écris au moins une mesure.', 'erreur');
      const doublon = `Il y a déjà une mesure le ${dateLongue(jour, false)}.`;
      if (m && mesuresDe(e.id).some((x) => x.id !== m.id && x.jour === jour)) return message(doublon, 'erreur');

      const cible = m || existante;
      valider.disabled = true;
      const { data, error } = cible
        ? await supabase.from('mesures').update(donnees).eq('id', cible.id).select('id')
        : await supabase.from('mesures').insert({ enfant_id: e.id, ...donnees }).select('id');
      if (error || !data.length) {
        valider.disabled = false;
        if (error && error.code === '23505') {
          // Ajoutée à l'instant sur l'autre téléphone : on relit, puis on complète.
          try { await charger(contexte); } catch (err) { console.error(err); }
          suivreJour();
          return message(doublon, 'erreur');
        }
        return message(error ? texteErreur(error) : 'Cette mesure n’existe plus.', 'erreur');
      }
      fermer();
      message(m ? 'Mesure enregistrée ✅' : 'Mesure ajoutée ✅', 'succes');
      await rafraichir();
    });

    return [
      h('h3', { class: 'en-panneau-titre' }, titre),
      h('label', { class: 'en-panneau-question en-panneau-etiquette', for: 'en-cr-jour' }, 'Date'),
      champJour,
      note,
      h('div', { class: 'en-cr-champs' }, champs.map((c) => h('div', {},
        h('label', { class: 'en-panneau-question en-panneau-etiquette', for: c.champ.id }, c.t.nom,
          h('span', { class: 'en-cr-unite' }, ` ${c.t.unite}`)),
        c.champ, c.lu))),
      valider,
      m ? h('button', {
        type: 'button', class: 'bouton discret large',
        onclick: () => { fermer(); supprimer(contexte, m, rafraichir); },
      }, '🗑️ Supprimer la mesure')
        : h('button', { type: 'button', class: 'bouton discret large', onclick: () => fermer() }, 'Annuler'),
    ];
  });
}

async function supprimer(contexte, m, rafraichir) {
  if (!confirm(`Supprimer la mesure du ${dateLongue(m.jour, false)}${nbsp}?`)) return;
  const { error } = await contexte.supabase.from('mesures').delete().eq('id', m.id);
  if (error) return contexte.message(texteErreur(error), 'erreur');
  await rafraichir();
}


// =============================================================
//  SUR LA FICHE
// =============================================================
export function blocCroissance(e, contexte, redessiner) {
  // Avant la naissance (ou sans date) : rien à mesurer.
  if (e.a_naitre || !e.naissance) return null;
  const rafraichir = relecture(contexte, redessiner);
  const liste = mesuresDe(e.id);
  const ajouter = (jour, texte, classe = '') => h('button', {
    type: 'button', class: `bouton ${classe}`.trim(), onclick: () => panneauMesure(contexte, e, null, jour, rafraichir),
  }, texte);

  if (!liste.length) {
    return h('div', { class: 'en-va-bloc' }, titreSection('Croissance'),
      h('section', { class: 'carte en-va-carte' },
        h('div', { class: 'en-va-prochain' },
          h('span', { class: 'ip-rond', 'aria-hidden': 'true' }, '📏'),
          h('span', { class: 'en-va-texte' }, h('span', { class: 'petit' }, 'Poids, taille et périmètre crânien, à recopier du carnet.'))),
        h('div', { class: 'en-va-boutons' },
          e.naissance === aujourdhui() ? null : ajouter(e.naissance, 'À la naissance'),
          ajouter(aujourdhui(), '+ Mesure', 'principal'))));
  }
  const derniers = TYPES.map((t) => ({ t, m: [...liste].reverse().find((x) => x[t.colonne]) }));
  return h('div', { class: 'en-va-bloc' }, titreSection('Croissance'),
    h('section', { class: 'carte en-va-carte' },
      h('a', { class: 'en-cr-derniers', href: `#/enfants/${e.id}/croissance` }, derniers.map(({ t, m }) =>
        h('span', { class: 'en-cr-dernier' },
          h('span', { class: 'en-cr-nom' }, t.nom),
          h('span', { class: 'en-cr-valeur' }, m ? valeur(t, m[t.colonne]) : '–'),
          h('span', { class: 'en-cr-date' }, m ? dateCourte(m.jour) : nbsp)))),
      h('div', { class: 'en-va-boutons' },
        h('a', { class: 'bouton', href: `#/enfants/${e.id}/croissance` }, 'Voir la courbe'),
        ajouter(aujourdhui(), '+ Mesure', 'principal'))));
}


// =============================================================
//  LA COURBE
// =============================================================
const NS = 'http://www.w3.org/2000/svg';
function svg(balise, attributs, ...enfants) {
  const el = document.createElementNS(NS, balise);
  for (const [k, v] of Object.entries(attributs)) el.setAttribute(k, String(v));
  el.append(...enfants);
  return el;
}

/** Pas « rond » (1, 2 ou 5 × 10ⁿ) pour avoir 3 à 5 traits. */
function pasRond(etendue) {
  const brut = etendue / 4;
  const p = 10 ** Math.floor(Math.log10(brut));
  return [1, 2, 5, 10].map((x) => x * p).find((x) => x >= brut);
}

/** Repères d'âge sous la courbe : semaines, mois ou années. */
function reperesAge(e, debut, fin) {
  const etendue = fin - debut;
  if (etendue <= 98) {
    const pas = etendue <= 42 ? 1 : 2;
    const res = [];
    for (let s = Math.ceil(debut / 7 / pas) * pas; s * 7 <= fin; s += pas) res.push({ x: s * 7, texte: String(s) });
    return { unite: 'Âge en semaines', reperes: res };
  }
  const mois = etendue / 30.44;
  const pas = [1, 2, 3, 6, 12, 24, 36].find((p) => mois / p <= 7) || 48;
  const enAns = pas >= 12;
  const res = [];
  for (let k = 0; ; k += pas) {
    const x = ecartJours(e.naissance, plusMois(e.naissance, k));
    if (x > fin) break;
    if (x >= debut) res.push({ x, texte: String(enAns ? k / 12 : k) });
  }
  return { unite: enAns ? 'Âge en années' : 'Âge en mois', reperes: res };
}

/**
 * Le dessin. Toucher (ou survoler) choisit la mesure la plus proche ;
 * « onChoix » écrit sa valeur au-dessus.
 */
function dessinerCourbe(e, t, points, largeur, choisi, onChoix) {
  const H = HAUTEUR_COURBE;
  const valeurs = points.map((p) => p[t.colonne]);
  let bas = Math.min(...valeurs);
  let haut = Math.max(...valeurs);
  if (haut - bas < t.ecartMin) { const c = (haut + bas) / 2; bas = c - t.ecartMin / 2; haut = c + t.ecartMin / 2; }
  const pas = pasRond(haut - bas);
  bas = Math.max(0, Math.floor(bas / pas) * pas);
  haut = Math.ceil(haut / pas) * pas;
  const traits = [];
  for (let v = bas; v <= haut + pas / 100; v += pas) traits.push(v);
  const textes = traits.map((v) => nombre(v / t.diviseur));

  const gauche = 12 + Math.max(...textes.map((x) => x.length)) * 7;
  const droite = 14;
  const dessus = 12;
  const dessous = 26;
  const jours = points.map((p) => ecartJours(e.naissance, p.jour));
  const debut = jours[0];
  const fin = jours[jours.length - 1];
  const marge = 8;                     // le premier point ne touche pas les nombres
  const X = (j) => gauche + marge + ((j - debut) / (fin - debut)) * (largeur - gauche - droite - marge);
  const Y = (v) => dessus + (1 - (v - bas) / (haut - bas)) * (H - dessus - dessous);
  const { unite, reperes } = reperesAge(e, debut, fin);

  const dessin = svg('svg', {
    class: 'en-cr-dessin', viewBox: `0 0 ${largeur} ${H}`, width: largeur, height: H, role: 'img',
    'aria-label': `${t.titre} : ${points.length} mesures, de ${valeur(t, valeurs[0])} à ${valeur(t, valeurs[valeurs.length - 1])}`,
  });
  traits.forEach((v, i) => {
    dessin.append(
      svg('line', { class: 'en-cr-trait', x1: gauche, x2: largeur - droite + 6, y1: Y(v), y2: Y(v) }),
      svg('text', { class: 'en-cr-texte', x: gauche - 7, y: Y(v) + 4, 'text-anchor': 'end' }, textes[i]));
  });
  for (const r of reperes) {
    dessin.append(svg('text', { class: 'en-cr-texte', x: X(r.x), y: H - 7, 'text-anchor': 'middle' }, r.texte));
  }
  const repere = svg('line', { class: 'en-cr-repere', y1: dessus, y2: H - dessous });
  dessin.append(repere,
    svg('polyline', { class: 'en-cr-ligne', points: points.map((p, i) => `${X(jours[i]).toFixed(1)},${Y(valeurs[i]).toFixed(1)}`).join(' ') }));
  const ronds = points.map((p, i) => {
    const rond = svg('circle', { class: 'en-cr-point', cx: X(jours[i]), cy: Y(valeurs[i]), r: 4.5 });
    dessin.append(rond);
    return rond;
  });

  let actuel = -1;
  function choisir(i) {
    if (i === actuel) return;
    if (actuel >= 0) { ronds[actuel].classList.remove('choisi'); ronds[actuel].setAttribute('r', 4.5); }
    actuel = i;
    ronds[i].classList.add('choisi');
    ronds[i].setAttribute('r', 7);
    repere.setAttribute('x1', X(jours[i]));
    repere.setAttribute('x2', X(jours[i]));
    onChoix(points[i]);
  }
  const viser = (ev) => {
    const x = ev.clientX - dessin.getBoundingClientRect().left;
    let mieux = 0;
    jours.forEach((j, i) => { if (Math.abs(X(j) - x) < Math.abs(X(jours[mieux]) - x)) mieux = i; });
    choisir(mieux);
  };
  dessin.addEventListener('pointerdown', viser);
  dessin.addEventListener('pointermove', viser);
  const depart = points.findIndex((p) => p.id === choisi);
  choisir(depart >= 0 ? depart : points.length - 1);
  return { dessin, unite };
}

let observateur = null;                // suit la largeur de l'écran (ordinateur, iPhone tourné)

function carteCourbe(e, liste) {
  const zone = h('section', { class: 'carte en-cr-carte' });
  let choisi = null;
  let largeurDessin = 0;
  const onglets = h('div', { class: 'ip-onglets en-cr-onglets', role: 'group', 'aria-label': 'Quelle mesure' });
  const lecture = h('div', { class: 'en-cr-lecture', 'aria-live': 'polite' });
  const place = h('div', { class: 'en-cr-place' });
  const pied = h('div', { class: 'en-cr-pied' });

  function dessiner() {
    const t = TYPES.find((x) => x.id === typeChoisi);
    const points = liste.filter((m) => m[t.colonne]);
    onglets.replaceChildren(...TYPES.map((x) => h('button', {
      type: 'button', class: `ip-onglet${x === t ? ' actif' : ''}`, 'aria-pressed': x === t ? 'true' : 'false',
      onclick: () => { typeChoisi = x.id; dessiner(); },
    }, x.nom)));
    const lire = (m) => {
      choisi = m.id;
      lecture.replaceChildren(
        h('span', { class: 'en-cr-grand' }, valeur(t, m[t.colonne])),
        h('span', { class: 'en-cr-quand' }, `${dateCourte(m.jour)} · ${ageLe(e, m.jour)}`));
    };
    pied.textContent = '';
    if (!points.length) {
      lecture.replaceChildren();
      place.replaceChildren(h('p', { class: 'petit en-cr-rien' }, `Aucune mesure pour «${nbsp}${t.titre}${nbsp}».`));
    } else if (points.length === 1) {
      lire(points[0]);
      place.replaceChildren(h('p', { class: 'petit en-cr-rien' }, 'La courbe apparaîtra à la deuxième mesure.'));
    } else {
      if (!largeurDessin) return;
      const { dessin, unite } = dessinerCourbe(e, t, points, largeurDessin, choisi, lire);
      place.replaceChildren(dessin);
      pied.textContent = unite;
    }
  }
  if (observateur) observateur.disconnect();
  observateur = new ResizeObserver(() => {
    const l = Math.floor(place.clientWidth);
    if (l && l !== largeurDessin) { largeurDessin = l; dessiner(); }
  });
  zone.append(onglets, lecture, place, pied);
  dessiner();
  observateur.observe(place);
  return zone;
}


// =============================================================
//  ÉCRAN — CROISSANCE
// =============================================================
export async function afficherCroissance(zone, contexte, id) {
  chargerStyle();
  return suivre(zone, contexte, (racine, redessiner) => {
    const e = trouver(id);
    if (!e) { introuvable(racine); return null; }
    const entete = [enteteFiche(e.prenom, `enfants/${id}`), h('h2', { class: 'en-cl-grand-titre' }, 'Croissance')];
    if (e.a_naitre || !e.naissance) {
      racine.replaceChildren(h('div', {}, entete, h('div', { class: 'carte ip-vide' },
        h('p', { class: 'ip-vide-titre' }, 'Pas encore de mesures'),
        h('p', { class: 'petit' }, e.a_naitre ? 'Elles se notent après la naissance.' : 'Ajoute d’abord la date de naissance.'))));
      return null;
    }
    const rafraichir = relecture(contexte, redessiner);
    const liste = mesuresDe(id);
    const ouvrir = (m, jour) => panneauMesure(contexte, e, m, jour, rafraichir);
    const resume = (m) => TYPES.filter((t) => m[t.colonne])
      .map((t) => `${t.id === 'perimetre' ? 'tête ' : ''}${valeur(t, m[t.colonne])}`).join(' · ');

    racine.replaceChildren(h('div', { class: 'en-cr' },
      entete,
      liste.length ? carteCourbe(e, liste) : h('div', { class: 'carte ip-vide' },
        h('p', { class: 'ip-vide-titre' }, 'Aucune mesure pour l’instant'),
        h('p', { class: 'petit' }, 'Recopie celles du carnet de santé, une date à la fois.')),
      h('div', { class: 'en-va-boutons en-cr-actions' },
        // Tant qu'il n'y a pas de mesure à la date de naissance.
        liste.some((m) => m.jour === e.naissance) || e.naissance === aujourdhui() ? null
          : h('button', { type: 'button', class: 'bouton', onclick: () => ouvrir(null, e.naissance) }, 'À la naissance'),
        h('button', { type: 'button', class: 'bouton principal', onclick: () => ouvrir(null, aujourdhui()) }, '+ Mesure')),
      liste.length ? titreSection('Toutes les mesures', liste.length) : null,
      liste.length ? h('ul', { class: 'glisse-liste' }, [...liste].reverse().map((m) => ligneGlissable({
        contenu: [h('span', { class: 'en-va-texte' },
          h('span', { class: 'en-cr-mesure' }, resume(m)),
          h('span', { class: 'en-va-detail' }, `${dateCourte(m.jour)} · ${ageLe(e, m.jour)}`))],
        actions: [{ texte: 'Supprimer', classe: 'supprimer', onclick: () => supprimer(contexte, m, rafraichir) }],
        onAppui: () => ouvrir(m),
      }))) : null,
      h('p', { class: 'petit en-cr-note' }, 'Un simple relevé : le carnet de santé et le médecin font foi.')));
    return null;
  });
}
