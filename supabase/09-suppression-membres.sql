-- =============================================================
--  ÉTAPE R3f bis — SUPPRIMER UN MEMBRE (réservé à l'administrateur)
-- =============================================================
--  À lancer UNE fois dans Supabase › SQL Editor (après 08-avatars.sql).
--  Peut être relancé sans danger.
--
--  Ce que ça fait :
--   - Seul un membre dont le rôle est « admin » peut supprimer
--     quelqu'un de la famille (un enfant ou un autre adulte),
--     et seulement dans son propre foyer.
--   - Personne ne peut se supprimer soi-même (on ne peut pas
--     perdre l'accès par erreur).
--   - Les autres membres gardent tout le reste : voir la famille,
--     ajouter un enfant, régler les avatars.
--
--  Supprimer un adulte retire seulement sa place dans la famille :
--  son compte de connexion existe toujours dans Supabase
--  (Authentication › Users), mais il n'a plus accès à l'app.
--  Ses tâches, événements et dépenses restent, sans son nom.
--
--  Aucun prénom ici : le rôle « admin » se règle dans Supabase.
-- =============================================================


-- 1) Vrai si la personne connectée est administrateur du foyer donné.
create or replace function prive.est_admin(p_foyer uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.membres m
    where m.foyer_id = p_foyer
      and m.user_id = (select auth.uid())
      and m.role = 'admin'
  );
$$;

revoke all on function prive.est_admin(uuid) from public, anon;
grant execute on function prive.est_admin(uuid) to authenticated;


-- 2) Adultes (table « membres ») : suppression par l'admin, jamais soi-même.
grant delete on public.membres to authenticated;

drop policy if exists "membres : suppression par l'admin" on public.membres;
create policy "membres : suppression par l'admin"
  on public.membres
  for delete
  to authenticated
  using (prive.est_admin(foyer_id) and user_id <> (select auth.uid()));


-- 3) Enfants : la suppression devient réservée à l'admin.
--    (Règle « restrictive » : elle s'ajoute à la règle existante
--    du foyer, qui reste valable pour lire, ajouter et modifier.)
drop policy if exists "enfants : suppression par l'admin" on public.enfants;
create policy "enfants : suppression par l'admin"
  on public.enfants
  as restrictive
  for delete
  to authenticated
  using (prive.est_admin(foyer_id));


-- 4) Vérification : toutes les lignes doivent afficher ok = true.
select 'fonction est_admin' as verification,
       exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
               where n.nspname = 'prive' and p.proname = 'est_admin') as ok
union all
select 'membres : suppression autorisée (droit)',
       has_table_privilege('authenticated', 'public.membres', 'DELETE')
union all
select 'membres : règle de suppression',
       exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'membres'
               and policyname = 'membres : suppression par l''admin')
union all
select 'enfants : règle de suppression',
       exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'enfants'
               and policyname = 'enfants : suppression par l''admin' and permissive = 'RESTRICTIVE')
union all
select 'membres : modification limitée à l''avatar',
       not has_column_privilege('authenticated', 'public.membres', 'role', 'UPDATE')
union all
select 'un administrateur existe',
       exists (select 1 from public.membres where role = 'admin');
