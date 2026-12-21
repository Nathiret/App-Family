-- =============================================================
--  ÉTAPE 7.3a — CARNET DE MAISON : tables « equipements » et
--  « interventions », entretiens (tâches reliées) et fichiers
-- =============================================================
--  Où le coller : Supabase > SQL Editor > New query > coller > Run
--
--  Ce script ne contient AUCUNE donnée personnelle : il crée
--  seulement la structure et les règles de sécurité. Il peut être
--  relancé sans risque (il ne recrée pas ce qui existe, les
--  données sont gardées).
--
--  Il a besoin des scripts 01, 04, 11 et 13 (déjà lancés).
--
--  Ce que contient ce script
--   1) Table EQUIPEMENTS : chaudière, tableau électrique, lave-
--      linge, voiture… avec garantie, photo (rangée dans le
--      stockage privé « documents ») et « On ne l'a plus ».
--   2) Table INTERVENTIONS : l'historique (date, équipement ou
--      « Maison en général », artisan pris dans les contacts,
--      coût facultatif, notes). Une intervention peut compléter
--      un entretien fait (tâche) : coût, artisan, facture.
--   3) Les ENTRETIENS sont des tâches : nouvelle colonne
--      taches.equipement_id. Une tâche qui revient garde son
--      équipement (la fonction des tâches qui reviennent est
--      remplacée : même code que dans 11 + l'équipement).
--   4) Les FICHIERS (notice, facture, rapport RGIE…) restent dans
--      la table « documents » d'Infos pratiques, reliés à un
--      équipement OU à une intervention (2 nouvelles colonnes).
--      Un fichier déjà rangé peut être relié ensuite.
--   5) Contrôles : un lien vers un équipement, une intervention,
--      un contact ou une tâche d'un AUTRE foyer est refusé.
--   6) Ménage : supprimer un équipement, ou le marquer « On ne
--      l'a plus », supprime ses entretiens PAS ENCORE FAITS (les
--      entretiens faits, les interventions et les fichiers sont
--      gardés).
--
--  ATTENTION : si un jour tu relances 04 ou 11, relance ce script
--  juste après (ordre : 04 → 11 → 14). Sinon une tâche qui revient
--  perdrait son équipement en passant à la fois suivante.
--
--  Les catégories (noms, icônes) sont écrites dans
--  modules/carnet/module.js : la base ne garde que leur
--  identifiant court (ex. 'chauffage', 'electricite').
-- =============================================================


-- -------------------------------------------------------------
-- 0) Contrôle : les scripts 11 et 13 doivent être déjà lancés
-- -------------------------------------------------------------
do $$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'taches'
                    and column_name = 'rappel_jours') then
    raise exception 'Lance d''abord le script 11-rappels-taches.sql.';
  end if;
  if to_regclass('public.documents') is null
     or to_regclass('public.contacts') is null then
    raise exception 'Lance d''abord le script 13-infos-pratiques.sql.';
  end if;
end;
$$;


-- -------------------------------------------------------------
-- 1) Table EQUIPEMENTS
-- -------------------------------------------------------------
--  nom           : ex. « Chaudière », « Lave-linge ».
--  categorie     : identifiant court (chauffage, electricite,
--                  plomberie, electromenager, multimedia, voiture,
--                  jardin, divers).
--  piece         : texte libre facultatif (ex. « Cave », « Cuisine »).
--  marque, modele, numero_serie, magasin : facultatifs.
--  date_achat    : facultative.
--  fin_garantie  : facultative (pas avant la date d'achat).
--  notes         : facultatives.
--  photo         : photo principale dans le stockage « documents » :
--                  <foyer>/<numéro>.jpg, avec sa vignette
--                  <foyer>/<numéro>-vignette.jpg (toujours dans le
--                  dossier de SON foyer).
--  retire_le     : « On ne l'a plus » depuis cette date (vide = on
--                  l'a toujours).
-- -------------------------------------------------------------
create table if not exists public.equipements (
  id            uuid primary key default gen_random_uuid(),
  foyer_id      uuid not null default prive.mon_foyer()
                references public.foyer (id) on delete cascade,
  nom           text not null check (char_length(btrim(nom)) between 1 and 80),
  categorie     text not null default 'divers' check (categorie ~ '^[a-z0-9-]{1,40}$'),
  piece         text not null default '' check (char_length(piece) <= 40),
  marque        text not null default '' check (char_length(marque) <= 60),
  modele        text not null default '' check (char_length(modele) <= 60),
  numero_serie  text not null default '' check (char_length(numero_serie) <= 60),
  date_achat    date check (date_achat between '1900-01-01' and '2100-12-31'),
  fin_garantie  date check (fin_garantie between '1900-01-01' and '2100-12-31'),
  magasin       text not null default '' check (char_length(magasin) <= 80),
  notes         text not null default '' check (char_length(notes) <= 2000),
  photo         text unique
                check (photo ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$'),
  vignette      text unique
                check (vignette ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}-vignette\.jpg$'),
  retire_le     date check (retire_le between '1900-01-01' and '2100-12-31'),
  cree_par      uuid default auth.uid() references auth.users (id) on delete set null,
  cree_le       timestamptz not null default now(),
  modifie_le    timestamptz not null default now(),

  -- La garantie ne finit pas avant l'achat.
  constraint equipements_garantie_apres_achat check (
    fin_garantie is null or date_achat is null or fin_garantie >= date_achat
  ),
  -- Une vignette va avec une photo.
  constraint equipements_vignette_avec_photo check (
    vignette is null or photo is not null
  ),
  -- La photo (et sa vignette) sont dans le dossier du foyer.
  constraint equipements_photo_du_foyer check (
    (photo is null or split_part(photo, '/', 1) = foyer_id::text)
    and (vignette is null or split_part(vignette, '/', 1) = foyer_id::text)
  )
);
alter table public.equipements enable row level security;
create index if not exists equipements_foyer_id_idx on public.equipements (foyer_id);

drop trigger if exists equipements_modifie_le on public.equipements;
create trigger equipements_modifie_le
  before update on public.equipements
  for each row execute function prive.maj_modifie_le();


-- -------------------------------------------------------------
-- 2) Table INTERVENTIONS (l'historique)
-- -------------------------------------------------------------
--  titre          : ex. « Remplacement du circulateur ».
--  jour           : date de l'intervention (aujourd'hui par défaut).
--  equipement_id  : facultatif (vide = « Maison en général ») ;
--                   l'équipement supprimé → l'intervention reste.
--  contact_id     : l'artisan, pris dans les contacts d'Infos
--                   pratiques (facultatif ; contact supprimé →
--                   l'intervention reste).
--  cout           : facultatif, en euros (0 possible : garantie).
--  notes          : facultatives.
--  tache_id       : l'entretien fait (tâche) que cette intervention
--                   complète (coût, artisan, facture) ; une seule
--                   intervention par tâche.
-- -------------------------------------------------------------
create table if not exists public.interventions (
  id             uuid primary key default gen_random_uuid(),
  foyer_id       uuid not null default prive.mon_foyer()
                 references public.foyer (id) on delete cascade,
  titre          text not null check (char_length(btrim(titre)) between 1 and 120),
  jour           date not null default (now() at time zone 'Europe/Brussels')::date
                 check (jour between '1900-01-01' and '2100-12-31'),
  equipement_id  uuid references public.equipements (id) on delete set null,
  contact_id     uuid references public.contacts (id) on delete set null,
  cout           numeric(10, 2) check (cout >= 0),
  notes          text not null default '' check (char_length(notes) <= 2000),
  tache_id       uuid unique references public.taches (id) on delete set null,
  cree_par       uuid default auth.uid() references auth.users (id) on delete set null,
  cree_le        timestamptz not null default now(),
  modifie_le     timestamptz not null default now()
);
alter table public.interventions enable row level security;
create index if not exists interventions_foyer_jour_idx on public.interventions (foyer_id, jour);
create index if not exists interventions_equipement_idx on public.interventions (equipement_id)
  where equipement_id is not null;

drop trigger if exists interventions_modifie_le on public.interventions;
create trigger interventions_modifie_le
  before update on public.interventions
  for each row execute function prive.maj_modifie_le();


-- -------------------------------------------------------------
-- 3) Entretiens : une tâche peut être reliée à un équipement
--    (équipement supprimé → voir le ménage au point 7).
-- -------------------------------------------------------------
alter table public.taches
  add column if not exists equipement_id uuid references public.equipements (id) on delete set null;
create index if not exists taches_equipement_idx on public.taches (equipement_id)
  where equipement_id is not null;


-- -------------------------------------------------------------
-- 4) Tâches qui reviennent : même fonction que dans 11 (et 04),
--    la tâche suivante recopie en plus l'équipement.
--    - Cocher une tâche qui revient → la suivante est créée.
--    - Décocher (par erreur) → la suivante est retirée, si elle
--      n'a pas encore été faite.
--    La fonction s'exécute avec les droits de la personne
--    connectée : les règles RLS s'appliquent aussi ici.
-- -------------------------------------------------------------
create or replace function prive.taches_serie()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  aujourdhui  date := (now() at time zone 'Europe/Brussels')::date;
  jour_fait   date;
  suivante    date;
begin
  if new.fait and not old.fait and new.repetition is not null then
    jour_fait := (coalesce(new.fait_le, now()) at time zone 'Europe/Brussels')::date;
    suivante := prive.prochaine_echeance(
      new.repetition, new.intervalle, new.jours_semaine, new.depuis_fait,
      new.serie_debut, new.echeance, jour_fait, aujourdhui);

    insert into public.taches (
      foyer_id, titre, notes, categorie, assigne_a, echeance, importante,
      repetition, intervalle, jours_semaine, depuis_fait, serie_debut,
      precedente_id, cree_par, rappel_jours, rappel_heure, equipement_id)
    values (
      new.foyer_id, new.titre, new.notes, new.categorie, new.assigne_a, suivante, new.importante,
      new.repetition, new.intervalle, new.jours_semaine, new.depuis_fait,
      case when new.depuis_fait then suivante else new.serie_debut end,
      new.id, new.cree_par, new.rappel_jours, new.rappel_heure, new.equipement_id)
    on conflict (precedente_id) where precedente_id is not null do nothing;

  elsif old.fait and not new.fait then
    delete from public.taches
     where precedente_id = new.id
       and not fait;
  end if;

  return null;
end;
$$;


-- -------------------------------------------------------------
-- 5) Fichiers : un document peut être relié à un équipement OU à
--    une intervention (pas aux deux). Supprimer l'équipement ou
--    l'intervention garde le fichier (il reste dans Infos
--    pratiques › Fichiers).
-- -------------------------------------------------------------
alter table public.documents
  add column if not exists equipement_id uuid references public.equipements (id) on delete set null;
alter table public.documents
  add column if not exists intervention_id uuid references public.interventions (id) on delete set null;

alter table public.documents drop constraint if exists documents_un_seul_lien;
alter table public.documents add constraint documents_un_seul_lien check (
  num_nonnulls(equipement_id, intervention_id) <= 1);

create index if not exists documents_equipement_idx on public.documents (equipement_id)
  where equipement_id is not null;
create index if not exists documents_intervention_idx on public.documents (intervention_id)
  where intervention_id is not null;


-- -------------------------------------------------------------
-- 6) Contrôle des liens : tout doit être du MÊME foyer
--    (équipement, intervention, contact, tâche). Sinon refus.
--    « security definer » : la base vérifie elle-même, sans que
--    la personne puisse voir les données d'un autre foyer.
-- -------------------------------------------------------------
create or replace function prive.carnet_liens_du_foyer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Équipement (tâches, documents, interventions)
  if new.equipement_id is not null
     and (tg_op = 'INSERT'
          or new.equipement_id is distinct from old.equipement_id
          or new.foyer_id is distinct from old.foyer_id)
     and not exists (select 1 from public.equipements e
                      where e.id = new.equipement_id and e.foyer_id = new.foyer_id) then
    raise exception 'Équipement introuvable dans ce foyer.';
  end if;

  if tg_table_name = 'documents' then
    if new.intervention_id is not null
       and (tg_op = 'INSERT'
            or new.intervention_id is distinct from old.intervention_id
            or new.foyer_id is distinct from old.foyer_id)
       and not exists (select 1 from public.interventions i
                        where i.id = new.intervention_id and i.foyer_id = new.foyer_id) then
      raise exception 'Intervention introuvable dans ce foyer.';
    end if;

  elsif tg_table_name = 'interventions' then
    if new.contact_id is not null
       and (tg_op = 'INSERT'
            or new.contact_id is distinct from old.contact_id
            or new.foyer_id is distinct from old.foyer_id)
       and not exists (select 1 from public.contacts c
                        where c.id = new.contact_id and c.foyer_id = new.foyer_id) then
      raise exception 'Contact introuvable dans ce foyer.';
    end if;
    if new.tache_id is not null
       and (tg_op = 'INSERT'
            or new.tache_id is distinct from old.tache_id
            or new.foyer_id is distinct from old.foyer_id)
       and not exists (select 1 from public.taches t
                        where t.id = new.tache_id and t.foyer_id = new.foyer_id) then
      raise exception 'Tâche introuvable dans ce foyer.';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function prive.carnet_liens_du_foyer() from public, anon, authenticated;

drop trigger if exists taches_equipement_du_foyer on public.taches;
create trigger taches_equipement_du_foyer
  before insert or update on public.taches
  for each row execute function prive.carnet_liens_du_foyer();

drop trigger if exists documents_liens_du_foyer on public.documents;
create trigger documents_liens_du_foyer
  before insert or update on public.documents
  for each row execute function prive.carnet_liens_du_foyer();

drop trigger if exists interventions_liens_du_foyer on public.interventions;
create trigger interventions_liens_du_foyer
  before insert or update on public.interventions
  for each row execute function prive.carnet_liens_du_foyer();


-- -------------------------------------------------------------
-- 7) Ménage des entretiens pas encore faits
--    - Équipement supprimé : ses entretiens à faire sont supprimés
--      (les entretiens faits restent, sans équipement).
--    - Équipement marqué « On ne l'a plus » : ses entretiens à
--      faire sont supprimés ; il garde ses entretiens faits.
--    S'exécute avec les droits de la personne connectée (RLS).
-- -------------------------------------------------------------
create or replace function prive.equipements_entretiens_menage()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    delete from public.taches where equipement_id = old.id and not fait;
    return old;
  end if;

  if new.retire_le is not null and old.retire_le is null then
    delete from public.taches where equipement_id = new.id and not fait;
  end if;
  return new;
end;
$$;

revoke all on function prive.equipements_entretiens_menage() from public, anon, authenticated;

drop trigger if exists equipements_supprime_entretiens on public.equipements;
create trigger equipements_supprime_entretiens
  before delete on public.equipements
  for each row execute function prive.equipements_entretiens_menage();

drop trigger if exists equipements_retire_entretiens on public.equipements;
create trigger equipements_retire_entretiens
  after update of retire_le on public.equipements
  for each row execute function prive.equipements_entretiens_menage();


-- -------------------------------------------------------------
-- 8) Nettoyage avant chaque enregistrement
--    Textes sans espaces autour.
-- -------------------------------------------------------------
create or replace function prive.carnet_nettoyer()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_table_name = 'equipements' then
    new.nom          := btrim(new.nom);
    new.piece        := btrim(new.piece);
    new.marque       := btrim(new.marque);
    new.modele       := btrim(new.modele);
    new.numero_serie := btrim(new.numero_serie);
    new.magasin      := btrim(new.magasin);
    new.notes        := btrim(new.notes);
  elsif tg_table_name = 'interventions' then
    new.titre := btrim(new.titre);
    new.notes := btrim(new.notes);
  end if;
  return new;
end;
$$;

drop trigger if exists equipements_nettoyer on public.equipements;
create trigger equipements_nettoyer
  before insert or update on public.equipements
  for each row execute function prive.carnet_nettoyer();

drop trigger if exists interventions_nettoyer on public.interventions;
create trigger interventions_nettoyer
  before insert or update on public.interventions
  for each row execute function prive.carnet_nettoyer();


-- -------------------------------------------------------------
-- 9) Droits d'accès
--    Visiteur non connecté : rien. Personne connectée : limité à
--    son foyer par la RLS. Documents : en plus de titre,
--    catégorie, date et notes, le lien (équipement / intervention)
--    se modifie ; le fichier lui-même, jamais.
-- -------------------------------------------------------------
revoke all on public.equipements   from public, anon, authenticated;
revoke all on public.interventions from public, anon, authenticated;

grant select, insert, update, delete on public.equipements   to authenticated;
grant select, insert, update, delete on public.interventions to authenticated;
grant update (equipement_id, intervention_id) on public.documents to authenticated;


-- -------------------------------------------------------------
-- 10) Règles RLS (qui voit quelles lignes)
-- -------------------------------------------------------------
drop policy if exists "equipements : accès réservé au foyer" on public.equipements;
create policy "equipements : accès réservé au foyer"
  on public.equipements
  for all
  to authenticated
  using (prive.est_membre(foyer_id))
  with check (prive.est_membre(foyer_id));

drop policy if exists "interventions : accès réservé au foyer" on public.interventions;
create policy "interventions : accès réservé au foyer"
  on public.interventions
  for all
  to authenticated
  using (prive.est_membre(foyer_id))
  with check (prive.est_membre(foyer_id));


-- -------------------------------------------------------------
-- 11) Synchronisation en direct (Realtime)
-- -------------------------------------------------------------
do $$
declare
  v_table text;
begin
  foreach v_table in array array['equipements', 'interventions'] loop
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
-- 12) Vérification (un seul tableau, 9 lignes)
--     Toutes les lignes doivent afficher ok = true.
-- -------------------------------------------------------------
select element, ok from (
  select 1 as n, 'equipements : protégée (foyer seulement, rien pour les visiteurs)' as element,
         (select t.rowsecurity from pg_tables t
           where t.schemaname = 'public' and t.tablename = 'equipements')
         and exists (select 1 from pg_policies
                      where schemaname = 'public' and tablename = 'equipements'
                        and policyname = 'equipements : accès réservé au foyer')
         and not has_table_privilege('anon', 'public.equipements', 'select, insert, update, delete') as ok
  union all
  select 2, 'interventions : protégée (foyer seulement, rien pour les visiteurs)',
         (select t.rowsecurity from pg_tables t
           where t.schemaname = 'public' and t.tablename = 'interventions')
         and exists (select 1 from pg_policies
                      where schemaname = 'public' and tablename = 'interventions'
                        and policyname = 'interventions : accès réservé au foyer')
         and not has_table_privilege('anon', 'public.interventions', 'select, insert, update, delete')
  union all
  select 3, 'taches : colonne équipement (entretiens)',
         exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'taches'
                    and column_name = 'equipement_id')
  union all
  select 4, 'tâches qui reviennent : gardent le rappel ET l''équipement',
         (select prosrc like '%rappel_heure%' and prosrc like '%new.equipement_id%'
            from pg_proc where oid = 'prive.taches_serie()'::regprocedure)
  union all
  select 5, 'documents : lien modifiable, fichier jamais',
         has_column_privilege('authenticated', 'public.documents', 'equipement_id', 'update')
         and has_column_privilege('authenticated', 'public.documents', 'intervention_id', 'update')
         and not has_column_privilege('authenticated', 'public.documents', 'chemin', 'update')
         and not has_column_privilege('authenticated', 'public.documents', 'taille', 'update')
         and not has_column_privilege('anon', 'public.documents', 'equipement_id', 'update')
  union all
  select 6, 'liens contrôlés (même foyer) : tâches, documents, interventions',
         (select count(*) = 3 from pg_trigger
           where tgname in ('taches_equipement_du_foyer', 'documents_liens_du_foyer',
                            'interventions_liens_du_foyer')
             and not tgisinternal)
  union all
  select 7, 'ménage des entretiens à faire (suppression, « On ne l''a plus »)',
         (select count(*) = 2 from pg_trigger
           where tgname in ('equipements_supprime_entretiens', 'equipements_retire_entretiens')
             and not tgisinternal)
  union all
  select 8, 'equipements, interventions : temps réel',
         (select count(*) = 2 from pg_publication_tables p
           where p.pubname = 'supabase_realtime'
             and p.schemaname = 'public'
             and p.tablename in ('equipements', 'interventions'))
  union all
  select 9, 'taches et documents : toujours protégées (RLS)',
         (select bool_and(c.relrowsecurity) from pg_class c
           where c.oid in ('public.taches'::regclass, 'public.documents'::regclass))
) v
order by n;
