-- =============================================================
--  ÉTAPE 5.5d — ALERTES AUTOMATIQUES : mise en route
-- =============================================================
--  Où le coller : Supabase > SQL Editor > New query > coller > Run
--
--  Ce script ne contient AUCUNE donnée personnelle ni aucune clé :
--  la clé d'appel est FABRIQUÉE par la base et rangée directement
--  dans son coffre (Vault). Elle n'est jamais affichée et n'existe
--  qu'à un seul endroit.
--  Il peut être relancé sans risque (rien n'est créé deux fois, la
--  clé existante est gardée).
--
--  Il a besoin des scripts 05c et 05d, et de la fonction serveur
--  « alertes-envoi » (Edge Functions, Verify JWT désactivé).
--
--  Ce que contient ce script
--   1) Les deux outils de Supabase nécessaires : le planificateur
--      (pg_cron) et les appels sortants (pg_net).
--   2) La clé d'appel de « alertes-envoi », fabriquée et rangée
--      dans le coffre.
--   3) alertes_cle_valide : la fonction serveur demande à la base si
--      la clé reçue est la bonne (réservée au serveur).
--   4) alertes_declencher : appelle « alertes-envoi » avec la clé.
--   5) Toutes les 15 minutes (heures pile, et 15, 30, 45) : envoi
--      de ce qui est dû (résumé, veille, rappels, rattrapages).
--   6) Tâche confiée : envoi tout de suite, sans attendre les 15 min.
--      Si ça échoue, la tâche est quand même enregistrée et l'alerte
--      part au passage suivant.
--
--  Pour forcer un envoi tout de suite (essais) :
--     select prive.alertes_declencher('essai');
--  Pour voir les dernières réponses de la fonction (des nombres
--  seulement, jamais de titre ni de prénom) :
--     select created, status_code, content
--       from net._http_response order by created desc limit 5;
--  Pour tout arrêter (sans rien effacer) :
--     select cron.unschedule('alertes-envoi');
-- =============================================================


-- -------------------------------------------------------------
-- 1) Outils de Supabase
-- -------------------------------------------------------------
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
create extension if not exists pgcrypto with schema extensions;


-- -------------------------------------------------------------
-- 2) Clé d'appel (64 caractères au hasard), seulement si absente
-- -------------------------------------------------------------
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'alertes_cle_appel') then
    perform vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'hex'),
      'alertes_cle_appel',
      'Clé d''appel de la fonction alertes-envoi (script 05e). Ne pas copier ailleurs.');
  end if;
end;
$$;


-- -------------------------------------------------------------
-- 3) La clé reçue est-elle la bonne ? (réservée au serveur)
-- -------------------------------------------------------------
create or replace function public.alertes_cle_valide(p_cle text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(length(p_cle) >= 32, false) and exists (
    select 1 from vault.decrypted_secrets s
     where s.name = 'alertes_cle_appel'
       and s.decrypted_secret = p_cle);
$$;

revoke all on function public.alertes_cle_valide(text) from public, anon, authenticated;
grant execute on function public.alertes_cle_valide(text) to service_role;


-- -------------------------------------------------------------
-- 4) Appeler « alertes-envoi » (la réponse arrive plus tard, dans
--    net._http_response ; la demande ne part qu'une fois
--    l'enregistrement en cours terminé)
-- -------------------------------------------------------------
--   Adresse publique de la fonction (la même que dans core/config.js).
create or replace function prive.alertes_adresse()
returns text
language sql
immutable
set search_path = ''
as $$ select 'https://ttkevxphespdjkqragxc.supabase.co/functions/v1/alertes-envoi' $$;

create or replace function prive.alertes_declencher(p_origine text default 'planificateur')
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cle text;
begin
  select s.decrypted_secret into v_cle
    from vault.decrypted_secrets s
   where s.name = 'alertes_cle_appel';
  if v_cle is null then
    raise warning 'Alertes : clé d''appel absente du coffre (relancer 05e).';
    return null;
  end if;
  return net.http_post(
    url := prive.alertes_adresse(),
    body := jsonb_build_object('origine', left(coalesce(p_origine, ''), 30)),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cle-alertes', v_cle),
    timeout_milliseconds := 60000);
end;
$$;

revoke all on function prive.alertes_adresse() from public, anon, authenticated;
revoke all on function prive.alertes_declencher(text) from public, anon, authenticated;


-- -------------------------------------------------------------
-- 5) Toutes les 15 minutes (relancer ce script met la même tâche
--    à jour, sans en créer une deuxième)
-- -------------------------------------------------------------
select cron.schedule(
  'alertes-envoi',
  '*/15 * * * *',
  $tache$select prive.alertes_declencher('planificateur')$tache$);


-- -------------------------------------------------------------
-- 6) Tâche confiée : envoi immédiat (une fois par enregistrement)
-- -------------------------------------------------------------
create or replace function prive.alertes_confiees_envoyer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    perform prive.alertes_declencher('tache-confiee');
  exception when others then
    -- Jamais bloquer l'enregistrement d'une tâche : l'alerte partira
    -- au passage suivant (dans 15 minutes au plus).
    raise warning 'Alertes : envoi immédiat impossible (%), report au passage suivant.', sqlerrm;
  end;
  return null;
end;
$$;

revoke all on function prive.alertes_confiees_envoyer() from public, anon, authenticated;

drop trigger if exists alertes_confiees_envoi_immediat on public.alertes_confiees;
create trigger alertes_confiees_envoi_immediat
  after insert on public.alertes_confiees
  for each statement
  execute function prive.alertes_confiees_envoyer();


-- -------------------------------------------------------------
-- 7) Vérification (un seul tableau) : la colonne « ok » doit
--    être true sur chaque ligne. La clé n'est JAMAIS affichée.
-- -------------------------------------------------------------
select 'planificateur (pg_cron) installé' as element,
       exists (select 1 from pg_extension where extname = 'pg_cron') as ok
union all
select 'appels sortants (pg_net) installés',
       exists (select 1 from pg_extension where extname = 'pg_net')
union all
select 'clé d''appel rangée dans le coffre (une seule)',
       (select count(*) = 1 from vault.secrets where name = 'alertes_cle_appel')
union all
select 'envoi toutes les 15 minutes, actif',
       exists (select 1 from cron.job
                where jobname = 'alertes-envoi' and schedule = '*/15 * * * *' and active)
union all
select 'une seule tâche planifiée pour les alertes',
       (select count(*) = 1 from cron.job where command like '%alertes_declencher%')
union all
select 'envoi immédiat des tâches confiées',
       exists (select 1 from pg_trigger
                where tgname = 'alertes_confiees_envoi_immediat'
                  and tgrelid = 'public.alertes_confiees'::regclass and not tgisinternal)
union all
select 'alertes_cle_valide : réservée au serveur',
       not has_function_privilege('anon', 'public.alertes_cle_valide(text)', 'execute')
       and not has_function_privilege('authenticated', 'public.alertes_cle_valide(text)', 'execute')
       and has_function_privilege('service_role', 'public.alertes_cle_valide(text)', 'execute')
union all
select 'alertes_declencher : fermée à l''app',
       not has_function_privilege('anon', 'prive.alertes_declencher(text)', 'execute')
       and not has_function_privilege('authenticated', 'prive.alertes_declencher(text)', 'execute')
union all
select 'coffre fermé à l''app',
       not has_table_privilege('anon', 'vault.decrypted_secrets', 'select')
       and not has_table_privilege('authenticated', 'vault.decrypted_secrets', 'select');
