-- =============================================================
--  REFONTE R6 — NOTIFICATIONS 🔔 : historique, pastille, icône
-- =============================================================
--  Où le coller : Supabase > SQL Editor > New query > coller > Run
--
--  Ce script ne contient AUCUNE donnée personnelle ni aucune clé :
--  il crée seulement la structure, des fonctions et leurs droits.
--  Il peut être relancé sans risque (les données sont gardées).
--
--  Il a besoin des scripts 01, 04, 05, 05b, 05c, 05d et 05e.
--
--  Ce que contient ce script
--   1) Réglage : durée de garde de l'historique (30 jours).
--   2) Table NOTIFICATIONS : l'historique des alertes de chaque
--      personne (page 🔔 de l'app). Chacun ne voit que les siennes.
--      L'app peut seulement les lire, les marquer « vues » (pastille)
--      ou « lues » (gras), et les supprimer. Seule la base en ajoute.
--   3) Nouvelle version de alertes_a_envoyer (remplace celle de 05d) :
--       - chaque alerte due est notée dans l'historique, MÊME si la
--         personne n'a activé les alertes sur aucun téléphone ;
--       - l'historique garde toujours les titres (la page est
--         protégée par la connexion) ; l'écran verrouillé suit
--         toujours le réglage « Afficher les titres / Seulement le
--         nombre » ;
--       - chaque envoi porte le numéro de la notification (pour la
--         marquer lue quand on touche l'alerte) et le nombre à
--         afficher sur l'icône de l'app ;
--       - ménage : historique de plus de 30 jours effacé.
--   4) Envois toutes les 5 minutes (au lieu de 15).
--
--  Pastille et nombre sur l'icône = notifications NOUVELLES (ni vues
--  ni lues). Ouvrir le panneau 🔔 les marque « vues » ; le gras reste
--  jusqu'au toucher ou à « Tout marquer comme lu ».
--
--  ATTENTION : si un jour tu relances 05d ou 05e, relance ce script
--  juste après (05d remettrait l'ancienne alertes_a_envoyer, 05e les
--  envois toutes les 15 minutes).
-- =============================================================


-- -------------------------------------------------------------
-- 1) Réglage
-- -------------------------------------------------------------
create or replace function prive.notifications_jours()
returns integer
language sql
immutable
set search_path = ''
as $$ select 30 $$;

revoke all on function prive.notifications_jours() from public, anon, authenticated;


-- -------------------------------------------------------------
-- 2) Table NOTIFICATIONS (une ligne par alerte et par personne)
-- -------------------------------------------------------------
--  cle    : même clé que le carnet d'envoi (ex. « resume:2026-12-21 ») :
--           jamais deux fois la même notification.
--  genre  : resume, veille, rappel, confie (d'autres viendront : R7).
--  lien   : page de l'app à ouvrir (« #/taches », « #/calendrier/… »).
--  vue_le : panneau 🔔 ouvert depuis (plus compté dans la pastille).
--  lue_le : touchée ou « Tout marquer comme lu » (plus en gras).
-- -------------------------------------------------------------
create table if not exists public.notifications (
  id        uuid primary key default gen_random_uuid(),
  foyer_id  uuid not null references public.foyer (id) on delete cascade,
  user_id   uuid not null references public.membres (user_id) on delete cascade,
  cle       text not null check (char_length(cle) between 1 and 200),
  genre     text not null check (genre ~ '^[a-z-]{1,20}$'),
  titre     text not null check (char_length(titre) between 1 and 120),
  texte     text check (char_length(texte) <= 1000),
  lien      text not null check (lien ~ '^#/[A-Za-z0-9/_-]{0,200}$'),
  cree_le   timestamptz not null default now(),
  vue_le    timestamptz,
  lue_le    timestamptz,
  constraint notifications_unique unique (user_id, cle)
);
alter table public.notifications enable row level security;
create index if not exists notifications_user_cree_le_idx on public.notifications (user_id, cree_le desc);
create index if not exists notifications_cree_le_idx on public.notifications (cree_le);

-- « Vue » et « lue » : l'heure est toujours celle de la base ; une
-- notification lue est aussi vue ; on peut la remettre « non lue ».
-- Rien d'autre ne peut changer (contrôle en plus des droits).
create or replace function prive.notifications_avant_modification()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.id       := old.id;
  new.foyer_id := old.foyer_id;
  new.user_id  := old.user_id;
  new.cle      := old.cle;
  new.genre    := old.genre;
  new.titre    := old.titre;
  new.texte    := old.texte;
  new.lien     := old.lien;
  new.cree_le  := old.cree_le;
  if new.lue_le is not null then
    new.lue_le := coalesce(old.lue_le, now());
  end if;
  if new.vue_le is not null or new.lue_le is not null then
    new.vue_le := coalesce(old.vue_le, now());
  end if;
  return new;
end;
$$;

revoke all on function prive.notifications_avant_modification() from public, anon, authenticated;

drop trigger if exists notifications_avant_modification on public.notifications;
create trigger notifications_avant_modification
  before update on public.notifications
  for each row execute function prive.notifications_avant_modification();

-- Droits : lire, marquer vue / lue, supprimer. Jamais ajouter.
revoke all on public.notifications from public, anon, authenticated;
grant select, delete on public.notifications to authenticated;
grant update (vue_le, lue_le) on public.notifications to authenticated;

-- Règles : chacun SES notifications, dans son foyer.
drop policy if exists "notifications : lecture des siennes" on public.notifications;
create policy "notifications : lecture des siennes"
  on public.notifications for select to authenticated
  using (user_id = (select auth.uid()) and prive.est_membre(foyer_id));

drop policy if exists "notifications : marquer les siennes" on public.notifications;
create policy "notifications : marquer les siennes"
  on public.notifications for update to authenticated
  using (user_id = (select auth.uid()) and prive.est_membre(foyer_id))
  with check (user_id = (select auth.uid()) and prive.est_membre(foyer_id));

drop policy if exists "notifications : supprimer les siennes" on public.notifications;
create policy "notifications : supprimer les siennes"
  on public.notifications for delete to authenticated
  using (user_id = (select auth.uid()) and prive.est_membre(foyer_id));

-- Synchro en direct (pastille de la cloche, panneau ouvert).
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'notifications'
  ) then
    alter publication supabase_realtime add table public.notifications;
  end if;
end;
$$;


-- -------------------------------------------------------------
-- 3) Qui doit recevoir quoi MAINTENANT ?   (réservée au serveur)
-- -------------------------------------------------------------
--  Même calcul que dans 05d (mêmes règles, mêmes fenêtres), avec :
--   - chaque alerte due est RÉSERVÉE dans le carnet d'envoi pour
--     toutes les personnes (téléphone ou non) et notée dans
--     l'historique au moment de la réservation ;
--   - une ligne renvoyée par téléphone, avec en plus
--     notification_id (numéro de la ligne d'historique) et badge
--     (nombre de notifications nouvelles, pour l'icône de l'app).
--  Si aucun téléphone n'a pu recevoir l'alerte (panne passagère),
--  alertes_annuler retire la réservation : nouvel essai au passage
--  suivant, sans doublon dans l'historique.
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
           r.resume_actif, r.confie_actif, r.veille_actif, r.rappel_actif,
           r.heure_resume, r.heure_veille, r.weekend, r.afficher_titres
    from public.membres m
    join public.reglages_alertes r on r.user_id = m.user_id and r.foyer_id = m.foyer_id
  ),

  -- ☀️ Résumé du matin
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
-- 4) Envois toutes les 5 minutes (même tâche, nouvel horaire)
-- -------------------------------------------------------------
select cron.schedule(
  'alertes-envoi',
  '*/5 * * * *',
  $tache$select prive.alertes_declencher('planificateur')$tache$);


-- -------------------------------------------------------------
-- 5) Vérification (un seul tableau) : la colonne « ok » doit
--    être true sur chaque ligne.
-- -------------------------------------------------------------
select 'notifications : protégée (RLS)' as element,
       (select c.relrowsecurity from pg_class c
         where c.oid = 'public.notifications'::regclass) as ok
union all
select 'notifications : aucun accès visiteur',
       not has_table_privilege('anon', 'public.notifications', 'select')
       and not has_table_privilege('anon', 'public.notifications', 'delete')
       and not has_column_privilege('anon', 'public.notifications', 'lue_le', 'update')
union all
select 'notifications : l''app lit, marque et supprime, n''ajoute jamais',
       has_table_privilege('authenticated', 'public.notifications', 'select')
       and has_table_privilege('authenticated', 'public.notifications', 'delete')
       and not has_table_privilege('authenticated', 'public.notifications', 'insert')
       and has_column_privilege('authenticated', 'public.notifications', 'lue_le', 'update')
       and has_column_privilege('authenticated', 'public.notifications', 'vue_le', 'update')
       and not has_column_privilege('authenticated', 'public.notifications', 'titre', 'update')
       and not has_column_privilege('authenticated', 'public.notifications', 'lien', 'update')
union all
select 'notifications : chacun ne voit que les siennes (3 règles)',
       (select count(*) = 3 from pg_policies
         where schemaname = 'public' and tablename = 'notifications'
           and qual like '%auth.uid()%')
union all
select 'notifications : synchro en direct',
       exists (select 1 from pg_publication_tables
                where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications')
union all
select 'notifications : gardées 30 jours',
       prive.notifications_jours() = 30
union all
select 'alertes_a_envoyer : réservée au serveur',
       not has_function_privilege('anon', 'public.alertes_a_envoyer(timestamp)', 'execute')
       and not has_function_privilege('authenticated', 'public.alertes_a_envoyer(timestamp)', 'execute')
       and has_function_privilege('service_role', 'public.alertes_a_envoyer(timestamp)', 'execute')
union all
select 'alertes_a_envoyer : donne le numéro de notification et le nombre pour l''icône',
       exists (select 1 from pg_proc p
                where p.oid = 'public.alertes_a_envoyer(timestamp)'::regprocedure
                  and p.proargnames @> array['notification_id', 'badge'])
union all
-- Un essai à blanc (année 2000 : rien n'est dû, rien n'est réservé)
select 'alertes_a_envoyer : s''exécute sans erreur',
       (select count(*) from public.alertes_a_envoyer(timestamp '2000-01-01 03:00')) = 0
union all
select 'envoi toutes les 5 minutes, actif',
       exists (select 1 from cron.job
                where jobname = 'alertes-envoi' and schedule = '*/5 * * * *' and active)
union all
select 'une seule tâche planifiée pour les alertes',
       (select count(*) = 1 from cron.job where command like '%alertes_declencher%')
order by 1;
