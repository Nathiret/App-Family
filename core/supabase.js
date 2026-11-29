// =============================================================
//  ACCÈS À LA BASE DE DONNÉES (Supabase)
// =============================================================
//  Crée une seule connexion à Supabase, partagée par tous
//  les modules. Les modules la reçoivent via « contexte.supabase ».
// =============================================================

import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_CLE_PUBLIQUE } from './config.js';

export const supabase = createClient(SUPABASE_URL, SUPABASE_CLE_PUBLIQUE, {
  auth: {
    persistSession: true,      // reste connecté entre deux ouvertures
    autoRefreshToken: true,    // renouvelle la session automatiquement
    detectSessionInUrl: false, // pas de lien magique : e-mail + mot de passe uniquement
  },
});
