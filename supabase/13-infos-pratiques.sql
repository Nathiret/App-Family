-- =============================================================
--  ÉTAPE 7.2a — INFOS PRATIQUES : tables « contacts », « infos »,
--  « documents » et stockage privé « documents »
-- =============================================================
--  Où le coller : Supabase > SQL Editor > New query > coller > Run
--
--  Ce script ne contient AUCUNE donnée personnelle : il crée
--  seulement la structure et les règles de sécurité. Il peut être
--  relancé sans risque (il ne recrée pas ce qui existe, les
--  données sont gardées).
--
--  Il a besoin du script 01-noyau.sql (déjà lancé). Il ne touche
--  à aucune table existante, ni aux alertes.
--
--  Trois tables et un espace de stockage :
--   - contacts  : médecin, crèche, artisans, urgences…
--   - infos     : mémos (texte libre) et fiches Wi-Fi.
--   - documents : la liste des fichiers (PDF et photos) rangés
--                 dans le stockage privé « documents ».
--   - documents : stockage PRIVÉ des fichiers (10 Mo max par
--                 fichier, PDF et JPEG seulement). Il servira
--                 aussi au Carnet de maison (étape 7.3).
--
--  JAMAIS dans ces tables (rappelé dans l'app) : codes d'alarme
--  ou de digicode, pièces d'identité, IBAN et codes bancaires.
--
--  Les catégories (noms, icônes) sont écrites dans
--  modules/infos/module.js : la base ne garde que leur
--  identifiant court (ex. 'sante', 'artisans').
-- =============================================================


-- -------------------------------------------------------------
-- 1) Table CONTACTS
-- -------------------------------------------------------------
--  nom         : ex. « Dr Martin », « Crèche Les Lutins ».
--  categorie   : identifiant court (sante, enfants, artisans,
--                administratif, urgences, divers).
--  telephone1  : numéro principal (chiffres, espaces, + . / - ( )).
--  libelle1    : petite étiquette facultative (ex. « Cabinet »).
--  telephone2  : second numéro facultatif, avec libelle2.
--  email       : facultatif.
--  adresse     : facultative (« Nom · rue n°, code ville », comme
--                le lieu du calendrier).
--  notes       : facultatives.
--  favori      : affiché en haut de la liste.
-- -------------------------------------------------------------
create table if not exists public.contacts (
  id           uuid primary key default gen_random_uuid(),
  foyer_id     uuid not null default prive.mon_foyer()
               references public.foyer (id) on delete cascade,
  nom          text not null check (char_length(btrim(nom)) between 1 and 80),
  categorie    text not null default 'divers' check (categorie ~ '^[a-z0-9-]{1,40}$'),
  telephone1   text not null default '' check (telephone1 ~ '^[0-9+ ().\/-]{0,30}$'),
  libelle1     text not null default '' check (char_length(libelle1) <= 20),
  telephone2   text not null default '' check (telephone2 ~ '^[0-9+ ().\/-]{0,30}$'),
  libelle2     text not null default '' check (char_length(libelle2) <= 20),
  email        text not null default ''
               check (email = '' or (char_length(email) <= 254
                                     and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')),
  adresse      text not null default '' check (char_length(adresse) <= 200),
  notes        text not null default '' check (char_length(notes) <= 2000),
  favori       boolean not null default false,
  cree_par     uuid default auth.uid() references auth.users (id) on delete set null,
  cree_le      timestamptz not null default now(),
  modifie_le   timestamptz not null default now()
);
alter table public.contacts enable row level security;
create index if not exists contacts_foyer_id_idx on public.contacts (foyer_id);

drop trigger if exists contacts_modifie_le on public.contacts;
create trigger contacts_modifie_le
  before update on public.contacts
  for each row execute function prive.maj_modifie_le();


-- -------------------------------------------------------------
-- 2) Table INFOS (mémos et fiches Wi-Fi)
-- -------------------------------------------------------------
--  genre              : 'memo' (texte libre) ou 'wifi'.
--  titre              : ex. « Poubelles », « Wi-Fi maison ».
--  texte              : le mémo, ou une note pour le Wi-Fi.
--  categorie          : identifiant court (maison, enfants,
--                       administratif, sante, voiture, divers).
--  epingle            : affiché en haut de la liste.
--  wifi_reseau        : nom du réseau (32 octets max, règle du Wi-Fi).
--  wifi_mot_de_passe  : mot de passe du Wi-Fi (masqué dans l'app).
--  wifi_securite      : 'WPA' (le plus courant), 'WEP' ou 'nopass'
--                       (réseau ouvert) — sert au QR code.
--  wifi_cache         : réseau masqué (ne s'affiche pas tout seul
--                       dans la liste de l'iPhone) — sert au QR code.
--
--  Un mémo n'a pas de champs Wi-Fi. Une fiche Wi-Fi a toujours un
--  nom de réseau ; en WPA, le mot de passe fait 8 à 64 caractères ;
--  un réseau ouvert n'a pas de mot de passe.
-- -------------------------------------------------------------
create table if not exists public.infos (
  id                 uuid primary key default gen_random_uuid(),
  foyer_id           uuid not null default prive.mon_foyer()
                     references public.foyer (id) on delete cascade,
  genre              text not null default 'memo' check (genre in ('memo', 'wifi')),
  titre              text not null check (char_length(btrim(titre)) between 1 and 80),
  texte              text not null default '' check (char_length(texte) <= 5000),
  categorie          text not null default 'divers' check (categorie ~ '^[a-z0-9-]{1,40}$'),
  epingle            boolean not null default false,
  wifi_reseau        text not null default '' check (octet_length(wifi_reseau) <= 32),
  wifi_mot_de_passe  text not null default '' check (char_length(wifi_mot_de_passe) <= 64),
  wifi_securite      text not null default 'WPA' check (wifi_securite in ('WPA', 'WEP', 'nopass')),
  wifi_cache         boolean not null default false,
  cree_par           uuid default auth.uid() references auth.users (id) on delete set null,
  cree_le            timestamptz not null default now(),
  modifie_le         timestamptz not null default now(),

  constraint infos_memo_sans_wifi check (
    genre <> 'memo'
    or (wifi_reseau = '' and wifi_mot_de_passe = '')
  ),
  constraint infos_wifi_complet check (
    genre <> 'wifi'
    or (wifi_reseau <> ''
        and case wifi_securite
              when 'nopass' then wifi_mot_de_passe = ''
              when 'WPA'    then char_length(wifi_mot_de_passe) between 8 and 64
              else               char_length(wifi_mot_de_passe) between 1 and 64
            end)
  )
);
alter table public.infos enable row level security;
create index if not exists infos_foyer_id_idx on public.infos (foyer_id);

drop trigger if exists infos_modifie_le on public.infos;
create trigger infos_modifie_le
  before update on public.infos
  for each row execute function prive.maj_modifie_le();


-- -------------------------------------------------------------
-- 3) Table DOCUMENTS (la liste des fichiers)
-- -------------------------------------------------------------
--  titre          : ex. « Contrat d'assurance habitation ».
--  categorie      : identifiant court (assurances, contrats,
--                   maison, voiture, enfants, factures, divers).
--  chemin         : emplacement du fichier dans le stockage
--                   « documents » : <foyer>/<numéro>.pdf ou .jpg.
--                   Toujours dans le dossier de SON foyer.
--  vignette       : petite image (photos seulement) :
--                   <foyer>/<numéro>-vignette.jpg.
--  type           : 'pdf' ou 'image' (doit suivre l'extension).
--  taille         : poids du fichier en octets (10 Mo max).
--  date_document  : facultative (date de la facture, du contrat…).
--  notes          : facultatives.
--
--  Après l'ajout, seuls titre, catégorie, date et notes se
--  modifient : le fichier lui-même ne change jamais (pour le
--  remplacer, on en ajoute un autre).
-- -------------------------------------------------------------
create table if not exists public.documents (
  id             uuid primary key default gen_random_uuid(),
  foyer_id       uuid not null default prive.mon_foyer()
                 references public.foyer (id) on delete cascade,
  titre          text not null check (char_length(btrim(titre)) between 1 and 120),
  categorie      text not null default 'divers' check (categorie ~ '^[a-z0-9-]{1,40}$'),
  chemin         text not null unique
                 check (chemin ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(pdf|jpg)$'),
  vignette       text unique
                 check (vignette ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}-vignette\.jpg$'),
  type           text not null check (type in ('pdf', 'image')),
  taille         integer not null check (taille between 1 and 10485760),
  date_document  date check (date_document between '1900-01-01' and '2100-12-31'),
  notes          text not null default '' check (char_length(notes) <= 2000),
  cree_par       uuid default auth.uid() references auth.users (id) on delete set null,
  cree_le        timestamptz not null default now(),
  modifie_le     timestamptz not null default now(),

  -- Le fichier (et sa vignette) sont dans le dossier du foyer.
  constraint documents_chemin_du_foyer check (
    split_part(chemin, '/', 1) = foyer_id::text
    and (vignette is null or split_part(vignette, '/', 1) = foyer_id::text)
  ),
  -- PDF = .pdf sans vignette ; photo = .jpg (vignette facultative).
  constraint documents_type_coherent check (
    (type = 'pdf'   and chemin like '%.pdf' and vignette is null)
    or (type = 'image' and chemin like '%.jpg')
  )
);
alter table public.documents enable row level security;
create index if not exists documents_foyer_id_idx on public.documents (foyer_id);

drop trigger if exists documents_modifie_le on public.documents;
create trigger documents_modifie_le
  before update on public.documents
  for each row execute function prive.maj_modifie_le();


-- -------------------------------------------------------------
-- 4) Nettoyage avant chaque enregistrement
--    Textes sans espaces autour.
-- -------------------------------------------------------------
create or replace function prive.infos_pratiques_nettoyer()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_table_name = 'contacts' then
    new.nom        := btrim(new.nom);
    new.telephone1 := btrim(new.telephone1);
    new.libelle1   := btrim(new.libelle1);
    new.telephone2 := btrim(new.telephone2);
    new.libelle2   := btrim(new.libelle2);
    new.email      := lower(btrim(new.email));
    new.adresse    := btrim(new.adresse);
    new.notes      := btrim(new.notes);
  elsif tg_table_name = 'infos' then
    new.titre       := btrim(new.titre);
    new.texte       := btrim(new.texte);
    new.wifi_reseau := btrim(new.wifi_reseau);
    -- Le mot de passe Wi-Fi est gardé tel quel (une espace peut
    -- en faire partie).
  elsif tg_table_name = 'documents' then
    new.titre := btrim(new.titre);
    new.notes := btrim(new.notes);
  end if;
  return new;
end;
$$;

drop trigger if exists contacts_nettoyer on public.contacts;
create trigger contacts_nettoyer
  before insert or update on public.contacts
  for each row execute function prive.infos_pratiques_nettoyer();

drop trigger if exists infos_nettoyer on public.infos;
create trigger infos_nettoyer
  before insert or update on public.infos
  for each row execute function prive.infos_pratiques_nettoyer();

drop trigger if exists documents_nettoyer on public.documents;
create trigger documents_nettoyer
  before insert or update on public.documents
  for each row execute function prive.infos_pratiques_nettoyer();


-- -------------------------------------------------------------
-- 5) Droits d'accès aux tables
--    Visiteur non connecté : rien. Personne connectée : limité à
--    son foyer par la RLS. Documents : seuls titre, catégorie,
--    date et notes se modifient.
-- -------------------------------------------------------------
revoke all on public.contacts  from public, anon, authenticated;
revoke all on public.infos     from public, anon, authenticated;
revoke all on public.documents from public, anon, authenticated;

grant select, insert, update, delete on public.contacts to authenticated;
grant select, insert, update, delete on public.infos    to authenticated;
grant select, insert, delete         on public.documents to authenticated;
grant update (titre, categorie, date_document, notes) on public.documents to authenticated;


-- -------------------------------------------------------------
-- 6) Règles RLS (qui voit quelles lignes)
-- -------------------------------------------------------------
drop policy if exists "contacts : accès réservé au foyer" on public.contacts;
create policy "contacts : accès réservé au foyer"
  on public.contacts
  for all
  to authenticated
  using (prive.est_membre(foyer_id))
  with check (prive.est_membre(foyer_id));

drop policy if exists "infos : accès réservé au foyer" on public.infos;
create policy "infos : accès réservé au foyer"
  on public.infos
  for all
  to authenticated
  using (prive.est_membre(foyer_id))
  with check (prive.est_membre(foyer_id));

drop policy if exists "documents : accès réservé au foyer" on public.documents;
create policy "documents : accès réservé au foyer"
  on public.documents
  for all
  to authenticated
  using (prive.est_membre(foyer_id))
  with check (prive.est_membre(foyer_id));


-- -------------------------------------------------------------
-- 7) Synchronisation en direct (Realtime) des trois listes
-- -------------------------------------------------------------
do $$
declare
  v_table text;
begin
  foreach v_table in array array['contacts', 'infos', 'documents'] loop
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
-- 8) Stockage PRIVÉ « documents »
--    - « public = false » : aucun fichier n'est visible par une
--      simple adresse ; l'app demande un lien temporaire de
--      quelques minutes au moment de l'ouvrir.
--    - Chaque fichier est rangé dans un dossier au nom du foyer
--      (<foyer>/<numéro>.pdf) : les règles ci-dessous n'autorisent
--      l'accès qu'au dossier de SON foyer.
--    - 10 Mo max par fichier, PDF et JPEG seulement (les photos
--      sont réduites et converties en JPEG par l'app).
--    - Pas de règle « modifier » : un fichier envoyé ne change
--      plus (pas d'écrasement possible).
-- -------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 10485760, array['application/pdf', 'image/jpeg'])
on conflict (id) do update
  set public             = false,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "documents : lecture par le foyer" on storage.objects;
create policy "documents : lecture par le foyer"
  on storage.objects
  for select
  to authenticated
  using (bucket_id = 'documents'
         and (storage.foldername(name))[1] = (select prive.mon_foyer())::text);

drop policy if exists "documents : ajout par le foyer" on storage.objects;
create policy "documents : ajout par le foyer"
  on storage.objects
  for insert
  to authenticated
  with check (bucket_id = 'documents'
              and (storage.foldername(name))[1] = (select prive.mon_foyer())::text);

drop policy if exists "documents : suppression par le foyer" on storage.objects;
create policy "documents : suppression par le foyer"
  on storage.objects
  for delete
  to authenticated
  using (bucket_id = 'documents'
         and (storage.foldername(name))[1] = (select prive.mon_foyer())::text);


-- -------------------------------------------------------------
-- 9) Espace utilisé (affiché dans l'onglet Fichiers)
--    Additionne le poids des fichiers du foyer dans les deux
--    stockages : documents et photos des recettes (le plan
--    gratuit de Supabase donne 1 Go en tout).
--    S'exécute avec les droits de la personne connectée : les
--    règles ci-dessus s'appliquent (seulement son foyer).
--    Renvoie { "documents": octets, "photos": octets }.
-- -------------------------------------------------------------
create or replace function public.documents_espace_utilise()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'documents', coalesce(sum((o.metadata ->> 'size')::bigint)
                          filter (where o.bucket_id = 'documents'), 0),
    'photos',    coalesce(sum((o.metadata ->> 'size')::bigint)
                          filter (where o.bucket_id = 'photos-recettes'), 0)
  )
  from storage.objects o
  where o.bucket_id in ('documents', 'photos-recettes');
$$;

revoke all on function public.documents_espace_utilise() from public, anon, service_role;
grant execute on function public.documents_espace_utilise() to authenticated;


-- -------------------------------------------------------------
-- 10) Vérification (un seul tableau, 8 lignes)
--     Toutes les lignes doivent afficher ok = true.
-- -------------------------------------------------------------
select element, ok from (
  select 1 as n, 'contacts : protégée (foyer seulement, rien pour les visiteurs)' as element,
         (select t.rowsecurity from pg_tables t
           where t.schemaname = 'public' and t.tablename = 'contacts')
         and exists (select 1 from pg_policies
                      where schemaname = 'public' and tablename = 'contacts'
                        and policyname = 'contacts : accès réservé au foyer')
         and not has_table_privilege('anon', 'public.contacts', 'select, insert, update, delete') as ok
  union all
  select 2, 'infos : protégée (foyer seulement, rien pour les visiteurs)',
         (select t.rowsecurity from pg_tables t
           where t.schemaname = 'public' and t.tablename = 'infos')
         and exists (select 1 from pg_policies
                      where schemaname = 'public' and tablename = 'infos'
                        and policyname = 'infos : accès réservé au foyer')
         and not has_table_privilege('anon', 'public.infos', 'select, insert, update, delete')
  union all
  select 3, 'documents : protégée (foyer seulement, rien pour les visiteurs)',
         (select t.rowsecurity from pg_tables t
           where t.schemaname = 'public' and t.tablename = 'documents')
         and exists (select 1 from pg_policies
                      where schemaname = 'public' and tablename = 'documents'
                        and policyname = 'documents : accès réservé au foyer')
         and not has_table_privilege('anon', 'public.documents', 'select, insert, update, delete')
  union all
  select 4, 'documents : le fichier ne se modifie pas (titre, catégorie, date, notes seulement)',
         not has_column_privilege('authenticated', 'public.documents', 'chemin', 'update')
         and not has_column_privilege('authenticated', 'public.documents', 'taille', 'update')
         and has_column_privilege('authenticated', 'public.documents', 'titre', 'update')
  union all
  select 5, 'contacts, infos, documents : temps réel',
         (select count(*) = 3 from pg_publication_tables p
           where p.pubname = 'supabase_realtime'
             and p.schemaname = 'public'
             and p.tablename in ('contacts', 'infos', 'documents'))
  union all
  select 6, 'stockage documents : privé, 10 Mo, PDF et JPEG',
         exists (select 1 from storage.buckets b
                  where b.id = 'documents'
                    and not b.public
                    and b.file_size_limit = 10485760
                    and b.allowed_mime_types @> array['application/pdf', 'image/jpeg']
                    and cardinality(b.allowed_mime_types) = 2)
  union all
  select 7, 'stockage documents : 3 règles « foyer »',
         (select count(*) = 3 from pg_policies
           where schemaname = 'storage'
             and tablename = 'objects'
             and policyname like 'documents : %')
  union all
  select 8, 'documents_espace_utilise : réservée aux personnes connectées',
         not has_function_privilege('anon', 'public.documents_espace_utilise()', 'execute')
         and has_function_privilege('authenticated', 'public.documents_espace_utilise()', 'execute')
) v
order by n;
