-- =============================================================
--  ÉTAPE 4 — TÂCHES : table « taches »
-- =============================================================
--  Où le coller : Supabase > SQL Editor > New query > coller > Run
--
--  Ce script ne contient AUCUNE donnée personnelle : il crée
--  seulement la structure et les règles de sécurité.
--  Il peut être relancé sans risque (il ne recrée pas ce qui existe).
--
--  Il a besoin du script 01-noyau.sql (déjà lancé à l'étape 1).
--
--  Une table :
--   - taches : une ligne = une tâche à faire.
--     Une tâche qui revient (chaque semaine, chaque mois…) est
--     une suite de lignes : quand on coche la tâche, la base
--     crée toute seule la suivante, à la bonne date.
-- =============================================================


-- -------------------------------------------------------------
-- 1) Table TACHES
-- -------------------------------------------------------------
--  titre         : ce qu'il faut faire.
--  notes         : précisions (facultatif).
--  categorie     : identifiant court (ex. 'maison', 'enfants'),
--                  vide = sans catégorie. La liste et les noms
--                  affichés sont écrits dans modules/taches/module.js.
--  assigne_a     : la personne à qui la tâche est confiée
--                  (vide = « Tous les deux »).
--  echeance      : la date limite (vide = sans date).
--  importante    : vrai = tâche marquée importante.
--  fait          : vrai = tâche faite. fait_le et fait_par sont
--                  remplis automatiquement par la base.
--
--  Pour les tâches qui reviennent (vide = tâche ponctuelle) :
--  repetition    : 'jour', 'semaine' ou 'mois'.
--  intervalle    : tous les N jours / semaines / mois (1 = chaque).
--  jours_semaine : pour 'semaine', les jours choisis
--                  (1 = lundi … 7 = dimanche). Vide = le même
--                  jour de la semaine que la date limite.
--  depuis_fait   : faux = la date suivante se calcule à partir de
--                  la date prévue (ex. poubelles le mardi) ;
--                  vrai = à partir du jour où la tâche a été faite
--                  (ex. changer les draps tous les 15 jours).
--  serie_debut   : date de départ de la série (gérée par la base :
--                  évite que le « 31 du mois » glisse au 28).
--  precedente_id : la tâche de la série qui a créé celle-ci.
-- -------------------------------------------------------------
create table if not exists public.taches (
  id             uuid primary key default gen_random_uuid(),
  foyer_id       uuid not null default prive.mon_foyer()
                 references public.foyer (id) on delete cascade,
  titre          text not null check (char_length(btrim(titre)) between 1 and 120),
  notes          text not null default '' check (char_length(notes) <= 2000),
  categorie      text check (char_length(categorie) between 1 and 40),
  assigne_a      uuid references public.membres (user_id) on delete set null,
  echeance       date,
  importante     boolean not null default false,
  fait           boolean not null default false,
  fait_le        timestamptz,
  fait_par       uuid references auth.users (id) on delete set null,
  repetition     text check (repetition in ('jour', 'semaine', 'mois')),
  intervalle     integer not null default 1 check (intervalle between 1 and 365),
  jours_semaine  integer[] check (jours_semaine <@ array[1, 2, 3, 4, 5, 6, 7]),
  depuis_fait    boolean not null default false,
  serie_debut    date,
  precedente_id  uuid references public.taches (id) on delete set null,
  cree_par       uuid default auth.uid() references auth.users (id) on delete set null,
  cree_le        timestamptz not null default now(),
  modifie_le     timestamptz not null default now(),
  -- Une tâche qui revient a toujours une date limite.
  constraint taches_repetition_avec_date check (repetition is null or echeance is not null)
);
alter table public.taches enable row level security;
create index if not exists taches_foyer_fait_echeance_idx on public.taches (foyer_id, fait, echeance);
create index if not exists taches_assigne_a_idx on public.taches (assigne_a);
-- Une tâche ne peut créer qu'UNE seule suivante (même si les deux
-- téléphones la cochent au même moment).
create unique index if not exists taches_precedente_unique_idx
  on public.taches (precedente_id) where precedente_id is not null;

drop trigger if exists taches_modifie_le on public.taches;
create trigger taches_modifie_le
  before update on public.taches
  for each row execute function prive.maj_modifie_le();


-- -------------------------------------------------------------
-- 2) Vérifie qu'une personne fait partie d'un foyer donné
--    (utilisé pour n'accepter que les membres du foyer dans
--    « confiée à »).
-- -------------------------------------------------------------
create or replace function prive.est_du_foyer(p_user uuid, p_foyer uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.membres m
    where m.user_id = p_user
      and m.foyer_id = p_foyer
  );
$$;

revoke all on function prive.est_du_foyer(uuid, uuid) from public, anon;
grant execute on function prive.est_du_foyer(uuid, uuid) to authenticated;


-- -------------------------------------------------------------
-- 3) Remplissage automatique avant chaque enregistrement
--    - Cocher : retient quand et par qui. Décocher : efface.
--    - Date de départ de la série : reprise de la date limite
--      à la création, ou quand on change la date ou la
--      répétition d'une tâche.
-- -------------------------------------------------------------
create or replace function prive.taches_avant_enregistrement()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.fait and (tg_op = 'INSERT' or not old.fait) then
    new.fait_le  := now();
    new.fait_par := auth.uid();
  elsif not new.fait then
    new.fait_le  := null;
    new.fait_par := null;
  end if;

  if new.repetition is null then
    new.serie_debut := null;
  elsif tg_op = 'INSERT' then
    new.serie_debut := coalesce(new.serie_debut, new.echeance);
  elsif new.echeance      is distinct from old.echeance
     or new.repetition    is distinct from old.repetition
     or new.intervalle    is distinct from old.intervalle
     or new.jours_semaine is distinct from old.jours_semaine
     or new.depuis_fait   is distinct from old.depuis_fait
     or old.serie_debut   is null then
    new.serie_debut := new.echeance;
  end if;

  return new;
end;
$$;

drop trigger if exists taches_avant_enregistrement on public.taches;
create trigger taches_avant_enregistrement
  before insert or update on public.taches
  for each row execute function prive.taches_avant_enregistrement();


-- -------------------------------------------------------------
-- 4) Calcul de la prochaine date d'une tâche qui revient
--    p_aujourdhui : la date du jour (heure de Bruxelles).
--    p_fait_le    : le jour où la tâche a été faite.
--    La prochaine date est toujours APRÈS aujourd'hui : une
--    tâche faite en retard ne recrée pas une tâche déjà en retard.
-- -------------------------------------------------------------
create or replace function prive.prochaine_echeance(
  p_repetition   text,
  p_intervalle   integer,
  p_jours        integer[],
  p_depuis_fait  boolean,
  p_debut        date,
  p_echeance     date,
  p_fait_le      date,
  p_aujourdhui   date
)
returns date
language plpgsql
immutable
set search_path = ''
as $$
declare
  n       integer := greatest(coalesce(p_intervalle, 1), 1);
  debut   date    := coalesce(p_debut, p_echeance);
  apres   date    := greatest(p_echeance, p_aujourdhui);
  jours   integer[];
  lundi0  date;
  d       date;
  k       integer;
begin
  -- À partir du jour où c'est fait : simple ajout.
  if p_depuis_fait then
    if p_repetition = 'jour' then
      return p_fait_le + n;
    elsif p_repetition = 'semaine' then
      return p_fait_le + 7 * n;
    else
      return (p_fait_le + make_interval(months => n))::date;
    end if;
  end if;

  -- À partir de la date prévue : prochaine date de la série
  -- après la date limite (et après aujourd'hui).
  if p_repetition = 'jour' then
    return debut + n * ((apres - debut) / n + 1);

  elsif p_repetition = 'mois' then
    k := 1;
    loop
      d := (debut + make_interval(months => n * k))::date;
      exit when d > apres;
      k := k + 1;
    end loop;
    return d;

  else  -- 'semaine'
    jours := case when coalesce(cardinality(p_jours), 0) = 0
                  then array[extract(isodow from debut)::integer]
                  else p_jours end;
    lundi0 := debut - (extract(isodow from debut)::integer - 1);
    d := apres + 1;
    loop
      if extract(isodow from d)::integer = any (jours)
         and ((d - (extract(isodow from d)::integer - 1)) - lundi0) / 7 % n = 0 then
        return d;
      end if;
      d := d + 1;
    end loop;
  end if;
end;
$$;

revoke all on function prive.prochaine_echeance(text, integer, integer[], boolean, date, date, date, date) from public, anon;
grant execute on function prive.prochaine_echeance(text, integer, integer[], boolean, date, date, date, date) to authenticated;


-- -------------------------------------------------------------
-- 5) Tâches qui reviennent : après chaque enregistrement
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
      precedente_id, cree_par)
    values (
      new.foyer_id, new.titre, new.notes, new.categorie, new.assigne_a, suivante, new.importante,
      new.repetition, new.intervalle, new.jours_semaine, new.depuis_fait,
      case when new.depuis_fait then suivante else new.serie_debut end,
      new.id, new.cree_par)
    on conflict (precedente_id) where precedente_id is not null do nothing;

  elsif old.fait and not new.fait then
    delete from public.taches
     where precedente_id = new.id
       and not fait;
  end if;

  return null;
end;
$$;

drop trigger if exists taches_serie on public.taches;
create trigger taches_serie
  after update of fait on public.taches
  for each row execute function prive.taches_serie();


-- -------------------------------------------------------------
-- 6) Droits d'accès à la table
--    Visiteur non connecté : rien. Personne connectée : lire,
--    ajouter, modifier, supprimer (limité à son foyer par la RLS).
-- -------------------------------------------------------------
revoke all on public.taches from public, anon, authenticated;
grant select, insert, update, delete on public.taches to authenticated;


-- -------------------------------------------------------------
-- 7) Règle RLS (qui voit quelles lignes)
--    En plus : une tâche ne peut être confiée qu'à un membre
--    du même foyer.
-- -------------------------------------------------------------
drop policy if exists "taches : accès réservé au foyer" on public.taches;
create policy "taches : accès réservé au foyer"
  on public.taches
  for all
  to authenticated
  using (prive.est_membre(foyer_id))
  with check (prive.est_membre(foyer_id)
              and (assigne_a is null or prive.est_du_foyer(assigne_a, foyer_id)));


-- -------------------------------------------------------------
-- 8) Synchronisation en direct (Realtime)
--    Les deux téléphones sont prévenus de chaque changement.
--    Les règles RLS s'appliquent : seul le foyer est prévenu.
-- -------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'taches'
  ) then
    alter publication supabase_realtime add table public.taches;
  end if;
end;
$$;


-- -------------------------------------------------------------
-- 9) Vérification (un seul tableau)
--    - Chaque table : protege = true.
--    - articles_courses, repas_planifies et taches :
--      temps_reel = true.
--    - « taches : calcul des dates » : protege = true
--      (petit contrôle du calcul des tâches qui reviennent).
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
select 'taches : calcul des dates',
       -- chaque jour, en retard de 3 jours → demain
       prive.prochaine_echeance('jour', 1, null, false, date '2026-01-01', date '2026-01-10', date '2026-01-13', date '2026-01-13') = date '2026-01-14'
       -- le 31 de chaque mois → 28 février puis 31 mars
   and prive.prochaine_echeance('mois', 1, null, false, date '2026-01-31', date '2026-01-31', date '2026-01-31', date '2026-01-31') = date '2026-02-28'
   and prive.prochaine_echeance('mois', 1, null, false, date '2026-01-31', date '2026-02-28', date '2026-02-28', date '2026-02-28') = date '2026-03-31'
       -- mardi et vendredi (5 janvier 2026 = lundi) → vendredi 9
   and prive.prochaine_echeance('semaine', 1, array[2, 5], false, date '2026-01-06', date '2026-01-06', date '2026-01-06', date '2026-01-06') = date '2026-01-09'
       -- toutes les 2 semaines le mardi → mardi 20
   and prive.prochaine_echeance('semaine', 2, null, false, date '2026-01-06', date '2026-01-06', date '2026-01-07', date '2026-01-07') = date '2026-01-20'
       -- tous les 15 jours à partir du jour où c'est fait
   and prive.prochaine_echeance('jour', 15, null, true, date '2026-01-01', date '2026-01-01', date '2026-01-04', date '2026-01-04') = date '2026-01-19',
       null
order by 1;
