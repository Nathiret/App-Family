// =============================================================
//  REGISTRE DES MODULES
// =============================================================
//  Chaque ligne = un module (= un dossier dans /modules/).
//  Le menu de l'app se construit automatiquement à partir de
//  cette liste.
//
//  - Pour DÉSACTIVER un module : mets  //  au début de sa ligne.
//  - Pour AJOUTER un module : crée son dossier, puis ajoute une
//    ligne avec le nom exact du dossier.
//
//  L'ordre d'affichage dans le menu est défini dans le fichier
//  module.js de chaque module (champ « ordre »), pas ici.
// =============================================================

export const MODULES_ACTIFS = [
  'accueil',
  'courses',
  'repas',
  'recettes',
  'taches',
  'calendrier',
  'maison',
  'stocks',
  'infos',
  'enfants',
  'carnet',
  'cadeaux',
  'budget',
  'compte',
  'notifications',   // adresse des alertes touchées (pas dans le menu, voir la cloche 🔔)
];

// =============================================================
//  GROUPES
// =============================================================
//  Un module rangé dans un groupe apparaît en retrait sous ce
//  groupe dans le menu (ex. Budget commun sous Maison et Infos).
//  Une ligne par module :   'module': 'groupe',
//  (Sa bulle sur la page du groupe se règle dans le fichier
//  modules/<groupe>/module.js, liste BULLES.)
// =============================================================

export const GROUPES = {
  stocks: 'maison',
  infos: 'maison',
  enfants: 'maison',
  carnet: 'maison',
  cadeaux: 'maison',
  budget: 'maison',
};
