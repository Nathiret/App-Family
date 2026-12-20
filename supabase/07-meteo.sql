-- =============================================================
--  REFONTE R3d — MÉTÉO : ville du foyer
-- =============================================================
--  Où le coller : Supabase > SQL Editor > New query > coller > Run
--
--  Ajoute à la table « foyer » trois colonnes : le nom de la ville
--  de la météo et ses coordonnées (une seule ville pour toute la
--  famille). La ville se choisit dans l'app : Mon compte › Ville de
--  la météo. Elle n'est JAMAIS écrite dans le code ni dans ce script.
--
--  Les deux parents peuvent changer la ville (et seulement ces trois
--  colonnes : le nom du foyer reste réglé depuis Supabase).
--
--  Il a besoin de 01-noyau.sql (déjà lancé). Il peut être relancé
--  sans risque (la ville déjà choisie est gardée).
-- =============================================================


-- -------------------------------------------------------------
-- 1) Colonnes
-- -------------------------------------------------------------
alter table public.foyer add column if not exists meteo_ville text;
alter table public.foyer add column if not exists meteo_lat numeric(6, 3);
alter table public.foyer add column if not exists meteo_lon numeric(7, 3);

alter table public.foyer drop constraint if exists foyer_meteo_valide;
alter table public.foyer add constraint foyer_meteo_valide check (
  -- soit tout est vide, soit tout est rempli et cohérent
  (meteo_ville is null and meteo_lat is null and meteo_lon is null)
  or (
    meteo_ville is not null and meteo_lat is not null and meteo_lon is not null
    and char_length(meteo_ville) between 1 and 80
    and meteo_lat between -90 and 90
    and meteo_lon between -180 and 180
  )
);


-- -------------------------------------------------------------
-- 2) Droits : les membres peuvent modifier ces 3 colonnes seulement
-- -------------------------------------------------------------
revoke update on public.foyer from authenticated;
grant update (meteo_ville, meteo_lat, meteo_lon) on public.foyer to authenticated;

drop policy if exists "foyer : météo modifiable par ses membres" on public.foyer;
create policy "foyer : météo modifiable par ses membres"
  on public.foyer
  for update
  to authenticated
  using (prive.est_membre(id))
  with check (prive.est_membre(id));


-- -------------------------------------------------------------
-- 3) Vérification (un seul tableau, 5 lignes)
--    Toutes les lignes doivent afficher ok = true.
-- -------------------------------------------------------------
select element, ok from (
  select 1 as n, 'foyer : protégée' as element,
         (select rowsecurity from pg_tables where schemaname = 'public' and tablename = 'foyer') as ok
  union all
  select 2, 'foyer : colonnes de la météo présentes',
         (select count(*) = 3 from information_schema.columns
           where table_schema = 'public' and table_name = 'foyer'
             and column_name in ('meteo_ville', 'meteo_lat', 'meteo_lon'))
  union all
  select 3, 'foyer : la météo est modifiable par les membres',
         has_column_privilege('authenticated', 'public.foyer', 'meteo_ville', 'update')
         and has_column_privilege('authenticated', 'public.foyer', 'meteo_lat', 'update')
         and has_column_privilege('authenticated', 'public.foyer', 'meteo_lon', 'update')
  union all
  select 4, 'foyer : le nom ne se modifie pas depuis l''app',
         not has_column_privilege('authenticated', 'public.foyer', 'nom', 'update')
  union all
  select 5, 'foyer : aucun droit pour les visiteurs',
         not has_table_privilege('anon', 'public.foyer', 'select, insert, update, delete')
         and not has_column_privilege('anon', 'public.foyer', 'meteo_ville', 'update')
) v
order by n;
