// =============================================================
//  MODULE « LISTES / IDÉES » (CADEAUX)
// =============================================================
//  Deux onglets :
//  - Idées    : pour qui, occasion, prix, Idée → Acheté → Offert,
//               par personne ou par occasion (idees.js, idee.js) ;
//  - Souhaits : chacun tient sa liste, l'autre peut réserver
//               (souhaits.js).
//  La liste libre des personnes est dans personnes.js, les
//  réglages (occasions…) en haut de commun.js.
//
//  Base de données : tables « cadeaux », « souhaits » et
//  « personnes_cadeaux » (script supabase/15-cadeaux.sql), avec la
//  règle « surprise » appliquée par la base.
//  Rangé sous « Maison et Infos » (modules/registre.js, GROUPES).
//
//  Les textes affichés sont écrits directement dans ces fichiers :
//  pour en changer un, cherche la phrase et modifie-la.
// =============================================================

import { chargerStyle, dernierOnglet, arreterEcran } from './commun.js';

/** Pilule de Maison et Infos : idées à acheter (sans celles qu'on me montre). */
export async function resumeCadeaux(supabase, moi) {
  const { count, error } = await supabase.from('cadeaux')
    .select('id', { count: 'exact', head: true }).eq('statut', 'idee')
    .or(`membre_id.is.null,membre_id.neq.${moi}`);
  if (error) throw error;
  return count || 0;
}

export default {
  id: 'cadeaux',
  nom: 'Listes / Idées',
  icone: '🎁',
  icone_svg: 'icones/modules/listes.svg',
  ordre: 7,

  async afficher(zone, contexte) {
    chargerStyle();
    arreterEcran();
    const [, onglet, premier, second] = location.hash.replace(/^#\/?/, '').split('/');
    const choisi = onglet || dernierOnglet();

    if (choisi === 'personnes') return (await import('./personnes.js')).afficherPersonnes(zone, contexte);
    if (choisi === 'souhaits') {
      const s = await import('./souhaits.js');
      if (premier === 'nouveau') return s.afficherFormulaireSouhait(zone, contexte, null);
      if (premier && second === 'modifier') return s.afficherFormulaireSouhait(zone, contexte, premier);
      if (premier) return s.afficherSouhait(zone, contexte, premier);
      return s.afficherSouhaits(zone, contexte);
    }
    if (premier) {
      const i = await import('./idee.js');
      if (premier === 'nouveau') return i.afficherFormulaireIdee(zone, contexte, null);
      if (second === 'modifier') return i.afficherFormulaireIdee(zone, contexte, premier);
      return i.afficherIdee(zone, contexte, premier);
    }
    return (await import('./idees.js')).afficherIdees(zone, contexte);
  },
};
