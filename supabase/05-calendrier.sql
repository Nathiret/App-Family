-- =============================================================
--  ÉTAPE 5.1 — CALENDRIER : tables « enfants », « evenements »
--  et « flux_calendrier »
-- =============================================================
--  Où le coller : Supabase > SQL Editor > New query > coller > Run
--
--  Ce script ne contient AUCUNE donnée personnelle : il crée
--  seulement la structure et les règles de sécurité.
--  Il peut être relancé sans risque (il ne recrée pas ce qui existe,
--  les données sont gardées).
--
--  Il a besoin des scripts 01-noyau.sql et 04-taches.sql
--  (déjà lancés aux étapes 1 et 4).
--
--  Trois tables :
--   - enfants         : les enfants du foyer (prénom, naissance).
--                       Les prénoms sont saisis dans la base,
--                       jamais dans le code. Complétée à l'étape 8.
--   - evenements      : une ligne = un événement du calendrier
--                       (rendez-vous, anniversaire, vacances…).
--   - flux_calendrier : l'adresse secrète de chaque personne pour
--                       abonner son iPhone (Apple Calendrier).
--                       Utilisée à l'étape 5.3.
-- =============================================================


-- -------------------------------------------------------------
-- 1) Table ENFANTS
-- -------------------------------------------------------------
--  prenom     : le prénom affiché dans l'app.
--  naissance  : date de naissance (ou date prévue), facultative.
--  ordre      : ordre d'affichage (0, 1, 2…).
-- -------------------------------------------------------------
create table if not exists public.enfants (
  id          uuid primary key default gen_random_uuid(),
  foyer_id    uuid not null default prive.mon_foyer()
              references public.foyer (id) on delete cascade,
  prenom      text not null check (char_length(btrim(prenom)) between 1 and 40),
  naissance   date,
  ordre       integer not null default 0 check (ordre between 0 and 99),
  cree_par    uuid default auth.uid() references auth.users (id) on delete set null,
  cree_le     timestamptz not null default now(),
  modifie_le  timestamptz not null default now()
);
alter table public.enfants enable row level security;
create index if not exists enfants_foyer_id_idx on public.enfants (foyer_id);

drop trigger if exists enfants_modifie_le on public.enfants;
create trigger enfants_modifie_le
  before update on public.enfants
  for each row execute function prive.maj_modifie_le();


-- -------------------------------------------------------------
-- 2) Table EVENEMENTS
-- -------------------------------------------------------------
--  titre            : le nom de l'événement.
--  categorie        : identifiant court (ex. 'rendez-vous',
--                     'anniversaire'). La liste et les noms affichés
--                     sont écrits dans modules/calendrier/module.js.
--  pour_qui         : la personne concernée (vide = « Tous les deux »).
--  enfants_ids      : les enfants concernés (vide = aucun).
--                     Proposé seulement pour certaines catégories.
--  journee_entiere  : vrai = sans heure (anniversaire, vacances…).
--  date_debut       : premier jour.
--  date_fin         : dernier jour (= date_debut si un seul jour ;
--                     rempli automatiquement s'il est vide).
--  heure_debut      : heure de début (vide si journée entière).
--  heure_fin        : heure de fin (facultative).
--                     Les heures sont celles de Bruxelles.
--  lieu, notes      : facultatifs.
--  repetition       : 'semaine', 'mois' ou 'annee' (vide = une fois).
--  repetition_fin   : dernier jour de la répétition (vide = sans fin).
--  annee_naissance  : pour un anniversaire, l'année de naissance
--                     (facultative) → l'app affiche l'âge.
-- -------------------------------------------------------------
create table if not exists public.evenements (
  id               uuid primary key default gen_random_uuid(),
  foyer_id         uuid not null default prive.mon_foyer()
                   references public.foyer (id) on delete cascade,
  titre            text not null check (char_length(btrim(titre)) between 1 and 120),
  categorie        text not null default 'divers' check (char_length(categorie) between 1 and 40),
  pour_qui         uuid references public.membres (user_id) on delete set null,
  enfants_ids      uuid[] not null default '{}' check (cardinality(enfants_ids) <= 10),
  journee_entiere  boolean not null default true,
  date_debut       date not null,
  date_fin         date not null,
  heure_debut      time,
  heure_fin        time,
  lieu             text not null default '' check (char_length(lieu) <= 200),
  notes            text not null default '' check (char_length(notes) <= 2000),
  repetition       text check (repetition in ('semaine', 'mois', 'annee')),
  repetition_fin   date,
  annee_naissance  integer check (annee_naissance between 1900 and 2100),
  cree_par         uuid default auth.uid() references auth.users (id) on delete set null,
  cree_le          timestamptz not null default now(),
  modifie_le       timestamptz not null default now(),

  -- Le dernier jour n'est jamais avant le premier.
  constraint evenements_dates check (date_fin >= date_debut),
  -- Journée entière : pas d'heure. Sinon : une heure de début.
  constraint evenements_heures check (
    (journee_entiere and heure_debut is null and heure_fin is null)
    or (not journee_entiere and heure_debut is not null)),
  -- Sur un seul jour, la fin est après le début.
  constraint evenements_heure_fin check (
    heure_fin is null or date_fin > date_debut or heure_fin > heure_debut),
  -- La répétition s'arrête après le premier jour.
  constraint evenements_repetition_fin check (
    repetition_fin is null or (repetition is not null and repetition_fin >= date_debut)),
  -- L'année de naissance n'est pas après l'événement.
  constraint evenements_annee_naissance check (
    annee_naissance is null or annee_naissance <= extract(year from date_debut))
);
alter table public.evenements enable row level security;
create index if not exists evenements_foyer_dates_idx on public.evenements (foyer_id, date_fin, date_debut);

drop trigger if exists evenements_modifie_le on public.evenements;
create trigger evenements_modifie_le
  before update on public.evenements
  for each row execute function prive.maj_modifie_le();


-- -------------------------------------------------------------
-- 3) Remplissage automatique avant chaque enregistrement
--    - Dernier jour vide → même jour que le premier.
--    - Pas de répétition → pas de date de fin de répétition.
--    - Enfants : sans doublon.
-- -------------------------------------------------------------
create or replace function prive.evenements_avant_enregistrement()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.date_fin is null then
    new.date_fin := new.date_debut;
  end if;

  if new.repetition is null then
    new.repetition_fin := null;
  end if;

  new.enfants_ids := coalesce(
    array(select distinct e from unnest(new.enfants_ids) as e where e is not null),
    '{}');

  return new;
end;
$$;

drop trigger if exists evenements_avant_enregistrement on public.evenements;
create trigger evenements_avant_enregistrement
  before insert or update on public.evenements
  for each row execute function prive.evenements_avant_enregistrement();


-- -------------------------------------------------------------
-- 4) Vérifie que les enfants choisis sont bien ceux du foyer
--    (utilisé par la règle RLS des événements).
-- -------------------------------------------------------------
create or replace function prive.enfants_du_foyer(p_ids uuid[], p_foyer uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (
    select 1
    from unnest(coalesce(p_ids, '{}')) as x(id)
    where not exists (
      select 1 from public.enfants e
      where e.id = x.id
        and e.foyer_id = p_foyer
    )
  );
$$;

revoke all on function prive.enfants_du_foyer(uuid[], uuid) from public, anon;
grant execute on function prive.enfants_du_foyer(uuid[], uuid) to authenticated;


-- -------------------------------------------------------------
-- 5) Quand un enfant est supprimé, il est retiré des événements
--    (l'événement, lui, est gardé).
-- -------------------------------------------------------------
create or replace function prive.enfants_apres_suppression()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.evenements
     set enfants_ids = array_remove(enfants_ids, old.id)
   where foyer_id = old.foyer_id
     and old.id = any (enfants_ids);
  return null;
end;
$$;

drop trigger if exists enfants_apres_suppression on public.enfants;
create trigger enfants_apres_suppression
  after delete on public.enfants
  for each row execute function prive.enfants_apres_suppression();


-- -------------------------------------------------------------
-- 6) Table FLUX_CALENDRIER (une adresse secrète par personne)
-- -------------------------------------------------------------
--  user_id        : la personne à qui appartient l'adresse.
--  jeton          : la partie secrète de l'adresse (64 caractères,
--                   tirés au hasard par la base, impossible à
--                   deviner). Pour changer d'adresse : l'app
--                   supprime la ligne et en crée une nouvelle.
--  dernier_acces  : dernière fois que l'iPhone a relu le calendrier
--                   (rempli à l'étape 5.3).
--  Chaque personne ne voit QUE sa propre adresse.
-- -------------------------------------------------------------
create table if not exists public.flux_calendrier (
  id             uuid primary key default gen_random_uuid(),
  foyer_id       uuid not null default prive.mon_foyer()
                 references public.foyer (id) on delete cascade,
  user_id        uuid not null unique default auth.uid()
                 references public.membres (user_id) on delete cascade,
  jeton          text not null unique check (jeton ~ '^[0-9a-f]{64}$'),
  dernier_acces  timestamptz,
  cree_par       uuid default auth.uid() references auth.users (id) on delete set null,
  cree_le        timestamptz not null default now(),
  modifie_le     timestamptz not null default now()
);
alter table public.flux_calendrier enable row level security;

drop trigger if exists flux_calendrier_modifie_le on public.flux_calendrier;
create trigger flux_calendrier_modifie_le
  before update on public.flux_calendrier
  for each row execute function prive.maj_modifie_le();

-- Tire un jeton au hasard : 64 caractères (0-9, a-f).
create or replace function prive.nouveau_jeton()
returns text
language sql
volatile
set search_path = ''
as $$
  select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
$$;

revoke all on function prive.nouveau_jeton() from public, anon;
grant execute on function prive.nouveau_jeton() to authenticated;

-- À la création, la base choisit TOUJOURS elle-même le jeton
-- (l'app ne peut pas imposer une adresse facile à deviner).
create or replace function prive.flux_calendrier_avant_ajout()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.jeton := prive.nouveau_jeton();
  new.dernier_acces := null;
  return new;
end;
$$;

drop trigger if exists flux_calendrier_avant_ajout on public.flux_calendrier;
create trigger flux_calendrier_avant_ajout
  before insert on public.flux_calendrier
  for each row execute function prive.flux_calendrier_avant_ajout();


-- -------------------------------------------------------------
-- 7) Droits d'accès aux tables
--    Visiteur non connecté : rien. Personne connectée : limité à
--    son foyer (et à sa propre adresse de flux) par la RLS.
-- -------------------------------------------------------------
revoke all on public.enfants         from public, anon, authenticated;
revoke all on public.evenements      from public, anon, authenticated;
revoke all on public.flux_calendrier from public, anon, authenticated;

grant select, insert, update, delete on public.enfants    to authenticated;
grant select, insert, update, delete on public.evenements to authenticated;
-- Adresse de flux : lire, créer, supprimer (pas de modification).
grant select, insert, delete on public.flux_calendrier to authenticated;


-- -------------------------------------------------------------
-- 8) Règles RLS (qui voit quelles lignes)
-- -------------------------------------------------------------
drop policy if exists "enfants : accès réservé au foyer" on public.enfants;
create policy "enfants : accès réservé au foyer"
  on public.enfants
  for all
  to authenticated
  using (prive.est_membre(foyer_id))
  with check (prive.est_membre(foyer_id));

-- En plus : « pour qui » est un membre du foyer, et les enfants
-- choisis sont ceux du foyer.
drop policy if exists "evenements : accès réservé au foyer" on public.evenements;
create policy "evenements : accès réservé au foyer"
  on public.evenements
  for all
  to authenticated
  using (prive.est_membre(foyer_id))
  with check (prive.est_membre(foyer_id)
              and (pour_qui is null or prive.est_du_foyer(pour_qui, foyer_id))
              and prive.enfants_du_foyer(enfants_ids, foyer_id));

-- Chaque personne ne voit et ne gère que SA propre adresse.
drop policy if exists "flux_calendrier : sa propre adresse" on public.flux_calendrier;
create policy "flux_calendrier : sa propre adresse"
  on public.flux_calendrier
  for all
  to authenticated
  using (user_id = (select auth.uid()) and prive.est_membre(foyer_id))
  with check (user_id = (select auth.uid()) and prive.est_membre(foyer_id));


-- -------------------------------------------------------------
-- 9) Synchronisation en direct (Realtime) des événements
-- -------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'evenements'
  ) then
    alter publication supabase_realtime add table public.evenements;
  end if;
end;
$$;


-- -------------------------------------------------------------
-- 10) Vérification (un seul tableau)
--    - Chaque table : protege = true.
--    - articles_courses, evenements, repas_planifies et taches :
--      temps_reel = true.
--    - « flux_calendrier : adresse secrète » : protege = true
--      (contrôle du tirage au hasard des adresses).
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
select 'flux_calendrier : adresse secrète',
       (select bool_and(j ~ '^[0-9a-f]{64}$') and count(distinct j) = 3
          from (select prive.nouveau_jeton() as j from generate_series(1, 3)) s),
       null
order by 1;
