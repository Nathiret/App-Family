-- =============================================================
--  ÉTAPE 5.6a — SIRI → COURSES : codes Siri et ajout d'articles
-- =============================================================
--  Où le coller : Supabase > SQL Editor > New query > coller > Run
--
--  Ce script ne contient AUCUNE donnée personnelle ni aucun code :
--  chaque code Siri est TIRÉ AU HASARD par la base, au moment où
--  on le crée dans l'app (Mon compte › 🎙️ Siri).
--  Il peut être relancé sans risque (rien n'est créé deux fois,
--  les codes existants sont gardés).
--
--  Il a besoin des scripts 01, 02 et 05 (déjà lancés).
--
--  Principe
--   - Le raccourci « Ajoute aux courses » de l'iPhone n'a ni e-mail
--     ni mot de passe : il envoie un CODE SECRET (64 caractères)
--     propre à ce téléphone, à la fonction serveur « siri-courses ».
--   - Cette fonction serveur appelle siri_ajouter (ci-dessous),
--     réservée au serveur : les articles sont ajoutés à la liste du
--     foyer, au nom de la personne à qui appartient le code.
--   - Un code se désactive ou se supprime à tout moment dans l'app :
--     le raccourci cesse aussitôt de fonctionner.
--
--  Ce que contient ce script
--   1) Les réglages (nombre maximum d'articles par phrase, de codes
--      par personne).
--   2) La table codes_siri (un code par téléphone).
--   3) Les règles de création : la base tire toujours le code
--      elle-même ; 10 codes au plus par personne.
--   4) Les droits et les règles RLS : chacun ne voit que SES codes.
--   5) siri_ajouter : ajoute les articles (réservée au serveur).
--   6) La vérification (un seul tableau).
-- =============================================================


-- -------------------------------------------------------------
-- 1) RÉGLAGES (modifiables : change le chiffre puis relance le
--    script)
-- -------------------------------------------------------------
-- Nombre maximum d'articles dans une seule phrase dite à Siri.
-- Au-delà, RIEN n'est ajouté et Siri demande d'en dire moins.
create or replace function prive.siri_articles_max()
returns integer language sql immutable set search_path = ''
as $$ select 10 $$;

-- Nombre maximum de codes Siri par personne (un par appareil).
create or replace function prive.siri_codes_max()
returns integer language sql immutable set search_path = ''
as $$ select 10 $$;

revoke all on function prive.siri_articles_max() from public, anon;
revoke all on function prive.siri_codes_max()    from public, anon;
grant execute on function prive.siri_codes_max() to authenticated;


-- -------------------------------------------------------------
-- 2) Table CODES_SIRI (un code par téléphone)
-- -------------------------------------------------------------
--  code                 : 64 caractères (0-9, a-f), tiré par la base.
--  nom                  : facultatif, ex. « iPhone de Charlotte ».
--  actif                : false = le raccourci ne fonctionne plus
--                         (le code est gardé, on peut le réactiver).
--  derniere_utilisation : rempli par siri_ajouter.
-- -------------------------------------------------------------
create table if not exists public.codes_siri (
  id                    uuid primary key default gen_random_uuid(),
  foyer_id              uuid not null default prive.mon_foyer()
                        references public.foyer (id) on delete cascade,
  user_id               uuid not null default auth.uid()
                        references public.membres (user_id) on delete cascade,
  code                  text not null unique check (code ~ '^[0-9a-f]{64}$'),
  nom                   text check (nom is null or char_length(nom) between 1 and 40),
  actif                 boolean not null default true,
  derniere_utilisation  timestamptz,
  cree_par              uuid default auth.uid() references auth.users (id) on delete set null,
  cree_le               timestamptz not null default now(),
  modifie_le            timestamptz not null default now()
);
alter table public.codes_siri enable row level security;
create index if not exists codes_siri_user_id_idx on public.codes_siri (user_id);

drop trigger if exists codes_siri_modifie_le on public.codes_siri;
create trigger codes_siri_modifie_le
  before update on public.codes_siri
  for each row execute function prive.maj_modifie_le();


-- -------------------------------------------------------------
-- 3) Règles de création et de modification
--    - À la création, la base choisit TOUJOURS elle-même le code
--      (l'app ne peut pas imposer un code facile à deviner), le
--      code est actif et jamais utilisé.
--    - 10 codes au plus par personne.
--    - Nom : espaces retirés autour ; vide = pas de nom.
-- -------------------------------------------------------------
create or replace function prive.codes_siri_avant_enregistrement()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.nom := nullif(btrim(coalesce(new.nom, '')), '');
  if tg_op = 'INSERT' then
    new.code := prive.nouveau_jeton();
    new.actif := true;
    new.derniere_utilisation := null;
    if (select count(*) from public.codes_siri c where c.user_id = new.user_id)
       >= prive.siri_codes_max() then
      raise exception 'Tu as déjà % codes Siri : supprimes-en un avant d''en créer un autre.',
        prive.siri_codes_max()
        using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function prive.codes_siri_avant_enregistrement() from public, anon, authenticated;

drop trigger if exists codes_siri_avant_enregistrement on public.codes_siri;
create trigger codes_siri_avant_enregistrement
  before insert or update on public.codes_siri
  for each row execute function prive.codes_siri_avant_enregistrement();


-- -------------------------------------------------------------
-- 4) Droits d'accès et règles RLS
--    Visiteur non connecté : rien.
--    Personne connectée : voir, créer et supprimer SES codes ;
--    modifier seulement le nom et « actif » (jamais le code).
-- -------------------------------------------------------------
revoke all on public.codes_siri from public, anon, authenticated;
grant select, insert, delete on public.codes_siri to authenticated;
grant update (nom, actif)    on public.codes_siri to authenticated;

drop policy if exists "codes_siri : ses propres codes" on public.codes_siri;
create policy "codes_siri : ses propres codes"
  on public.codes_siri
  for all
  to authenticated
  using (user_id = (select auth.uid()) and prive.est_membre(foyer_id))
  with check (user_id = (select auth.uid()) and prive.est_membre(foyer_id));


-- -------------------------------------------------------------
-- 5) SIRI_AJOUTER : ajoute des articles à la liste de courses
--    (réservée au serveur : appelée par la fonction « siri-courses »)
-- -------------------------------------------------------------
--  Reçoit : le code du téléphone et la liste des articles déjà
--  découpés par la fonction serveur, ex.
--    [{"nom": "lait", "quantite": "2 litres"}, {"nom": "œufs"}]
--
--  Renvoie un petit objet JSON lu par la fonction serveur :
--    {"statut": "ok", "ajoutes": [{nom, quantite, rayon}…],
--                     "deja": ["Pain"…]}
--    {"statut": "code_inconnu"}  code faux, désactivé ou supprimé
--    {"statut": "vide"}          aucun article
--    {"statut": "trop", "max": 10}
--    {"statut": "invalide"}      article trop long, etc.
--  Dans tous les cas autres que « ok », RIEN n'est ajouté.
--
--  Pour chaque article :
--   - déjà sur la liste (non coché, même nom sans tenir compte des
--     majuscules) → pas ajouté, signalé dans « deja » ;
--   - dit deux fois dans la même phrase → ajouté une seule fois ;
--   - déjà acheté par le passé → même orthographe et même rayon
--     que la dernière fois (mémoire des achats) ;
--   - sinon → première lettre en majuscule, rayon « Divers ».
--  L'article est ajouté au nom de la personne à qui appartient le
--  code (« par … » dans la liste) et apparaît en direct sur l'autre
--  téléphone.
-- -------------------------------------------------------------
create or replace function public.siri_ajouter(p_code text, p_articles jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_code      public.codes_siri%rowtype;
  v_max       integer := prive.siri_articles_max();
  v_article   jsonb;
  v_nom       text;
  v_quantite  text;
  v_cle       text;
  v_cles      text[] := '{}';
  v_present   text;
  v_freq_nom  text;
  v_rayon     text;
  v_ajoutes   jsonb := '[]'::jsonb;
  v_deja      jsonb := '[]'::jsonb;
begin
  -- Code mal formé, inconnu, désactivé, ou personne plus membre du
  -- foyer : rien.
  if p_code is null or p_code !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('statut', 'code_inconnu');
  end if;
  select c.* into v_code
    from public.codes_siri c
    join public.membres m on m.user_id = c.user_id and m.foyer_id = c.foyer_id
   where c.code = p_code
     and c.actif;
  if not found then
    return jsonb_build_object('statut', 'code_inconnu');
  end if;

  -- Liste des articles : contrôlée EN ENTIER avant d'ajouter quoi
  -- que ce soit (tout ou rien).
  if p_articles is null or jsonb_typeof(p_articles) <> 'array'
     or jsonb_array_length(p_articles) = 0 then
    return jsonb_build_object('statut', 'vide');
  end if;
  if jsonb_array_length(p_articles) > v_max then
    return jsonb_build_object('statut', 'trop', 'max', v_max);
  end if;
  for v_article in select e from jsonb_array_elements(p_articles) e loop
    if jsonb_typeof(v_article) <> 'object'
       or jsonb_typeof(v_article -> 'nom') is distinct from 'string'
       or (v_article ? 'quantite'
           and jsonb_typeof(v_article -> 'quantite') not in ('string', 'null')) then
      return jsonb_build_object('statut', 'invalide');
    end if;
    v_nom := btrim(v_article ->> 'nom');
    v_quantite := nullif(btrim(coalesce(v_article ->> 'quantite', '')), '');
    if char_length(v_nom) not between 1 and 80
       or coalesce(char_length(v_quantite), 0) > 40 then
      return jsonb_build_object('statut', 'invalide');
    end if;
  end loop;

  -- Un seul ajout à la fois par foyer (deux téléphones qui ajoutent
  -- « lait » à la même seconde → un seul « lait »).
  perform pg_advisory_xact_lock(hashtextextended('siri:' || v_code.foyer_id::text, 0));

  for v_article in select e from jsonb_array_elements(p_articles) e loop
    v_nom := btrim(v_article ->> 'nom');
    v_quantite := nullif(btrim(coalesce(v_article ->> 'quantite', '')), '');
    v_cle := lower(v_nom);

    -- Dit deux fois dans la même phrase : une seule fois.
    if v_cle = any (v_cles) then
      continue;
    end if;
    v_cles := v_cles || v_cle;

    -- Déjà sur la liste (pas encore dans le panier) : on le signale.
    select a.nom into v_present
      from public.articles_courses a
     where a.foyer_id = v_code.foyer_id
       and not a.coche
       and lower(btrim(a.nom)) = v_cle
     limit 1;
    if found then
      v_deja := v_deja || to_jsonb(btrim(v_present));
      continue;
    end if;

    -- Mémoire des achats : orthographe et rayon de la dernière fois.
    select f.nom, f.rayon into v_freq_nom, v_rayon
      from public.articles_frequents f
     where f.foyer_id = v_code.foyer_id
       and f.nom_cle = v_cle;
    if found then
      v_nom := btrim(v_freq_nom);
    else
      v_nom := upper(left(v_nom, 1)) || substr(v_nom, 2);
      v_rayon := 'divers';
    end if;

    insert into public.articles_courses (foyer_id, nom, quantite, rayon, cree_par)
    values (v_code.foyer_id, v_nom, v_quantite, v_rayon, v_code.user_id);

    v_ajoutes := v_ajoutes || jsonb_build_object(
      'nom', v_nom, 'quantite', v_quantite, 'rayon', v_rayon);
  end loop;

  update public.codes_siri
     set derniere_utilisation = now()
   where id = v_code.id;

  return jsonb_build_object('statut', 'ok', 'ajoutes', v_ajoutes, 'deja', v_deja);
end;
$$;

revoke all on function public.siri_ajouter(text, jsonb) from public, anon, authenticated;
grant execute on function public.siri_ajouter(text, jsonb) to service_role;


-- -------------------------------------------------------------
-- 6) Vérification (un seul tableau) : la colonne « ok » doit
--    être true sur chaque ligne.
-- -------------------------------------------------------------
select 'codes_siri : protégée (RLS)' as element,
       (select c.relrowsecurity from pg_class c
         where c.oid = 'public.codes_siri'::regclass) as ok
union all
select 'codes_siri : aucun accès visiteur',
       not has_table_privilege('anon', 'public.codes_siri', 'select')
       and not has_table_privilege('anon', 'public.codes_siri', 'insert')
       and not has_table_privilege('anon', 'public.codes_siri', 'update')
       and not has_table_privilege('anon', 'public.codes_siri', 'delete')
union all
select 'codes_siri : voir, créer, supprimer',
       has_table_privilege('authenticated', 'public.codes_siri', 'select')
       and has_table_privilege('authenticated', 'public.codes_siri', 'insert')
       and has_table_privilege('authenticated', 'public.codes_siri', 'delete')
union all
select 'codes_siri : seuls le nom et « actif » se modifient',
       has_column_privilege('authenticated', 'public.codes_siri', 'nom', 'update')
       and has_column_privilege('authenticated', 'public.codes_siri', 'actif', 'update')
       and not has_column_privilege('authenticated', 'public.codes_siri', 'code', 'update')
       and not has_column_privilege('authenticated', 'public.codes_siri', 'user_id', 'update')
       and not has_column_privilege('authenticated', 'public.codes_siri', 'foyer_id', 'update')
       and not has_column_privilege('authenticated', 'public.codes_siri', 'derniere_utilisation', 'update')
union all
select 'codes_siri : code tiré par la base à la création',
       exists (select 1 from pg_trigger
                where tgname = 'codes_siri_avant_enregistrement'
                  and tgrelid = 'public.codes_siri'::regclass and not tgisinternal)
union all
select 'codes tirés au hasard (64 caractères, tous différents)',
       (select bool_and(j ~ '^[0-9a-f]{64}$') and count(distinct j) = 3
          from (select prive.nouveau_jeton() as j from generate_series(1, 3)) s)
union all
select 'réglages : ' || prive.siri_articles_max() || ' articles par phrase, '
       || prive.siri_codes_max() || ' codes par personne',
       prive.siri_articles_max() between 1 and 50 and prive.siri_codes_max() between 1 and 50
union all
select 'siri_ajouter : réservée au serveur',
       not has_function_privilege('anon', 'public.siri_ajouter(text, jsonb)', 'execute')
       and not has_function_privilege('authenticated', 'public.siri_ajouter(text, jsonb)', 'execute')
       and has_function_privilege('service_role', 'public.siri_ajouter(text, jsonb)', 'execute')
union all
select 'siri_ajouter : code faux refusé',
       public.siri_ajouter('0' || repeat('a', 63), '[{"nom":"essai"}]') ->> 'statut' = 'code_inconnu'
       and public.siri_ajouter('pas-un-code', '[{"nom":"essai"}]') ->> 'statut' = 'code_inconnu'
order by 1;
