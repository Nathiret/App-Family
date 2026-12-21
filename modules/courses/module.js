// =============================================================
//  MODULE « COURSES »
// =============================================================
//  - Liste de courses partagée, mise à jour en direct sur les
//    deux téléphones
//  - Ajout rapide : nom, quantité (texte libre), rayon
//  - Cocher / décocher, modifier, supprimer
//  - « Retirer les articles cochés » en une fois ; si des articles
//    cochés sont suivis dans le Stock (module Stock / Placards
//    actif), l'écran « Ranger dans le stock » s'ouvre d'abord
//    (#/courses/ranger, écran écrit dans modules/stocks/module.js)
//  - Suggestions à partir des articles souvent achetés ; le rayon
//    de la dernière fois est repris automatiquement
//
//  Base de données : tables « articles_courses » et
//  « articles_frequents » (script supabase/02-courses.sql).
//
//  Les textes affichés sont écrits directement ici : pour en
//  changer un, cherche la phrase dans ce fichier et modifie-la.
// =============================================================

import { h, vider } from '../../core/ui.js';


// -------------------------------------------------------------
//  LISTE DES RAYONS (dans l'ordre du magasin)
// -------------------------------------------------------------
//  - Tu peux changer librement le NOM et l'ICÔNE d'un rayon,
//    et l'ordre des lignes.
//  - Ne change PAS l'« id » d'un rayon existant : les articles
//    déjà enregistrés avec cet id iraient dans « Divers ».
//  - Pour ajouter un rayon : copie une ligne et donne-lui un
//    nouvel id (minuscules, sans espace ni accent).
//  - Cette liste sert aussi aux modules Recettes et Repas
//    (« export ») : les ingrédients sont rangés dans ces rayons.
// -------------------------------------------------------------
export const RAYONS = [
  { id: 'fruits-legumes', icone: '🥕', nom: 'Fruits et légumes' },
  { id: 'boulangerie',    icone: '🥖', nom: 'Boulangerie' },
  { id: 'boucherie',      icone: '🥩', nom: 'Boucherie, charcuterie, poisson' },
  { id: 'cremerie',       icone: '🧀', nom: 'Crèmerie (lait, œufs, fromages, yaourts)' },
  { id: 'epicerie-salee', icone: '🍝', nom: 'Épicerie salée' },
  { id: 'epicerie-sucree',icone: '🍪', nom: 'Épicerie sucrée et petit-déjeuner' },
  { id: 'surgeles',       icone: '🧊', nom: 'Surgelés' },
  { id: 'boissons',       icone: '🥤', nom: 'Boissons' },
  { id: 'hygiene',        icone: '🧴', nom: 'Hygiène et pharmacie' },
  { id: 'entretien',      icone: '🧽', nom: 'Entretien de la maison' },
  { id: 'bebe',           icone: '👶', nom: 'Bébé' },
  { id: 'divers',         icone: '📦', nom: 'Divers' },
];

const RAYON_PAR_DEFAUT = 'divers';   // rayon d'un article inconnu
const NB_SUGGESTIONS = 12;           // nombre maximum de suggestions (sur une ligne qui défile)


// -------------------------------------------------------------
//  Petits outils
// -------------------------------------------------------------
const cle = (texte) => (texte || '').trim().toLowerCase();
const rayonValide = (id) => (RAYONS.some((r) => r.id === id) ? id : RAYON_PAR_DEFAUT);

function choixDesRayons(valeur) {
  const choix = h('select', {}, RAYONS.map((r) => h('option', { value: r.id }, `${r.icone} ${r.nom}`)));
  choix.value = rayonValide(valeur);
  return choix;
}

// Charge le style propre à ce module (modules/courses/style.css), une seule fois.
function chargerStyle() {
  if (document.querySelector('link[data-module="courses"]')) return;
  document.head.append(h('link', { rel: 'stylesheet', href: 'modules/courses/style.css', 'data-module': 'courses' }));
}

// Pour arrêter la synchro en direct quand on quitte l'écran.
let nettoyagePrecedent = null;

// Vrai si le module Stock / Placards est actif (registre).
const stockActif = (contexte) => (contexte.modules || []).some((m) => m.id === 'stocks');


export default {
  id: 'courses',
  nom: 'Courses',
  icone: '🛒',
  icone_svg: 'icones/modules/courses.svg',   // icône dessinée (en-tête de l'écran)
  ordre: 2,

  async afficher(zone, contexte) {
    const { supabase, message } = contexte;
    chargerStyle();
    if (nettoyagePrecedent) nettoyagePrecedent();

    // Écran « Ranger dans le stock » (#/courses/ranger) : il vit dans
    // le module Stock, chargé seulement si ce module est actif.
    const [, sousPage] = location.hash.replace(/^#\/?/, '').split('/');
    if (sousPage === 'ranger') {
      if (!stockActif(contexte)) { location.replace('#/courses'); return; }
      const { afficherRanger } = await import('../stocks/module.js');
      return afficherRanger(zone, contexte);
    }

    let articles = [];          // la liste en cours
    let frequents = [];         // la mémoire des achats
    let prenoms = new Map();    // compte → prénom affiché
    let idEnEdition = null;     // article en cours de modification
    let idOuvert = null;        // article glissé vers la gauche (boutons visibles)
    let rayonChoisiALaMain = false;

    // ---------- Formulaire d'ajout ------------------------------
    const champNom = h('input', {
      type: 'text', id: 'courses-nom', maxlength: 80, autocomplete: 'off',
      autocapitalize: 'sentences', enterkeyhint: 'done',
      placeholder: 'Ex. : lait, pommes, pain…',
    });
    const champQuantite = h('input', {
      type: 'text', id: 'courses-quantite', maxlength: 40, autocomplete: 'off',
      enterkeyhint: 'done', placeholder: '2, 500 g',
    });
    const choixRayon = choixDesRayons(RAYON_PAR_DEFAUT);
    choixRayon.id = 'courses-rayon';
    const zoneSuggestions = h('div', { class: 'courses-suggestions' });
    const boutonAjouter = h('button', { type: 'submit', class: 'bouton principal large' }, 'Ajouter à la liste');
    const zoneListe = h('div', { class: 'courses-liste' }, h('p', { class: 'chargement' }, 'Chargement…'));

    champNom.addEventListener('input', () => {
      afficherSuggestions();
      // Reprend le rayon de la dernière fois si l'article est connu.
      if (!rayonChoisiALaMain) {
        const connu = frequents.find((f) => f.nom_cle === cle(champNom.value));
        choixRayon.value = connu ? rayonValide(connu.rayon) : RAYON_PAR_DEFAUT;
      }
    });
    choixRayon.addEventListener('change', () => { rayonChoisiALaMain = true; });

    function viderFormulaire() {
      champNom.value = '';
      champQuantite.value = '';
      choixRayon.value = RAYON_PAR_DEFAUT;
      rayonChoisiALaMain = false;
      afficherSuggestions();
    }

    zone.append(
      h('form', {
        class: 'carte courses-ajout',
        onsubmit: async (ev) => {
          ev.preventDefault();
          boutonAjouter.disabled = true;
          try {
            if (await ajouter(champNom.value, champQuantite.value, choixRayon.value)) {
              viderFormulaire();
              champNom.focus();
            }
          } catch (e) {
            message(e.message, 'erreur');
          } finally {
            boutonAjouter.disabled = false;
          }
        },
      },
        h('label', { for: 'courses-nom' }, 'Article'),
        champNom,
        zoneSuggestions,
        h('div', { class: 'courses-ligne' },
          h('div', {}, h('label', { for: 'courses-quantite' }, 'Quantité'), champQuantite),
          h('div', {}, h('label', { for: 'courses-rayon' }, 'Rayon'), choixRayon)
        ),
        boutonAjouter
      ),
      zoneListe
    );

    // ---------- Lecture de la base ------------------------------
    async function chargerPrenoms() {
      const { data, error } = await supabase.from('membres').select('user_id, prenom_affiche');
      if (error) throw error;
      prenoms = new Map(data.map((m) => [m.user_id, m.prenom_affiche]));
    }

    async function recharger() {
      const [rArticles, rFrequents] = await Promise.all([
        supabase.from('articles_courses')
          .select('id, nom, quantite, rayon, coche, coche_le, cree_par, cree_le')
          .order('cree_le'),
        supabase.from('articles_frequents')
          .select('nom, nom_cle, rayon, nb_achats')
          .order('nb_achats', { ascending: false })
          .order('dernier_ajout', { ascending: false })
          .limit(300),
      ]);
      if (rArticles.error) throw rArticles.error;
      if (rFrequents.error) throw rFrequents.error;
      articles = rArticles.data;
      frequents = rFrequents.data;
      if (!idEnEdition) afficherListe();
      afficherSuggestions();
    }

    let minuteur = null;
    function rechargerBientot() {
      clearTimeout(minuteur);
      minuteur = setTimeout(() => {
        recharger().catch((e) => console.error('Courses : rechargement impossible', e));
      }, 300);
    }

    // ---------- Actions -----------------------------------------
    async function ajouter(nom, quantite, rayon) {
      nom = (nom || '').trim();
      if (!nom) {
        message("Écris d'abord le nom de l'article.", 'erreur');
        return false;
      }
      const deja = articles.find((a) => !a.coche && cle(a.nom) === cle(nom));
      if (deja) {
        message(`« ${deja.nom} » est déjà dans la liste.`);
        return false;
      }
      const { error } = await supabase.from('articles_courses').insert({
        nom,
        quantite: (quantite || '').trim() || null,
        rayon: rayonValide(rayon),
      });
      if (error) throw error;
      await recharger();
      return true;
    }

    async function basculer(article) {
      // On coche tout de suite à l'écran, puis on enregistre.
      const ancien = { coche: article.coche, coche_le: article.coche_le };
      article.coche = !article.coche;
      article.coche_le = article.coche ? new Date().toISOString() : null;
      afficherListe();
      const { error } = await supabase.from('articles_courses')
        .update({ coche: article.coche, coche_le: article.coche_le })
        .eq('id', article.id);
      if (error) {
        Object.assign(article, ancien);
        afficherListe();
        message(error.message, 'erreur');
      }
    }

    async function retirerCoches() {
      const ids = articles.filter((a) => a.coche).map((a) => a.id);
      if (!ids.length) return;
      // Des articles cochés sont suivis dans le stock → écran « Ranger
      // dans le stock » (il retire lui-même les articles cochés).
      if (stockActif(contexte)) {
        const { data, error } = await supabase.from('stocks').select('nom_cle');
        if (error) {
          console.warn('Courses : stock illisible, retrait simple', error);
        } else {
          const suivis = new Set(data.map((s) => s.nom_cle));
          if (articles.some((a) => a.coche && suivis.has(cle(a.nom)))) {
            location.hash = '#/courses/ranger';
            return;
          }
        }
      }
      const texte = ids.length === 1
        ? 'Retirer l’article coché de la liste ?'
        : `Retirer les ${ids.length} articles cochés de la liste ?`;
      if (!confirm(texte)) return;
      const { error } = await supabase.from('articles_courses').delete().in('id', ids);
      if (error) return message(error.message, 'erreur');
      message('Articles cochés retirés ✅', 'succes');
      await recharger();
    }

    // ---------- Affichage des suggestions -----------------------
    let derniereRecherche = null;   // pour garder la position de défilement

    function afficherSuggestions() {
      const texte = cle(champNom.value);
      // Si la recherche n'a pas changé (ex. mise à jour venant de l'autre
      // téléphone), on garde la ligne de suggestions là où elle était.
      const ancienneLigne = zoneSuggestions.querySelector('.courses-puces');
      const defilement = ancienneLigne && texte === derniereRecherche ? ancienneLigne.scrollLeft : 0;
      derniereRecherche = texte;
      vider(zoneSuggestions);
      const dejaDansLaListe = new Set(articles.filter((a) => !a.coche).map((a) => cle(a.nom)));
      let choix = frequents.filter((f) => !dejaDansLaListe.has(f.nom_cle));
      if (texte) {
        choix = choix
          .filter((f) => f.nom_cle.includes(texte))
          .sort((a, b) => Number(b.nom_cle.startsWith(texte)) - Number(a.nom_cle.startsWith(texte)));
      }
      choix = choix.slice(0, NB_SUGGESTIONS);
      if (!choix.length) return;

      const ligne = h('div', { class: 'courses-puces' },
        choix.map((f) =>
          h('button', {
            type: 'button',
            class: 'courses-puce',
            onclick: async () => {
              try {
                if (await ajouter(f.nom, champQuantite.value, rayonValide(f.rayon))) {
                  message(`« ${f.nom} » ajouté ✅`, 'succes');
                  viderFormulaire();
                }
              } catch (e) {
                message(e.message, 'erreur');
              }
            },
          }, `+ ${f.nom}`)
        )
      );
      zoneSuggestions.append(
        h('p', { class: 'courses-suggestions-titre' }, texte ? 'Suggestions' : 'Souvent achetés'),
        ligne
      );
      ligne.scrollLeft = defilement;
    }

    // ---------- Affichage de la liste ---------------------------
    function afficherListe() {
      vider(zoneListe);
      if (idOuvert && !articles.some((a) => a.id === idOuvert)) idOuvert = null;
      if (!articles.length) {
        zoneListe.append(h('p', { class: 'vide' }, 'La liste est vide. Ajoute un premier article ci-dessus 🛒'));
        return;
      }

      const aAcheter = articles.filter((a) => !a.coche);
      const dansLePanier = articles
        .filter((a) => a.coche)
        .sort((a, b) => (b.coche_le || '').localeCompare(a.coche_le || ''));

      if (!aAcheter.length) {
        zoneListe.append(h('p', { class: 'vide' }, 'Tout est dans le panier 🎉'));
      }

      for (const rayon of RAYONS) {
        const duRayon = aAcheter
          .filter((a) => rayonValide(a.rayon) === rayon.id)
          .sort((a, b) => a.nom.localeCompare(b.nom, 'fr', { sensitivity: 'base' }));
        if (!duRayon.length) continue;
        zoneListe.append(
          h('section', { class: 'courses-rayon' },
            h('h3', { class: 'courses-rayon-titre' }, `${rayon.icone} ${rayon.nom}`),
            h('ul', { class: 'courses-articles' }, duRayon.map(ligneArticle))
          )
        );
      }

      if (dansLePanier.length) {
        zoneListe.append(
          h('section', { class: 'courses-rayon courses-panier' },
            h('h3', { class: 'courses-rayon-titre' }, `✅ Dans le panier (${dansLePanier.length})`),
            h('ul', { class: 'courses-articles' }, dansLePanier.map(ligneArticle)),
            h('button', { type: 'button', class: 'bouton large', onclick: retirerCoches },
              dansLePanier.length === 1
                ? 'Retirer l’article coché'
                : `Retirer les ${dansLePanier.length} articles cochés`)
          )
        );
      }

      zoneListe.append(
        h('p', { class: 'petit centre courses-astuce' },
          'Astuce : fais glisser un article vers la gauche pour le modifier ou le supprimer.')
      );
    }

    // Largeur des boutons qui apparaissent en glissant (en pixels).
    // Doit correspondre à la largeur dans style.css (2 × 86 px).
    const LARGEUR_ACTIONS = 172;

    function fermerLigneOuverte() {
      if (!idOuvert) return false;
      idOuvert = null;
      for (const li of zoneListe.querySelectorAll('.courses-article.ouvert')) li.classList.remove('ouvert');
      return true;
    }

    async function supprimer(article) {
      const { error } = await supabase.from('articles_courses').delete().eq('id', article.id);
      if (error) return message(error.message, 'erreur');
      idOuvert = null;
      message(`« ${article.nom} » supprimé`, 'succes');
      await recharger();
    }

    function ligneArticle(article) {
      const auteur = prenoms.get(article.cree_par);
      const classes = ['courses-article'];
      if (article.coche) classes.push('coche');
      if (idOuvert === article.id) classes.push('ouvert');
      const li = h('li', { class: classes.join(' ') });

      // Boutons cachés derrière la ligne (visibles en glissant à gauche)
      const actions = h('div', { class: 'courses-actions' },
        h('button', {
          type: 'button', class: 'courses-action modifier',
          onclick: () => ouvrirEdition(li, article),
        }, 'Modifier'),
        h('button', {
          type: 'button', class: 'courses-action supprimer',
          onclick: () => supprimer(article),
        }, 'Supprimer')
      );

      // La ligne elle-même : un appui = cocher / décocher
      let depart = null;          // position du doigt au début
      let horizontal = null;      // le geste est-il un glissement horizontal ?
      let position = 0;           // décalage actuel de la ligne
      let ignorerAppui = false;   // évite de cocher juste après un glissement

      const avant = h('button', {
        type: 'button',
        class: 'courses-coche',
        role: 'checkbox',
        'aria-checked': article.coche ? 'true' : 'false',
        onclick: () => {
          if (ignorerAppui) { ignorerAppui = false; return; }
          if (fermerLigneOuverte()) return;   // un appui referme d'abord une ligne ouverte
          basculer(article);
        },
      },
        h('span', { class: 'courses-case', 'aria-hidden': 'true' }, article.coche ? '✓' : ''),
        h('span', { class: 'courses-texte' },
          h('span', { class: 'courses-nom' },
            article.nom,
            article.quantite ? h('span', { class: 'courses-quantite' }, ` · ${article.quantite}`) : null
          ),
          auteur ? h('span', { class: 'courses-auteur' }, `par ${auteur}`) : null
        )
      );

      avant.addEventListener('pointerdown', (ev) => {
        if (ev.pointerType === 'mouse' && ev.button !== 0) return;
        ignorerAppui = false;
        // Toucher une autre ligne referme celle qui était ouverte.
        if (idOuvert && idOuvert !== article.id) {
          fermerLigneOuverte();
          ignorerAppui = true;
        }
        depart = { x: ev.clientX, y: ev.clientY, decalage: li.classList.contains('ouvert') ? -LARGEUR_ACTIONS : 0 };
        horizontal = null;
      });

      avant.addEventListener('pointermove', (ev) => {
        if (!depart) return;
        const dx = ev.clientX - depart.x;
        const dy = ev.clientY - depart.y;
        if (horizontal === null) {
          if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
          horizontal = Math.abs(dx) > Math.abs(dy);
          if (!horizontal) { depart = null; return; }   // c'est un défilement vertical
          try { avant.setPointerCapture(ev.pointerId); } catch (e) { /* sans importance */ }
          avant.classList.add('glisse');
        }
        position = Math.min(0, Math.max(-LARGEUR_ACTIONS - 24, depart.decalage + dx));
        avant.style.transform = `translateX(${position}px)`;
      });

      function finDuGeste() {
        if (!depart) return;
        if (horizontal) {
          ignorerAppui = true;
          const etaitOuvert = depart.decalage !== 0;
          const ouvrir = etaitOuvert ? position < -LARGEUR_ACTIONS + 40 : position < -40;
          avant.classList.remove('glisse');
          avant.style.transform = '';
          li.classList.toggle('ouvert', ouvrir);
          idOuvert = ouvrir ? article.id : null;
        }
        depart = null;
        horizontal = null;
      }
      avant.addEventListener('pointerup', finDuGeste);
      avant.addEventListener('pointercancel', finDuGeste);

      li.append(actions, avant);
      return li;
    }

    // ---------- Modification d'un article -----------------------
    function ouvrirEdition(li, article) {
      idOuvert = null;
      idEnEdition = article.id;
      const champ = h('input', { type: 'text', value: article.nom, maxlength: 80, 'aria-label': "Nom de l'article" });
      const quantite = h('input', { type: 'text', value: article.quantite || '', maxlength: 40, placeholder: 'Quantité', 'aria-label': 'Quantité' });
      const rayon = choixDesRayons(article.rayon);
      rayon.setAttribute('aria-label', 'Rayon');

      function fermer() {
        idEnEdition = null;
        afficherListe();
      }

      vider(li);
      li.className = 'courses-article edition';
      li.append(
        h('form', {
          class: 'courses-edition',
          onsubmit: async (ev) => {
            ev.preventDefault();
            const nom = champ.value.trim();
            if (!nom) return message("Le nom de l'article ne peut pas être vide.", 'erreur');
            const { error } = await supabase.from('articles_courses')
              .update({ nom, quantite: quantite.value.trim() || null, rayon: rayon.value })
              .eq('id', article.id);
            if (error) return message(error.message, 'erreur');
            idEnEdition = null;
            await recharger();
          },
        },
          champ,
          h('div', { class: 'courses-ligne' }, quantite, rayon),
          h('div', { class: 'courses-boutons' },
            h('button', { type: 'submit', class: 'bouton principal' }, 'Enregistrer'),
            h('button', { type: 'button', class: 'bouton', onclick: fermer }, 'Annuler')
          ),
          h('button', {
            type: 'button',
            class: 'bouton discret large',
            onclick: async () => {
              if (!confirm(`Supprimer « ${article.nom} » de la liste ?`)) return;
              const { error } = await supabase.from('articles_courses').delete().eq('id', article.id);
              if (error) return message(error.message, 'erreur');
              idEnEdition = null;
              await recharger();
            },
          }, "🗑️ Supprimer l'article")
        )
      );
      champ.focus();
    }

    // ---------- Premier chargement ------------------------------
    await chargerPrenoms();
    await recharger();

    // ---------- Synchro en direct -------------------------------
    // Dès que l'autre téléphone change la liste, on recharge.
    const canal = supabase
      .channel('courses-liste')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'articles_courses' }, rechargerBientot)
      .subscribe((etat) => {
        if (etat === 'CHANNEL_ERROR' || etat === 'TIMED_OUT') {
          console.warn('Courses : synchro en direct indisponible', etat);
        }
      });

    // Quand l'app revient au premier plan (iPhone), on recharge.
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
  },
};
