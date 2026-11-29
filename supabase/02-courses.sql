-- =============================================================
--  ÉTAPE 2 — COURSES : tables « articles_courses » et
--  « articles_frequents »
-- =============================================================
--  Où le coller : Supabase > SQL Editor > New query > coller > Run
--
--  Ce script ne contient AUCUNE donnée personnelle : il crée
--  seulement la structure et les règles de sécurité.
--  Il peut être relancé sans risque (il ne recrée pas ce qui existe).
--
--  Il a besoin du script 01-noyau.sql (déjà lancé à l'étape 1).
--
--  Deux tables :
--   - articles_courses   : la liste de courses en cours
--   - articles_frequents : la mémoire des articles déjà achetés
--                          (sert aux suggestions et à retrouver
--                          le rayon de la dernière fois).
--                          Elle se remplit TOUTE SEULE à chaque
--                          ajout dans la liste.
-- =============================================================


-- -------------------------------------------------------------
-- 1) Table ARTICLES_COURSES (la liste en cours)
-- -------------------------------------------------------------
--  rayon : identifiant court du rayon (ex. 'fruits-legumes').
--          La liste des rayons et leurs noms affichés sont écrits
--          dans modules/courses/module.js.
-- -------------------------------------------------------------
create table if not exists public.articles_courses (
  id          uuid primary key default gen_random_uuid(),
  foyer_id    uuid not null default prive.mon_foyer()
              references public.foyer (id) on delete cascade,
  nom         text not null check (char_length(btrim(nom)) between 1 and 80),
  quantite    text check (char_length(quantite) <= 40),
  rayon       text not null default 'divers' check (char_length(rayon) between 1 and 40),
  coche       boolean not null default false,
  coche_le    timestamptz,
  cree_par    uuid default auth.uid() references auth.users (id) on delete set null,
  cree_le     timestamptz not null default now(),
  modifie_le  timestamptz not null default now()
);
alter table public.articles_courses enable row level security;
create index if not exists articles_courses_foyer_id_idx on public.articles_courses (foyer_id);

drop trigger if exists articles_courses_modifie_le on public.articles_courses;
create trigger articles_courses_modifie_le
  before update on public.articles_courses
  for each row execute function prive.maj_modifie_le();


-- -------------------------------------------------------------
-- 2) Table ARTICLES_FREQUENTS (mémoire des achats)
-- -------------------------------------------------------------
--  nom_cle : le nom en minuscules sans espaces autour, calculé
--            automatiquement (« Lait » et « lait » = même article).
-- -------------------------------------------------------------
create table if not exists public.articles_frequents (
  id             uuid primary key default gen_random_uuid(),
  foyer_id       uuid not null default prive.mon_foyer()
                 references public.foyer (id) on delete cascade,
  nom            text not null check (char_length(btrim(nom)) between 1 and 80),
  nom_cle        text generated always as (lower(btrim(nom))) stored,
  rayon          text not null default 'divers' check (char_length(rayon) between 1 and 40),
  nb_achats      integer not null default 1,
  dernier_ajout  timestamptz not null default now(),
  cree_par       uuid default auth.uid() references auth.users (id) on delete set null,
  cree_le        timestamptz not null default now(),
  modifie_le     timestamptz not null default now(),
  unique (foyer_id, nom_cle)
);
alter table public.articles_frequents enable row level security;

drop trigger if exists articles_frequents_modifie_le on public.articles_frequents;
create trigger articles_frequents_modifie_le
  before update on public.articles_frequents
  for each row execute function prive.maj_modifie_le();


-- -------------------------------------------------------------
-- 3) Remplissage automatique de la mémoire des achats
--    - Ajout d'un article dans la liste → +1 achat et on retient
--      son rayon.
--    - Changement de rayon d'un article → on retient le nouveau
--      rayon pour la prochaine fois.
--    La fonction s'exécute avec les droits de la personne
--    connectée : les règles RLS s'appliquent aussi ici.
-- -------------------------------------------------------------
create or replace function prive.memoriser_article_frequent()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.articles_frequents (foyer_id, nom, rayon)
    values (new.foyer_id, btrim(new.nom), new.rayon)
    on conflict (foyer_id, nom_cle) do update
      set nb_achats     = public.articles_frequents.nb_achats + 1,
          rayon         = excluded.rayon,
          dernier_ajout = now();
  elsif tg_op = 'UPDATE' and new.rayon is distinct from old.rayon then
    update public.articles_frequents
       set rayon = new.rayon
     where foyer_id = new.foyer_id
       and nom_cle  = lower(btrim(new.nom));
  end if;
  return null;
end;
$$;

drop trigger if exists articles_courses_memoriser on public.articles_courses;
create trigger articles_courses_memoriser
  after insert or update of rayon on public.articles_courses
  for each row execute function prive.memoriser_article_frequent();


-- -------------------------------------------------------------
-- 4) Droits d'accès aux tables
--    Visiteur non connecté : rien. Personne connectée : lire,
--    ajouter, modifier, supprimer (limité à son foyer par la RLS).
-- -------------------------------------------------------------
revoke all on public.articles_courses   from public, anon, authenticated;
revoke all on public.articles_frequents from public, anon, authenticated;

grant select, insert, update, delete on public.articles_courses   to authenticated;
grant select, insert, update, delete on public.articles_frequents to authenticated;


-- -------------------------------------------------------------
-- 5) Règles RLS (qui voit quelles lignes)
-- -------------------------------------------------------------
drop policy if exists "articles_courses : accès réservé au foyer" on public.articles_courses;
create policy "articles_courses : accès réservé au foyer"
  on public.articles_courses
  for all
  to authenticated
  using (prive.est_membre(foyer_id))
  with check (prive.est_membre(foyer_id));

drop policy if exists "articles_frequents : accès réservé au foyer" on public.articles_frequents;
create policy "articles_frequents : accès réservé au foyer"
  on public.articles_frequents
  for all
  to authenticated
  using (prive.est_membre(foyer_id))
  with check (prive.est_membre(foyer_id));


-- -------------------------------------------------------------
-- 6) Synchronisation en direct (Realtime) de la liste
--    Les deux téléphones sont prévenus de chaque changement.
--    Les règles RLS s'appliquent : seul le foyer est prévenu.
-- -------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'articles_courses'
  ) then
    alter publication supabase_realtime add table public.articles_courses;
  end if;
end;
$$;


-- -------------------------------------------------------------
-- 7) Vérification
--    Chaque table doit afficher rls_active = true.
--    articles_courses doit afficher temps_reel = true.
-- -------------------------------------------------------------
select t.tablename  as table_,
       t.rowsecurity as rls_active,
       exists (
         select 1 from pg_publication_tables p
         where p.pubname = 'supabase_realtime'
           and p.schemaname = 'public'
           and p.tablename = t.tablename
       ) as temps_reel
from pg_tables t
where t.schemaname = 'public'
order by t.tablename;
