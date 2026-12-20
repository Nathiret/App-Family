-- =============================================================
--  REFONTE R3e — AVATARS : colonne « avatar » (adultes et enfants)
-- =============================================================
--  Où le coller : Supabase > SQL Editor > New query > coller > Run
--
--  Ajoute une colonne « avatar » (un petit objet : coiffure, couleurs,
--  barbe, lunettes…) sur « membres » (les adultes) et « enfants ».
--  Ce script ne contient AUCUN prénom ni donnée personnelle : les
--  avatars de départ se saisissent à part, par une requête tapée dans
--  le SQL Editor (jamais dans le dépôt).
--
--  Qui peut modifier quoi :
--   - « enfants » : les deux parents modifient tout (droits déjà
--     donnés en 05-calendrier.sql) ; la nouvelle colonne en profite.
--   - « membres » : les deux parents peuvent modifier la colonne
--     « avatar » de chaque adulte du foyer, et seulement cette colonne
--     (le foyer, le compte et le rôle ne se modifient pas depuis l'app).
--
--  Il a besoin de 01-noyau.sql et 05-calendrier.sql (déjà lancés).
--  Il peut être relancé sans risque (les avatars déjà réglés sont gardés).
-- =============================================================


-- -------------------------------------------------------------
-- 1) Colonnes
-- -------------------------------------------------------------
alter table public.membres add column if not exists avatar jsonb;
alter table public.enfants add column if not exists avatar jsonb;

-- Forme contrôlée : un objet, de taille raisonnable.
alter table public.membres drop constraint if exists membres_avatar_valide;
alter table public.membres add constraint membres_avatar_valide check (
  avatar is null
  or (jsonb_typeof(avatar) = 'object' and char_length(avatar::text) <= 400)
);

alter table public.enfants drop constraint if exists enfants_avatar_valide;
alter table public.enfants add constraint enfants_avatar_valide check (
  avatar is null
  or (jsonb_typeof(avatar) = 'object' and char_length(avatar::text) <= 400)
);


-- -------------------------------------------------------------
-- 2) Droits : les membres peuvent modifier « avatar » seulement
-- -------------------------------------------------------------
revoke update on public.membres from authenticated;
grant update (avatar) on public.membres to authenticated;

drop policy if exists "membres : avatar modifiable dans son foyer" on public.membres;
create policy "membres : avatar modifiable dans son foyer"
  on public.membres
  for update
  to authenticated
  using (prive.est_membre(foyer_id))
  with check (prive.est_membre(foyer_id));


-- -------------------------------------------------------------
-- 3) Vérification (un seul tableau, 6 lignes)
--    Toutes les lignes doivent afficher ok = true.
-- -------------------------------------------------------------
select element, ok from (
  select 1 as n, 'membres : colonne avatar présente' as element,
         exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'membres' and column_name = 'avatar') as ok
  union all
  select 2, 'enfants : colonne avatar présente',
         exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'enfants' and column_name = 'avatar')
  union all
  select 3, 'membres : avatar modifiable par les membres',
         has_column_privilege('authenticated', 'public.membres', 'avatar', 'update')
  union all
  select 4, 'membres : foyer, compte et rôle non modifiables depuis l''app',
         not has_column_privilege('authenticated', 'public.membres', 'foyer_id', 'update')
         and not has_column_privilege('authenticated', 'public.membres', 'user_id', 'update')
         and not has_column_privilege('authenticated', 'public.membres', 'role', 'update')
  union all
  select 5, 'membres et enfants : protégées',
         (select count(*) = 2 from pg_tables
           where schemaname = 'public' and tablename in ('membres', 'enfants') and rowsecurity)
  union all
  select 6, 'aucun droit pour les visiteurs',
         not has_table_privilege('anon', 'public.membres', 'select, insert, update, delete')
         and not has_table_privilege('anon', 'public.enfants', 'select, insert, update, delete')
         and not has_column_privilege('anon', 'public.membres', 'avatar', 'update')
) v
order by n;
