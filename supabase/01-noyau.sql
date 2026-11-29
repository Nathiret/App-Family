-- =============================================================
--  ÉTAPE 1 — NOYAU : tables « foyer » et « membres »
-- =============================================================
--  Où le coller : Supabase > SQL Editor > New query > coller > Run
--
--  Ce script ne contient AUCUNE donnée personnelle : il crée
--  seulement la structure et les règles de sécurité.
--  Il peut être relancé sans risque (il ne recrée pas ce qui existe).
--
--  Principe de sécurité :
--   - Visiteur non connecté (rôle « anon ») : AUCUN accès.
--   - Personne connectée (rôle « authenticated ») : ne voit QUE
--     les données de son propre foyer (règles RLS).
-- =============================================================


-- -------------------------------------------------------------
-- 1) Schéma privé pour les fonctions internes
--    (il n'est pas exposé sur internet par l'API)
-- -------------------------------------------------------------
create schema if not exists prive;
revoke all on schema prive from public, anon;
grant usage on schema prive to authenticated;


-- -------------------------------------------------------------
-- 2) Mise à jour automatique de la date de modification
-- -------------------------------------------------------------
create or replace function prive.maj_modifie_le()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.modifie_le := now();
  return new;
end;
$$;


-- -------------------------------------------------------------
-- 3) Table FOYER
-- -------------------------------------------------------------
create table if not exists public.foyer (
  id          uuid primary key default gen_random_uuid(),
  nom         text not null check (char_length(nom) between 1 and 80),
  cree_par    uuid default auth.uid() references auth.users (id) on delete set null,
  cree_le     timestamptz not null default now(),
  modifie_le  timestamptz not null default now()
);
alter table public.foyer enable row level security;

drop trigger if exists foyer_modifie_le on public.foyer;
create trigger foyer_modifie_le
  before update on public.foyer
  for each row execute function prive.maj_modifie_le();


-- -------------------------------------------------------------
-- 4) Table MEMBRES (relie un compte de connexion à un foyer)
-- -------------------------------------------------------------
create table if not exists public.membres (
  id              uuid primary key default gen_random_uuid(),
  foyer_id        uuid not null references public.foyer (id) on delete cascade,
  user_id         uuid not null unique references auth.users (id) on delete cascade,
  prenom_affiche  text check (char_length(prenom_affiche) <= 40),
  role            text not null default 'membre' check (role in ('admin', 'membre')),
  cree_par        uuid default auth.uid() references auth.users (id) on delete set null,
  cree_le         timestamptz not null default now(),
  modifie_le      timestamptz not null default now()
);
alter table public.membres enable row level security;
create index if not exists membres_foyer_id_idx on public.membres (foyer_id);

drop trigger if exists membres_modifie_le on public.membres;
create trigger membres_modifie_le
  before update on public.membres
  for each row execute function prive.maj_modifie_le();


-- -------------------------------------------------------------
-- 5) Fonctions d'appartenance au foyer (utilisées par les règles)
-- -------------------------------------------------------------
-- Vrai si la personne connectée fait partie du foyer donné.
create or replace function prive.est_membre(p_foyer uuid)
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
  );
$$;

-- Renvoie le foyer de la personne connectée (pratique comme
-- valeur par défaut dans les futures tables).
create or replace function prive.mon_foyer()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.foyer_id
  from public.membres m
  where m.user_id = (select auth.uid())
  limit 1;
$$;

revoke all on function prive.est_membre(uuid) from public, anon;
revoke all on function prive.mon_foyer()      from public, anon;
grant execute on function prive.est_membre(uuid) to authenticated;
grant execute on function prive.mon_foyer()      to authenticated;


-- -------------------------------------------------------------
-- 6) Droits d'accès aux tables (le strict nécessaire)
--    Pour l'instant : lecture seule depuis l'app.
--    Le foyer et les membres se gèrent depuis Supabase.
-- -------------------------------------------------------------
revoke all on public.foyer   from public, anon, authenticated;
revoke all on public.membres from public, anon, authenticated;

grant select on public.foyer   to authenticated;
grant select on public.membres to authenticated;


-- -------------------------------------------------------------
-- 7) Règles RLS (qui voit quelles lignes)
-- -------------------------------------------------------------
drop policy if exists "foyer : lecture par ses membres" on public.foyer;
create policy "foyer : lecture par ses membres"
  on public.foyer
  for select
  to authenticated
  using (prive.est_membre(id));

drop policy if exists "membres : lecture dans son foyer" on public.membres;
create policy "membres : lecture dans son foyer"
  on public.membres
  for select
  to authenticated
  using (prive.est_membre(foyer_id));


-- -------------------------------------------------------------
-- 8) Vérification : chaque table doit afficher rls_active = true
-- -------------------------------------------------------------
select tablename as table_, rowsecurity as rls_active
from pg_tables
where schemaname = 'public'
order by tablename;


-- =============================================================
--  MODÈLE POUR LES FUTURES TABLES (ne pas exécuter tel quel)
-- =============================================================
--  create table if not exists public.NOM_TABLE (
--    id          uuid primary key default gen_random_uuid(),
--    foyer_id    uuid not null default prive.mon_foyer()
--                references public.foyer (id) on delete cascade,
--    cree_par    uuid default auth.uid() references auth.users (id) on delete set null,
--    cree_le     timestamptz not null default now(),
--    modifie_le  timestamptz not null default now()
--    -- , colonnes propres au module…
--  );
--  alter table public.NOM_TABLE enable row level security;
--  revoke all on public.NOM_TABLE from public, anon;
--  grant select, insert, update, delete on public.NOM_TABLE to authenticated;
--  create policy "NOM_TABLE : accès réservé au foyer"
--    on public.NOM_TABLE for all to authenticated
--    using (prive.est_membre(foyer_id))
--    with check (prive.est_membre(foyer_id));
--  + ajouter 'NOM_TABLE' dans la liste de outils/test-securite.js
-- =============================================================
