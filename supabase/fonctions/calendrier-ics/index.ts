// =============================================================
//  FONCTION SERVEUR « calendrier-ics » (étape 5.3)
// =============================================================
//  Rôle : donner à l'iPhone le calendrier du foyer au format .ics
//  (abonnement Apple Calendrier, sens unique).
//
//  Adresse appelée par l'iPhone :
//    webcal://ttkevxphespdjkqragxc.supabase.co/functions/v1/calendrier-ics?jeton=<64 caractères>
//
//  CE FICHIER EST UNE COPIE DE RÉFÉRENCE : la fonction vit dans
//  Supabase (Edge Functions > calendrier-ics), où elle a été créée
//  par copier-coller. Si tu la modifies, colle la nouvelle version
//  dans Supabase puis clique sur « Deploy ».
//
//  Réglage indispensable dans Supabase : la vérification JWT est
//  DÉSACTIVÉE pour cette fonction (l'iPhone n'a pas de compte : c'est
//  l'adresse secrète qui sert de clé).
//
//  Sécurité :
//   - La clé secrète n'est jamais écrite ici : Supabase la fournit
//     lui-même à la fonction (variables SUPABASE_SECRET_KEYS ou
//     SUPABASE_SERVICE_ROLE_KEY).
//   - Tout le travail est fait par la fonction SQL
//     public.flux_calendrier_ics (script supabase/05b-flux-calendrier.sql),
//     réservée au serveur. Adresse inconnue ou changée → « introuvable ».
//   - Le jeton n'est jamais écrit dans les journaux.
// =============================================================

import { createClient } from 'npm:@supabase/supabase-js@2';

/** La clé secrète fournie par Supabase (nouvelle clé, sinon l'ancienne). */
function cleSecrete(): string {
  const nouvelles = Deno.env.get('SUPABASE_SECRET_KEYS');
  if (nouvelles) {
    try {
      const cles = JSON.parse(nouvelles);
      if (cles && typeof cles.default === 'string') return cles.default;
    } catch (_) { /* on essaie l'ancienne clé */ }
  }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
}

const supabase = createClient(Deno.env.get('SUPABASE_URL') ?? '', cleSecrete(), {
  auth: { persistSession: false, autoRefreshToken: false },
});

const ENTETES_COMMUNES = {
  'Cache-Control': 'no-store, private',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
};

function reponseTexte(texte: string, statut: number, autres: Record<string, string> = {}) {
  return new Response(texte, {
    status: statut,
    headers: { ...ENTETES_COMMUNES, 'Content-Type': 'text/plain; charset=utf-8', ...autres },
  });
}

Deno.serve(async (demande) => {
  if (demande.method !== 'GET' && demande.method !== 'HEAD') {
    return reponseTexte('Méthode non autorisée.', 405, { Allow: 'GET, HEAD' });
  }

  const jeton = new URL(demande.url).searchParams.get('jeton') ?? '';
  if (!/^[0-9a-f]{64}$/.test(jeton)) {
    return reponseTexte('Calendrier introuvable.', 404);
  }

  const { data, error } = await supabase.rpc('flux_calendrier_ics', { p_jeton: jeton });
  if (error) {
    console.error('calendrier-ics : erreur de la base', error.code, error.message);
    return reponseTexte('Calendrier momentanément indisponible.', 503, { 'Retry-After': '900' });
  }
  if (typeof data !== 'string' || !data) {
    return reponseTexte('Calendrier introuvable.', 404);
  }

  return new Response(demande.method === 'HEAD' ? null : data, {
    status: 200,
    headers: {
      ...ENTETES_COMMUNES,
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="calendrier.ics"',
    },
  });
});
