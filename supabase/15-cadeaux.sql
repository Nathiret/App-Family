-- =============================================================
--  ÉTAPE 7.4a — CADEAUX : tables « personnes_cadeaux »,
--  « souhaits » et « cadeaux » (idées, surprises, réservations)
-- =============================================================
--  Où le coller : Supabase > SQL Editor > New query > coller > Run
--
--  Ce script ne contient AUCUNE donnée personnelle : il crée
--  seulement la structure et les règles de sécurité. Il peut être
--  relancé sans risque (il ne recrée pas ce qui existe, les
--  données sont gardées).
--
--  Il a besoin des scripts 01 et 05 (déjà lancés).
--
--  Ce que contient ce script
--   1) Table PERSONNES_CADEAUX : la liste libre (grands-parents,
--      parrain, amis…). Les adultes et les enfants du foyer n'y
--      sont PAS recopiés : ils sont proposés d'office par l'app.
--   2) Table SOUHAITS : chaque adulte tient SA liste ; les deux
--      parents tiennent celle des enfants.
--   3) Table CADEAUX : les idées (Idée → Acheté → Offert).
--
--  LA RÈGLE « SURPRISE » (appliquée par la base, pas par l'écran)
--   - Une idée pour un adulte du foyer est CACHÉE à cet adulte,
--     même s'il est administrateur de l'app, et même une fois le
--     cadeau acheté ou offert.
--   - L'autre peut la montrer avec l'interrupteur « visible ».
--     La personne concernée peut alors la LIRE, jamais la modifier.
--   - On ne crée pas d'idée pour soi-même : on fait un souhait.
--   - Les idées pour les enfants et pour la liste libre sont
--     visibles des deux parents.
--
--  RÉSERVER UN SOUHAIT = créer une idée reliée à ce souhait.
--   - La réservation reste donc cachée à celui qui l'a souhaité,
--     et ne peut pas être montrée avec l'interrupteur.
--   - Un souhait ne se réserve qu'une fois.
--   - Souhait supprimé → l'idée de l'autre reste.
--   - Annuler une réservation = supprimer l'idée reliée.
--
--  Limite acceptée : celui qui administre Supabase peut voir les
--  surprises dans le tableau de bord Supabase (pas dans l'app).
--
--  Les occasions (noms, icônes) seront écrites dans le module
--  Cadeaux : la base ne garde que leur identifiant court
--  (ex. 'anniversaire', 'noel').
-- =============================================================


-- -------------------------------------------------------------
-- 0) Contrôle : le script 05 doit être déjà lancé
-- -------------------------------------------------------------
do $$
begin
  if to_regclass('public.enfants') is null then
    raise exception 'Lance d''abord le script 05-calendrier.sql.';
  end if;
end;
$$;


-- -------------------------------------------------------------
-- 1) Table PERSONNES_CADEAUX (la liste libre)
--    Supprimer une personne supprime aussi ses idées (l'app
--    demande confirmation en indiquant leur nombre).
-- -------------------------------------------------------------
create table if not exists public.personnes_cadeaux (
  id          uuid primary key default gen_random_uuid(),
  foyer_id    uuid not null default prive.mon_foyer()
              references public.foyer (id) on delete cascade,
  nom         text not null check (char_length(btrim(nom)) between 1 and 40),
  cree_par    uuid default auth.uid() references auth.users (id) on delete set null,
  cree_le     timestamptz not null default now(),
  modifie_le  timestamptz not null default now()
);
alter table public.personnes_cadeaux enable row level security;
create index if not exists personnes_cadeaux_foyer_id_idx on public.personnes_cadeaux (foyer_id);

drop trigger if exists personnes_cadeaux_modifie_le on public.personnes_cadeaux;
create trigger personnes_cadeaux_modifie_le
  before update on public.personnes_cadeaux
  for each row execute function prive.maj_modifie_le();


-- -------------------------------------------------------------
-- 2) Table SOUHAITS
-- -------------------------------------------------------------
--  membre_id OU enfant_id : qui souhaite (un seul des deux, fixé
--                           à la création).
--  titre                  : ex. « Un livre de cuisine ».
--  lien                   : facultatif, commence par http(s)://.
--  prix                   : prix estimé, facultatif, en euros.
--  notes                  : facultatives (taille, couleur…).
--  recu_le                : « Reçu » depuis cette date (vide = pas
--                           encore). Coché par celui qui tient la
--                           liste.
-- -------------------------------------------------------------
create table if not exists public.souhaits (
  id          uuid primary key default gen_random_uuid(),
  foyer_id    uuid not null default prive.mon_foyer()
              references public.foyer (id) on delete cascade,
  membre_id   uuid references public.membres (user_id) on delete cascade,
  enfant_id   uuid references public.enfants (id) on delete cascade,
  titre       text not null check (char_length(btrim(titre)) between 1 and 120),
  lien        text not null default ''
              check (char_length(lien) <= 1000 and (lien = '' or lien ~* '^https?://')),
  prix        numeric(10, 2) check (prix >= 0),
  notes       text not null default '' check (char_length(notes) <= 2000),
  recu_le     date check (recu_le between '2000-01-01' and '2100-12-31'),
  cree_par    uuid default auth.uid() references auth.users (id) on delete set null,
  cree_le     timestamptz not null default now(),
  modifie_le  timestamptz not null default now(),

  constraint souhaits_une_personne check (num_nonnulls(membre_id, enfant_id) = 1)
);
alter table public.souhaits enable row level security;
create index if not exists souhaits_foyer_id_idx on public.souhaits (foyer_id);
create index if not exists souhaits_membre_idx on public.souhaits (membre_id) where membre_id is not null;
create index if not exists souhaits_enfant_idx on public.souhaits (enfant_id) where enfant_id is not null;

drop trigger if exists souhaits_modifie_le on public.souhaits;
create trigger souhaits_modifie_le
  before update on public.souhaits
  for each row execute function prive.maj_modifie_le();


-- -------------------------------------------------------------
-- 3) Table CADEAUX (les idées)
-- -------------------------------------------------------------
--  personne_id, membre_id OU enfant_id : pour qui (un seul).
--  occasion    : identifiant court (anniversaire, noel,
--                saint-nicolas, naissance, fete-parents, autre).
--  annee       : facultative (« Noël 2026 » ≠ « Noël 2027 »).
--  prix        : prix estimé, à corriger une fois acheté.
--  statut      : idee → achete → offert.
--  visible     : interrupteur « montrer à la personne concernée ».
--                Utile seulement pour un adulte du foyer.
--  souhait_id  : le souhait réservé (vide = simple idée).
-- -------------------------------------------------------------
create table if not exists public.cadeaux (
  id           uuid primary key default gen_random_uuid(),
  foyer_id     uuid not null default prive.mon_foyer()
               references public.foyer (id) on delete cascade,
  personne_id  uuid references public.personnes_cadeaux (id) on delete cascade,
  membre_id    uuid references public.membres (user_id) on delete cascade,
  enfant_id    uuid references public.enfants (id) on delete cascade,
  titre        text not null check (char_length(btrim(titre)) between 1 and 120),
  occasion     text not null default 'autre' check (occasion ~ '^[a-z0-9-]{1,40}$'),
  annee        integer check (annee between 2000 and 2100),
  lien         text not null default ''
               check (char_length(lien) <= 1000 and (lien = '' or lien ~* '^https?://')),
  prix         numeric(10, 2) check (prix >= 0),
  statut       text not null default 'idee' check (statut in ('idee', 'achete', 'offert')),
  notes        text not null default '' check (char_length(notes) <= 2000),
  visible      boolean not null default false,
  souhait_id   uuid unique references public.souhaits (id) on delete set null,
  cree_par     uuid default auth.uid() references auth.users (id) on delete set null,
  cree_le      timestamptz not null default now(),
  modifie_le   timestamptz not null default now(),

  constraint cadeaux_une_personne check (num_nonnulls(personne_id, membre_id, enfant_id) = 1),
  -- Une réservation ne se montre jamais.
  constraint cadeaux_reservation_cachee check (souhait_id is null or not visible)
);
alter table public.cadeaux enable row level security;
create index if not exists cadeaux_foyer_id_idx on public.cadeaux (foyer_id);
create index if not exists cadeaux_personne_idx on public.cadeaux (personne_id) where personne_id is not null;
create index if not exists cadeaux_membre_idx on public.cadeaux (membre_id) where membre_id is not null;
create index if not exists cadeaux_enfant_idx on public.cadeaux (enfant_id) where enfant_id is not null;

drop trigger if exists cadeaux_modifie_le on public.cadeaux;
create trigger cadeaux_modifie_le
  before update on public.cadeaux
  for each row execute function prive.maj_modifie_le();


-- -------------------------------------------------------------
-- 4) Contrôles avant chaque enregistrement
--    - Textes sans espaces autour.
--    - La personne et le souhait sont du MÊME foyer.
--    - Une réservation est pour celui qui a fait le souhait, et le
--      souhait n'est pas déjà reçu.
--    - L'interrupteur « visible » n'a de sens que pour un adulte du
--      foyer ; si l'idée change de personne, elle redevient cachée.
--    « security definer » : la base vérifie elle-même, sans que la
--    personne puisse voir les données d'un autre foyer.
-- -------------------------------------------------------------
create or replace function prive.cadeaux_avant_enregistrement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_personne_changee  boolean;
  v_souhait           public.souhaits%rowtype;
begin
  if tg_table_name = 'personnes_cadeaux' then
    new.nom := btrim(new.nom);
    return new;
  end if;

  new.titre := btrim(new.titre);
  new.lien  := btrim(new.lien);
  new.notes := btrim(new.notes);

  v_personne_changee := tg_op = 'INSERT'
    or new.foyer_id  is distinct from old.foyer_id
    or new.membre_id is distinct from old.membre_id
    or new.enfant_id is distinct from old.enfant_id;

  if v_personne_changee then
    if new.membre_id is not null
       and not exists (select 1 from public.membres m
                        where m.user_id = new.membre_id and m.foyer_id = new.foyer_id) then
      raise exception 'Personne introuvable dans ce foyer.';
    end if;
    if new.enfant_id is not null
       and not exists (select 1 from public.enfants e
                        where e.id = new.enfant_id and e.foyer_id = new.foyer_id) then
      raise exception 'Enfant introuvable dans ce foyer.';
    end if;
  end if;

  if tg_table_name = 'souhaits' then
    return new;
  end if;

  -- À partir d'ici : table CADEAUX seulement.
  if new.personne_id is not null
     and (tg_op = 'INSERT' or new.personne_id is distinct from old.personne_id)
     and not exists (select 1 from public.personnes_cadeaux p
                      where p.id = new.personne_id and p.foyer_id = new.foyer_id) then
    raise exception 'Personne introuvable dans ce foyer.';
  end if;

  if new.membre_id is null then
    new.visible := false;
  elsif tg_op = 'UPDATE' and new.membre_id is distinct from old.membre_id then
    new.visible := false;
  end if;

  if new.souhait_id is not null
     and (v_personne_changee or new.souhait_id is distinct from old.souhait_id) then
    select * into v_souhait from public.souhaits s
     where s.id = new.souhait_id and s.foyer_id = new.foyer_id;
    if not found then
      raise exception 'Souhait introuvable dans ce foyer.';
    end if;
    if v_souhait.membre_id is distinct from new.membre_id
       or v_souhait.enfant_id is distinct from new.enfant_id then
      raise exception 'Une réservation est pour la personne qui a fait le souhait.';
    end if;
    if tg_op = 'INSERT' and v_souhait.recu_le is not null then
      raise exception 'Ce souhait est déjà reçu.';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function prive.cadeaux_avant_enregistrement() from public, anon, authenticated;

drop trigger if exists personnes_cadeaux_controle on public.personnes_cadeaux;
create trigger personnes_cadeaux_controle
  before insert or update on public.personnes_cadeaux
  for each row execute function prive.cadeaux_avant_enregistrement();

drop trigger if exists souhaits_controle on public.souhaits;
create trigger souhaits_controle
  before insert or update on public.souhaits
  for each row execute function prive.cadeaux_avant_enregistrement();

drop trigger if exists cadeaux_controle on public.cadeaux;
create trigger cadeaux_controle
  before insert or update on public.cadeaux
  for each row execute function prive.cadeaux_avant_enregistrement();


-- -------------------------------------------------------------
-- 5) Droits d'accès
--    Visiteur non connecté : rien.
--    Modification limitée aux colonnes utiles : on ne change
--    jamais le foyer, l'auteur, le propriétaire d'un souhait ni
--    le souhait réservé.
-- -------------------------------------------------------------
revoke all on public.personnes_cadeaux from public, anon, authenticated;
revoke all on public.souhaits          from public, anon, authenticated;
revoke all on public.cadeaux           from public, anon, authenticated;

grant select, insert, delete on public.personnes_cadeaux to authenticated;
grant select, insert, delete on public.souhaits          to authenticated;
grant select, insert, delete on public.cadeaux           to authenticated;

grant update (nom) on public.personnes_cadeaux to authenticated;
grant update (titre, lien, prix, notes, recu_le) on public.souhaits to authenticated;
grant update (personne_id, membre_id, enfant_id, titre, occasion, annee,
              lien, prix, statut, notes, visible) on public.cadeaux to authenticated;


-- -------------------------------------------------------------
-- 6) Règles RLS (qui voit et change quelles lignes)
-- -------------------------------------------------------------

-- Liste libre : tout le foyer.
drop policy if exists "personnes_cadeaux : accès réservé au foyer" on public.personnes_cadeaux;
create policy "personnes_cadeaux : accès réservé au foyer"
  on public.personnes_cadeaux
  for all
  to authenticated
  using (prive.est_membre(foyer_id))
  with check (prive.est_membre(foyer_id));

-- Souhaits : lus par le foyer, tenus par leur propriétaire
-- (ou par les deux parents pour un enfant).
drop policy if exists "souhaits : lecture dans le foyer" on public.souhaits;
create policy "souhaits : lecture dans le foyer"
  on public.souhaits
  for select
  to authenticated
  using (prive.est_membre(foyer_id));

drop policy if exists "souhaits : ajout dans sa liste" on public.souhaits;
create policy "souhaits : ajout dans sa liste"
  on public.souhaits
  for insert
  to authenticated
  with check (prive.est_membre(foyer_id)
              and (membre_id is null or membre_id = (select auth.uid())));

drop policy if exists "souhaits : modification de sa liste" on public.souhaits;
create policy "souhaits : modification de sa liste"
  on public.souhaits
  for update
  to authenticated
  using (prive.est_membre(foyer_id)
         and (membre_id is null or membre_id = (select auth.uid())))
  with check (prive.est_membre(foyer_id)
              and (membre_id is null or membre_id = (select auth.uid())));

drop policy if exists "souhaits : suppression dans sa liste" on public.souhaits;
create policy "souhaits : suppression dans sa liste"
  on public.souhaits
  for delete
  to authenticated
  using (prive.est_membre(foyer_id)
         and (membre_id is null or membre_id = (select auth.uid())));

-- Cadeaux : LA RÈGLE SURPRISE.
-- Lecture : tout, sauf les idées pour moi qu'on ne m'a pas montrées.
drop policy if exists "cadeaux : lecture sauf mes surprises" on public.cadeaux;
create policy "cadeaux : lecture sauf mes surprises"
  on public.cadeaux
  for select
  to authenticated
  using (prive.est_membre(foyer_id)
         and (membre_id is null or membre_id <> (select auth.uid()) or visible));

-- Ajout, modification, suppression : jamais une idée pour moi,
-- même si on me l'a montrée.
drop policy if exists "cadeaux : ajout sauf pour soi" on public.cadeaux;
create policy "cadeaux : ajout sauf pour soi"
  on public.cadeaux
  for insert
  to authenticated
  with check (prive.est_membre(foyer_id)
              and (membre_id is null or membre_id <> (select auth.uid())));

drop policy if exists "cadeaux : modification sauf pour soi" on public.cadeaux;
create policy "cadeaux : modification sauf pour soi"
  on public.cadeaux
  for update
  to authenticated
  using (prive.est_membre(foyer_id)
         and (membre_id is null or membre_id <> (select auth.uid())))
  with check (prive.est_membre(foyer_id)
              and (membre_id is null or membre_id <> (select auth.uid())));

drop policy if exists "cadeaux : suppression sauf pour soi" on public.cadeaux;
create policy "cadeaux : suppression sauf pour soi"
  on public.cadeaux
  for delete
  to authenticated
  using (prive.est_membre(foyer_id)
         and (membre_id is null or membre_id <> (select auth.uid())));


-- -------------------------------------------------------------
-- 7) Synchronisation en direct (Realtime)
--    Les règles ci-dessus s'appliquent aussi aux ajouts et aux
--    modifications envoyés en direct. Pour une suppression, seul
--    le numéro technique de la ligne est envoyé (ni titre, ni
--    personne) : c'est le réglage « replica identity default ».
-- -------------------------------------------------------------
alter table public.cadeaux  replica identity default;
alter table public.souhaits replica identity default;

do $$
declare
  v_table text;
begin
  foreach v_table in array array['personnes_cadeaux', 'souhaits', 'cadeaux'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = v_table
    ) then
      execute format('alter publication supabase_realtime add table public.%I', v_table);
    end if;
  end loop;
end;
$$;


-- -------------------------------------------------------------
-- 8) Vérification (un seul tableau, 8 lignes)
--    Toutes les lignes doivent afficher ok = true.
-- -------------------------------------------------------------
select element, ok from (
  select 1 as n, 'les 3 tables : protégées (RLS), rien pour les visiteurs' as element,
         (select bool_and(c.relrowsecurity
                          and not has_table_privilege('anon', c.oid, 'select, insert, update, delete')
                          and not has_any_column_privilege('anon', c.oid, 'select, insert, update'))
            from pg_class c
           where c.oid in ('public.personnes_cadeaux'::regclass, 'public.souhaits'::regclass,
                           'public.cadeaux'::regclass)) as ok
  union all
  select 2, 'cadeaux : surprise cachée à la personne concernée',
         (select count(*) = 1 from pg_policies
           where schemaname = 'public' and tablename = 'cadeaux' and cmd = 'SELECT'
             and qual like '%membre_id <>%' and qual like '%visible%')
  union all
  select 3, 'cadeaux : 4 règles exactement (aucune règle en trop)',
         (select count(*) = 4 and count(distinct cmd) = 4 from pg_policies
           where schemaname = 'public' and tablename = 'cadeaux')
  union all
  select 4, 'cadeaux : cachés par défaut',
         (select column_default = 'false' from information_schema.columns
           where table_schema = 'public' and table_name = 'cadeaux' and column_name = 'visible')
  union all
  select 5, 'réservation : jamais montrable, une seule par souhait',
         exists (select 1 from pg_constraint
                  where conrelid = 'public.cadeaux'::regclass and conname = 'cadeaux_reservation_cachee')
         and exists (select 1 from pg_constraint
                      where conrelid = 'public.cadeaux'::regclass and conname = 'cadeaux_souhait_id_key')
  union all
  select 6, 'souhaits : 4 règles, propriétaire non modifiable',
         (select count(*) = 4 and count(distinct cmd) = 4 from pg_policies
           where schemaname = 'public' and tablename = 'souhaits')
         and not has_column_privilege('authenticated', 'public.souhaits', 'membre_id', 'update')
         and not has_column_privilege('authenticated', 'public.souhaits', 'enfant_id', 'update')
         and not has_column_privilege('authenticated', 'public.cadeaux', 'souhait_id', 'update')
  union all
  select 7, 'contrôles avant enregistrement (même foyer)',
         (select count(*) = 3 from pg_trigger
           where tgname in ('personnes_cadeaux_controle', 'souhaits_controle', 'cadeaux_controle')
             and not tgisinternal)
  union all
  select 8, 'personnes_cadeaux, souhaits, cadeaux : temps réel',
         (select count(*) = 3 from pg_publication_tables p
           where p.pubname = 'supabase_realtime'
             and p.schemaname = 'public'
             and p.tablename in ('personnes_cadeaux', 'souhaits', 'cadeaux'))
) v
order by n;
