// =============================================================
//  RÉGLAGES DE L'APPLICATION
// =============================================================
//  Ce fichier contient uniquement des réglages PUBLICS.
//
//  - L'adresse du projet Supabase et la clé « publishable »
//    sont faites pour être visibles : la sécurité des données
//    est assurée par les règles d'accès de la base (RLS).
//
//  - JAMAIS ICI : la clé secrète (sb_secret_… ou service_role),
//    le mot de passe de la base, des prénoms, des dates,
//    des adresses ou toute autre donnée personnelle.
// =============================================================

export const SUPABASE_URL = 'https://ttkevxphespdjkqragxc.supabase.co';

export const SUPABASE_CLE_PUBLIQUE = 'sb_publishable_R8p1zylJkohiZRGEICUaQA_cwGxkro0';

// Clé PUBLIQUE d'envoi des alertes (VAPID, étape 5.4).
// Faite pour être publique. Sa clé privée jumelle est UNIQUEMENT dans
// Supabase > Edge Functions > Secrets (VAPID_PRIVATE_KEY).
// Si un jour on refabrique les clés (outils/cles-vapid.html), il faut
// changer les 3 secrets ET cette ligne, puis réactiver les alertes
// sur chaque téléphone.
export const VAPID_CLE_PUBLIQUE = 'BDNH-bBgSEiQpeZkgIcGpJBk9D2GKfksRpRc3SBEYF1yW6hNslvS18jbvvJAIVJupu9ugkYCMNG2Dp_Xrqi_Jb0';

// Nom affiché en haut de l'écran de connexion et dans l'onglet.
export const NOM_APP = 'Piret Boomer Family';
