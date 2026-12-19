-- =============================================================
--  ÉTAPE 5.8a — SIRI → TÂCHES, AGENDA ET PROGRAMME DU JOUR
-- =============================================================
--  Où le coller : Supabase > SQL Editor > New query > coller > Run
--
--  Ce script ne contient AUCUNE donnée personnelle (ni prénom, ni
--  code). Il peut être relancé sans risque (rien n'est créé deux
--  fois, aucune donnée n'est effacée).
--
--  Il a besoin des scripts 01, 04, 05, 05b, 05d et 05f (déjà lancés).
--
--  Principe (même chose que pour les courses, étape 5.6)
--   - Les raccourcis « Ajoute une tâche », « Ajoute à l'agenda » et
--     « Programme du jour » de l'iPhone envoient le CODE SIRI du
--     téléphone (celui créé dans Mon compte › 🎙️ Siri) à la fonction
--     serveur « siri-famille ».
--   - La fonction serveur comprend la phrase (dates, heures, « pour
--     Charlotte »…) puis appelle les fonctions ci-dessous, réservées
--     au serveur : rien ne se fait sans un code valable.
--   - Ce qui est ajouté l'est au nom de la personne à qui appartient
--     le code, et apparaît en direct sur l'autre téléphone.
--
--  Ce que contient ce script
--   1) Les outils communs (code Siri → personne, dates, heures,
--      rappel proposé d'office).
--   2) siri_contexte : les prénoms du foyer et la date du jour, pour
--      que la fonction serveur comprenne « pour Charlotte » ou
--      « dentiste de Margot ».
--   3) siri_ajouter_tache : ajoute une tâche.
--   4) siri_ajouter_evenement : ajoute un événement à l'agenda.
--   5) siri_programme : les tâches et les événements du jour.
--   6) La vérification (un seul tableau).
--
--  Toutes ces fonctions renvoient un petit objet JSON avec un
--  « statut » : ok, code_inconnu (code faux, désactivé ou supprimé)
--  ou invalide (rien n'est ajouté).
-- =============================================================


-- -------------------------------------------------------------
-- 1) OUTILS COMMUNS (réservés à la base)
-- -------------------------------------------------------------

-- Le code Siri → la personne et son foyer.
-- Rien si le code est faux, désactivé, supprimé, ou si la personne
-- ne fait plus partie du foyer (mêmes règles que siri_ajouter).
create or replace function prive.siri_proprietaire(p_code text)
returns table (code_id uuid, user_id uuid, foyer_id uuid)
language sql
stable
set search_path = ''
as $$
  select c.id, c.user_id, c.foyer_id
  from public.codes_siri c
  join public.membres m on m.user_id = c.user_id and m.foyer_id = c.foyer_id
  where p_code ~ '^[0-9a-f]{64}$'
    and c.code = p_code
    and c.actif;
$$;

-- La date du jour à Bruxelles.
create or replace function prive.siri_aujourdhui()
returns date
language sql
stable
set search_path = ''
as $$ select (now() at time zone 'Europe/Brussels')::date $$;

-- « 2026-12-24 » → date ; autre chose → vide (sans erreur).
create or replace function prive.siri_date(p_texte text)
returns date
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_texte is null or p_texte !~ '^\d{4}-\d{2}-\d{2}$' then
    return null;
  end if;
  return p_texte::date;
exception when others then
  return null;
end;
$$;

-- « 14:30 » → heure ; autre chose → vide (sans erreur).
create or replace function prive.siri_heure(p_texte text)
returns time
language sql
immutable
set search_path = ''
as $$
  select case when p_texte ~ '^([01]\d|2[0-3]):[0-5]\d$' then p_texte::time end;
$$;

-- Une date acceptée par Siri : d'hier (passage de minuit) à dans
-- 10 ans au plus.
create or replace function prive.siri_date_acceptee(p_jour date)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_jour between prive.siri_aujourdhui() - 1 and prive.siri_aujourdhui() + 3650;
$$;

-- Catégories de l'agenda (mêmes « id » que CATEGORIES dans
-- modules/calendrier/module.js : à modifier aux deux endroits).
create or replace function prive.siri_categorie_valide(p_categorie text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_categorie in ('rendez-vous', 'anniversaire', 'echeance', 'vacances',
                         'sortie', 'enfants', 'divers');
$$;

-- Rappel proposé d'office, comme dans le formulaire de l'app :
-- 1 h avant pour « Rendez-vous » et « Sortie / fête » avec une
-- heure ; aucun sinon (journée entière : aucun).
create or replace function prive.siri_rappel_par_defaut(p_categorie text, p_journee_entiere boolean)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when not p_journee_entiere and p_categorie in ('rendez-vous', 'sortie')
              then '1h' end;
$$;

-- Prénom d'un membre (vide si aucun prénom saisi).
create or replace function prive.siri_prenom(p_user uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select nullif(btrim(m.prenom_affiche), '') from public.membres m where m.user_id = p_user;
$$;

revoke all on function prive.siri_proprietaire(text)                  from public, anon, authenticated;
revoke all on function prive.siri_aujourdhui()                        from public, anon, authenticated;
revoke all on function prive.siri_date(text)                          from public, anon, authenticated;
revoke all on function prive.siri_heure(text)                         from public, anon, authenticated;
revoke all on function prive.siri_date_acceptee(date)                 from public, anon, authenticated;
revoke all on function prive.siri_categorie_valide(text)              from public, anon, authenticated;
revoke all on function prive.siri_rappel_par_defaut(text, boolean)    from public, anon, authenticated;
revoke all on function prive.siri_prenom(uuid)                        from public, anon, authenticated;


-- -------------------------------------------------------------
-- 2) SIRI_CONTEXTE (réservée au serveur)
-- -------------------------------------------------------------
--  Renvoie ce dont la fonction serveur a besoin pour comprendre la
--  phrase, sans rien écrire :
--    {"statut": "ok", "aujourdhui": "2026-12-19", "maintenant": "14:05",
--     "moi": "<id>", "membres": [{"id", "prenom"}…],
--     "enfants": [{"id", "prenom"}…]}
--  Les prénoms viennent de la base, jamais du code.
-- -------------------------------------------------------------
create or replace function public.siri_contexte(p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_p record;
begin
  select * into v_p from prive.siri_proprietaire(p_code);
  if not found then
    return jsonb_build_object('statut', 'code_inconnu');
  end if;

  return jsonb_build_object(
    'statut', 'ok',
    'aujourdhui', prive.siri_aujourdhui(),
    'maintenant', to_char(now() at time zone 'Europe/Brussels', 'HH24:MI'),
    'moi', v_p.user_id,
    'membres', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.user_id,
                                          'prenom', nullif(btrim(m.prenom_affiche), ''))
                       order by m.cree_le)
      from public.membres m
      where m.foyer_id = v_p.foyer_id), '[]'::jsonb),
    'enfants', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'prenom', btrim(e.prenom))
                       order by e.ordre, e.prenom)
      from public.enfants e
      where e.foyer_id = v_p.foyer_id), '[]'::jsonb));
end;
$$;

revoke all on function public.siri_contexte(text) from public, anon, authenticated;
grant execute on function public.siri_contexte(text) to service_role;


-- -------------------------------------------------------------
-- 3) SIRI_AJOUTER_TACHE (réservée au serveur)
-- -------------------------------------------------------------
--  Reçoit la tâche déjà comprise par la fonction serveur :
--    {"titre": "Appeler la crèche", "echeance": "2026-12-22" | null,
--     "assigne_a": "<id d'un membre>" | null (= Tous les deux),
--     "importante": true | false}
--  Renvoie :
--    {"statut": "ok", "titre", "echeance", "assigne_a", "prenom",
--     "importante"}
--    {"statut": "code_inconnu"} ou {"statut": "invalide"} : rien
--    n'est ajouté.
--  Une tâche confiée à l'autre personne déclenche l'alerte
--  « 👉 … t'a confié une tâche », comme depuis l'app.
-- -------------------------------------------------------------
create or replace function public.siri_ajouter_tache(p_code text, p_tache jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_p          record;
  v_titre      text;
  v_echeance   date;
  v_assigne    uuid;
  v_importante boolean;
  v_id         uuid;
begin
  select * into v_p from prive.siri_proprietaire(p_code);
  if not found then
    return jsonb_build_object('statut', 'code_inconnu');
  end if;

  -- Tout est contrôlé avant d'ajouter quoi que ce soit.
  if p_tache is null or jsonb_typeof(p_tache) <> 'object'
     or jsonb_typeof(p_tache -> 'titre') is distinct from 'string'
     or coalesce(jsonb_typeof(p_tache -> 'echeance'), 'null') not in ('string', 'null')
     or coalesce(jsonb_typeof(p_tache -> 'assigne_a'), 'null') not in ('string', 'null')
     or coalesce(jsonb_typeof(p_tache -> 'importante'), 'null') not in ('boolean', 'null') then
    return jsonb_build_object('statut', 'invalide');
  end if;

  v_titre := btrim(p_tache ->> 'titre');
  if char_length(v_titre) not between 1 and 120 then
    return jsonb_build_object('statut', 'invalide');
  end if;

  if p_tache ->> 'echeance' is not null then
    v_echeance := prive.siri_date(p_tache ->> 'echeance');
    if v_echeance is null or not prive.siri_date_acceptee(v_echeance) then
      return jsonb_build_object('statut', 'invalide');
    end if;
  end if;

  if p_tache ->> 'assigne_a' is not null then
    if p_tache ->> 'assigne_a' !~ '^[0-9a-f-]{36}$' then
      return jsonb_build_object('statut', 'invalide');
    end if;
    v_assigne := (p_tache ->> 'assigne_a')::uuid;
    if not prive.est_du_foyer(v_assigne, v_p.foyer_id) then
      return jsonb_build_object('statut', 'invalide');
    end if;
  end if;

  v_importante := coalesce((p_tache ->> 'importante')::boolean, false);

  insert into public.taches (foyer_id, titre, echeance, assigne_a, importante, cree_par)
  values (v_p.foyer_id, v_titre, v_echeance, v_assigne, v_importante, v_p.user_id)
  returning id into v_id;

  -- Confiée à l'autre personne : alerte « t'a confié » (depuis l'app,
  -- c'est la connexion qui la déclenche ; ici, il n'y en a pas).
  if v_assigne is not null and v_assigne <> v_p.user_id then
    insert into public.alertes_confiees (foyer_id, destinataire, expediteur, tache_id)
    values (v_p.foyer_id, v_assigne, v_p.user_id, v_id);
  end if;

  update public.codes_siri set derniere_utilisation = now() where id = v_p.code_id;

  return jsonb_build_object(
    'statut', 'ok',
    'titre', v_titre,
    'echeance', v_echeance,
    'assigne_a', v_assigne,
    'prenom', prive.siri_prenom(v_assigne),
    'importante', v_importante);
end;
$$;

revoke all on function public.siri_ajouter_tache(text, jsonb) from public, anon, authenticated;
grant execute on function public.siri_ajouter_tache(text, jsonb) to service_role;


-- -------------------------------------------------------------
-- 4) SIRI_AJOUTER_EVENEMENT (réservée au serveur)
-- -------------------------------------------------------------
--  Reçoit l'événement déjà compris par la fonction serveur
--  (un seul jour, pas de répétition : ça se règle dans l'app) :
--    {"titre": "Dentiste de Margot", "categorie": "rendez-vous",
--     "date": "2026-12-22",
--     "heure_debut": "14:30" | null (= journée entière),
--     "heure_fin": "15:30" | null,
--     "pour_qui": "<id d'un membre>" | null (= Tous les deux),
--     "enfants_ids": ["<id>"…] (seulement Rendez-vous et Enfants)}
--  Le rappel est celui proposé d'office par l'app (1 h avant pour
--  Rendez-vous et Sortie / fête avec une heure, sinon aucun).
--  Renvoie :
--    {"statut": "ok", "titre", "categorie", "date", "heure_debut",
--     "heure_fin", "prenom" (pour qui), "enfants" (prénoms), "rappel"}
--    {"statut": "code_inconnu"} ou {"statut": "invalide"} : rien
--    n'est ajouté.
-- -------------------------------------------------------------
create or replace function public.siri_ajouter_evenement(p_code text, p_evenement jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_p          record;
  v_titre      text;
  v_categorie  text;
  v_jour       date;
  v_debut      time;
  v_fin        time;
  v_pour       uuid;
  v_enfants    uuid[] := '{}';
  v_journee    boolean;
  v_rappel     text;
begin
  select * into v_p from prive.siri_proprietaire(p_code);
  if not found then
    return jsonb_build_object('statut', 'code_inconnu');
  end if;

  -- Tout est contrôlé avant d'ajouter quoi que ce soit.
  if p_evenement is null or jsonb_typeof(p_evenement) <> 'object'
     or jsonb_typeof(p_evenement -> 'titre') is distinct from 'string'
     or jsonb_typeof(p_evenement -> 'categorie') is distinct from 'string'
     or jsonb_typeof(p_evenement -> 'date') is distinct from 'string'
     or coalesce(jsonb_typeof(p_evenement -> 'heure_debut'), 'null') not in ('string', 'null')
     or coalesce(jsonb_typeof(p_evenement -> 'heure_fin'), 'null') not in ('string', 'null')
     or coalesce(jsonb_typeof(p_evenement -> 'pour_qui'), 'null') not in ('string', 'null')
     or coalesce(jsonb_typeof(p_evenement -> 'enfants_ids'), 'array') <> 'array' then
    return jsonb_build_object('statut', 'invalide');
  end if;

  v_titre := btrim(p_evenement ->> 'titre');
  v_categorie := p_evenement ->> 'categorie';
  v_jour := prive.siri_date(p_evenement ->> 'date');
  if char_length(v_titre) not between 1 and 120
     or not prive.siri_categorie_valide(v_categorie)
     or v_jour is null or not prive.siri_date_acceptee(v_jour) then
    return jsonb_build_object('statut', 'invalide');
  end if;

  -- Heures : début facultatif (sinon journée entière) ; fin seulement
  -- avec un début, et après lui.
  if p_evenement ->> 'heure_debut' is not null then
    v_debut := prive.siri_heure(p_evenement ->> 'heure_debut');
    if v_debut is null then
      return jsonb_build_object('statut', 'invalide');
    end if;
  end if;
  if p_evenement ->> 'heure_fin' is not null then
    v_fin := prive.siri_heure(p_evenement ->> 'heure_fin');
    if v_fin is null or v_debut is null or v_fin <= v_debut then
      return jsonb_build_object('statut', 'invalide');
    end if;
  end if;
  v_journee := v_debut is null;

  if p_evenement ->> 'pour_qui' is not null then
    if p_evenement ->> 'pour_qui' !~ '^[0-9a-f-]{36}$' then
      return jsonb_build_object('statut', 'invalide');
    end if;
    v_pour := (p_evenement ->> 'pour_qui')::uuid;
    if not prive.est_du_foyer(v_pour, v_p.foyer_id) then
      return jsonb_build_object('statut', 'invalide');
    end if;
  end if;

  -- Enfants : seulement ceux du foyer, et seulement pour les
  -- catégories où l'app propose « Concerne » (Rendez-vous, Enfants).
  if jsonb_array_length(coalesce(p_evenement -> 'enfants_ids', '[]'::jsonb)) > 0 then
    if v_categorie not in ('rendez-vous', 'enfants')
       or jsonb_array_length(p_evenement -> 'enfants_ids') > 10
       or exists (select 1 from jsonb_array_elements(p_evenement -> 'enfants_ids') x
                   where jsonb_typeof(x) <> 'string' or x #>> '{}' !~ '^[0-9a-f-]{36}$') then
      return jsonb_build_object('statut', 'invalide');
    end if;
    v_enfants := array(select distinct (x #>> '{}')::uuid
                         from jsonb_array_elements(p_evenement -> 'enfants_ids') x);
    if not prive.enfants_du_foyer(v_enfants, v_p.foyer_id) then
      return jsonb_build_object('statut', 'invalide');
    end if;
  end if;

  v_rappel := prive.siri_rappel_par_defaut(v_categorie, v_journee);

  insert into public.evenements (foyer_id, titre, categorie, pour_qui, enfants_ids,
                                 journee_entiere, date_debut, date_fin,
                                 heure_debut, heure_fin, rappel, cree_par)
  values (v_p.foyer_id, v_titre, v_categorie, v_pour, v_enfants,
          v_journee, v_jour, v_jour, v_debut, v_fin, v_rappel, v_p.user_id);

  update public.codes_siri set derniere_utilisation = now() where id = v_p.code_id;

  return jsonb_build_object(
    'statut', 'ok',
    'titre', v_titre,
    'categorie', v_categorie,
    'date', v_jour,
    'heure_debut', to_char(v_debut, 'HH24:MI'),
    'heure_fin', to_char(v_fin, 'HH24:MI'),
    'pour_qui', v_pour,
    'prenom', prive.siri_prenom(v_pour),
    'enfants', coalesce((select jsonb_agg(btrim(e.prenom) order by e.ordre, e.prenom)
                           from public.enfants e where e.id = any (v_enfants)), '[]'::jsonb),
    'rappel', v_rappel);
end;
$$;

revoke all on function public.siri_ajouter_evenement(text, jsonb) from public, anon, authenticated;
grant execute on function public.siri_ajouter_evenement(text, jsonb) to service_role;


-- -------------------------------------------------------------
-- 5) SIRI_PROGRAMME (réservée au serveur)
-- -------------------------------------------------------------
--  Le programme du jour de la personne à qui appartient le code,
--  avec les mêmes règles que le résumé du matin :
--   - événements qui commencent aujourd'hui et qui me concernent
--     (les miens et « Tous les deux »), répétitions comprises ;
--   - tâches à faire du jour et en retard (les miennes et « Tous les
--     deux »), les importantes d'abord.
--  Les notes et les lieux ne sont jamais renvoyés.
--    {"statut": "ok", "aujourdhui", "maintenant",
--     "evenements": [{"titre", "categorie", "heure_debut", "heure_fin"}…],
--     "taches_jour": [{"titre", "importante"}…],
--     "taches_retard": [{"titre", "importante", "echeance"}…]}
--  30 éléments au plus par liste (la fonction serveur n'en lit que
--  quelques-uns à voix haute).
-- -------------------------------------------------------------
create or replace function public.siri_programme(p_code text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_p     record;
  v_jour  date := prive.siri_aujourdhui();
  v_res   jsonb;
begin
  select * into v_p from prive.siri_proprietaire(p_code);
  if not found then
    return jsonb_build_object('statut', 'code_inconnu');
  end if;

  v_res := jsonb_build_object(
    'statut', 'ok',
    'aujourdhui', v_jour,
    'maintenant', to_char(now() at time zone 'Europe/Brussels', 'HH24:MI'),

    'evenements', coalesce((
      select jsonb_agg(jsonb_build_object(
               'titre', x.titre, 'categorie', x.categorie,
               'heure_debut', to_char(x.heure_debut, 'HH24:MI'),
               'heure_fin', to_char(x.heure_fin, 'HH24:MI'))
             order by x.heure_debut nulls first, x.titre)
      from (
        select e.titre, e.categorie, e.heure_debut, e.heure_fin
        from public.evenements e
        where e.foyer_id = v_p.foyer_id
          and (e.pour_qui is null or e.pour_qui = v_p.user_id)
          and prive.evenement_commence_le(e, v_jour)
        order by e.heure_debut nulls first, e.titre
        limit 30) x), '[]'::jsonb),

    'taches_jour', coalesce((
      select jsonb_agg(jsonb_build_object('titre', x.titre, 'importante', x.importante)
             order by x.importante desc, x.titre)
      from (
        select t.titre, t.importante
        from public.taches t
        where t.foyer_id = v_p.foyer_id
          and not t.fait
          and t.echeance = v_jour
          and (t.assigne_a is null or t.assigne_a = v_p.user_id)
        order by t.importante desc, t.titre
        limit 30) x), '[]'::jsonb),

    'taches_retard', coalesce((
      select jsonb_agg(jsonb_build_object('titre', x.titre, 'importante', x.importante,
                                          'echeance', x.echeance)
             order by x.importante desc, x.echeance, x.titre)
      from (
        select t.titre, t.importante, t.echeance
        from public.taches t
        where t.foyer_id = v_p.foyer_id
          and not t.fait
          and t.echeance < v_jour
          and (t.assigne_a is null or t.assigne_a = v_p.user_id)
        order by t.importante desc, t.echeance, t.titre
        limit 30) x), '[]'::jsonb));

  update public.codes_siri set derniere_utilisation = now() where id = v_p.code_id;

  return v_res;
end;
$$;

revoke all on function public.siri_programme(text) from public, anon, authenticated;
grant execute on function public.siri_programme(text) to service_role;


-- -------------------------------------------------------------
-- 6) Vérification (un seul tableau) : la colonne « ok » doit
--    être true sur chaque ligne.
-- -------------------------------------------------------------
select 'siri_contexte : réservée au serveur' as element,
       not has_function_privilege('anon', 'public.siri_contexte(text)', 'execute')
       and not has_function_privilege('authenticated', 'public.siri_contexte(text)', 'execute')
       and has_function_privilege('service_role', 'public.siri_contexte(text)', 'execute') as ok
union all
select 'siri_ajouter_tache : réservée au serveur',
       not has_function_privilege('anon', 'public.siri_ajouter_tache(text, jsonb)', 'execute')
       and not has_function_privilege('authenticated', 'public.siri_ajouter_tache(text, jsonb)', 'execute')
       and has_function_privilege('service_role', 'public.siri_ajouter_tache(text, jsonb)', 'execute')
union all
select 'siri_ajouter_evenement : réservée au serveur',
       not has_function_privilege('anon', 'public.siri_ajouter_evenement(text, jsonb)', 'execute')
       and not has_function_privilege('authenticated', 'public.siri_ajouter_evenement(text, jsonb)', 'execute')
       and has_function_privilege('service_role', 'public.siri_ajouter_evenement(text, jsonb)', 'execute')
union all
select 'siri_programme : réservée au serveur',
       not has_function_privilege('anon', 'public.siri_programme(text)', 'execute')
       and not has_function_privilege('authenticated', 'public.siri_programme(text)', 'execute')
       and has_function_privilege('service_role', 'public.siri_programme(text)', 'execute')
union all
select 'outils prive.siri_* : fermés aux visiteurs et à l''app',
       not has_function_privilege('anon', 'prive.siri_proprietaire(text)', 'execute')
       and not has_function_privilege('authenticated', 'prive.siri_proprietaire(text)', 'execute')
       and not has_function_privilege('authenticated', 'prive.siri_prenom(uuid)', 'execute')
union all
select 'code faux refusé partout',
       public.siri_contexte('0' || repeat('a', 63)) ->> 'statut' = 'code_inconnu'
       and public.siri_ajouter_tache('pas-un-code', '{"titre":"essai"}') ->> 'statut' = 'code_inconnu'
       and public.siri_ajouter_evenement('0' || repeat('a', 63),
             '{"titre":"essai","categorie":"divers","date":"2030-01-01"}') ->> 'statut' = 'code_inconnu'
       and public.siri_programme(null) ->> 'statut' = 'code_inconnu'
union all
select 'dates et heures : lecture sans erreur',
       prive.siri_date('2028-02-29') = date '2028-02-29'
       and prive.siri_date('2027-02-29') is null
       and prive.siri_date('demain') is null
       and prive.siri_heure('14:30') = time '14:30'
       and prive.siri_heure('25:00') is null
union all
select 'rappel proposé d''office (1 h : Rendez-vous, Sortie / fête)',
       prive.siri_rappel_par_defaut('rendez-vous', false) = '1h'
       and prive.siri_rappel_par_defaut('sortie', false) = '1h'
       and prive.siri_rappel_par_defaut('rendez-vous', true) is null
       and prive.siri_rappel_par_defaut('divers', false) is null
union all
select 'date du jour : ' || to_char(prive.siri_aujourdhui(), 'DD/MM/YYYY') || ' (Bruxelles)',
       prive.siri_aujourdhui() = (now() at time zone 'Europe/Brussels')::date
order by 1;
