-- =============================================================
--  ÉTAPE 6.1 — BUDGET : tables « charges_recurrentes »,
--  « depenses » et « plafonds_budget »
-- =============================================================
--  Où le coller : Supabase > SQL Editor > New query > coller > Run
--
--  Ce script ne contient AUCUNE donnée personnelle (aucun montant,
--  aucun prénom) : il crée seulement la structure et les règles de
--  sécurité. Il peut être relancé sans risque (il ne recrée pas ce
--  qui existe, les données sont gardées).
--
--  Il a besoin des scripts 01-noyau.sql, 04-taches.sql et
--  05-calendrier.sql (déjà lancés).
--
--  Trois tables :
--   - charges_recurrentes : les dépenses et revenus qui reviennent
--                           (loyer, abonnements, assurance, salaire,
--                           allocations…).
--   - depenses            : une ligne = une dépense OU un revenu
--                           (le « sens » le dit). Les échéances
--                           payées des récurrents y sont aussi.
--   - plafonds_budget     : plafond mensuel facultatif par catégorie.
--
--  Les montants sont toujours positifs : c'est le « sens »
--  (depense / revenu) qui dit s'ils s'ajoutent ou se retirent.
--  Les catégories (noms, icônes) sont écrites dans
--  modules/budget/module.js : la base ne garde que leur identifiant
--  court (ex. 'courses', 'salaire').
--
--  Jamais de numéro de compte, d'IBAN ni de code bancaire ici.
-- =============================================================


-- -------------------------------------------------------------
-- 1) Calcul des dates d'un récurrent
--    n-ième échéance = première échéance + n × (nombre de mois).
--    Toujours calculée depuis la première échéance : un récurrent
--    du 31 tombe le 28 (ou 29) février puis revient au 31 mars.
-- -------------------------------------------------------------
create or replace function prive.budget_echeance(p_debut date, p_frequence integer, p_n integer)
returns date
language sql
immutable
set search_path = ''
as $$
  select (p_debut + make_interval(months => p_frequence * p_n))::date;
$$;

revoke all on function prive.budget_echeance(date, integer, integer) from public, anon;
grant execute on function prive.budget_echeance(date, integer, integer) to authenticated;


-- -------------------------------------------------------------
-- 2) Table CHARGES_RECURRENTES
-- -------------------------------------------------------------
--  sens            : 'depense' ou 'revenu'.
--  titre           : ex. « Assurance auto », « Salaire ».
--  montant         : montant habituel (positif, en euros).
--  categorie       : identifiant court de la catégorie.
--  paye_par        : qui paie (ou reçoit) ; vide = Compte commun.
--  enfants_ids     : enfants concernés (ex. crèche) ; vide = aucun.
--  frequence_mois  : 1 (chaque mois), 2, 3 (trimestre),
--                    6 (semestre) ou 12 (chaque année).
--  debut           : date de la première échéance (donne le jour).
--  fin             : dernière échéance au plus tard (vide = sans fin).
--  automatique     : vrai = prélèvement (ou versement) automatique :
--                    l'échéance est comptée toute seule le jour venu.
--                    Faux = « À payer » jusqu'à « ✓ Payé ».
--  rappel          : rappel des échéances à payer (étape 6.4) ;
--                    sans effet pour un récurrent automatique.
--  note            : facultative.
-- -------------------------------------------------------------
create table if not exists public.charges_recurrentes (
  id              uuid primary key default gen_random_uuid(),
  foyer_id        uuid not null default prive.mon_foyer()
                  references public.foyer (id) on delete cascade,
  sens            text not null default 'depense' check (sens in ('depense', 'revenu')),
  titre           text not null check (char_length(btrim(titre)) between 1 and 80),
  montant         numeric(10, 2) not null check (montant > 0),
  categorie       text not null default 'divers' check (categorie ~ '^[a-z0-9-]{1,40}$'),
  paye_par        uuid references public.membres (user_id) on delete set null,
  enfants_ids     uuid[] not null default '{}' check (cardinality(enfants_ids) <= 10),
  frequence_mois  integer not null default 1 check (frequence_mois in (1, 2, 3, 6, 12)),
  debut           date not null check (debut between '2000-01-01' and '2100-12-31'),
  fin             date,
  automatique     boolean not null default false,
  rappel          boolean not null default true,
  note            text not null default '' check (char_length(note) <= 500),
  cree_par        uuid default auth.uid() references auth.users (id) on delete set null,
  cree_le         timestamptz not null default now(),
  modifie_le      timestamptz not null default now(),

  -- La dernière échéance n'est jamais avant la première.
  constraint charges_recurrentes_fin check (fin is null or fin >= debut)
);
alter table public.charges_recurrentes enable row level security;
create index if not exists charges_recurrentes_foyer_idx on public.charges_recurrentes (foyer_id);

drop trigger if exists charges_recurrentes_modifie_le on public.charges_recurrentes;
create trigger charges_recurrentes_modifie_le
  before update on public.charges_recurrentes
  for each row execute function prive.maj_modifie_le();


-- -------------------------------------------------------------
-- 3) Table DEPENSES (dépenses ET revenus)
-- -------------------------------------------------------------
--  sens         : 'depense' ou 'revenu'.
--  montant      : positif, en euros (2 décimales).
--  categorie    : identifiant court de la catégorie.
--  jour         : date de la dépense (aujourd'hui par défaut,
--                 heure de Bruxelles).
--  paye_par     : qui a payé (ou reçu) ; vide = Compte commun.
--  note         : facultative (ex. « Delhaize »). Pour une échéance
--                 de récurrent : le titre du récurrent.
--  enfants_ids  : « Concerne : … » ; vide = aucun enfant.
--  charge_id    : le récurrent dont c'est l'échéance (vide sinon).
--                 Si le récurrent est supprimé, la ligne est gardée
--                 (l'historique ne change pas).
--  echeance     : la date prévue de cette échéance du récurrent.
--                 Une seule ligne par récurrent et par échéance.
--  ignoree      : vrai = cette échéance n'a pas eu lieu
--                 (« Pas ce mois-ci ») : la ligne ne compte pas.
--  cree_par     : vide = ligne créée automatiquement (prélèvement).
-- -------------------------------------------------------------
create table if not exists public.depenses (
  id           uuid primary key default gen_random_uuid(),
  foyer_id     uuid not null default prive.mon_foyer()
               references public.foyer (id) on delete cascade,
  sens         text not null default 'depense' check (sens in ('depense', 'revenu')),
  montant      numeric(10, 2) not null check (montant > 0),
  categorie    text not null default 'divers' check (categorie ~ '^[a-z0-9-]{1,40}$'),
  jour         date not null default ((now() at time zone 'Europe/Brussels')::date)
               check (jour between '2000-01-01' and '2100-12-31'),
  paye_par     uuid references public.membres (user_id) on delete set null,
  note         text not null default '' check (char_length(note) <= 500),
  enfants_ids  uuid[] not null default '{}' check (cardinality(enfants_ids) <= 10),
  charge_id    uuid references public.charges_recurrentes (id) on delete set null,
  echeance     date,
  ignoree      boolean not null default false,
  cree_par     uuid default auth.uid() references auth.users (id) on delete set null,
  cree_le      timestamptz not null default now(),
  modifie_le   timestamptz not null default now()
);
alter table public.depenses enable row level security;
create index if not exists depenses_foyer_jour_idx on public.depenses (foyer_id, jour);
create unique index if not exists depenses_charge_echeance_idx
  on public.depenses (charge_id, echeance) where charge_id is not null;

drop trigger if exists depenses_modifie_le on public.depenses;
create trigger depenses_modifie_le
  before update on public.depenses
  for each row execute function prive.maj_modifie_le();


-- -------------------------------------------------------------
-- 4) Table PLAFONDS_BUDGET (plafond mensuel par catégorie)
--    Pas de ligne = pas de plafond pour cette catégorie.
-- -------------------------------------------------------------
create table if not exists public.plafonds_budget (
  id          uuid primary key default gen_random_uuid(),
  foyer_id    uuid not null default prive.mon_foyer()
              references public.foyer (id) on delete cascade,
  categorie   text not null check (categorie ~ '^[a-z0-9-]{1,40}$'),
  montant     numeric(10, 2) not null check (montant > 0),
  cree_par    uuid default auth.uid() references auth.users (id) on delete set null,
  cree_le     timestamptz not null default now(),
  modifie_le  timestamptz not null default now(),
  constraint plafonds_budget_une_fois unique (foyer_id, categorie)
);
alter table public.plafonds_budget enable row level security;

drop trigger if exists plafonds_budget_modifie_le on public.plafonds_budget;
create trigger plafonds_budget_modifie_le
  before update on public.plafonds_budget
  for each row execute function prive.maj_modifie_le();


-- -------------------------------------------------------------
-- 5) Remplissage et contrôles avant chaque enregistrement
-- -------------------------------------------------------------
-- Récurrents : titre sans espaces autour, enfants sans doublon.
create or replace function prive.charges_avant_enregistrement()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.titre := btrim(new.titre);
  new.enfants_ids := coalesce(
    array(select distinct e from unnest(new.enfants_ids) as e where e is not null),
    '{}');
  return new;
end;
$$;

drop trigger if exists charges_avant_enregistrement on public.charges_recurrentes;
create trigger charges_avant_enregistrement
  before insert or update on public.charges_recurrentes
  for each row execute function prive.charges_avant_enregistrement();

-- Dépenses :
--  - enfants sans doublon ;
--  - échéance d'un récurrent : le récurrent doit être du même foyer,
--    la date d'échéance est obligatoire et le sens est repris du
--    récurrent ;
--  - ligne libre : pas de date d'échéance, ne peut pas être
--    « ignorée ».
create or replace function prive.depenses_avant_enregistrement()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_foyer uuid;
  v_sens  text;
begin
  new.note := btrim(new.note);
  new.enfants_ids := coalesce(
    array(select distinct e from unnest(new.enfants_ids) as e where e is not null),
    '{}');

  if new.charge_id is null then
    if new.ignoree then
      raise exception 'Seule une échéance de récurrent peut être marquée « pas ce mois-ci ».';
    end if;
    new.echeance := null;
  else
    select c.foyer_id, c.sens into v_foyer, v_sens
      from public.charges_recurrentes c
     where c.id = new.charge_id;
    if v_foyer is null or v_foyer <> new.foyer_id then
      raise exception 'Récurrent introuvable dans ce foyer.';
    end if;
    if new.echeance is null then
      raise exception 'Date d''échéance manquante pour ce récurrent.';
    end if;
    new.sens := v_sens;
  end if;

  return new;
end;
$$;

drop trigger if exists depenses_avant_enregistrement on public.depenses;
create trigger depenses_avant_enregistrement
  before insert or update on public.depenses
  for each row execute function prive.depenses_avant_enregistrement();

-- Quand un récurrent est supprimé : ses échéances « pas ce
-- mois-ci » disparaissent (elles ne voulaient plus rien dire) ;
-- les échéances payées sont gardées dans l'historique.
create or replace function prive.charges_avant_suppression()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  delete from public.depenses
   where charge_id = old.id
     and ignoree;
  return old;
end;
$$;

drop trigger if exists charges_avant_suppression on public.charges_recurrentes;
create trigger charges_avant_suppression
  before delete on public.charges_recurrentes
  for each row execute function prive.charges_avant_suppression();

-- Quand un enfant est supprimé, il est retiré du budget
-- (la dépense, elle, est gardée).
create or replace function prive.enfants_apres_suppression_budget()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.depenses
     set enfants_ids = array_remove(enfants_ids, old.id)
   where foyer_id = old.foyer_id
     and old.id = any (enfants_ids);
  update public.charges_recurrentes
     set enfants_ids = array_remove(enfants_ids, old.id)
   where foyer_id = old.foyer_id
     and old.id = any (enfants_ids);
  return null;
end;
$$;

drop trigger if exists enfants_apres_suppression_budget on public.enfants;
create trigger enfants_apres_suppression_budget
  after delete on public.enfants
  for each row execute function prive.enfants_apres_suppression_budget();


-- -------------------------------------------------------------
-- 6) Échéances automatiques (prélèvements, salaire…)
--    Appelée par l'app à l'ouverture du Budget et après
--    l'enregistrement d'un récurrent. Pour le foyer de la personne
--    connectée seulement. Crée la ligne de chaque échéance
--    automatique arrivée (jusqu'à aujourd'hui), au montant du
--    récurrent. Renvoie le nombre de lignes créées.
--
--    Règles :
--    - jamais avant le mois où le récurrent a été créé (pas de
--      rattrapage surprise des mois passés) ;
--    - jamais deux fois la même échéance (même à deux téléphones) ;
--    - si ce récurrent a déjà une ligne dans la même période
--      (même mois pour un récurrent mensuel ; les 3 derniers mois
--      pour un trimestriel, etc.) — payée à la main, modifiée,
--      « pas ce mois-ci », ou jour du récurrent changé — rien
--      n'est ajouté pour cette période.
-- -------------------------------------------------------------
create or replace function public.budget_mettre_a_jour()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_foyer       uuid := prive.mon_foyer();
  v_aujourdhui  date := (now() at time zone 'Europe/Brussels')::date;
  v_nb          integer;
begin
  if v_foyer is null then
    return 0;
  end if;

  -- Un seul calcul à la fois par foyer.
  perform pg_advisory_xact_lock(hashtext('budget:' || v_foyer::text));

  insert into public.depenses
    (foyer_id, sens, montant, categorie, jour, paye_par, note,
     enfants_ids, charge_id, echeance, cree_par)
  select c.foyer_id, c.sens, c.montant, c.categorie, e.echeance, c.paye_par, c.titre,
         c.enfants_ids, c.id, e.echeance, null
    from public.charges_recurrentes c
   cross join lateral (
           select prive.budget_echeance(c.debut, c.frequence_mois, n) as echeance
             from generate_series(
                    0,
                    greatest(0, ((extract(year from v_aujourdhui) - extract(year from c.debut)) * 12
                                 + extract(month from v_aujourdhui) - extract(month from c.debut))::integer
                                / c.frequence_mois)) as n
         ) e
   where c.foyer_id = v_foyer
     and c.automatique
     and e.echeance <= v_aujourdhui
     and e.echeance >= date_trunc('month', c.cree_le at time zone 'Europe/Brussels')::date
     and (c.fin is null or e.echeance <= c.fin)
     and not exists (
           select 1 from public.depenses d
            where d.charge_id = c.id
              and d.echeance >= (date_trunc('month', e.echeance)
                                 - make_interval(months => c.frequence_mois - 1))::date
              and d.echeance <  (date_trunc('month', e.echeance) + interval '1 month')::date)
  on conflict (charge_id, echeance) where charge_id is not null do nothing;

  get diagnostics v_nb = row_count;
  return v_nb;
end;
$$;

revoke all on function public.budget_mettre_a_jour() from public, anon, service_role;
grant execute on function public.budget_mettre_a_jour() to authenticated;


-- -------------------------------------------------------------
-- 7) Droits d'accès aux tables
--    Visiteur non connecté : rien. Personne connectée : limité à
--    son foyer par la RLS.
-- -------------------------------------------------------------
revoke all on public.charges_recurrentes from public, anon, authenticated;
revoke all on public.depenses            from public, anon, authenticated;
revoke all on public.plafonds_budget     from public, anon, authenticated;

grant select, insert, update, delete on public.charges_recurrentes to authenticated;
grant select, insert, update, delete on public.depenses            to authenticated;
grant select, insert, update, delete on public.plafonds_budget     to authenticated;


-- -------------------------------------------------------------
-- 8) Règles RLS (qui voit quelles lignes)
--    En plus du foyer : « payé par » est un membre du foyer et les
--    enfants choisis sont ceux du foyer.
-- -------------------------------------------------------------
drop policy if exists "charges_recurrentes : accès réservé au foyer" on public.charges_recurrentes;
create policy "charges_recurrentes : accès réservé au foyer"
  on public.charges_recurrentes
  for all
  to authenticated
  using (prive.est_membre(foyer_id))
  with check (prive.est_membre(foyer_id)
              and (paye_par is null or prive.est_du_foyer(paye_par, foyer_id))
              and prive.enfants_du_foyer(enfants_ids, foyer_id));

drop policy if exists "depenses : accès réservé au foyer" on public.depenses;
create policy "depenses : accès réservé au foyer"
  on public.depenses
  for all
  to authenticated
  using (prive.est_membre(foyer_id))
  with check (prive.est_membre(foyer_id)
              and (paye_par is null or prive.est_du_foyer(paye_par, foyer_id))
              and prive.enfants_du_foyer(enfants_ids, foyer_id));

drop policy if exists "plafonds_budget : accès réservé au foyer" on public.plafonds_budget;
create policy "plafonds_budget : accès réservé au foyer"
  on public.plafonds_budget
  for all
  to authenticated
  using (prive.est_membre(foyer_id))
  with check (prive.est_membre(foyer_id));


-- -------------------------------------------------------------
-- 9) Synchronisation en direct (Realtime) des trois tables
-- -------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['charges_recurrentes', 'depenses', 'plafonds_budget'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end;
$$;


-- -------------------------------------------------------------
-- 10) Vérification (un seul tableau, 10 lignes)
--     Toutes les lignes doivent afficher ok = true.
-- -------------------------------------------------------------
select element, ok from (
  select 1 as n, t.tablename || ' : protégée' as element, t.rowsecurity as ok
    from pg_tables t
   where t.schemaname = 'public'
     and t.tablename in ('charges_recurrentes', 'depenses', 'plafonds_budget')
  union all
  select 2, t || ' : temps réel',
         exists (select 1 from pg_publication_tables p
                  where p.pubname = 'supabase_realtime'
                    and p.schemaname = 'public'
                    and p.tablename = t)
    from unnest(array['charges_recurrentes', 'depenses', 'plafonds_budget']) as t
  union all
  select 3, 'budget : aucun droit pour les visiteurs',
         not (has_table_privilege('anon', 'public.charges_recurrentes', 'select, insert, update, delete')
           or has_table_privilege('anon', 'public.depenses', 'select, insert, update, delete')
           or has_table_privilege('anon', 'public.plafonds_budget', 'select, insert, update, delete'))
  union all
  select 4, 'budget_mettre_a_jour : réservée aux personnes connectées',
         not has_function_privilege('anon', 'public.budget_mettre_a_jour()', 'execute')
         and has_function_privilege('authenticated', 'public.budget_mettre_a_jour()', 'execute')
  union all
  select 5, 'depenses : une seule ligne par échéance',
         exists (select 1 from pg_indexes
                  where schemaname = 'public'
                    and indexname = 'depenses_charge_echeance_idx')
  union all
  select 6, 'récurrents : calcul des dates (31, 29 février, trimestre)',
         prive.budget_echeance('2027-01-31', 1, 1) = '2027-02-28'
         and prive.budget_echeance('2027-01-31', 1, 2) = '2027-03-31'
         and prive.budget_echeance('2028-02-29', 12, 1) = '2029-02-28'
         and prive.budget_echeance('2027-01-15', 3, 2) = '2027-07-15'
) v
order by n, element;
