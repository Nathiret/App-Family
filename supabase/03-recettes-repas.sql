-- =============================================================
--  ÉTAPE 3 — RECETTES ET REPAS : tables « recettes » et
--  « repas_planifies »
-- =============================================================
--  Où le coller : Supabase > SQL Editor > New query > coller > Run
--
--  Ce script ne contient AUCUNE donnée personnelle : il crée
--  seulement la structure et les règles de sécurité.
--  Il peut être relancé sans risque (il ne recrée pas ce qui existe).
--
--  Il a besoin des scripts 01-noyau.sql et 02-courses.sql
--  (déjà lancés aux étapes 1 et 2).
--
--  Deux tables et un espace de stockage :
--   - recettes        : la bibliothèque de recettes, avec leurs
--                       ingrédients rangés dans la même ligne
--                       (une recette s'enregistre d'un seul coup,
--                       jamais à moitié).
--   - repas_planifies : le planning de la semaine (midi / soir),
--                       une ligne par plat prévu.
--   - photos-recettes : stockage PRIVÉ des photos de recettes
--                       (ajouté à la sous-étape 3.3).
-- =============================================================


-- -------------------------------------------------------------
-- 1) Table RECETTES
-- -------------------------------------------------------------
--  categorie   : identifiant court (ex. 'plat', 'dessert').
--                La liste et les noms affichés sont écrits dans
--                modules/recettes/module.js.
--  personnes   : nombre de personnes prévu par la recette.
--  temps_…     : en minutes (vide = non renseigné).
--  ingredients : liste d'ingrédients, chacun sous la forme
--                { nom, quantite, unite, rayon }
--                (quantite = nombre ou vide ; unite et rayon =
--                identifiants courts définis dans les modules).
--  etapes      : une ligne = une étape.
--  photo       : emplacement de la photo dans le stockage privé
--                (utilisé à la sous-étape « photos »).
-- -------------------------------------------------------------
create table if not exists public.recettes (
  id                 uuid primary key default gen_random_uuid(),
  foyer_id           uuid not null default prive.mon_foyer()
                     references public.foyer (id) on delete cascade,
  titre              text not null check (char_length(btrim(titre)) between 1 and 100),
  categorie          text not null default 'plat' check (char_length(categorie) between 1 and 40),
  personnes          integer not null default 4 check (personnes between 1 and 50),
  temps_preparation  integer check (temps_preparation between 0 and 1440),
  temps_cuisson      integer check (temps_cuisson between 0 and 2880),
  ingredients        jsonb not null default '[]'::jsonb
                     check (jsonb_typeof(ingredients) = 'array'
                            and jsonb_array_length(ingredients) <= 100),
  etapes             text not null default '' check (char_length(etapes) <= 10000),
  notes              text not null default '' check (char_length(notes) <= 5000),
  favori             boolean not null default false,
  photo              text check (char_length(photo) <= 300),
  cree_par           uuid default auth.uid() references auth.users (id) on delete set null,
  cree_le            timestamptz not null default now(),
  modifie_le         timestamptz not null default now()
);
alter table public.recettes enable row level security;
create index if not exists recettes_foyer_id_idx on public.recettes (foyer_id);

drop trigger if exists recettes_modifie_le on public.recettes;
create trigger recettes_modifie_le
  before update on public.recettes
  for each row execute function prive.maj_modifie_le();


-- -------------------------------------------------------------
-- 2) Table REPAS_PLANIFIES (le planning)
-- -------------------------------------------------------------
--  jour           : la date du repas.
--  creneau        : 'midi' ou 'soir'.
--  position       : ordre des plats dans un même créneau
--                   (ex. plat puis dessert).
--  recette_id     : la recette choisie (vide = saisie libre).
--                   Si la recette est supprimée, le repas reste
--                   au planning avec son titre.
--  titre          : nom affiché (titre de la recette au moment
--                   du choix, ou texte libre).
--  personnes      : nombre de personnes pour ce repas
--                   (les ingrédients sont adaptés en conséquence).
--  restes         : portions en plus prévues pour le lendemain
--                   midi (0 = pas de restes).
--  envoye_courses : vrai quand les ingrédients de ce repas ont
--                   déjà été envoyés vers la liste de courses.
-- -------------------------------------------------------------
create table if not exists public.repas_planifies (
  id              uuid primary key default gen_random_uuid(),
  foyer_id        uuid not null default prive.mon_foyer()
                  references public.foyer (id) on delete cascade,
  jour            date not null,
  creneau         text not null check (creneau in ('midi', 'soir')),
  position        integer not null default 0,
  recette_id      uuid references public.recettes (id) on delete set null,
  titre           text not null check (char_length(btrim(titre)) between 1 and 100),
  personnes       integer not null default 2 check (personnes between 1 and 50),
  restes          integer not null default 0 check (restes between 0 and 20),
  envoye_courses  boolean not null default false,
  cree_par        uuid default auth.uid() references auth.users (id) on delete set null,
  cree_le         timestamptz not null default now(),
  modifie_le      timestamptz not null default now()
);
alter table public.repas_planifies enable row level security;
create index if not exists repas_planifies_foyer_jour_idx on public.repas_planifies (foyer_id, jour);
create index if not exists repas_planifies_recette_id_idx on public.repas_planifies (recette_id);

drop trigger if exists repas_planifies_modifie_le on public.repas_planifies;
create trigger repas_planifies_modifie_le
  before update on public.repas_planifies
  for each row execute function prive.maj_modifie_le();


-- -------------------------------------------------------------
-- 3) Droits d'accès aux tables
--    Visiteur non connecté : rien. Personne connectée : lire,
--    ajouter, modifier, supprimer (limité à son foyer par la RLS).
-- -------------------------------------------------------------
revoke all on public.recettes        from public, anon, authenticated;
revoke all on public.repas_planifies from public, anon, authenticated;

grant select, insert, update, delete on public.recettes        to authenticated;
grant select, insert, update, delete on public.repas_planifies to authenticated;


-- -------------------------------------------------------------
-- 4) Règles RLS (qui voit quelles lignes)
-- -------------------------------------------------------------
drop policy if exists "recettes : accès réservé au foyer" on public.recettes;
create policy "recettes : accès réservé au foyer"
  on public.recettes
  for all
  to authenticated
  using (prive.est_membre(foyer_id))
  with check (prive.est_membre(foyer_id));

drop policy if exists "repas_planifies : accès réservé au foyer" on public.repas_planifies;
create policy "repas_planifies : accès réservé au foyer"
  on public.repas_planifies
  for all
  to authenticated
  using (prive.est_membre(foyer_id))
  with check (prive.est_membre(foyer_id));


-- -------------------------------------------------------------
-- 5) Synchronisation en direct (Realtime) du planning
--    Les deux téléphones sont prévenus de chaque changement.
--    Les règles RLS s'appliquent : seul le foyer est prévenu.
-- -------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'repas_planifies'
  ) then
    alter publication supabase_realtime add table public.repas_planifies;
  end if;
end;
$$;


-- -------------------------------------------------------------
-- 6) Stockage PRIVÉ des photos de recettes (sous-étape 3.3)
--    - « public = false » : aucune photo n'est visible par une
--      simple adresse ; l'app demande à chaque fois un lien
--      temporaire, réservé aux membres du foyer.
--    - Chaque photo est rangée dans un dossier au nom du foyer
--      (ex. <foyer>/<photo>.jpg) : les règles ci-dessous
--      n'autorisent l'accès qu'au dossier de SON foyer.
--    - Taille maximale 1 Mo, format JPEG uniquement (l'app
--      réduit les photos avant l'envoi, ~150 Ko).
-- -------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos-recettes', 'photos-recettes', false, 1048576, array['image/jpeg'])
on conflict (id) do update
  set public             = false,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "photos-recettes : lecture par le foyer" on storage.objects;
create policy "photos-recettes : lecture par le foyer"
  on storage.objects
  for select
  to authenticated
  using (bucket_id = 'photos-recettes'
         and (storage.foldername(name))[1] = (select prive.mon_foyer())::text);

drop policy if exists "photos-recettes : ajout par le foyer" on storage.objects;
create policy "photos-recettes : ajout par le foyer"
  on storage.objects
  for insert
  to authenticated
  with check (bucket_id = 'photos-recettes'
              and (storage.foldername(name))[1] = (select prive.mon_foyer())::text);

drop policy if exists "photos-recettes : suppression par le foyer" on storage.objects;
create policy "photos-recettes : suppression par le foyer"
  on storage.objects
  for delete
  to authenticated
  using (bucket_id = 'photos-recettes'
         and (storage.foldername(name))[1] = (select prive.mon_foyer())::text);


-- -------------------------------------------------------------
-- 7) Vérification (un seul tableau)
--    - Chaque table : protege = true.
--    - articles_courses et repas_planifies : temps_reel = true.
--    - « stockage photos-recettes (privé) » : protege = true.
--    - « stockage : 3 règles photos » : protege = true.
-- -------------------------------------------------------------
select t.tablename  as element,
       t.rowsecurity as protege,
       exists (
         select 1 from pg_publication_tables p
         where p.pubname = 'supabase_realtime'
           and p.schemaname = 'public'
           and p.tablename = t.tablename
       ) as temps_reel
from pg_tables t
where t.schemaname = 'public'
union all
select 'stockage photos-recettes (privé)', not b.public, null
from storage.buckets b
where b.id = 'photos-recettes'
union all
select 'stockage : 3 règles photos', count(*) = 3, null
from pg_policies
where schemaname = 'storage'
  and tablename = 'objects'
  and policyname like 'photos-recettes : %'
order by 1;
