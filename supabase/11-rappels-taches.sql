-- =============================================================
--  REFONTE R7 — RAPPEL SUR UNE TÂCHE ⏰
-- =============================================================
--  Où le coller : Supabase > SQL Editor > New query > coller > Run
--
--  Ce script ne contient AUCUNE donnée personnelle ni aucune clé :
--  il crée seulement la structure, des fonctions et leurs droits.
--  Il peut être relancé sans risque (les données sont gardées).
--
--  Il a besoin des scripts 01, 04, 05, 05b, 05c, 05d, 05e et 10.
--
--  Ce que contient ce script
--   1) Le rappel choisi sur chaque tâche (2 nouvelles colonnes) :
--      combien de jours avant la date limite, et à quelle heure.
--   2) Les tâches qui reviennent gardent leur rappel : la tâche
--      suivante, créée par la base quand on coche, le recopie.
--   3) Un nouvel interrupteur « ⏰ Rappel de tâche » dans les
--      réglages de chaque personne (activé par défaut).
--   4) Nouvelle version de alertes_a_envoyer (remplace celle de 10) :
--       - ⏰ rappel de tâche : envoyé à la personne à qui la tâche
--         est confiée, ou aux deux pour « Tous les deux » ; noté dans
--         l'historique 🔔 ; jamais pour une tâche déjà faite ; part
--         aussi le week-end ; possible pendant 1 heure après son
--         heure (si un envoi a du retard), jamais après la date
--         limite ; une tâche ajoutée ou modifiée après l'heure de
--         son rappel n'en reçoit pas pour cette fois ;
--       - ❗ veille au soir : une tâche qui a son propre rappel
--         « La veille » n'y est plus (sauf si la personne a coupé
--         les rappels de tâches) ; le résumé du matin la garde.
--
--  ATTENTION : si un jour tu relances 04, 05d, 05e ou 10, relance
--  ce script juste après (04 remettrait l'ancienne copie des tâches
--  qui reviennent, sans le rappel ; 05d et 10 remettraient une
--  ancienne alertes_a_envoyer, sans les rappels de tâches).
-- =============================================================


-- -------------------------------------------------------------
-- 1) Rappel sur chaque tâche
-- -------------------------------------------------------------
--  rappel_jours : vide = aucun rappel ; 0 = le jour même ;
--                 1 = la veille ; 2 = 2 jours avant ; … jusqu'à 30.
--  rappel_heure : l'heure du rappel (heure de Bruxelles).
--  Les deux vont ensemble, et un rappel demande une date limite.
-- -------------------------------------------------------------
alter table public.taches add column if not exists rappel_jours smallint;
alter table public.taches add column if not exists rappel_heure time;

alter table public.taches drop constraint if exists taches_rappel_jours;
alter table public.taches add constraint taches_rappel_jours check (
  rappel_jours is null or rappel_jours between 0 and 30);

alter table public.taches drop constraint if exists taches_rappel_heure;
alter table public.taches add constraint taches_rappel_heure check (
  rappel_heure is null or extract(second from rappel_heure) = 0);

alter table public.taches drop constraint if exists taches_rappel_complet;
alter table public.taches add constraint taches_rappel_complet check (
  (rappel_jours is null) = (rappel_heure is null));

alter table public.taches drop constraint if exists taches_rappel_avec_date;
alter table public.taches add constraint taches_rappel_avec_date check (
  rappel_jours is null or echeance is not null);

-- Pour retrouver vite les tâches qui ont un rappel.
create index if not exists taches_rappel_idx on public.taches (foyer_id, echeance)
  where rappel_jours is not null and not fait;


-- -------------------------------------------------------------
-- 2) Tâches qui reviennent : même fonction que dans 04-taches.sql,
--    la tâche suivante recopie en plus le rappel.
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
      precedente_id, cree_par, rappel_jours, rappel_heure)
    values (
      new.foyer_id, new.titre, new.notes, new.categorie, new.assigne_a, suivante, new.importante,
      new.repetition, new.intervalle, new.jours_semaine, new.depuis_fait,
      case when new.depuis_fait then suivante else new.serie_debut end,
      new.id, new.cree_par, new.rappel_jours, new.rappel_heure)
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
-- 3) Interrupteur « ⏰ Rappel de tâche » (activé par défaut)
--    Les droits de la table (lire, ajouter, modifier ses propres
--    réglages) valent aussi pour cette colonne.
-- -------------------------------------------------------------
alter table public.reglages_alertes
  add column if not exists rappel_tache_actif boolean not null default true;


-- -------------------------------------------------------------
-- 4) Date courte en français : « lun. 21 déc. »
-- -------------------------------------------------------------
create or replace function prive.alertes_date_courte(p_jour date)
returns text
language sql
immutable
set search_path = ''
as $$
  select (array['lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.'])[extract(isodow from p_jour)::integer]
         || ' ' || extract(day from p_jour)::integer::text
         || ' ' || (array['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin',
                          'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'])[extract(month from p_jour)::integer];
$$;

revoke all on function prive.alertes_date_courte(date) from public, anon, authenticated;


-- -------------------------------------------------------------
-- 5) Qui doit recevoir quoi MAINTENANT ?   (réservée au serveur)
-- -------------------------------------------------------------
--  Même fonction que dans 10-notifications.sql, avec en plus :
--   - ⏰ les rappels de tâches (genre « tache ») ;
--   - ❗ la veille au soir sans les tâches qui ont leur propre
--     rappel « La veille ».
-- -------------------------------------------------------------
drop function if exists public.alertes_a_envoyer(timestamp);

create function public.alertes_a_envoyer(
  p_maintenant timestamp default (now() at time zone 'Europe/Brussels'))
returns table (
  user_id          uuid,
  cle              text,
  endpoint         text,
  cle_p256dh       text,
  cle_auth         text,
  titre            text,
  texte            text,
  lien             text,
  groupe           text,
  ttl              integer,
  notification_id  uuid,
  badge            integer)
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
  delete from public.notifications n
   where n.cree_le < now() - make_interval(days => prive.notifications_jours());

  return query
  with
  -- Les réglages de chaque personne
  reglages as (
    select m.user_id, m.foyer_id,
           nullif(btrim(m.prenom_affiche), '') as prenom,
           r.resume_actif, r.confie_actif, r.veille_actif, r.rappel_actif, r.rappel_tache_actif,
           r.heure_resume, r.heure_veille, r.weekend, r.afficher_titres
    from public.membres m
    join public.reglages_alertes r on r.user_id = m.user_id and r.foyer_id = m.foyer_id
  ),

  -- ☀️ Résumé du matin (inchangé : garde aussi les tâches avec rappel)
  resume as (
    select g.user_id, g.foyer_id, 'resume' as genre,
           'resume:' || v_jour::text as cle,
           '☀️ Aujourd’hui' as titre,
           concat_ws(E'\n', z.compte,
             case when g.afficher_titres then z.detail end) as texte,
           '☀️ Aujourd’hui' as titre_app,
           concat_ws(E'\n', z.compte, z.detail) as texte_app,
           case when z.n_ret + z.n_auj > 0 then '#/taches' else '#/calendrier' end as lien,
           'resume' as groupe,
           3600 as ttl
    from reglages g
    cross join lateral (
      select y.*,
             concat_ws(' · ',
               case when y.n_ev  > 0 then prive.alertes_pluriel(y.n_ev, 'événement', 'événements') end,
               case when y.n_auj > 0 then prive.alertes_pluriel(y.n_auj, 'tâche aujourd’hui', 'tâches aujourd’hui') end,
               case when y.n_ret > 0 then y.n_ret::text || ' en retard' end) as compte,
             nullif(concat_ws(E'\n',
               array_to_string(y.lignes[1:v_lignes], E'\n'),
               case when cardinality(y.lignes) > v_lignes
                    then '+ ' || prive.alertes_pluriel(cardinality(y.lignes) - v_lignes, 'autre', 'autres') end), '') as detail
      from (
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
      ) y
    ) z
    where g.resume_actif
      and (g.weekend or extract(isodow from v_jour) < 6)
      and p_maintenant >= v_jour + g.heure_resume
      and p_maintenant <  v_jour + g.heure_resume + v_fenetre_resume
      and z.n_ev + z.n_ret + z.n_auj > 0
  ),

  -- ❗ Veille au soir : tâches importantes du lendemain
  --    (sans celles qui ont leur propre rappel « La veille »,
  --     si la personne reçoit les rappels de tâches)
  veille as (
    select g.user_id, g.foyer_id, 'veille' as genre,
           'veille:' || v_jour::text as cle,
           '❗ Demain' as titre,
           concat_ws(E'\n', z.compte,
             case when g.afficher_titres then z.detail end) as texte,
           '❗ Demain' as titre_app,
           concat_ws(E'\n', z.compte, z.detail) as texte_app,
           '#/taches' as lien,
           'veille' as groupe,
           3600 as ttl
    from reglages g
    cross join lateral (
      select y.n,
             prive.alertes_pluriel(y.n, 'tâche importante', 'tâches importantes') as compte,
             nullif(concat_ws(E'\n',
               array_to_string(y.lignes[1:v_lignes], E'\n'),
               case when cardinality(y.lignes) > v_lignes
                    then '+ ' || prive.alertes_pluriel(cardinality(y.lignes) - v_lignes, 'autre', 'autres') end), '') as detail
      from (
        select count(*) as n,
               coalesce(array_agg('• ' || left(t.titre, 60) order by t.titre), '{}') as lignes
        from public.taches t
        where t.foyer_id = g.foyer_id
          and not t.fait
          and t.importante
          and t.echeance = v_jour + 1
          and (t.assigne_a is null or t.assigne_a = g.user_id)
          and not (g.rappel_tache_actif and t.rappel_jours is not distinct from 1)
      ) y
    ) z
    where g.veille_actif
      and (g.weekend or extract(isodow from v_jour + 1) < 6)
      and p_maintenant >= v_jour + g.heure_veille
      and p_maintenant <  v_jour + g.heure_veille + v_fenetre_resume
      and z.n > 0
  ),

  -- 📅 Rappel avant un événement (aujourd'hui ou demain)
  rappels as (
    select g.user_id, g.foyer_id, 'rappel' as genre,
           'rappel:' || e.id::text || ':' || o.d::text || ':' || e.rappel || ':'
             || coalesce(to_char(e.heure_debut, 'HH24:MI'), '') as cle,
           case when g.afficher_titres then prive.ics_icone(e.categorie) else '📅' end || ' '
             || case e.rappel when '15min' then 'Dans 15 min' when '1h' then 'Dans 1 h' else 'Demain' end as titre,
           case when g.afficher_titres
                then left(e.titre, 80) || coalesce(' · ' || to_char(e.heure_debut, 'HH24:MI'), '')
                else 'Un événement '
                     || case e.rappel when '15min' then 'dans 15 min' when '1h' then 'dans 1 h' else 'demain' end
           end as texte,
           -- Dans l'historique : le titre de l'événement, puis le rappel.
           prive.ics_icone(e.categorie) || ' ' || left(e.titre, 80) as titre_app,
           case e.rappel when '15min' then 'Dans 15 min'
                         when '1h'    then 'Dans 1 h'
                         else 'Demain' end
             || coalesce(' · ' || to_char(e.heure_debut, 'HH24:MI'), ' · toute la journée') as texte_app,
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

  -- ⏰ Rappel d'une tâche (choisi sur la tâche : jour même, veille,
  --    2 jours avant… à une heure précise). À la personne à qui
  --    elle est confiée, ou aux deux pour « Tous les deux ».
  taches_rappel as (
    select g.user_id, g.foyer_id, 'tache' as genre,
           'tache:' || t.id::text || ':' || t.echeance::text || ':'
             || t.rappel_jours::text || ':' || to_char(t.rappel_heure, 'HH24:MI') as cle,
           '⏰ ' || q.quand as titre,
           case when g.afficher_titres
                then case when t.importante then '❗ ' else '' end || left(t.titre, 100)
                else 'Une tâche ' || q.pour
           end as texte,
           -- Dans l'historique : le titre de la tâche, puis la date.
           '⏰ ' || case when t.importante then '❗ ' else '' end || left(t.titre, 100) as titre_app,
           q.quand || ' · ' || prive.alertes_date_courte(t.echeance) as texte_app,
           '#/taches/' || t.id::text as lien,
           'tache-' || t.id::text as groupe,
           3600 as ttl
    from reglages g
    join public.taches t
      on t.foyer_id = g.foyer_id
     and not t.fait
     and t.rappel_jours is not null
     and t.echeance between v_jour - 1 and v_jour + 31
     and (t.assigne_a is null or t.assigne_a = g.user_id)
    cross join lateral (
      -- « dans » se compte depuis le jour du rappel (et non depuis
      -- l'heure de l'envoi) : un rappel de 23:58 envoyé à 00:00 dit
      -- toujours « Aujourd'hui ».
      select (t.echeance - t.rappel_jours) + t.rappel_heure as declenche,
             t.rappel_jours as dans
    ) d
    cross join lateral (
      select case d.dans when 0 then 'Aujourd’hui'
                         when 1 then 'Demain'
                         else 'Dans ' || d.dans::text || ' jours' end as quand,
             case d.dans when 0 then 'pour aujourd’hui'
                         when 1 then 'pour demain'
                         else 'dans ' || d.dans::text || ' jours' end as pour
    ) q
    where g.rappel_tache_actif
      and p_maintenant >= d.declenche
      and p_maintenant <  d.declenche + v_fenetre_resume
      -- jamais après la date limite (15 minutes de marge après minuit
      -- pour un rappel de 23:45 à 23:59 envoyé au passage de 00:00)
      and p_maintenant < (t.echeance + 1) + interval '15 minutes'
      -- tâche ajoutée ou modifiée APRÈS l'heure du rappel : ce
      -- rappel-là est passé (l'app l'écrit : « pas de rappel cette
      -- fois ») ; le rattrapage d'une heure ne sert qu'aux envois en retard
      and (t.modifie_le at time zone 'Europe/Brussels') <= d.declenche
  ),

  -- 👉 « … t'a confié : … » (immédiat)
  confiees as (
    select c.destinataire as user_id, g.foyer_id, 'confie' as genre,
           'confie:' || c.id::text as cle,
           case when g.afficher_titres then '👉 ' || n.expediteur || ' t’a confié une tâche'
                else '👉 Nouvelle tâche' end as titre,
           case when g.afficher_titres then left(t.titre, 100)
                else n.expediteur || ' t’a confié une tâche' end as texte,
           '👉 ' || n.expediteur || ' t’a confié une tâche' as titre_app,
           left(t.titre, 100) as texte_app,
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
    select r.user_id, r.foyer_id, r.genre, r.cle, r.titre, r.texte, r.titre_app, r.texte_app,
           r.lien, r.groupe, r.ttl from resume r
    union all
    select v.user_id, v.foyer_id, v.genre, v.cle, v.titre, v.texte, v.titre_app, v.texte_app,
           v.lien, v.groupe, v.ttl from veille v
    union all
    -- rappel : sur l'écran verrouillé, le titre de l'alerte est
    -- « 🩺 Dans 15 min » et le texte « Dentiste · 14:30 »
    select p.user_id, p.foyer_id, p.genre, p.cle, p.titre, p.texte, p.titre_app, p.texte_app,
           p.lien, p.groupe, p.ttl from rappels p
    union all
    -- rappel de tâche : « ⏰ Demain » puis « Sortir les poubelles »
    select k.user_id, k.foyer_id, k.genre, k.cle, k.titre, k.texte, k.titre_app, k.texte_app,
           k.lien, k.groupe, k.ttl from taches_rappel k
    union all
    select c.user_id, c.foyer_id, c.genre, c.cle, c.titre, c.texte, c.titre_app, c.texte_app,
           c.lien, c.groupe, c.ttl from confiees c
  ),

  -- Réservation dans le carnet d'envoi, pour tout le monde :
  -- ce qui y est déjà est ignoré (jamais deux fois la même alerte)
  reservees as (
    insert into public.alertes_envoyees (user_id, cle)
    select d.user_id, d.cle from dues d
    on conflict (user_id, cle) do nothing
    returning alertes_envoyees.user_id, alertes_envoyees.cle
  ),

  -- Historique : une ligne par alerte nouvellement réservée
  historique as (
    insert into public.notifications (foyer_id, user_id, cle, genre, titre, texte, lien)
    select d.foyer_id, d.user_id, d.cle, d.genre,
           left(d.titre_app, 120), nullif(left(d.texte_app, 1000), ''), d.lien
    from dues d
    join reservees r on r.user_id = d.user_id and r.cle = d.cle
    on conflict (user_id, cle) do nothing
    returning notifications.id, notifications.user_id, notifications.cle
  )

  -- Une ligne par téléphone (personnes sans téléphone : rien à envoyer)
  select d.user_id, d.cle, a.endpoint, a.cle_p256dh, a.cle_auth,
         d.titre, d.texte, d.lien, d.groupe, d.ttl,
         coalesce(h.id, ancienne.id) as notification_id,
         (coalesce(avant.n, 0) + coalesce(nouvelles.n, 0))::integer as badge
  from dues d
  join reservees r on r.user_id = d.user_id and r.cle = d.cle
  join public.abonnements_push a on a.user_id = d.user_id
  left join historique h on h.user_id = d.user_id and h.cle = d.cle
  -- (nouvel essai après une panne passagère : la ligne existe déjà)
  left join public.notifications ancienne on ancienne.user_id = d.user_id and ancienne.cle = d.cle
  left join lateral (
    select count(*) as n from public.notifications x
     where x.user_id = d.user_id and x.vue_le is null and x.lue_le is null
  ) avant on true
  left join lateral (
    select count(*) as n from historique y where y.user_id = d.user_id
  ) nouvelles on true
  order by d.user_id, d.cle, a.cree_le;
end;
$$;

revoke all on function public.alertes_a_envoyer(timestamp) from public, anon, authenticated;
grant execute on function public.alertes_a_envoyer(timestamp) to service_role;


-- -------------------------------------------------------------
-- 6) Vérification (un seul tableau) : la colonne « ok » doit
--    être true sur chaque ligne.
-- -------------------------------------------------------------
select 'taches : colonnes du rappel' as element,
       (select count(*) = 2 from information_schema.columns
         where table_schema = 'public' and table_name = 'taches'
           and column_name in ('rappel_jours', 'rappel_heure')) as ok
union all
select 'taches : rappel contrôlé (0 à 30 jours, avec une heure et une date)',
       (select count(*) = 4 from pg_constraint
         where conrelid = 'public.taches'::regclass
           and conname in ('taches_rappel_jours', 'taches_rappel_heure',
                           'taches_rappel_complet', 'taches_rappel_avec_date'))
union all
select 'taches : la tâche suivante recopie le rappel',
       (select prosrc like '%new.rappel_jours, new.rappel_heure%'
          from pg_proc where oid = 'prive.taches_serie()'::regprocedure)
union all
select 'taches : toujours protégée (RLS)',
       (select c.relrowsecurity from pg_class c where c.oid = 'public.taches'::regclass)
union all
select 'reglages_alertes : interrupteur « Rappel de tâche »',
       exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'reglages_alertes'
                  and column_name = 'rappel_tache_actif')
       and has_column_privilege('authenticated', 'public.reglages_alertes', 'rappel_tache_actif', 'update')
       and not has_column_privilege('anon', 'public.reglages_alertes', 'rappel_tache_actif', 'select')
union all
select 'date courte en français',
       prive.alertes_date_courte(date '2026-12-21') = 'lun. 21 déc.'
union all
select 'alertes_a_envoyer : réservée au serveur',
       not has_function_privilege('anon', 'public.alertes_a_envoyer(timestamp)', 'execute')
       and not has_function_privilege('authenticated', 'public.alertes_a_envoyer(timestamp)', 'execute')
       and has_function_privilege('service_role', 'public.alertes_a_envoyer(timestamp)', 'execute')
union all
select 'alertes_a_envoyer : rappels de tâches compris',
       (select prosrc like '%taches_rappel%'
          from pg_proc where oid = 'public.alertes_a_envoyer(timestamp)'::regprocedure)
union all
-- Un essai à blanc (année 2000 : rien n'est dû, rien n'est réservé)
select 'alertes_a_envoyer : s''exécute sans erreur',
       (select count(*) from public.alertes_a_envoyer(timestamp '2000-01-01 03:00')) = 0
union all
select 'envoi toutes les 5 minutes, actif',
       exists (select 1 from cron.job
                where jobname = 'alertes-envoi' and schedule = '*/5 * * * *' and active)
order by 1;
