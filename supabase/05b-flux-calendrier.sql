-- =============================================================
--  ÉTAPE 5.3 — FLUX DU CALENDRIER POUR L'IPHONE (Apple Calendrier)
-- =============================================================
--  Où le coller : Supabase > SQL Editor > New query > coller > Run
--
--  Ce script ne contient AUCUNE donnée personnelle : il crée
--  seulement des fonctions et leurs droits.
--  Il peut être relancé sans risque (les données sont gardées).
--
--  Il a besoin du script 05-calendrier.sql (déjà lancé en 5.1).
--
--  Principe :
--   - Chaque personne a une adresse secrète (table flux_calendrier).
--   - L'iPhone s'abonne à cette adresse et la relit tout seul de
--     temps en temps. La petite fonction serveur « calendrier-ics »
--     reçoit la demande et appelle la fonction ci-dessous, qui
--     fabrique le calendrier (format .ics) avec TOUS les événements
--     du foyer, et note l'heure de la « dernière lecture ».
--   - Cette fonction est réservée au serveur (rôle service_role) :
--     ni un visiteur, ni une personne connectée ne peut l'appeler.
--
--  Règles des répétitions : identiques à l'écran Calendrier
--  (modules/calendrier/module.js, fonction occurrences()) :
--   - chaque semaine : même jour de la semaine ;
--   - chaque mois le 31 : seulement les mois qui ont un 31 ;
--   - chaque année le 29 février : seulement les années bissextiles ;
--   - « jusqu'au » : la dernière fois commence au plus tard ce jour-là.
--
--  Pas d'alarme dans le flux : les rappels viendront des alertes
--  de l'app (étape 5.5), sans doublon.
--  Les événements ponctuels terminés depuis plus d'un an ne sont
--  pas envoyés (les événements répétés, eux, toujours).
-- =============================================================


-- -------------------------------------------------------------
-- 1) Réglages du flux
-- -------------------------------------------------------------
--  Nom du calendrier sur l'iPhone (modifiable aussi sur l'iPhone)
--  et icônes des catégories (les MÊMES que la liste CATEGORIES
--  en haut de modules/calendrier/module.js : si tu changes une
--  icône là-bas, change-la aussi ici puis relance ce script).
-- -------------------------------------------------------------
create or replace function prive.ics_nom_calendrier()
returns text
language sql
immutable
set search_path = ''
as $$
  select 'Piret Boomer Family';
$$;

create or replace function prive.ics_icone(p_categorie text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_categorie
    when 'rendez-vous'  then '🩺'
    when 'anniversaire' then '🎂'
    when 'echeance'     then '📌'
    when 'vacances'     then '🏖️'
    when 'sortie'       then '🎉'
    when 'enfants'      then '👶'
    else '📦'                       -- divers (et catégorie inconnue)
  end;
$$;

-- Catégories où « Concerne : (enfants) » est proposé dans l'app.
create or replace function prive.ics_categorie_enfants(p_categorie text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_categorie in ('rendez-vous', 'enfants');
$$;


-- -------------------------------------------------------------
-- 2) Petits outils du format .ics
-- -------------------------------------------------------------
-- Texte libre : les caractères \ ; , et les retours à la ligne
-- doivent être « protégés » dans un fichier .ics.
create or replace function prive.ics_texte(p_texte text)
returns text
language sql
immutable
set search_path = ''
as $$
  select replace(replace(replace(replace(
           replace(replace(coalesce(p_texte, ''), E'\\', E'\\\\'),
           ';', E'\\;'),
           ',', E'\\,'),
           E'\r\n', E'\\n'),
           E'\r', E'\\n'),
           E'\n', E'\\n');
$$;

-- Une ligne du fichier : au-delà de 75 octets, elle est coupée
-- (retour à la ligne + espace), sans jamais couper une lettre
-- accentuée ou un emoji en deux. Se termine par CRLF.
create or replace function prive.ics_ligne(p_ligne text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  resultat  text := '';
  morceau   text := '';
  taille    integer := 0;
  c         text;
  n         integer;
begin
  if octet_length(p_ligne) <= 75 then
    return p_ligne || E'\r\n';
  end if;
  foreach c in array regexp_split_to_array(p_ligne, '') loop
    n := octet_length(c);
    if taille + n > 75 then
      resultat := resultat || morceau || E'\r\n';
      morceau := ' ';        -- la ligne suivante commence par une espace
      taille := 1;
    end if;
    morceau := morceau || c;
    taille := taille + n;
  end loop;
  return resultat || morceau || E'\r\n';
end;
$$;

-- « Margot », « Margot et Apolline », « A, B et C »
create or replace function prive.ics_noms(p_noms text[])
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when coalesce(cardinality(p_noms), 0) = 0 then null
    when cardinality(p_noms) = 1 then p_noms[1]
    else array_to_string(p_noms[1:cardinality(p_noms) - 1], ', ')
         || ' et ' || p_noms[cardinality(p_noms)]
  end;
$$;

revoke all on function prive.ics_nom_calendrier()          from public, anon, authenticated;
revoke all on function prive.ics_icone(text)               from public, anon, authenticated;
revoke all on function prive.ics_categorie_enfants(text)   from public, anon, authenticated;
revoke all on function prive.ics_texte(text)               from public, anon, authenticated;
revoke all on function prive.ics_ligne(text)               from public, anon, authenticated;
revoke all on function prive.ics_noms(text[])              from public, anon, authenticated;


-- -------------------------------------------------------------
-- 3) Fabrication du calendrier à partir de l'adresse secrète
-- -------------------------------------------------------------
--  Renvoie le texte du calendrier (.ics), ou NULL si l'adresse
--  est inconnue (ou a été changée).
--  Heures : celles de Bruxelles (fuseau Europe/Brussels).
--  Journée entière : la date de fin envoyée est le lendemain du
--  dernier jour (règle du format .ics).
--  Avec une heure de début mais sans heure de fin : 1 heure sur
--  un seul jour (sans dépasser minuit) ; sur plusieurs jours,
--  jusqu'à la fin du dernier jour.
-- -------------------------------------------------------------
create or replace function public.flux_calendrier_ics(p_jeton text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_flux        public.flux_calendrier%rowtype;
  v_aujourdhui  date := (now() at time zone 'Europe/Brussels')::date;
  v_entete      text;
  v_evenements  text;
begin
  -- Adresse mal formée ou inconnue : rien.
  if p_jeton is null or p_jeton !~ '^[0-9a-f]{64}$' then
    return null;
  end if;
  select * into v_flux from public.flux_calendrier where jeton = p_jeton;
  if not found then
    return null;
  end if;

  -- « Dernière lecture par l'iPhone »
  update public.flux_calendrier set dernier_acces = now() where id = v_flux.id;

  v_entete :=
       prive.ics_ligne('BEGIN:VCALENDAR')
    || prive.ics_ligne('VERSION:2.0')
    || prive.ics_ligne('PRODID:-//App-Family//Calendrier//FR')
    || prive.ics_ligne('CALSCALE:GREGORIAN')
    || prive.ics_ligne('METHOD:PUBLISH')
    || prive.ics_ligne('X-WR-CALNAME:' || prive.ics_texte(prive.ics_nom_calendrier()))
    || prive.ics_ligne('X-WR-TIMEZONE:Europe/Brussels')
    || prive.ics_ligne('REFRESH-INTERVAL;VALUE=DURATION:PT15M')
    || prive.ics_ligne('X-PUBLISHED-TTL:PT15M')
    -- Fuseau de Bruxelles (heure d'été : dernier dimanche de mars
    -- → dernier dimanche d'octobre).
    || prive.ics_ligne('BEGIN:VTIMEZONE')
    || prive.ics_ligne('TZID:Europe/Brussels')
    || prive.ics_ligne('BEGIN:DAYLIGHT')
    || prive.ics_ligne('TZOFFSETFROM:+0100')
    || prive.ics_ligne('TZOFFSETTO:+0200')
    || prive.ics_ligne('TZNAME:CEST')
    || prive.ics_ligne('DTSTART:19700329T020000')
    || prive.ics_ligne('RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU')
    || prive.ics_ligne('END:DAYLIGHT')
    || prive.ics_ligne('BEGIN:STANDARD')
    || prive.ics_ligne('TZOFFSETFROM:+0200')
    || prive.ics_ligne('TZOFFSETTO:+0100')
    || prive.ics_ligne('TZNAME:CET')
    || prive.ics_ligne('DTSTART:19701025T030000')
    || prive.ics_ligne('RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU')
    || prive.ics_ligne('END:STANDARD')
    || prive.ics_ligne('END:VTIMEZONE');

  select coalesce(string_agg(
           prive.ics_ligne('BEGIN:VEVENT')
        || prive.ics_ligne('UID:' || e.id || '@app-family')
        || prive.ics_ligne('DTSTAMP:' || to_char(e.modifie_le at time zone 'UTC', 'YYYYMMDD"T"HH24MISS"Z"'))
        || prive.ics_ligne('CREATED:' || to_char(e.cree_le at time zone 'UTC', 'YYYYMMDD"T"HH24MISS"Z"'))
        || prive.ics_ligne('LAST-MODIFIED:' || to_char(e.modifie_le at time zone 'UTC', 'YYYYMMDD"T"HH24MISS"Z"'))
        || case when e.journee_entiere then
                prive.ics_ligne('DTSTART;VALUE=DATE:' || to_char(e.date_debut, 'YYYYMMDD'))
             || prive.ics_ligne('DTEND;VALUE=DATE:' || to_char(e.date_fin + 1, 'YYYYMMDD'))
           else
                prive.ics_ligne('DTSTART;TZID=Europe/Brussels:' || to_char(e.date_debut + e.heure_debut, 'YYYYMMDD"T"HH24MISS'))
             || prive.ics_ligne('DTEND;TZID=Europe/Brussels:' || to_char(
                  case
                    when e.heure_fin is not null      then e.date_fin + e.heure_fin
                    -- 1 heure, sans dépasser minuit (comme dans l'app)
                    when e.date_fin = e.date_debut    then least(e.date_debut + e.heure_debut + interval '1 hour',
                                                                 (e.date_debut + 1)::timestamp)
                    else (e.date_fin + 1)::timestamp
                  end, 'YYYYMMDD"T"HH24MISS'))
           end
        || case when e.repetition is null then '' else prive.ics_ligne(
                'RRULE:FREQ=' || case e.repetition when 'semaine' then 'WEEKLY'
                                                   when 'mois'    then 'MONTHLY'
                                                   else 'YEARLY' end
             || case e.repetition
                  when 'mois'  then ';BYMONTHDAY=' || extract(day from e.date_debut)::int
                  when 'annee' then ';BYMONTH=' || extract(month from e.date_debut)::int
                                 || ';BYMONTHDAY=' || extract(day from e.date_debut)::int
                  else '' end
             || case
                  when e.repetition_fin is null then ''
                  when e.journee_entiere then ';UNTIL=' || to_char(e.repetition_fin, 'YYYYMMDD')
                  -- Fin de ce jour-là à Bruxelles, écrite en heure universelle.
                  else ';UNTIL=' || to_char(
                         (((e.repetition_fin + 1)::timestamp at time zone 'Europe/Brussels') at time zone 'UTC')
                           - interval '1 second', 'YYYYMMDD"T"HH24MISS"Z"')
                end)
           end
        || prive.ics_ligne('SUMMARY:' || prive.ics_texte(prive.ics_icone(e.categorie) || ' ' || e.titre))
        || case when btrim(e.lieu) = '' then ''
                else prive.ics_ligne('LOCATION:' || prive.ics_texte(btrim(e.lieu))) end
        || case when d.texte is null then ''
                else prive.ics_ligne('DESCRIPTION:' || prive.ics_texte(d.texte)) end
        || prive.ics_ligne('END:VEVENT'),
         '' order by e.date_debut, e.heure_debut nulls first, e.titre), '')
    into v_evenements
  from public.evenements e
  -- Texte des notes Apple : Pour qui, Concerne, année de naissance,
  -- puis les notes de l'app (après une ligne vide).
  cross join lateral (
    select nullif(concat_ws(E'\n\n',
             nullif(concat_ws(E'\n',
               'Pour : ' || (select m.prenom_affiche from public.membres m
                              where m.user_id = e.pour_qui and m.foyer_id = e.foyer_id),
               case when prive.ics_categorie_enfants(e.categorie) then
                 'Concerne : ' || prive.ics_noms(array(
                   select en.prenom from public.enfants en
                   where en.id = any (e.enfants_ids) and en.foyer_id = e.foyer_id
                   order by en.ordre, en.prenom))
               end,
               case when e.categorie = 'anniversaire' and e.annee_naissance is not null then
                 'Année de naissance : ' || e.annee_naissance
               end), ''),
             nullif(btrim(e.notes), '')), '') as texte
  ) d
  where e.foyer_id = v_flux.foyer_id
    and (e.repetition is not null or e.date_fin >= v_aujourdhui - 365);

  return v_entete || v_evenements || prive.ics_ligne('END:VCALENDAR');
end;
$$;


-- -------------------------------------------------------------
-- 4) Droits : réservée au serveur (service_role)
-- -------------------------------------------------------------
revoke all on function public.flux_calendrier_ics(text) from public, anon, authenticated;
grant execute on function public.flux_calendrier_ics(text) to service_role;


-- -------------------------------------------------------------
-- 5) Vérification (un seul tableau) : la colonne « ok » doit
--    être true sur chaque ligne.
-- -------------------------------------------------------------
select 'flux_calendrier_ics : réservée au serveur' as element,
       (not has_function_privilege('anon', 'public.flux_calendrier_ics(text)', 'execute')
        and not has_function_privilege('authenticated', 'public.flux_calendrier_ics(text)', 'execute')
        and has_function_privilege('service_role', 'public.flux_calendrier_ics(text)', 'execute')) as ok
union all
select 'flux_calendrier_ics : adresse inconnue refusée',
       public.flux_calendrier_ics(repeat('0', 64)) is null
       and public.flux_calendrier_ics('pas-une-adresse') is null
union all
select 'ics : caractères spéciaux protégés',
       prive.ics_texte(E'a,b;c\\d\ne') = E'a\\,b\\;c\\\\d\\ne'
union all
select 'ics : lignes coupées à 75 octets',
       (select bool_and(octet_length(l) <= 75)
              and replace(t.coupe, E'\r\n ', '') = t.ligne || E'\r\n'
          from (select 'DESCRIPTION:' || repeat('Été 🏖️ à Knokke, crèche ; ', 20) as ligne) s
          cross join lateral (select s.ligne, prive.ics_ligne(s.ligne) as coupe) t
          cross join lateral unnest(string_to_array(rtrim(t.coupe, E'\r\n'), E'\r\n')) as l
         group by t.coupe, t.ligne)
union all
select 'ics : noms des enfants',
       prive.ics_noms(array['A']) = 'A'
       and prive.ics_noms(array['A', 'B']) = 'A et B'
       and prive.ics_noms(array['A', 'B', 'C']) = 'A, B et C'
       and prive.ics_noms(array[]::text[]) is null
order by 1;
