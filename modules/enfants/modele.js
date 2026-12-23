// =============================================================
//  CHECKLIST DE NAISSANCE — LES SECTIONS ET LE MODÈLE DE DÉPART
// =============================================================
//  Le modèle n'est qu'une proposition : sur l'écran « Préparer la
//  checklist », on décoche, corrige ou ajoute avant d'enregistrer.
//  Changer une ligne ici ne change PAS les listes déjà enregistrées.
//
//  Le code est public : rien de personnel ici (ni prénom, ni date,
//  ni commune). Démarches vérifiées le 23/12/2026 pour la Belgique
//  francophone ; les règles peuvent changer.
// =============================================================

// « id » : ne pas le changer (il est enregistré avec chaque ligne).
// « action » : le bouton visible sur chaque ligne de la section.
export const SECTIONS = [
  { id: 'valise',    onglet: 'Valise',    nom: 'Valise de maternité',   action: null },
  { id: 'demarches', onglet: 'Démarches', nom: 'Avant la naissance',    action: 'tache' },
  { id: 'achats',    onglet: 'Achats',    nom: 'Achats',                action: 'courses' },
  { id: 'apres',     onglet: 'Après',     nom: 'Après la naissance',    action: 'tache' },
];

export const MODELE = {
  valise: [
    'Cartes d’identité des deux parents',
    'Carte de groupe sanguin',
    'Dossier de grossesse et résultats d’examens',
    'Papiers d’assurance hospitalisation',
    'Tenues confortables et chemises de nuit',
    'Sous-vêtements et protections post-accouchement',
    'Trousse de toilette',
    'Chargeur de téléphone',
    'Bodies et pyjamas pour bébé',
    'Bonnet, chaussettes et gigoteuse',
    'Couches et tenue de sortie pour bébé',
    'Siège auto pour le retour',
    'Affaires de rechange de l’accompagnant',
    'En-cas et boissons',
  ],
  demarches: [
    'Reconnaissance prénatale à la commune (si non mariés)',
    'Demander la prime de naissance (caisse d’allocations familiales)',
    'Certificat à la mutuelle pour le repos de maternité',
    'Prévenir l’employeur du futur congé de naissance',
    'S’inscrire à la maternité',
    'Vérifier l’assurance hospitalisation',
    'Demander une place en crèche (My ONE)',
    'Choisir le médecin ou pédiatre du bébé',
    'Organiser la garde des aînés pour le jour J',
  ],
  achats: [
    'Couches nouveau-né',
    'Lingettes ou carrés de coton',
    'Sérum physiologique',
    'Soin du cordon',
    'Thermomètre',
    'Langes en tissu',
    'Biberons',
    'Bodies taille naissance',
  ],
  apres: [
    'Déclarer la naissance à la commune (15 jours)',
    'Envoyer l’extrait d’acte de naissance à la mutuelle',
    'Congé de naissance : 20 jours à prendre dans les 4 mois',
    'Ajouter le bébé à l’assurance hospitalisation',
    'Prévenir la crèche de la naissance',
    'Contacter l’ONE (si pas de visite à la maternité)',
  ],
};

// Proposé à part, décoché : souvent déjà à la maison pour un deuxième.
export const PEUT_ETRE_DEJA_LA = {
  section: 'achats',
  titre: 'Peut-être déjà à la maison',
  lignes: [
    'Lit ou berceau',
    'Matelas et draps',
    'Siège auto',
    'Poussette',
    'Baignoire',
    'Table à langer',
    'Porte-bébé',
    'Babyphone',
    'Tire-lait',
  ],
};


// =============================================================
//  COURSES BÉBÉ — QUELQUES IDÉES
// =============================================================
//  Proposées (jamais cochées) tant qu'il y a peu d'articles
//  habituels au rayon Bébé. Change, ajoute ou retire des lignes.
// =============================================================
export const IDEES_COURSES = [
  'Couches',
  'Lingettes',
  'Sérum physiologique',
  'Liniment',
  'Cotons',
  'Crème pour le change',
  'Gel lavant bébé',
];
