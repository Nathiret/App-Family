-- =============================================================
--  ÉTAPE 5.4 — ALERTES (fondations) : table « abonnements_push »
-- =============================================================
--  Où le coller : Supabase > SQL Editor > New query > coller > Run
--
--  Ce script ne contient AUCUNE donnée personnelle ni aucune clé :
--  il crée seulement la structure, des fonctions et leurs droits.
--  Il peut être relancé sans risque (les données sont gardées).
--
--  Il a besoin du script 01-noyau.sql (déjà lancé à l'étape 1).
--
--  Principe :
--   - Quand on touche « Activer les alertes » sur un téléphone,
--     ce téléphone reçoit une « adresse d'envoi » (fournie par
--     Apple) et deux petites clés de chiffrement. L'app les range
--     ici : une ligne = un téléphone.
--   - Chaque personne ne voit et ne supprime QUE ses propres
--     téléphones. L'ajout passe par une fonction (si le téléphone
--     était déjà inscrit, même pour l'autre compte, il est repris).
--   - Les fonctions qui servent à ENVOYER sont réservées au serveur
--     (rôle service_role) : ni un visiteur, ni une personne connectée
--     ne peut les appeler.
--   - Les clés d'envoi de l'app (VAPID) ne sont PAS ici : elles sont
--     uniquement dans Supabase > Edge Functions > Secrets.
--
--  Les réglages (heures, choix des alertes) arrivent à l'étape 5.5.
-- =============================================================


-- -------------------------------------------------------------
-- 1) Réglages
-- -------------------------------------------------------------
--  Services d'envoi acceptés (l'app ne parle qu'à eux) :
--   - Apple (iPhone, iPad, Safari sur Mac)
--   - Google (Chrome), Mozilla (Firefox), Microsoft (Edge)
--  Nombre maximum de téléphones/navigateurs inscrits par personne :
--  au-delà, les plus anciens sont retirés.
-- -------------------------------------------------------------
create or replace function prive.adresse_push_valide(p_adresse text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    char_length(p_adresse) <= 1000
    and p_adresse ~ '^https://(web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)/[A-Za-z0-9._~:/?#@!$&''()*+,;=%-]+$',
    false);
$$;

create or replace function prive.alertes_appareils_max()
returns integer
language sql
immutable
set search_path = ''
as $$
  select 10;
$$;

revoke all on function prive.adresse_push_valide(text) from public, anon;
revoke all on function prive.alertes_appareils_max()   from public, anon, authenticated;
grant execute on function prive.adresse_push_valide(text) to authenticated;


-- -------------------------------------------------------------
-- 2) Table ABONNEMENTS_PUSH (un téléphone = une ligne)
-- -------------------------------------------------------------
--  user_id          : la personne à qui appartient le téléphone.
--  endpoint         : l'adresse d'envoi donnée par Apple (secrète).
--  cle_p256dh       : clé de chiffrement du téléphone (87 caractères).
--  cle_auth         : petite clé d'authentification (22 caractères).
--  appareil         : nom court affiché dans l'app (ex. « iPhone »).
--  derniere_alerte  : dernière alerte reçue avec succès.
-- -------------------------------------------------------------
create table if not exists public.abonnements_push (
  id               uuid primary key default gen_random_uuid(),
  foyer_id         uuid not null default prive.mon_foyer()
                   references public.foyer (id) on delete cascade,
  user_id          uuid not null default auth.uid()
                   references public.membres (user_id) on delete cascade,
  endpoint         text not null unique check (prive.adresse_push_valide(endpoint)),
  cle_p256dh       text not null check (cle_p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  cle_auth         text not null check (cle_auth ~ '^[A-Za-z0-9_-]{22}$'),
  appareil         text not null default '' check (char_length(appareil) <= 60),
  derniere_alerte  timestamptz,
  cree_par         uuid default auth.uid() references auth.users (id) on delete set null,
  cree_le          timestamptz not null default now(),
  modifie_le       timestamptz not null default now()
);
alter table public.abonnements_push enable row level security;
create index if not exists abonnements_push_user_idx on public.abonnements_push (user_id);
create index if not exists abonnements_push_foyer_idx on public.abonnements_push (foyer_id);

drop trigger if exists abonnements_push_modifie_le on public.abonnements_push;
create trigger abonnements_push_modifie_le
  before update on public.abonnements_push
  for each row execute function prive.maj_modifie_le();


-- -------------------------------------------------------------
-- 3) Droits d'accès et règle RLS
--    Visiteur non connecté : rien.
--    Personne connectée : voir et supprimer SES téléphones.
--    (Pas d'ajout ni de modification directs : voir fonction 4.)
-- -------------------------------------------------------------
revoke all on public.abonnements_push from public, anon, authenticated;
grant select, delete on public.abonnements_push to authenticated;

drop policy if exists "abonnements_push : ses propres téléphones" on public.abonnements_push;
create policy "abonnements_push : ses propres téléphones"
  on public.abonnements_push
  for all
  to authenticated
  using (user_id = (select auth.uid()) and prive.est_membre(foyer_id))
  with check (user_id = (select auth.uid()) and prive.est_membre(foyer_id));


-- -------------------------------------------------------------
-- 4) Inscrire ce téléphone (appelée par l'app, bouton
--    « Activer les alertes »)
--    - Le téléphone est rattaché à la personne connectée.
--    - S'il était déjà inscrit dans le foyer (par exemple au nom
--      de l'autre compte), il est repris : un téléphone ne reçoit
--      jamais les alertes de deux personnes.
--    - Au-delà du maximum, les plus anciens sont retirés.
--    Renvoie l'identifiant de la ligne.
-- -------------------------------------------------------------
create or replace function public.abonnement_push_enregistrer(
  p_endpoint text, p_p256dh text, p_auth text, p_appareil text default '')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user  uuid := auth.uid();
  v_foyer uuid := prive.mon_foyer();
  v_id    uuid;
begin
  if v_user is null or v_foyer is null then
    raise exception 'Compte non relié à un foyer.' using errcode = '42501';
  end if;

  delete from public.abonnements_push a
  where a.endpoint = p_endpoint and a.foyer_id = v_foyer;

  insert into public.abonnements_push (foyer_id, user_id, endpoint, cle_p256dh, cle_auth, appareil, cree_par)
  values (v_foyer, v_user, p_endpoint, p_p256dh, p_auth,
          left(btrim(coalesce(p_appareil, '')), 60), v_user)
  returning id into v_id;

  delete from public.abonnements_push a
  where a.user_id = v_user
    and a.id not in (select b.id from public.abonnements_push b
                     where b.user_id = v_user
                     order by b.cree_le desc, b.id
                     limit prive.alertes_appareils_max());

  return v_id;
end;
$$;

revoke all on function public.abonnement_push_enregistrer(text, text, text, text) from public, anon;
grant execute on function public.abonnement_push_enregistrer(text, text, text, text) to authenticated;


-- -------------------------------------------------------------
-- 5) Fonctions réservées au serveur (service_role)
-- -------------------------------------------------------------
-- 5a) Pour l'alerte test : le téléphone indiqué, s'il appartient
--     bien à cette personne (sinon : aucune ligne).
create or replace function public.alertes_abonnement_test(p_user uuid, p_endpoint text)
returns table (endpoint text, cle_p256dh text, cle_auth text)
language sql
stable
security definer
set search_path = ''
as $$
  select a.endpoint, a.cle_p256dh, a.cle_auth
  from public.abonnements_push a
  join public.membres m on m.user_id = a.user_id and m.foyer_id = a.foyer_id
  where a.user_id = p_user
    and a.endpoint = p_endpoint;
$$;

-- 5b) Après un envoi : réussi → on note la date ;
--     refusé définitivement par Apple (téléphone désinscrit,
--     app supprimée) → on retire la ligne.
create or replace function public.alertes_noter_envoi(p_endpoint text, p_reussi boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_reussi then
    update public.abonnements_push set derniere_alerte = now() where endpoint = p_endpoint;
  else
    delete from public.abonnements_push where endpoint = p_endpoint;
  end if;
end;
$$;

revoke all on function public.alertes_abonnement_test(uuid, text) from public, anon, authenticated;
revoke all on function public.alertes_noter_envoi(text, boolean)  from public, anon, authenticated;
grant execute on function public.alertes_abonnement_test(uuid, text) to service_role;
grant execute on function public.alertes_noter_envoi(text, boolean)  to service_role;


-- -------------------------------------------------------------
-- 6) Vérification (un seul tableau) : la colonne « ok » doit
--    être true sur chaque ligne.
-- -------------------------------------------------------------
select 'abonnements_push : protégée (RLS)' as element,
       (select c.relrowsecurity from pg_class c
         where c.oid = 'public.abonnements_push'::regclass) as ok
union all
select 'abonnements_push : aucun accès visiteur',
       not has_table_privilege('anon', 'public.abonnements_push', 'select')
       and not has_table_privilege('anon', 'public.abonnements_push', 'insert')
       and not has_table_privilege('anon', 'public.abonnements_push', 'delete')
union all
select 'abonnements_push : voir et retirer seulement',
       has_table_privilege('authenticated', 'public.abonnements_push', 'select')
       and has_table_privilege('authenticated', 'public.abonnements_push', 'delete')
       and not has_table_privilege('authenticated', 'public.abonnements_push', 'insert')
       and not has_table_privilege('authenticated', 'public.abonnements_push', 'update')
union all
select 'abonnement_push_enregistrer : personnes connectées',
       not has_function_privilege('anon', 'public.abonnement_push_enregistrer(text, text, text, text)', 'execute')
       and has_function_privilege('authenticated', 'public.abonnement_push_enregistrer(text, text, text, text)', 'execute')
union all
select 'alertes_abonnement_test : réservée au serveur',
       not has_function_privilege('anon', 'public.alertes_abonnement_test(uuid, text)', 'execute')
       and not has_function_privilege('authenticated', 'public.alertes_abonnement_test(uuid, text)', 'execute')
       and has_function_privilege('service_role', 'public.alertes_abonnement_test(uuid, text)', 'execute')
union all
select 'alertes_noter_envoi : réservée au serveur',
       not has_function_privilege('anon', 'public.alertes_noter_envoi(text, boolean)', 'execute')
       and not has_function_privilege('authenticated', 'public.alertes_noter_envoi(text, boolean)', 'execute')
       and has_function_privilege('service_role', 'public.alertes_noter_envoi(text, boolean)', 'execute')
union all
select 'adresses d''envoi : Apple accepté, autres refusées',
       prive.adresse_push_valide('https://web.push.apple.com/QGx-exemple_123')
       and prive.adresse_push_valide('https://fcm.googleapis.com/fcm/send/abc:DEF-1')
       and not prive.adresse_push_valide('http://web.push.apple.com/abc')
       and not prive.adresse_push_valide('https://exemple.com/abc')
       and not prive.adresse_push_valide('https://web.push.apple.com.exemple.com/abc')
       and not prive.adresse_push_valide(null)
order by 1;
