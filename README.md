# App familiale

Application web privée (PWA) pour l'organisation d'un foyer : courses, repas, tâches, etc.

Ce dépôt contient **uniquement du code**. Aucune donnée personnelle n'y figure :
les données vivent dans une base Supabase protégée par des règles d'accès (RLS),
et l'inscription y est fermée.

## Organisation

- `index.html` — point d'entrée
- `core/` — noyau commun (connexion, base de données, navigation, style)
- `modules/` — une section de l'app = un dossier ; la liste des modules actifs est dans `modules/registre.js`
- `supabase/` — scripts SQL de structure et de sécurité (sans données)
- `outils/test-securite.html` — vérifie qu'un visiteur non connecté ne voit aucune donnée
