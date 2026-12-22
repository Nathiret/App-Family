-- =============================================================
--  ÉTAPE 8.1 — FAMILLE : naissance et médecin sur « enfants »,
--  tables « vaccins », « mesures » et « checklist_naissance »
-- =============================================================
--  Où le coller : Supabase > SQL Editor > New query > coller > Run
--
--  Ce script ne contient AUCUNE donnée personnelle : il crée
--  seulement la structure et les règles de sécurité. Il peut être
--  relancé sans risque (il ne recrée pas ce qui existe, les
--  données sont gardées).
--
--  Il a besoin des scripts 01, 04, 05 et 13 (déjà lancés).
--
--  Ce que contient ce script
--   1) Table ENFANTS complétée :
--      - a_naitre   : vrai tant que la naissance n'est pas
--                     confirmée (« Elle est née ! » dans l'app).
--                     Une date prévue dépassée ne suffit donc pas.
--      - medecin_id : le médecin, pris dans les contacts d'Infos
--                     pratiques.
--   2) Table VACCINS : une ligne = une dose (prévue, puis faite).
--   3) Table MESURES : poids, taille, périmètre crânien.
--   4) Table CHECKLIST_NAISSANCE : valise, démarches, achats.
--      Une ligne peut être reliée à une tâche : cocher l'une
--      coche l'autre.
--
--  Les rendez-vous médicaux restent dans le Calendrier : aucune
--  table ici. Un vaccin peut seulement pointer vers son
--  rendez-vous.
--
--  Données de santé : l'essentiel seulement (choix du 22/12/2026).
--  Pas de maladies, de médicaments ni de comptes rendus. Les dates
--  de vaccins sont indicatives : le carnet de santé et le médecin
--  font foi.
--
--  Les alertes ne changent pas (« alertes_a_envoyer » reste celle
--  de 12b).
-- =============================================================


-- -------------------------------------------------------------
-- 0) Contrôle : les scripts 04, 05 et 13 doivent être déjà lancés
-- -------------------------------------------------------------
do $$
begin
  if to_regclass('public.taches') is null then
    raise exception 'Lance d''abord le script 04-taches.sql.';
  end if;
  if to_regclass('public.enfants') is null or to_regclass('public.evenements') is null then
    raise exception 'Lance d''abord le script 05-calendrier.sql.';
  end if;
  if to_regclass('public.contacts') is null then
    raise exception 'Lance d''abord le script 13-infos-pratiques.sql.';
  end if;
end;
$$;


-- -------------------------------------------------------------
-- 1) Table ENFANTS : deux colonnes en plus
--    Au premier lancement seulement, un enfant dont la date est
--    dans le futur est marqué « à naître ».
-- -------------------------------------------------------------
do $$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'enfants'
                    and column_name = 'a_naitre') then
    alter table public.enfants add column a_naitre boolean not null default false;
    update public.enfants
       set a_naitre = true
     where naissance > (now() at time zone 'Europe/Brussels')::date;
  end if;
end;
$$;

alter table public.enfants
  add column if not exists medecin_id uuid references public.contacts (id) on delete set null;

-- Contrôles sur un enfant :
--  - date dans le futur → « à naître » d'office ;
--  - confirmer la naissance demande une date passée ou du jour ;
--  - le médecin est un contact du MÊME foyer.
create or replace function prive.enfants_avant_enregistrement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_aujourdhui  date := (now() at time zone 'Europe/Brussels')::date;
begin
  if new.naissance > v_aujourdhui and not new.a_naitre then
    if tg_op = 'UPDATE' and old.a_naitre then
      raise exception 'La date de naissance ne peut pas être dans le futur.';
    end if;
    new.a_naitre := true;
  end if;

  if new.medecin_id is not null
     and (tg_op = 'INSERT'
          or new.medecin_id is distinct from old.medecin_id
          or new.foyer_id   is distinct from old.foyer_id)
     and not exists (select 1 from public.contacts c
                      where c.id = new.medecin_id and c.foyer_id = new.foyer_id) then
    raise exception 'Contact introuvable dans ce foyer.';
  end if;

  return new;
end;
$$;

revoke all on function prive.enfants_avant_enregistrement() from public, anon, authenticated;

drop trigger if exists enfants_controle on public.enfants;
create trigger enfants_controle
  before insert or update on public.enfants
  for each row execute function prive.enfants_avant_enregistrement();


-- -------------------------------------------------------------
-- 2) Table VACCINS (une ligne = une dose)
-- -------------------------------------------------------------
--  nom           : ex. « Hexavalent ».
--  dose          : texte court facultatif (« 1re dose », « Rappel »).
--  modele        : identifiant court de la dose proposée par l'app
--                  (ex. 'hexavalent-1'), vide si ajoutée à la main.
--                  Une même dose n'est proposée qu'une fois.
--  prevu_le      : date conseillée, indicative et modifiable.
--  fait_le       : « Fait le… » (vide = pas encore).
--  evenement_id  : le rendez-vous du Calendrier (rendez-vous
--                  supprimé → le vaccin redevient « à planifier »).
-- -------------------------------------------------------------
create table if not exists public.vaccins (
  id            uuid primary key default gen_random_uuid(),
  foyer_id      uuid not null default prive.mon_foyer()
                references public.foyer (id) on delete cascade,
  enfant_id     uuid not null references public.enfants (id) on delete cascade,
  nom           text not null check (char_length(btrim(nom)) between 1 and 80),
  dose          text not null default '' check (char_length(dose) <= 40),
  modele        text check (modele ~ '^[a-z0-9-]{1,40}$'),
  prevu_le      date check (prevu_le between '2000-01-01' and '2100-12-31'),
  fait_le       date check (fait_le between '2000-01-01' and '2100-12-31'),
  evenement_id  uuid references public.evenements (id) on delete set null,
  cree_par      uuid default auth.uid() references auth.users (id) on delete set null,
  cree_le       timestamptz not null default now(),
  modifie_le    timestamptz not null default now(),

  constraint vaccins_modele_unique unique (enfant_id, modele)
);
alter table public.vaccins enable row level security;
create index if not exists vaccins_foyer_id_idx on public.vaccins (foyer_id);
create index if not exists vaccins_evenement_idx on public.vaccins (evenement_id) where evenement_id is not null;

drop trigger if exists vaccins_modifie_le on public.vaccins;
create trigger vaccins_modifie_le
  before update on public.vaccins
  for each row execute function prive.maj_modifie_le();


-- -------------------------------------------------------------
-- 3) Table MESURES (une ligne par enfant et par jour)
-- -------------------------------------------------------------
--  Nombres entiers, pour des calculs exacts :
--  poids_g       : poids en grammes.
--  taille_mm     : taille en millimètres.
--  perimetre_mm  : périmètre crânien en millimètres.
--  Au moins une des trois valeurs est remplie. Les limites évitent
--  seulement les fautes de frappe : ce ne sont pas des normes.
-- -------------------------------------------------------------
create table if not exists public.mesures (
  id            uuid primary key default gen_random_uuid(),
  foyer_id      uuid not null default prive.mon_foyer()
                references public.foyer (id) on delete cascade,
  enfant_id     uuid not null references public.enfants (id) on delete cascade,
  jour          date not null check (jour between '2000-01-01' and '2100-12-31'),
  poids_g       integer check (poids_g between 200 and 200000),
  taille_mm     integer check (taille_mm between 200 and 2500),
  perimetre_mm  integer check (perimetre_mm between 100 and 800),
  cree_par      uuid default auth.uid() references auth.users (id) on delete set null,
  cree_le       timestamptz not null default now(),
  modifie_le    timestamptz not null default now(),

  constraint mesures_une_valeur check (num_nonnulls(poids_g, taille_mm, perimetre_mm) >= 1),
  constraint mesures_une_par_jour unique (enfant_id, jour)
);
alter table public.mesures enable row level security;
create index if not exists mesures_foyer_id_idx on public.mesures (foyer_id);

drop trigger if exists mesures_modifie_le on public.mesures;
create trigger mesures_modifie_le
  before update on public.mesures
  for each row execute function prive.maj_modifie_le();


-- -------------------------------------------------------------
-- 4) Table CHECKLIST_NAISSANCE
-- -------------------------------------------------------------
--  section         : identifiant court (valise, demarches, achats).
--                    Les noms affichés sont écrits dans le module.
--  position        : ordre d'affichage dans la section.
--  fait            : coché ; fait_le et fait_par sont remplis par
--                    la base.
--  tache_id        : la tâche créée avec « → Tâche » (tâche
--                    supprimée → la ligne reste).
--  envoye_courses  : déjà envoyé avec « → Courses ».
-- -------------------------------------------------------------
create table if not exists public.checklist_naissance (
  id              uuid primary key default gen_random_uuid(),
  foyer_id        uuid not null default prive.mon_foyer()
                  references public.foyer (id) on delete cascade,
  enfant_id       uuid not null references public.enfants (id) on delete cascade,
  section         text not null default 'achats' check (section ~ '^[a-z0-9-]{1,40}$'),
  titre           text not null check (char_length(btrim(titre)) between 1 and 120),
  position        integer not null default 0 check (position between 0 and 9999),
  fait            boolean not null default false,
  fait_le         timestamptz,
  fait_par        uuid references auth.users (id) on delete set null,
  tache_id        uuid unique references public.taches (id) on delete set null,
  envoye_courses  boolean not null default false,
  cree_par        uuid default auth.uid() references auth.users (id) on delete set null,
  cree_le         timestamptz not null default now(),
  modifie_le      timestamptz not null default now()
);
alter table public.checklist_naissance enable row level security;
create index if not exists checklist_naissance_foyer_id_idx on public.checklist_naissance (foyer_id);
create index if not exists checklist_naissance_enfant_idx on public.checklist_naissance (enfant_id);

drop trigger if exists checklist_naissance_modifie_le on public.checklist_naissance;
create trigger checklist_naissance_modifie_le
  before update on public.checklist_naissance
  for each row execute function prive.maj_modifie_le();


-- -------------------------------------------------------------
-- 5) Contrôles avant chaque enregistrement
--    - L'enfant, le rendez-vous et la tâche sont du MÊME foyer.
--    - Vaccin fait et mesure : pas dans le futur, pas avant la
--      naissance, et seulement pour un enfant né.
--    « security definer » : la base vérifie elle-même, sans que la
--    personne puisse voir les données d'un autre foyer.
-- -------------------------------------------------------------
create or replace function prive.famille_avant_enregistrement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_enfant  public.enfants%rowtype;
  v_jour    date;
begin
  select * into v_enfant from public.enfants e
   where e.id = new.enfant_id and e.foyer_id = new.foyer_id;
  if not found then
    raise exception 'Enfant introuvable dans ce foyer.';
  end if;

  if tg_table_name = 'vaccins' then
    new.nom  := btrim(new.nom);
    new.dose := btrim(new.dose);
    if new.evenement_id is not null
       and (tg_op = 'INSERT' or new.evenement_id is distinct from old.evenement_id)
       and not exists (select 1 from public.evenements v
                        where v.id = new.evenement_id and v.foyer_id = new.foyer_id) then
      raise exception 'Rendez-vous introuvable dans ce foyer.';
    end if;
    if tg_op = 'INSERT' or new.fait_le is distinct from old.fait_le then
      v_jour := new.fait_le;
    end if;

  elsif tg_table_name = 'mesures' then
    if tg_op = 'INSERT' or new.jour is distinct from old.jour then
      v_jour := new.jour;
    end if;

  else
    new.titre := btrim(new.titre);
    if new.tache_id is not null
       and (tg_op = 'INSERT' or new.tache_id is distinct from old.tache_id)
       and not exists (select 1 from public.taches t
                        where t.id = new.tache_id and t.foyer_id = new.foyer_id) then
      raise exception 'Tâche introuvable dans ce foyer.';
    end if;
    if not new.fait then
      new.fait_le  := null;
      new.fait_par := null;
    elsif tg_op = 'INSERT' or not old.fait then
      new.fait_le  := now();
      new.fait_par := auth.uid();
    else
      new.fait_le := old.fait_le;
    end if;
  end if;

  if v_jour is not null then
    if v_enfant.a_naitre then
      raise exception 'Confirme d''abord la naissance.';
    end if;
    if v_jour > (now() at time zone 'Europe/Brussels')::date then
      raise exception 'Cette date est dans le futur.';
    end if;
    if v_jour < v_enfant.naissance then
      raise exception 'Cette date est avant la naissance.';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function prive.famille_avant_enregistrement() from public, anon, authenticated;

drop trigger if exists vaccins_controle on public.vaccins;
create trigger vaccins_controle
  before insert or update on public.vaccins
  for each row execute function prive.famille_avant_enregistrement();

drop trigger if exists mesures_controle on public.mesures;
create trigger mesures_controle
  before insert or update on public.mesures
  for each row execute function prive.famille_avant_enregistrement();

drop trigger if exists checklist_naissance_controle on public.checklist_naissance;
create trigger checklist_naissance_controle
  before insert or update on public.checklist_naissance
  for each row execute function prive.famille_avant_enregistrement();


-- -------------------------------------------------------------
-- 6) Checklist ↔ Tâches : cocher (ou décocher) l'une coche (ou
--    décoche) l'autre. « is distinct from » arrête l'aller-retour.
-- -------------------------------------------------------------
create or replace function prive.checklist_vers_tache()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.taches
     set fait = new.fait
   where id = new.tache_id
     and fait is distinct from new.fait;
  return null;
end;
$$;

create or replace function prive.tache_vers_checklist()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.checklist_naissance
     set fait = new.fait
   where tache_id = new.id
     and fait is distinct from new.fait;
  return null;
end;
$$;

revoke all on function prive.checklist_vers_tache() from public, anon, authenticated;
revoke all on function prive.tache_vers_checklist() from public, anon, authenticated;

drop trigger if exists checklist_naissance_vers_tache on public.checklist_naissance;
create trigger checklist_naissance_vers_tache
  after update of fait on public.checklist_naissance
  for each row
  when (new.tache_id is not null and old.fait is distinct from new.fait)
  execute function prive.checklist_vers_tache();

drop trigger if exists taches_vers_checklist on public.taches;
create trigger taches_vers_checklist
  after update of fait on public.taches
  for each row
  when (old.fait is distinct from new.fait)
  execute function prive.tache_vers_checklist();


-- -------------------------------------------------------------
-- 7) Droits d'accès
--    Visiteur non connecté : rien. Le foyer, l'enfant et l'auteur
--    d'une ligne ne se changent jamais.
-- -------------------------------------------------------------
revoke all on public.vaccins             from public, anon, authenticated;
revoke all on public.mesures             from public, anon, authenticated;
revoke all on public.checklist_naissance from public, anon, authenticated;

grant select, insert, delete on public.vaccins             to authenticated;
grant select, insert, delete on public.mesures             to authenticated;
grant select, insert, delete on public.checklist_naissance to authenticated;

grant update (nom, dose, prevu_le, fait_le, evenement_id) on public.vaccins to authenticated;
grant update (jour, poids_g, taille_mm, perimetre_mm) on public.mesures to authenticated;
grant update (section, titre, position, fait, tache_id, envoye_courses)
  on public.checklist_naissance to authenticated;


-- -------------------------------------------------------------
-- 8) Règles RLS : les deux parents (le foyer), personne d'autre
-- -------------------------------------------------------------
drop policy if exists "vaccins : accès réservé au foyer" on public.vaccins;
create policy "vaccins : accès réservé au foyer"
  on public.vaccins
  for all
  to authenticated
  using (prive.est_membre(foyer_id))
  with check (prive.est_membre(foyer_id));

drop policy if exists "mesures : accès réservé au foyer" on public.mesures;
create policy "mesures : accès réservé au foyer"
  on public.mesures
  for all
  to authenticated
  using (prive.est_membre(foyer_id))
  with check (prive.est_membre(foyer_id));

drop policy if exists "checklist_naissance : accès réservé au foyer" on public.checklist_naissance;
create policy "checklist_naissance : accès réservé au foyer"
  on public.checklist_naissance
  for all
  to authenticated
  using (prive.est_membre(foyer_id))
  with check (prive.est_membre(foyer_id));


-- -------------------------------------------------------------
-- 9) Synchronisation en direct (Realtime)
--    « enfants » s'ajoute : « Elle est née ! » s'affiche tout de
--    suite sur l'autre téléphone.
-- -------------------------------------------------------------
do $$
declare
  v_table text;
begin
  foreach v_table in array array['enfants', 'vaccins', 'mesures', 'checklist_naissance'] loop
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
-- 10) Vérification (un seul tableau, 8 lignes)
--     Toutes les lignes doivent afficher ok = true.
-- -------------------------------------------------------------
select element, ok from (
  select 1 as n, 'les 3 tables : protégées (RLS), rien pour les visiteurs' as element,
         (select bool_and(c.relrowsecurity
                          and not has_table_privilege('anon', c.oid, 'select, insert, update, delete')
                          and not has_any_column_privilege('anon', c.oid, 'select, insert, update'))
            from pg_class c
           where c.oid in ('public.vaccins'::regclass, 'public.mesures'::regclass,
                           'public.checklist_naissance'::regclass)) as ok
  union all
  select 2, 'les 3 tables : une seule règle chacune, réservée au foyer',
         (select count(*) = 3 and count(distinct tablename) = 3
                 and bool_and(qual like '%est_membre(foyer_id)%' and with_check like '%est_membre(foyer_id)%')
            from pg_policies
           where schemaname = 'public'
             and tablename in ('vaccins', 'mesures', 'checklist_naissance'))
  union all
  select 3, 'foyer et enfant d''une ligne : non modifiables',
         (select bool_and(not has_column_privilege('authenticated', 'public.' || t, k, 'update'))
            from unnest(array['vaccins', 'mesures', 'checklist_naissance']) t,
                 unnest(array['foyer_id', 'enfant_id', 'cree_par']) k)
  union all
  select 4, 'enfants : naissance à confirmer et médecin',
         (select count(*) = 2 from information_schema.columns
           where table_schema = 'public' and table_name = 'enfants'
             and column_name in ('a_naitre', 'medecin_id'))
  union all
  select 5, 'enfants : date dans le futur = à naître',
         not exists (select 1 from public.enfants
                      where naissance > (now() at time zone 'Europe/Brussels')::date
                        and not a_naitre)
  union all
  select 6, 'contrôles avant enregistrement (même foyer, dates)',
         (select count(*) = 4 from pg_trigger
           where tgname in ('enfants_controle', 'vaccins_controle', 'mesures_controle',
                            'checklist_naissance_controle')
             and not tgisinternal)
  union all
  select 7, 'checklist et tâches : cochées ensemble',
         (select count(*) = 2 from pg_trigger
           where tgname in ('checklist_naissance_vers_tache', 'taches_vers_checklist')
             and not tgisinternal)
  union all
  select 8, 'enfants, vaccins, mesures, checklist : temps réel',
         (select count(*) = 4 from pg_publication_tables p
           where p.pubname = 'supabase_realtime'
             and p.schemaname = 'public'
             and p.tablename in ('enfants', 'vaccins', 'mesures', 'checklist_naissance'))
) v
order by n;
