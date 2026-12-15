-- =============================================================
--  ÉTAPE 5.5a — ALERTES AUTOMATIQUES : réglages, rappels, calcul
-- =============================================================
--  Où le coller : Supabase > SQL Editor > New query > coller > Run
--
--  Ce script ne contient AUCUNE donnée personnelle ni aucune clé :
--  il crée seulement la structure, des fonctions et leurs droits.
--  Il peut être relancé sans risque (les données sont gardées).
--
--  Il a besoin des scripts 01 (noyau), 04 (tâches), 05 (calendrier),
--  05b (flux calendrier : icônes) et 05c (alertes, fondations).
--
--  Ce que contient ce script
--   1) Les réglages de chaque personne (table reglages_alertes) :
--      quelles alertes, à quelle heure, week-end, titres ou nombre.
--   2) Le « rappel » choisi sur chaque événement du calendrier
--      (nouvelle colonne evenements.rappel).
--   3) Le carnet d'envoi (table alertes_envoyees) : il évite qu'une
--      même alerte parte deux fois.
--   4) La liste d'attente de l'alerte « … t'a confié : … »
--      (table alertes_confiees), remplie par la base quand quelqu'un
--      te confie une tâche.
--   5) La fonction qui calcule « qui doit recevoir quoi maintenant »
--      (alertes_a_envoyer). Elle est réservée au serveur : elle sera
--      appelée toutes les 15 minutes par la fonction d'envoi (5.5c/5.5d).
--
--  Les 4 alertes (cahier des charges §6.12) :
--   ☀️ Résumé du matin   : tâches du jour et en retard + événements
--                          du jour. Rien à dire = pas d'alerte.
--   👉 « … t'a confié »  : immédiat, seulement si QUELQU'UN D'AUTRE
--                          te confie une tâche à toi précisément
--                          (pas pour « Tous les deux »).
--   ❗ Veille au soir     : tâches importantes du lendemain.
--   📅 Rappel d'événement : 15 min / 1 h avant, ou la veille.
--
--  Règles retenues :
--   - Heures de Bruxelles. Résumé : 7 h 30 par défaut ; veille : 20 h.
--   - Une alerte « du matin » ou « du soir » reste possible pendant
--     1 heure après son heure (si un envoi a du retard) ; un rappel
--     d'événement pendant 30 minutes, jamais après le début.
--   - « Aussi le week-end » : désactivé = pas de résumé pour un samedi
--     ou un dimanche, pas de veille pour un samedi ou un dimanche
--     (la veille du dimanche soir pour le lundi part bien). Les rappels
--     d'événements et « t'a confié » ne dépendent pas de ce réglage.
--   - Événements dans le résumé et les rappels : ceux qui te
--     concernent (les tiens et « Tous les deux »).
--   - Tâches dans le résumé et la veille : celles qui te sont confiées
--     et « Tous les deux ».
--   - Les notes ne sont jamais envoyées. Le lieu non plus.
-- =============================================================


-- -------------------------------------------------------------
-- 1) Réglages techniques (un seul endroit)
-- -------------------------------------------------------------
--   fenetre_resume     : minutes pendant lesquelles un résumé, une veille
--                        ou un « t'a confié » peut encore partir après
--                        son heure.
--   fenetre_rappel     : idem pour un rappel de 15 min ou 1 h.
--   lignes_max         : nombre maximum de lignes de détail (titres).
--   conservation_jours : durée de garde du carnet d'envoi.
-- -------------------------------------------------------------
create or replace function prive.alertes_param(p_nom text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case p_nom
    when 'fenetre_resume'     then 60
    when 'fenetre_rappel'     then 30
    when 'lignes_max'         then 5
    when 'conservation_jours' then 30
  end;
$$;

create or replace function prive.alertes_pluriel(p_n bigint, p_un text, p_plusieurs text)
returns text
language sql
immutable
set search_path = ''
as $$
  select p_n::text || ' ' || case when p_n = 1 then p_un else p_plusieurs end;
$$;

revoke all on function prive.alertes_param(text)                 from public, anon, authenticated;
revoke all on function prive.alertes_pluriel(bigint, text, text) from public, anon, authenticated;


-- -------------------------------------------------------------
-- 2) Rappel sur chaque événement
-- -------------------------------------------------------------
--  rappel : vide (aucun), '15min', '1h' ou 'veille'.
--  Une journée entière n'a pas d'heure : seul « veille » est possible.
-- -------------------------------------------------------------
alter table public.evenements add column if not exists rappel text;

alter table public.evenements drop constraint if exists evenements_rappel;
alter table public.evenements add constraint evenements_rappel check (
  rappel is null
  or rappel = 'veille'
  or (rappel in ('15min', '1h') and not journee_entiere));


-- -------------------------------------------------------------
-- 3) Table REGLAGES_ALERTES (une ligne par personne)
-- -------------------------------------------------------------
--  Les lignes sont créées par la base : une pour chaque personne
--  déjà dans le foyer (plus bas) et une pour chaque nouvelle
--  personne ajoutée ensuite. Les valeurs ci-dessous sont celles
--  de départ (cahier §6.12 et choix du 15/12/2026).
--  heure_resume : le matin (04:00 à 11:45), par pas de 15 minutes.
--  heure_veille : le soir (15:00 à 22:45), par pas de 15 minutes.
-- -------------------------------------------------------------
create table if not exists public.reglages_alertes (
  user_id          uuid primary key references public.membres (user_id) on delete cascade,
  foyer_id         uuid not null default prive.mon_foyer()
                   references public.foyer (id) on delete cascade,
  resume_actif     boolean not null default true,
  confie_actif     boolean not null default true,
  veille_actif     boolean not null default true,
  rappel_actif     boolean not null default true,
  heure_resume     time not null default '07:30',
  heure_veille     time not null default '20:00',
  weekend          boolean not null default false,
  afficher_titres  boolean not null default true,
  cree_le          timestamptz not null default now(),
  modifie_le       timestamptz not null default now(),

  constraint reglages_alertes_heure_resume check (
    heure_resume between time '04:00' and time '11:45'
    and extract(minute from heure_resume)::integer % 15 = 0
    and extract(second from heure_resume) = 0),
  constraint reglages_alertes_heure_veille check (
    heure_veille between time '15:00' and time '22:45'
    and extract(minute from heure_veille)::integer % 15 = 0
    and extract(second from heure_veille) = 0)
);
alter table public.reglages_alertes enable row level security;
create index if not exists reglages_alertes_foyer_idx on public.reglages_alertes (foyer_id);

drop trigger if exists reglages_alertes_modifie_le on public.reglages_alertes;
create trigger reglages_alertes_modifie_le
  before update on public.reglages_alertes
  for each row execute function prive.maj_modifie_le();

-- Chaque nouvelle personne du foyer reçoit ses réglages de départ.
create or replace function prive.membres_reglages_alertes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.reglages_alertes (user_id, foyer_id)
  values (new.user_id, new.foyer_id)
  on conflict (user_id) do nothing;
  return null;
end;
$$;

revoke all on function prive.membres_reglages_alertes() from public, anon, authenticated;

drop trigger if exists membres_reglages_alertes on public.membres;
create trigger membres_reglages_alertes
  after insert on public.membres
  for each row execute function prive.membres_reglages_alertes();

-- Les personnes déjà dans le foyer.
insert into public.reglages_alertes (user_id, foyer_id)
select m.user_id, m.foyer_id from public.membres m
on conflict (user_id) do nothing;

revoke all on public.reglages_alertes from public, anon, authenticated;
grant select, insert, update on public.reglages_alertes to authenticated;

drop policy if exists "reglages_alertes : ses propres réglages" on public.reglages_alertes;
create policy "reglages_alertes : ses propres réglages"
  on public.reglages_alertes
  for all
  to authenticated
  using (user_id = (select auth.uid()) and prive.est_membre(foyer_id))
  with check (user_id = (select auth.uid()) and prive.est_membre(foyer_id));


-- -------------------------------------------------------------
-- 4) Carnet d'envoi (anti-doublon) — réservé au serveur
-- -------------------------------------------------------------
--  Une ligne = une alerte déjà réservée pour une personne.
--  cle : « resume:2026-12-16 », « veille:2026-12-16 »,
--        « rappel:<événement>:<jour>:<rappel>:<heure> »,
--        « confie:<identifiant> ».
--  Aucun droit pour l'app : seules les fonctions ci-dessous y touchent.
-- -------------------------------------------------------------
create table if not exists public.alertes_envoyees (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.membres (user_id) on delete cascade,
  cle        text not null check (char_length(cle) <= 200),
  envoye_le  timestamptz not null default now(),
  constraint alertes_envoyees_unique unique (user_id, cle)
);
alter table public.alertes_envoyees enable row level security;
revoke all on public.alertes_envoyees from public, anon, authenticated;


-- -------------------------------------------------------------
-- 5) Liste d'attente « … t'a confié : … » — réservée au serveur
-- -------------------------------------------------------------
--  Une ligne est ajoutée quand quelqu'un te confie une tâche. Elle
--  disparaît si la tâche est supprimée. La fonction d'envoi la lit
--  dans l'heure qui suit.
-- -------------------------------------------------------------
create table if not exists public.alertes_confiees (
  id            uuid primary key default gen_random_uuid(),
  foyer_id      uuid not null references public.foyer (id) on delete cascade,
  destinataire  uuid not null references public.membres (user_id) on delete cascade,
  expediteur    uuid references public.membres (user_id) on delete set null,
  tache_id      uuid not null references public.taches (id) on delete cascade,
  cree_le       timestamptz not null default now()
);
alter table public.alertes_confiees enable row level security;
revoke all on public.alertes_confiees from public, anon, authenticated;
create index if not exists alertes_confiees_cree_le_idx on public.alertes_confiees (cree_le);

-- Se déclenche quand une tâche est créée ou quand « confiée à » change.
-- Aucune alerte si :
--   - c'est une tâche qui revient créée automatiquement par la base,
--   - la tâche est déjà faite,
--   - elle n'est confiée à personne en particulier (« Tous les deux »),
--   - on se la confie à soi-même,
--   - la modification ne vient pas d'une personne connectée à l'app.
create or replace function prive.taches_alerte_confiee()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_acteur uuid := auth.uid();
begin
  if v_acteur is null
     or new.assigne_a is null
     or new.assigne_a = v_acteur
     or new.fait
     or (tg_op = 'INSERT' and new.precedente_id is not null)
     or (tg_op = 'UPDATE' and new.assigne_a is not distinct from old.assigne_a)
  then
    return null;
  end if;

  insert into public.alertes_confiees (foyer_id, destinataire, expediteur, tache_id)
  values (new.foyer_id, new.assigne_a, v_acteur, new.id);
  return null;
end;
$$;

revoke all on function prive.taches_alerte_confiee() from public, anon, authenticated;

drop trigger if exists taches_alerte_confiee on public.taches;
create trigger taches_alerte_confiee
  after insert or update of assigne_a on public.taches
  for each row execute function prive.taches_alerte_confiee();


-- -------------------------------------------------------------
-- 6) Un événement commence-t-il ce jour-là ?
-- -------------------------------------------------------------
--  Mêmes règles que l'écran Calendrier (fonction occurrences()) et
--  que le flux de l'iPhone :
--   - chaque semaine : le même jour de la semaine ;
--   - chaque mois le 31 : seulement les mois qui ont un 31 ;
--   - chaque année le 29 février : seulement les années bissextiles ;
--   - « jusqu'au » : dernière fois commençant au plus tard ce jour-là.
-- -------------------------------------------------------------
create or replace function prive.evenement_commence_le(p_ev public.evenements, p_jour date)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when p_jour < p_ev.date_debut then false
    when p_ev.repetition is null then p_jour = p_ev.date_debut
    when p_ev.repetition_fin is not null and p_jour > p_ev.repetition_fin then false
    when p_ev.repetition = 'semaine' then (p_jour - p_ev.date_debut) % 7 = 0
    when p_ev.repetition = 'mois'
      then extract(day from p_jour) = extract(day from p_ev.date_debut)
    when p_ev.repetition = 'annee'
      then extract(day from p_jour) = extract(day from p_ev.date_debut)
       and extract(month from p_jour) = extract(month from p_ev.date_debut)
    else false
  end;
$$;

revoke all on function prive.evenement_commence_le(public.evenements, date) from public, anon, authenticated;


-- -------------------------------------------------------------
-- 7) Qui doit recevoir quoi MAINTENANT ?   (réservée au serveur)
-- -------------------------------------------------------------
--  p_maintenant : l'heure de Bruxelles (sans fuseau). Par défaut :
--  maintenant. (Un autre paramètre ne sert qu'aux essais.)
--
--  Pour chaque alerte due :
--   1) elle est RÉSERVÉE dans le carnet d'envoi (si elle y est déjà,
--      elle est ignorée : jamais de doublon, même si deux envois se
--      croisent) ;
--   2) la fonction renvoie une ligne par téléphone de la personne,
--      avec le contenu de l'alerte (titre, texte, lien, groupe) et
--      la durée de validité (ttl, en secondes).
--  Une personne sans téléphone inscrit ne réserve rien.
--  Le ménage du carnet est fait au passage.
-- -------------------------------------------------------------
create or replace function public.alertes_a_envoyer(
  p_maintenant timestamp default (now() at time zone 'Europe/Brussels'))
returns table (
  user_id     uuid,
  cle         text,
  endpoint    text,
  cle_p256dh  text,
  cle_auth    text,
  titre       text,
  texte       text,
  lien        text,
  groupe      text,
  ttl         integer)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_jour           date     := p_maintenant::date;
  v_fenetre_resume interval := make_interval(mins => prive.alertes_param('fenetre_resume'));
  v_fenetre_rappel interval := make_interval(mins => prive.alertes_param('fenetre_rappel'));
  v_lignes         integer  := prive.alertes_param('lignes_max');
begin
  -- Ménage
  delete from public.alertes_envoyees a
   where a.envoye_le < now() - make_interval(days => prive.alertes_param('conservation_jours'));
  delete from public.alertes_confiees c
   where c.cree_le < now() - interval '2 days';

  return query
  with
  -- Les réglages de chaque personne
  reglages as (
    select m.user_id, m.foyer_id,
           nullif(btrim(m.prenom_affiche), '') as prenom,
           r.resume_actif, r.confie_actif, r.veille_actif, r.rappel_actif,
           r.heure_resume, r.heure_veille, r.weekend, r.afficher_titres
    from public.membres m
    join public.reglages_alertes r on r.user_id = m.user_id and r.foyer_id = m.foyer_id
  ),

  -- ☀️ Résumé du matin
  resume as (
    select g.user_id,
           'resume:' || v_jour::text as cle,
           '☀️ Aujourd’hui' as titre,
           concat_ws(E'\n',
             concat_ws(' · ',
               case when z.n_ev  > 0 then prive.alertes_pluriel(z.n_ev, 'événement', 'événements') end,
               case when z.n_auj > 0 then prive.alertes_pluriel(z.n_auj, 'tâche aujourd’hui', 'tâches aujourd’hui') end,
               case when z.n_ret > 0 then z.n_ret::text || ' en retard' end),
             case when g.afficher_titres then
               nullif(concat_ws(E'\n',
                 array_to_string(z.lignes[1:v_lignes], E'\n'),
                 case when cardinality(z.lignes) > v_lignes
                      then '+ ' || prive.alertes_pluriel(cardinality(z.lignes) - v_lignes, 'autre', 'autres') end), '')
             end) as texte,
           case when z.n_ret + z.n_auj > 0 then '#/taches' else '#/calendrier' end as lien,
           'resume' as groupe,
           3600 as ttl
    from reglages g
    cross join lateral (
      select count(*) filter (where x.ord = 0) as n_ev,
             count(*) filter (where x.ord = 1) as n_ret,
             count(*) filter (where x.ord = 2) as n_auj,
             coalesce(array_agg(x.ligne order by x.ord, x.tri1, x.tri2), '{}') as lignes
      from (
        -- événements qui commencent aujourd'hui (ceux qui me concernent)
        select 0 as ord,
               coalesce(to_char(e.heure_debut, 'HH24:MI'), '00:00') as tri1,
               e.titre as tri2,
               prive.ics_icone(e.categorie) || ' '
                 || coalesce(to_char(e.heure_debut, 'HH24:MI') || ' ', '')
                 || left(e.titre, 60) as ligne
        from public.evenements e
        where e.foyer_id = g.foyer_id
          and (e.pour_qui is null or e.pour_qui = g.user_id)
          and prive.evenement_commence_le(e, v_jour)
        union all
        -- tâches du jour (2) et en retard (1) : les miennes + « Tous les deux »
        select case when t.echeance < v_jour then 1 else 2 end,
               (case when t.importante then '0' else '1' end) || t.echeance::text,
               t.titre,
               case when t.importante then '❗ ' else '• ' end || left(t.titre, 60)
                 || case when t.echeance < v_jour then ' (en retard)' else '' end
        from public.taches t
        where t.foyer_id = g.foyer_id
          and not t.fait
          and t.echeance is not null
          and t.echeance <= v_jour
          and (t.assigne_a is null or t.assigne_a = g.user_id)
      ) x
    ) z
    where g.resume_actif
      and (g.weekend or extract(isodow from v_jour) < 6)
      and p_maintenant >= v_jour + g.heure_resume
      and p_maintenant <  v_jour + g.heure_resume + v_fenetre_resume
      and z.n_ev + z.n_ret + z.n_auj > 0
  ),

  -- ❗ Veille au soir : tâches importantes du lendemain
  veille as (
    select g.user_id,
           'veille:' || v_jour::text as cle,
           '❗ Demain' as titre,
           concat_ws(E'\n',
             prive.alertes_pluriel(z.n, 'tâche importante', 'tâches importantes'),
             case when g.afficher_titres then
               nullif(concat_ws(E'\n',
                 array_to_string(z.lignes[1:v_lignes], E'\n'),
                 case when cardinality(z.lignes) > v_lignes
                      then '+ ' || prive.alertes_pluriel(cardinality(z.lignes) - v_lignes, 'autre', 'autres') end), '')
             end) as texte,
           '#/taches' as lien,
           'veille' as groupe,
           3600 as ttl
    from reglages g
    cross join lateral (
      select count(*) as n,
             coalesce(array_agg('• ' || left(t.titre, 60) order by t.titre), '{}') as lignes
      from public.taches t
      where t.foyer_id = g.foyer_id
        and not t.fait
        and t.importante
        and t.echeance = v_jour + 1
        and (t.assigne_a is null or t.assigne_a = g.user_id)
    ) z
    where g.veille_actif
      and (g.weekend or extract(isodow from v_jour + 1) < 6)
      and p_maintenant >= v_jour + g.heure_veille
      and p_maintenant <  v_jour + g.heure_veille + v_fenetre_resume
      and z.n > 0
  ),

  -- 📅 Rappel avant un événement (aujourd'hui ou demain)
  rappels as (
    select g.user_id,
           'rappel:' || e.id::text || ':' || o.d::text || ':' || e.rappel || ':'
             || coalesce(to_char(e.heure_debut, 'HH24:MI'), '') as cle,
           case when g.afficher_titres then prive.ics_icone(e.categorie) else '📅' end || ' '
             || case e.rappel when '15min' then 'Dans 15 min' when '1h' then 'Dans 1 h' else 'Demain' end as titre,
           case when g.afficher_titres
                then left(e.titre, 80) || coalesce(' · ' || to_char(e.heure_debut, 'HH24:MI'), '')
                else 'Un événement '
                     || case e.rappel when '15min' then 'dans 15 min' when '1h' then 'dans 1 h' else 'demain' end
           end as texte,
           '#/calendrier/' || e.id::text || '/' || o.d::text as lien,
           'rappel-' || e.id::text as groupe,
           case when e.rappel = 'veille' then 3600
                else greatest(60, least(3600, extract(epoch from (q.debut - p_maintenant))::integer))
           end as ttl
    from reglages g
    cross join unnest(array[v_jour, v_jour + 1]) as o(d)
    join public.evenements e
      on e.foyer_id = g.foyer_id
     and e.rappel is not null
     and (e.pour_qui is null or e.pour_qui = g.user_id)
     and prive.evenement_commence_le(e, o.d)
    cross join lateral (
      select o.d + coalesce(e.heure_debut, time '00:00') as debut,
             case e.rappel
               when '15min' then o.d + coalesce(e.heure_debut, time '00:00') - interval '15 minutes'
               when '1h'    then o.d + coalesce(e.heure_debut, time '00:00') - interval '1 hour'
               else (o.d - 1) + g.heure_veille
             end as declenche
    ) q
    where g.rappel_actif
      and p_maintenant >= q.declenche
      and p_maintenant <  q.debut
      and p_maintenant <  q.declenche
                          + case when e.rappel = 'veille' then v_fenetre_resume else v_fenetre_rappel end
  ),

  -- 👉 « … t'a confié : … » (immédiat)
  confiees as (
    select c.destinataire as user_id,
           'confie:' || c.id::text as cle,
           case when g.afficher_titres then '👉 ' || n.expediteur || ' t’a confié une tâche'
                else '👉 Nouvelle tâche' end as titre,
           case when g.afficher_titres then left(t.titre, 100)
                else n.expediteur || ' t’a confié une tâche' end as texte,
           '#/taches/' || t.id::text as lien,
           'confie-' || t.id::text as groupe,
           3600 as ttl
    from public.alertes_confiees c
    join reglages g on g.user_id = c.destinataire
    join public.taches t on t.id = c.tache_id and t.assigne_a = c.destinataire and not t.fait
    left join public.membres ex on ex.user_id = c.expediteur
    cross join lateral (
      select coalesce(nullif(btrim(ex.prenom_affiche), ''), 'Quelqu’un') as expediteur
    ) n
    where g.confie_actif
      and (c.cree_le at time zone 'Europe/Brussels') <= p_maintenant
      and (c.cree_le at time zone 'Europe/Brussels') >  p_maintenant - v_fenetre_resume
  ),

  dues as (
    select * from resume
    union all select * from veille
    union all select * from rappels
    union all select * from confiees
  ),

  -- Seulement les personnes qui ont au moins un téléphone inscrit
  avec_telephone as (
    select d.*
    from dues d
    where exists (select 1 from public.abonnements_push a where a.user_id = d.user_id)
  ),

  -- Réservation dans le carnet d'envoi : ce qui y est déjà est ignoré
  reservees as (
    insert into public.alertes_envoyees (user_id, cle)
    select t.user_id, t.cle from avec_telephone t
    on conflict (user_id, cle) do nothing
    returning alertes_envoyees.user_id, alertes_envoyees.cle
  )
  select t.user_id, t.cle, a.endpoint, a.cle_p256dh, a.cle_auth,
         t.titre, t.texte, t.lien, t.groupe, t.ttl
  from avec_telephone t
  join reservees r on r.user_id = t.user_id and r.cle = t.cle
  join public.abonnements_push a on a.user_id = t.user_id
  order by t.user_id, t.cle, a.cree_le;
end;
$$;


-- -------------------------------------------------------------
-- 8) Annuler une réservation (appelée si AUCUN téléphone n'a pu
--    recevoir l'alerte : elle sera retentée à l'envoi suivant)
-- -------------------------------------------------------------
create or replace function public.alertes_annuler(p_user uuid, p_cle text)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  delete from public.alertes_envoyees a where a.user_id = p_user and a.cle = p_cle;
$$;


-- -------------------------------------------------------------
-- 9) Droits : ces deux fonctions sont réservées au serveur
-- -------------------------------------------------------------
revoke all on function public.alertes_a_envoyer(timestamp)   from public, anon, authenticated;
revoke all on function public.alertes_annuler(uuid, text)    from public, anon, authenticated;
grant execute on function public.alertes_a_envoyer(timestamp) to service_role;
grant execute on function public.alertes_annuler(uuid, text)  to service_role;


-- -------------------------------------------------------------
-- 10) Vérification (un seul tableau) : la colonne « ok » doit
--     être true sur chaque ligne.
-- -------------------------------------------------------------
select 'reglages_alertes : protégée (RLS)' as element,
       (select c.relrowsecurity from pg_class c
         where c.oid = 'public.reglages_alertes'::regclass) as ok
union all
select 'reglages_alertes : aucun accès visiteur',
       not has_table_privilege('anon', 'public.reglages_alertes', 'select')
       and not has_table_privilege('anon', 'public.reglages_alertes', 'insert')
       and not has_table_privilege('anon', 'public.reglages_alertes', 'update')
union all
select 'reglages_alertes : une ligne par personne du foyer',
       not exists (select 1 from public.membres m
                    where not exists (select 1 from public.reglages_alertes r
                                       where r.user_id = m.user_id and r.foyer_id = m.foyer_id))
union all
select 'alertes_envoyees : protégée, fermée à l''app',
       (select c.relrowsecurity from pg_class c where c.oid = 'public.alertes_envoyees'::regclass)
       and not has_table_privilege('authenticated', 'public.alertes_envoyees', 'select')
       and not has_table_privilege('anon', 'public.alertes_envoyees', 'select')
union all
select 'alertes_confiees : protégée, fermée à l''app',
       (select c.relrowsecurity from pg_class c where c.oid = 'public.alertes_confiees'::regclass)
       and not has_table_privilege('authenticated', 'public.alertes_confiees', 'select')
       and not has_table_privilege('anon', 'public.alertes_confiees', 'select')
union all
select 'alertes_a_envoyer : réservée au serveur',
       not has_function_privilege('anon', 'public.alertes_a_envoyer(timestamp)', 'execute')
       and not has_function_privilege('authenticated', 'public.alertes_a_envoyer(timestamp)', 'execute')
       and has_function_privilege('service_role', 'public.alertes_a_envoyer(timestamp)', 'execute')
union all
select 'alertes_annuler : réservée au serveur',
       not has_function_privilege('anon', 'public.alertes_annuler(uuid, text)', 'execute')
       and not has_function_privilege('authenticated', 'public.alertes_annuler(uuid, text)', 'execute')
       and has_function_privilege('service_role', 'public.alertes_annuler(uuid, text)', 'execute')
union all
select 'evenements : colonne rappel',
       exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'evenements' and column_name = 'rappel')
union all
select 'tâche confiée : alerte en attente (déclencheur)',
       exists (select 1 from pg_trigger
                where tgrelid = 'public.taches'::regclass and tgname = 'taches_alerte_confiee')
union all
-- Les règles de répétition (31 du mois, 29 février, semaine, « jusqu'au »)
select 'répétitions : mêmes règles que l''écran Calendrier',
       prive.evenement_commence_le(json_populate_record(null::public.evenements,
         '{"date_debut":"2026-01-31","date_fin":"2026-01-31","repetition":"mois"}'), date '2026-03-31')
       and not prive.evenement_commence_le(json_populate_record(null::public.evenements,
         '{"date_debut":"2026-01-31","date_fin":"2026-01-31","repetition":"mois"}'), date '2026-02-28')
       and prive.evenement_commence_le(json_populate_record(null::public.evenements,
         '{"date_debut":"2024-02-29","date_fin":"2024-02-29","repetition":"annee"}'), date '2028-02-29')
       and not prive.evenement_commence_le(json_populate_record(null::public.evenements,
         '{"date_debut":"2024-02-29","date_fin":"2024-02-29","repetition":"annee"}'), date '2027-03-01')
       and prive.evenement_commence_le(json_populate_record(null::public.evenements,
         '{"date_debut":"2026-12-01","date_fin":"2026-12-01","repetition":"semaine"}'), date '2026-12-15')
       and not prive.evenement_commence_le(json_populate_record(null::public.evenements,
         '{"date_debut":"2026-12-01","date_fin":"2026-12-01","repetition":"semaine","repetition_fin":"2026-12-10"}'), date '2026-12-15')
union all
-- Un essai à blanc (année 2000 : rien n'est dû, rien n'est réservé)
select 'alertes_a_envoyer : s''exécute sans erreur',
       (select count(*) from public.alertes_a_envoyer(timestamp '2000-01-01 03:00')) = 0
order by 1;
