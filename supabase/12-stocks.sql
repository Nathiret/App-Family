-- =============================================================
--  ÉTAPE 7.1a — STOCKS / PLACARD : table « stocks »
-- =============================================================
--  Où le coller : Supabase > SQL Editor > New query > coller > Run
--
--  Ce script ne contient AUCUNE donnée personnelle : il crée
--  seulement la structure et les règles de sécurité. Il peut être
--  relancé sans risque (il ne recrée pas ce qui existe, les
--  données sont gardées).
--
--  Il a besoin du script 01-noyau.sql (déjà lancé).
--
--  Une table :
--   - stocks : ce qu'on a à la maison (placard, frigo,
--              congélateur…), une ligne par article.
--
--  Les emplacements (noms, icônes) sont écrits dans
--  modules/stocks/module.js : la base ne garde que leur
--  identifiant court (ex. 'placard', 'congelateur').
--  Les rayons sont ceux des courses (modules/courses/module.js).
-- =============================================================


-- -------------------------------------------------------------
-- 1) Table STOCKS
-- -------------------------------------------------------------
--  nom         : ex. « Pâtes », « Lait ».
--  nom_cle     : le nom en minuscules sans espaces autour, calculé
--                automatiquement (même règle que les courses :
--                « Lait » et « lait » = même article). Un article
--                n'existe qu'une fois dans le stock du foyer : c'est
--                ce qui permet de le retrouver depuis les courses.
--  quantite    : nombre entier (boîtes, paquets, bouteilles…),
--                de 0 (épuisé) à 999.
--  unite       : mot court facultatif (ex. « boîtes »), affiché
--                seulement.
--  seuil       : « à racheter » quand quantite <= seuil.
--                0 (par défaut) = quand il n'y en a plus ;
--                vide = jamais proposé aux courses.
--  emplacement : identifiant court de l'emplacement.
--  rayon       : rayon des courses, pour l'envoyer au bon endroit
--                de la liste.
--  peremption  : date de péremption facultative (la plus proche
--                si plusieurs).
--  note        : facultative.
-- -------------------------------------------------------------
create table if not exists public.stocks (
  id           uuid primary key default gen_random_uuid(),
  foyer_id     uuid not null default prive.mon_foyer()
               references public.foyer (id) on delete cascade,
  nom          text not null check (char_length(btrim(nom)) between 1 and 80),
  nom_cle      text generated always as (lower(btrim(nom))) stored,
  quantite     smallint not null default 1 check (quantite between 0 and 999),
  unite        text not null default '' check (char_length(unite) <= 20),
  seuil        smallint default 0 check (seuil between 0 and 999),
  emplacement  text not null default 'placard' check (emplacement ~ '^[a-z0-9-]{1,40}$'),
  rayon        text not null default 'divers' check (rayon ~ '^[a-z0-9-]{1,40}$'),
  peremption   date check (peremption between '2000-01-01' and '2100-12-31'),
  note         text not null default '' check (char_length(note) <= 500),
  cree_par     uuid default auth.uid() references auth.users (id) on delete set null,
  cree_le      timestamptz not null default now(),
  modifie_le   timestamptz not null default now(),

  -- Un article n'existe qu'une fois par foyer.
  constraint stocks_un_par_nom unique (foyer_id, nom_cle)
);
alter table public.stocks enable row level security;

drop trigger if exists stocks_modifie_le on public.stocks;
create trigger stocks_modifie_le
  before update on public.stocks
  for each row execute function prive.maj_modifie_le();


-- -------------------------------------------------------------
-- 2) Nettoyage avant chaque enregistrement
--    Nom, unité et note sans espaces autour.
-- -------------------------------------------------------------
create or replace function prive.stocks_avant_enregistrement()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.nom   := btrim(new.nom);
  new.unite := btrim(new.unite);
  new.note  := btrim(new.note);
  return new;
end;
$$;

drop trigger if exists stocks_avant_enregistrement on public.stocks;
create trigger stocks_avant_enregistrement
  before insert or update on public.stocks
  for each row execute function prive.stocks_avant_enregistrement();


-- -------------------------------------------------------------
-- 3) Ajuster une quantité (boutons − / + et « Ranger dans le
--    stock » après les courses)
--    Ajoute p_delta (négatif pour retirer) à la quantité, sans
--    descendre sous 0 ni dépasser 999, et renvoie la nouvelle
--    quantité. Calcul fait par la base en une fois : deux
--    téléphones qui touchent « + » en même temps comptent bien
--    deux fois.
--    S'exécute avec les droits de la personne connectée : les
--    règles RLS s'appliquent (seulement le stock de son foyer).
--    Renvoie NULL si l'article n'existe pas (ou plus).
-- -------------------------------------------------------------
create or replace function public.stock_ajuster(p_id uuid, p_delta integer)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_quantite integer;
begin
  if p_delta is null or p_delta not between -999 and 999 then
    raise exception 'Quantité à ajouter invalide.';
  end if;

  update public.stocks
     set quantite = least(999, greatest(0, quantite + p_delta))
   where id = p_id
  returning quantite into v_quantite;

  return v_quantite;
end;
$$;

revoke all on function public.stock_ajuster(uuid, integer) from public, anon, service_role;
grant execute on function public.stock_ajuster(uuid, integer) to authenticated;


-- -------------------------------------------------------------
-- 4) Droits d'accès
--    Visiteur non connecté : rien. Personne connectée : limité à
--    son foyer par la RLS.
-- -------------------------------------------------------------
revoke all on public.stocks from public, anon, authenticated;
grant select, insert, update, delete on public.stocks to authenticated;


-- -------------------------------------------------------------
-- 5) Règles RLS (qui voit quelles lignes)
-- -------------------------------------------------------------
drop policy if exists "stocks : accès réservé au foyer" on public.stocks;
create policy "stocks : accès réservé au foyer"
  on public.stocks
  for all
  to authenticated
  using (prive.est_membre(foyer_id))
  with check (prive.est_membre(foyer_id));


-- -------------------------------------------------------------
-- 6) Synchronisation en direct (Realtime)
-- -------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'stocks'
  ) then
    alter publication supabase_realtime add table public.stocks;
  end if;
end;
$$;


-- -------------------------------------------------------------
-- 7) Vérification (un seul tableau, 6 lignes)
--    Toutes les lignes doivent afficher ok = true.
-- -------------------------------------------------------------
select element, ok from (
  select 1 as n, 'stocks : protégée' as element,
         (select t.rowsecurity from pg_tables t
           where t.schemaname = 'public' and t.tablename = 'stocks') as ok
  union all
  select 2, 'stocks : temps réel',
         exists (select 1 from pg_publication_tables p
                  where p.pubname = 'supabase_realtime'
                    and p.schemaname = 'public'
                    and p.tablename = 'stocks')
  union all
  select 3, 'stocks : aucun droit pour les visiteurs',
         not has_table_privilege('anon', 'public.stocks', 'select, insert, update, delete')
  union all
  select 4, 'stocks : règle « foyer » en place',
         exists (select 1 from pg_policies
                  where schemaname = 'public'
                    and tablename = 'stocks'
                    and policyname = 'stocks : accès réservé au foyer')
  union all
  select 5, 'stocks : un seul article par nom',
         exists (select 1 from pg_constraint
                  where conname = 'stocks_un_par_nom')
  union all
  select 6, 'stock_ajuster : réservée aux personnes connectées',
         not has_function_privilege('anon', 'public.stock_ajuster(uuid, integer)', 'execute')
         and has_function_privilege('authenticated', 'public.stock_ajuster(uuid, integer)', 'execute')
) v
order by n;
