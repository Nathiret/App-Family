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
  'budget',
  'compte',
];
