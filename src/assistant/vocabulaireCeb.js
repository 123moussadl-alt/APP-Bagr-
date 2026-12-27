/**
 * Vocabulaire metier exhaustif des interfaces CEB Bagre.
 *
 * Source : CARTOGRAPHIE_INTERFACES_CEB_BAGRE.md (26 decembre 2026)
 * et libelles reels de src/views/*.js.
 *
 * Donnees pures, sans acces Supabase. Sert au moteur phonetique et
 * a l'ouverture reelle des ecrans (clic DOM).
 */

import { normalizeText } from './text.js';
import { bestPhoneticMatch, matchScore } from './phonetic.js';

// ---------------------------------------------------------------------------
// 1. Verbes d'action
// ---------------------------------------------------------------------------
export const ACTION_VERBS = {
  ouvrir: {
    canonical: 'ouvrir',
    synonyms: ['afficher', 'affiche', 'ouvre', 'ouvrir', 'montrer', 'montre', 'va sur', 'aller sur', 'acceder a', 'accede a', 'acceder', 'cliquer sur', 'clique sur', 'ouvre moi', 'affiche moi', 'montre moi', 'voir', 'consulter', 'consulte', 'va a']
  },
  ajouter: {
    canonical: 'ajouter',
    synonyms: ['ajoute', 'ajouter', 'inscrire', 'inscris', 'enregistrer', 'enregistre', 'creer', 'cree', 'nouveau', 'nouvelle', 'inserer', 'insere', 'saisir', 'saisis']
  },
  noter: {
    canonical: 'noter',
    synonyms: ['noter', 'note', 'mets', 'mettre', 'evaluer', 'evalue', 'donner une note', 'donne', 'corriger', 'corrige', 'attribuer', 'mettre une note']
  },
  pointer: {
    canonical: 'pointer',
    synonyms: ['pointer', 'pointe', 'marquer', 'marque', 'cocher', 'coche', 'appel', 'faire l appel', 'signaler', 'mettre absent', 'mets absent', 'mettre present', 'mets present']
  },
  modifier: {
    canonical: 'modifier',
    synonyms: ['modifier', 'modifie', 'changer', 'change', 'corriger', 'corrige', 'renommer', 'renomme', 'remplacer', 'remplace', 'mettre a jour', 'mets a jour', 'editer', 'edite']
  },
  supprimer: {
    canonical: 'supprimer',
    synonyms: ['supprimer', 'supprime', 'retirer', 'retire', 'effacer', 'efface', 'enlever', 'enleve', 'annuler', 'annule', 'delete', 'oter']
  },
  calculer: {
    canonical: 'calculer',
    synonyms: ['calculer', 'calcule', 'resumer', 'resume', 'comparer', 'compare', 'analyser', 'analyse', 'bilan', 'moyenne', 'classement', 'ranger', 'trier', 'statistique', 'statistiques', 'total', 'compter', 'combien']
  },
  exporter: {
    canonical: 'exporter',
    synonyms: ['exporter', 'exporte', 'telecharger', 'telecharge', 'imprimer', 'imprime', 'editer en pdf', 'sortir', 'generer']
  },
  partager: {
    canonical: 'partager',
    synonyms: ['partager', 'partage', 'envoyer whatsapp', 'whatsapp', 'wa.me', 'envoyer sur whatsapp', 'diffuser']
  },
  valider: {
    canonical: 'valider',
    synonyms: ['valider', 'valide', 'viser', 'vise', 'cloturer', 'cloture', 'confirmer', 'confirme', 'approuver', 'approuve', 'soumettre', 'soumets', 'enregistrer et activer', 'verrouiller', 'verrouille', 'deverrouiller', 'deverrouille']
  },
  activer: {
    canonical: 'activer',
    synonyms: ['activer', 'active', 'desactiver', 'desactive', 'reactiver', 'reactive', 'autoriser', 'autorise', 'bloquer', 'bloque']
  }
};

// ---------------------------------------------------------------------------
// 2. Champs, sigles et concepts metier
// ---------------------------------------------------------------------------
export const CONCEPTS = [
  { term: 'EDF', synonyms: ['edf', 'edi', 'eleve edf', 'eleve edi', 'eleve deplace force', 'deplace force'], domain: 'eleves' },
  { term: 'EDI', synonyms: ['edi', 'eleve edi', 'eleve deplace force'], domain: 'eleves' },
  { term: 'ESH', synonyms: ['esh', 'eleve en situation de handicap', 'handicap', 'handicape'], domain: 'statistiques' },
  { term: 'ESH', synonyms: ['esh', 'eleve en situation de handicap', 'handicap', 'handicape'], domain: 'statistiques' },
  { term: 'EDF', synonyms: ['edf', 'eleve deplace force', 'deplace force'], domain: 'statistiques' },
  { term: 'CEP', synonyms: ['cep', 'certificat d etudes primaires', 'candidats cep', 'candidat cep', 'option cep'], domain: 'examens' },
  { term: 'PV', synonyms: ['pv', 'proces verbal', 'proces-verbaux'], domain: 'examens' },
  { term: 'T1', synonyms: ['t1', 'trimestre 1', 'premier trimestre'], domain: 'notes' },
  { term: 'T2', synonyms: ['t2', 'trimestre 2', 'deuxieme trimestre'], domain: 'notes' },
  { term: 'T3', synonyms: ['t3', 'trimestre 3', 'troisieme trimestre'], domain: 'notes' },
  { term: 'matin', synonyms: ['matin', 'matinee', 'ce matin', 'le matin', 'session matin'], domain: 'registre' },
  { term: 'soir', synonyms: ['soir', 'soiree', 'apres midi', 'cet apres midi', 'apres-midi', 'session soir'], domain: 'registre' },
  { term: 'journee', synonyms: ['journee', 'toute la journee', 'journee entiere', 'journee complete'], domain: 'registre' },
  { term: 'admis', synonyms: ['admis', 'admis au cep', 'reussi', 'recu', 'admise'], domain: 'fin_annee' },
  { term: 'passe', synonyms: ['passe', 'passe en classe superieure', 'passant', 'promu', 'promotion'], domain: 'fin_annee' },
  { term: 'redouble', synonyms: ['redouble', 'redoublant', 'redoublement', 'reste'], domain: 'fin_annee' },
  { term: 'abandon', synonyms: ['abandon', 'abandonne', 'abandon scolaire', 'exclu', 'exclusion', 'radie'], domain: 'fin_annee' },
  { term: 'transfere', synonyms: ['transfere', 'transfert', 'parti', 'change d ecole'], domain: 'fin_annee' },
  { term: 'decede', synonyms: ['decede', 'deces', 'decedee'], domain: 'fin_annee' },
  { term: 'PAI', synonyms: ['pai', 'parametres annuels individuels', 'projet d accueil individualise', 'pa-toggle'], domain: 'eleves' },
  { term: 'cotisation', synonyms: ['cotisation', 'cotisations', 'cotiser', 'adhesion', 'part mutuelle'], domain: 'mutuelle' },
  { term: 'don', synonyms: ['don', 'dons', 'donation', 'offrande', 'recette'], domain: 'mutuelle' },
  { term: 'depense', synonyms: ['depense', 'depenses', 'sortie', 'achat', 'charge'], domain: 'mutuelle' },
  { term: 'arret', synonyms: ['arret', 'arrets', 'arret maladie', 'arret de travail'], domain: 'mutuelle' },
  { term: 'solde', synonyms: ['solde', 'caisse', 'tresorerie', 'bilan mutuelle', 'transparence'], domain: 'mutuelle' },
  { term: 'mariage', synonyms: ['mariage', 'marie', 'mariage civil'], domain: 'mutuelle' },
  { term: 'bapteme', synonyms: ['bapteme', 'baptise'], domain: 'mutuelle' },
  { term: 'deces', synonyms: ['deces', 'decede', 'funerailles', 'enterrement'], domain: 'mutuelle' },
  { term: 'maladie', synonyms: ['maladie', 'malade', 'sante', 'hospitalisation'], domain: 'mutuelle' },
  { term: 'vitesse', synonyms: ['vitesse', 'course de vitesse', '50 metres', 'sprint'], domain: 'sport' },
  { term: 'saut', synonyms: ['saut', 'saut en longueur', 'longueur'], domain: 'sport' },
  { term: 'fiche A', synonyms: ['fiche a', 'fiche A', 'fiche a sport', 'grille a'], domain: 'sport' },
  { term: 'fiche B', synonyms: ['fiche b', 'fiche B', 'fiche b sport', 'grille b'], domain: 'sport' },
  { term: 'visa', synonyms: ['visa', 'viser', 'validation', 'valider jour', 'visa directeur', 'visa encadreur'], domain: 'registre' },
  { term: 'cachet', synonyms: ['cachet', 'tampon', 'stamp', 'sceau'], domain: 'parametres' },
  { term: 'signature', synonyms: ['signature', 'signer', 'encre bleue', 'signataire'], domain: 'parametres' },
  { term: 'matricule', synonyms: ['matricule', 'identifiant', 'numero agent', 'numero'], domain: 'comptes' },
  { term: 'coefficient', synonyms: ['coefficient', 'coef', 'ponderation'], domain: 'matieres' },
  { term: 'bareme', synonyms: ['bareme', 'note maximale', 'sur 10', 'sur 20'], domain: 'matieres' },
  { term: 'moyenne', synonyms: ['moyenne', 'moyenne generale', 'moyenne annuelle', 'moyenne classe'], domain: 'notes' },
  { term: 'rang', synonyms: ['rang', 'classement', 'major', 'premier de la classe', 'meilleur eleve'], domain: 'notes' },
  { term: 'effectif', synonyms: ['effectif', 'effectifs', 'nombre eleves', 'total eleves', 'inscrits'], domain: 'eleves' },
  { term: 'annee verrouillee', synonyms: ['annee verrouillee', 'annee verrouille', 'annee bloquee', 'verrouillage', 'verrou'], domain: 'annee_scolaire' },
  { term: 'cloture', synonyms: ['cloture', 'cloturer', 'cloture annee', 'cloture scolaire', 'fermeture annee'], domain: 'annee_scolaire' },
  { term: 'report', synonyms: ['report', 'rollover', 'report automatique', 'passage automatique', 'reporter les eleves'], domain: 'annee_scolaire' },
  { term: 'code CEB', synonyms: ['code ceb', 'code d acces', 'code inscription', 'code de la ceb'], domain: 'admin' },
  { term: 'carte CM2', synonyms: ['carte cm2', 'carte scolaire', 'carte d identite scolaire', 'cartes scolaires'], domain: 'admin' },
  { term: 'examen blanc', synonyms: ['examen blanc', 'examens blancs', 'epreuve blanche', 'examen', 'concours blanc'], domain: 'examens' },
  { term: 'presence agents', synonyms: ['presence des agents', 'presence agents', 'presence quotidienne', 'presence mensuelle', 'bilan mensuel agents', 'agent'], domain: 'agents' },
  { term: 'nouveau', synonyms: ['nouveau', 'nouvel eleve', 'statut n', 'status n'], domain: 'eleves' },
  { term: 'redoublant', synonyms: ['redoublant', 'statut r', 'status r'], domain: 'eleves' }
];

// ---------------------------------------------------------------------------
// 3. Interfaces par profil (navigation exacte, onglets, actions, modales)
// ---------------------------------------------------------------------------
export const INTERFACES = {
  titulaire: {
    role: 'titulaire',
    title: 'Interface Titulaire',
    view: 'titulaire',
    navigation: [
      { view: 'maclasse', label: '🏠 Ma classe', synonyms: ['ma classe', 'accueil', 'tableau de bord', 'mon espace'] },
      { view: 'eleves', label: '👥 Élèves', synonyms: ['eleves', 'liste des eleves', 'inscription', 'inscrire un eleve', 'effectif classe'] },
      { view: 'registre', label: "📅 Registre d'appel", synonyms: ['registre', "registre d appel", 'appel', 'appel du jour', 'presence', 'liste de presence'] },
      { view: 'matieres', label: '📚 Matières', synonyms: ['matieres', 'disciplines', 'liste des matieres'] },
      { view: 'notes', label: '✍️ Cahier de notes', synonyms: ['cahier de notes', 'notes', 'saisie des notes', 'cahier'] },
      { view: 'bulletins', label: '📄 Bulletins trimestriels', synonyms: ['bulletins trimestriels', 'bulletin trimestriel', 'bulletins'] },
      { view: 'bulletins-annuels', label: '📘 Bulletins annuels', synonyms: ['bulletins annuels', 'bulletin annuel'] },
      { view: 'synthese', label: '📋 Fiche Synthèse', synonyms: ['fiche synthese', 'synthese', 'feuille synthese', 'ma fiche synthese'] },
      { view: 'class-synthese', label: '📊 Synoptique de la classe', synonyms: ['synoptique de la classe', 'synoptique classe', 'tableau synoptique', 'synoptique'] },
      { view: 'school-synthese', label: "📊 Synoptique de l'école", synonyms: ["synoptique de l ecole", 'synoptique ecole', 'synoptique etablissement'] },
      { view: 'annuel', label: '📊 Moyenne annuelle', synonyms: ['moyenne annuelle', 'moyennes annuelles', 'moyenne de l annee'] },
      { view: 'proposition', label: "🎓 Proposition fin d'année", synonyms: ['proposition fin d annee', 'proposition de fin d annee', 'proposition', 'fin d annee', 'decision fin d annee'] },
      { view: 'evaluer', label: '📝 Évaluer une classe', synonyms: ['evaluer une classe', 'evaluer classe', 'evaluation d une classe'] },
      { view: 'examblanc', label: '📝 Noter un examen blanc', synonyms: ['noter un examen blanc', 'examen blanc', 'examen blanc classe', 'noter examen'] },
      { view: 'mutuelle', label: '🤝 Mutuelle CEB', synonyms: ['mutuelle', 'mutuelle ceb', 'caisse mutuelle'] },
      { view: 'exports', label: '📊 Exports', synonyms: ['exports', 'exporter', 'exportations'] }
    ],
    tabs: [],
    actions: [
      'add-student', 'annual-bulletins-pdf', 'cancel-redoubler', 'choose-class', 'cloture-mois',
      'create-class', 'csv-annual-bulletins', 'csv-annuel', 'csv-closed-months', 'csv-prop',
      'csv-reg', 'csv-synth', 'delete-matiere', 'delete-student', 'dictate-notes',
      'edit-matiere', 'edit-student', 'eval-bulletins-preview', 'eval-cahier-excel',
      'eval-cahier-preview', 'eval-cahier-ranked', 'eval-save-notes', 'exam-refresh',
      'exam-remove-subject', 'exam-save-notes', 'exam-sport-csv', 'exam-sport-print',
      'exam-sport-save', 'exam-synthese-pdf', 'exam-synthese-preview', 'exam-synthese-xlsx',
      'exam-tab', 'export-grades', 'export-notes-xlsx', 'export-pdf', 'export-students',
      'fin-annee-stats-excel', 'fin-annee-stats-preview', 'fin-annee-tab', 'go-matieres',
      'grade-progress-chip', 'move-matiere-down', 'move-matiere-up', 'pa-toggle',
      'pdf-annuel', 'pdf-appel', 'pdf-closed-months', 'pdf-prop', 'pdf-reg',
      'preview-annual-bulletins', 'preview-annuel', 'preview-closed-months', 'preview-notes',
      'preview-notes-ranked', 'preview-prop', 'preview-reg', 'preview-synth', 'reg-mode',
      'save-all-notes', 'save-pai', 'save-student-next', 'save-synthese', 'select-day',
      'share-pdf', 'student-card-next', 'student-card-prev', 'synth-pdf', 'synth-word',
      'toggle-drawer', 'toggle-redoubler', 'validate-day', 'validate-redoubler',
      'visa-jour-directeur', 'visa-jour-encadreur'
    ],
    modals: [
      { id: 'student-modal', label: 'Fiche élève', synonyms: ['fiche eleve', 'modifier eleve', 'ajouter eleve'] },
      { id: 'matiere-modal', label: 'Matière', synonyms: ['modifier matiere', 'nouvelle matiere'] },
      { id: 'preview-modal', label: 'Aperçu PDF', synonyms: ['apercu pdf', 'apercu'] },
      { id: 'settings-modal', label: 'Paramètres', synonyms: ['parametres', 'reglages'] }
    ]
  },

  directeur: {
    role: 'directeur',
    title: 'Interface Directeur',
    view: 'directeur',
    navigation: [
      { view: 'ecole', label: '🏫 Mon école', synonyms: ['mon ecole', 'ecole', 'etablissement'] },
      { view: 'classes', label: '📚 Toutes les classes', synonyms: ['toutes les classes', 'classes', 'liste des classes'] },
      { view: 'effectifs', label: '👥 Effectifs centralisés', synonyms: ['effectifs centralises', 'effectifs', 'effectifs ecole'] },
      { view: 'fiche-synthese', label: '📋 Fiche Synthèse', synonyms: ['fiche synthese', 'synthese'] },
      { view: 'class-synthese', label: '📊 Synoptique de la classe', synonyms: ['synoptique de la classe', 'synoptique classe'] },
      { view: 'school-synthese', label: "📊 Synoptique de l'école", synonyms: ["synoptique de l ecole", 'synoptique ecole'] },
      { view: 'registre', label: "📅 Registre d'appel", synonyms: ['registre', "registre d appel", 'appel', 'appel du jour'] },
      { view: 'proposition', label: "🎓 Proposition de fin d'année", synonyms: ['proposition de fin d annee', 'proposition', 'fin d annee'] },
      { view: 'annee-scolaire', label: '🗓️ Année scolaire & Report', synonyms: ['annee scolaire', 'report', 'report automatique', 'annee scolaire et report'] },
      { view: 'examens-blancs', label: '📝 Créer un examen blanc', synonyms: ['creer un examen blanc', 'examen blanc', 'examens blancs'] },
      { view: 'agents', label: '👥 Présence des agents', synonyms: ['presence des agents', 'agents', 'presence agents', 'personnel ecole'] },
      { view: 'evaluer', label: '📝 Évaluer une classe', synonyms: ['evaluer une classe', 'evaluer classe'] },
      { view: 'bulletins', label: '📄 Bulletins', synonyms: ['bulletins', 'bulletins trimestriels', 'bulletins annuels'] },
      { view: 'mutuelle', label: '🤝 Mutuelle CEB', synonyms: ['mutuelle', 'mutuelle ceb'] },
      { view: 'exports', label: '📊 Exports', synonyms: ['exports', 'exporter'] },
      { view: 'bilan-examens-blancs', label: '📊 Bilan Examens Blancs CEB', synonyms: ['bilan examens blancs', 'bilan des examens blancs', 'bilan examens blancs ceb'] },
      { view: 'synthese-examens', label: '📊 Synthèse Examens Blancs', synonyms: ['synthese examens blancs', 'synthese des examens blancs'] }
    ],
    tabs: [{ id: 'dir-exam-tab', label: 'Examen blanc', synonyms: ['onglet examen blanc', 'saisie examen blanc'] }],
    actions: [
      'add-student', 'agent-daily-pdf', 'agent-monthly-excel', 'agent-monthly-pdf',
      'agent-monthly-preview', 'agent-monthly-print', 'agent-monthly-save', 'agent-monthly-submit',
      'agent-save-daily', 'agent-set-presence', 'dir-add-student', 'dir-eval-bulletins',
      'dir-eval-cahier', 'dir-eval-cahier-excel', 'dir-eval-cahier-ranked', 'dir-eval-save',
      'dir-exam-create', 'dir-exam-export-pdf', 'dir-exam-export-xlsx', 'dir-exam-preview',
      'dir-exam-remove-subject', 'dir-exam-save-notes', 'dir-exam-sport-csv', 'dir-exam-sport-preview',
      'dir-exam-sport-print', 'dir-exam-tab', 'dir-reg-csv', 'dir-reg-pdf', 'dir-reg-preview',
      'dir-reg-summary-csv', 'dir-reg-summary-pdf', 'dir-reg-summary-preview', 'dir-release-teacher',
      'dir-toggle-account', 'export-csv', 'export-pdf', 'grade-progress-chip', 'preview-current',
      'school-term-excel', 'school-term-preview', 'school-term-print', 'share-pdf', 'visa-directeur'
    ],
    modals: [
      { id: 'settings-modal', label: 'Paramètres', synonyms: ['parametres', 'reglages'] },
      { id: 'preview-modal', label: 'Aperçu', synonyms: ['apercu'] }
    ]
  },

  encadreur: {
    role: 'encadreur',
    title: 'Interface Encadreur',
    view: 'encadreur',
    navigation: [
      { view: 'ecoles', label: '🏫 Mes écoles', synonyms: ['mes ecoles', 'ecoles encadrees', 'ecoles suivies'] },
      { view: 'registre', label: "📅 Registre d'appel", synonyms: ['registre', "registre d appel", 'appel', 'appel du jour'] },
      { view: 'examens-blancs', label: '🎓 Examens Blancs', synonyms: ['examens blancs', 'examen blanc'] },
      { view: 'bilan-examens-blancs', label: '📊 Bilan Examens Blancs CEB', synonyms: ['bilan examens blancs', 'bilan examens blancs ceb'] },
      { view: 'fiche-synthese', label: '📋 Fiche Synthèse', synonyms: ['fiche synthese', 'synthese'] },
      { view: 'class-synthese', label: '📊 Synoptique de la classe', synonyms: ['synoptique de la classe', 'synoptique classe'] },
      { view: 'school-synthese', label: "📊 Synoptique de l'école", synonyms: ["synoptique de l ecole", 'synoptique ecole'] },
      { view: 'ceb-synthese', label: '📊 Synthèse CEB', synonyms: ['synthese ceb', 'bilan ceb'] },
      { view: 'proposition', label: "🎓 Proposition de fin d'année", synonyms: ['proposition de fin d annee', 'proposition fin d annee'] },
      { view: 'synthese', label: '📊 Synthèse Examens Blancs', synonyms: ['synthese examens blancs', 'synthese examens'] },
      { view: 'mutuelle', label: '🤝 Mutuelle CEB', synonyms: ['mutuelle', 'mutuelle ceb'] }
    ],
    tabs: [],
    actions: [
      'enc-exam-export-pdf', 'enc-exam-export-xlsx', 'enc-exam-preview', 'enc-reg-csv',
      'enc-reg-pdf', 'enc-reg-preview', 'enc-reg-summary-csv', 'enc-reg-summary-pdf',
      'enc-reg-summary-preview', 'enc-school-synth-pdf', 'enc-school-synth-word',
      'export-pdf', 'export-synthese', 'fiche-excel', 'fs-synth-pdf', 'fs-synth-word',
      'preview-quarterly-synth', 'visa-encadreur'
    ],
    modals: [{ id: 'settings-modal', label: 'Paramètres', synonyms: ['parametres'] }]
  },

  chef_ceb: {
    role: 'chef_ceb',
    title: 'Interface Chef de la CEB',
    view: 'chef-ceb',
    navigation: [
      { view: 'fiches', label: '📋 Fiche Synthèse', synonyms: ['fiche synthese', 'synthese', 'fiches'] },
      { view: 'examens-blancs', label: '📝 Examens Blancs', synonyms: ['examens blancs', 'examen blanc'] },
      { view: 'bilan-examens-blancs', label: '📊 Bilan Examens Blancs CEB', synonyms: ['bilan examens blancs', 'bilan examens blancs ceb'] },
      { view: 'synoptique', label: "📊 Synoptique de l'école", synonyms: ["synoptique de l ecole", 'synoptique ecole', 'synoptique'] },
      { view: 'ceb-synthese', label: '📊 Synthèse CEB', synonyms: ['synthese ceb', 'bilan ceb'] },
      { view: 'registres', label: "📅 Registre d'appel journalier & Fiche d'arrêt mensuel", synonyms: ['registre', "registre d appel", 'appel journalier', "fiche d arret mensuel", 'registre journalier'] },
      { view: 'agents', label: '👥 Liste de tous les agents de la CEB', synonyms: ['liste des agents', 'agents de la ceb', 'tous les agents', 'agents'] },
      { view: 'directeurs', label: '🏫 Liste des Directeurs et Contacts', synonyms: ['liste des directeurs', 'directeurs et contacts', 'directeurs', 'contacts des directeurs'] },
      { view: 'fin-annee', label: "🎓 Proposition de fin d'année", synonyms: ['proposition de fin d annee', 'proposition fin d annee', 'fin d annee'] },
      { view: 'mutuelle', label: '🤝 Mutuelle CEB', synonyms: ['mutuelle', 'mutuelle ceb'] },
      { view: 'bureau-mutuelle', label: '🤝 Bureau de la Mutuelle CEB', synonyms: ['bureau de la mutuelle', 'bureau mutuelle', 'bureau de la mutuelle ceb'] }
    ],
    tabs: [],
    actions: [
      'agents-excel', 'agents-print', 'chef-exam-export-pdf', 'chef-exam-export-xlsx',
      'chef-exam-preview', 'directors-excel', 'directors-print', 'fiche-excel', 'fiche-print',
      'fiche-share-pdf', 'fin-annee-excel', 'fin-annee-preview', 'fin-annee-print',
      'mutuelle-bureau-validate', 'register-excel', 'register-mode', 'register-print'
    ],
    modals: [{ id: 'settings-modal', label: 'Paramètres', synonyms: ['parametres'] }]
  },

  chef_personnel: {
    role: 'chef_personnel',
    title: 'Interface Chef du Personnel',
    view: 'chef-personnel',
    navigation: [
      { view: 'personnel', label: '👥 Personnel de la CEB', synonyms: ['personnel de la ceb', 'personnel', 'annuaire personnel', 'agents'] },
      { view: 'agent-reports', label: '📊 Bilans mensuels des agents (par école)', synonyms: ['bilans mensuels des agents', 'bilans mensuels', 'bilan mensuel agents', 'bilans agents par ecole'] },
      { view: 'mutuelle', label: '🤝 Mutuelle CEB', synonyms: ['mutuelle', 'mutuelle ceb'] }
    ],
    tabs: [],
    actions: [
      'agent-report-excel', 'agent-report-preview', 'agent-report-print', 'export-pdf',
      'export-personnel', 'preview-current', 'print-personnel'
    ],
    modals: [{ id: 'settings-modal', label: 'Paramètres', synonyms: ['parametres'] }]
  },

  statisticien: {
    role: 'statisticien',
    title: 'Interface Statisticien',
    view: 'statisticien',
    navigation: [
      { view: 'stats', label: '📊 ESH / EDF', synonyms: ['esh edf', 'esh / edf', 'esh', 'edf', 'statistiques', 'eleves vulnerables', 'stats'] },
      { view: 'mutuelle', label: '🤝 Mutuelle CEB', synonyms: ['mutuelle', 'mutuelle ceb'] }
    ],
    tabs: [],
    actions: ['export-pdf', 'export-stats', 'preview-stats', 'print-stats', 'toggle-nominative'],
    modals: [{ id: 'settings-modal', label: 'Paramètres', synonyms: ['parametres'] }]
  },

  responsable_examens: {
    role: 'responsable_examens',
    title: 'Interface Responsable des Examens',
    view: 'responsable-examens',
    navigation: [
      { view: 'candidats', label: '🎓 Candidats CEP', synonyms: ['candidats cep', 'candidats', 'cep', 'candidats au cep', 'liste candidats'] },
      { view: 'sport', label: '🏃 Épreuve de Sport (EPS) — CM1 / CM2', synonyms: ['epreuve de sport', 'eps', 'sport', 'epreuve sportive', 'sport cm1 cm2'] }
    ],
    tabs: [
      { id: 'candidats', label: '🎓 Candidats CEP', synonyms: ['onglet candidats cep', 'candidats'] },
      { id: 'sport', label: '🏃 Épreuve de Sport (EPS) — CM1 / CM2', synonyms: ['onglet sport', 'eps'] }
    ],
    actions: ['re-export-csv', 're-export-pdf', 're-export-word', 're-print', 're-sport-csv', 're-sport-print', 're-tab'],
    modals: [{ id: 'settings-modal', label: 'Paramètres', synonyms: ['parametres'] }]
  },

  super_admin: {
    role: 'super_admin',
    title: 'Interface Administrateur Principal',
    view: 'admin-principal',
    navigation: [
      { view: 'year', label: '📅 Année Scolaire & Clôture', synonyms: ['annee scolaire et cloture', 'annee scolaire', 'cloture', 'cloturer l annee', 'verrouillage des annees', 'report des eleves'] },
      { view: 'users', label: '👥 Comptes & Utilisateurs', synonyms: ['comptes et utilisateurs', 'comptes', 'utilisateurs', 'gestion des comptes', 'profils'] },
      { view: 'schools', label: '🏫 Écoles de la CEB', synonyms: ['ecoles de la ceb', 'ecoles', 'liste des ecoles'] },
      { view: 'notes', label: '📈 Suivi des notes saisies', synonyms: ['suivi des notes', 'suivi notes saisies', 'notes saisies'] },
      { view: 'code', label: '🔐 Code de la CEB', synonyms: ['code de la ceb', 'code ceb', 'code d acces'] },
      { view: 'cartes', label: "🪪 Cartes d'Identité Scolaires (CM2)", synonyms: ['cartes d identite scolaires', 'cartes cm2', 'cartes scolaires', 'cartes'] },
      { view: 'settings', label: '⚙️ Paramètres de la plateforme', synonyms: ['parametres de la plateforme', 'parametres plateforme', 'parametres'] }
    ],
    tabs: [
      { id: 'year', label: '📅 Année Scolaire & Clôture', synonyms: ['onglet annee scolaire'] },
      { id: 'users', label: '👥 Comptes & Utilisateurs', synonyms: ['onglet comptes'] },
      { id: 'schools', label: '🏫 Écoles de la CEB', synonyms: ['onglet ecoles'] },
      { id: 'notes', label: '📈 Suivi des notes saisies', synonyms: ['onglet suivi notes'] },
      { id: 'code', label: '🔐 Code de la CEB', synonyms: ['onglet code ceb'] },
      { id: 'cartes', label: "🪪 Cartes d'Identité Scolaires (CM2)", synonyms: ['onglet cartes cm2'] },
      { id: 'settings', label: '⚙️ Paramètres de la plateforme', synonyms: ['onglet parametres'] }
    ],
    actions: [
      'admin-return', 'delete-school', 'delete-user', 'edit-school', 'release-class',
      'reset-mdp', 'save-user', 'toggle-access', 'toggle-assistant', 'toggle-school-assistant',
      'schoolYearSave', 'rolloverRunBtn', 'closureOpenBtn', 'accountsRefreshBtn',
      'notesRefreshBtn', 'notesPdfBtn', 'notesXlsxBtn', 'schoolSaveBtn', 'schoolResetBtn',
      'saveRegCodeBtn', 'cartesRefreshBtn', 'cartesPdfBtn', 'saveThemeBtn',
      'closureConfirmBtn', 'closureCancelBtn', 'closureModalX'
    ],
    modals: [
      { id: 'closureModal', label: "Clôturer l'année scolaire", synonyms: ['cloturer l annee scolaire', 'modale de cloture'] },
      { id: 'settings-modal', label: 'Paramètres', synonyms: ['parametres'] }
    ]
  },

  agent_bureau_ceb: {
    role: 'agent_bureau_ceb',
    title: 'Interface Agent de bureau CEB',
    view: 'agent-bureau-ceb',
    navigation: [
      { view: 'profil', label: '🗂️ Mon profil', synonyms: ['mon profil', 'profil', 'espace personnel', 'agent de bureau'] }
    ],
    tabs: [],
    actions: [],
    modals: [{ id: 'settings-modal', label: 'Paramètres', synonyms: ['parametres'] }]
  },

  mutuelle: {
    role: 'mutuelle',
    title: 'Module Mutuelle CEB (partagé)',
    view: 'mutuelle',
    navigation: [
      { view: 'cotisations', label: 'Cotisations', synonyms: ['cotisations', 'liste des cotisations', 'payer cotisation', 'cotiser'] },
      { view: 'operations', label: 'Dons et dépenses', synonyms: ['dons', 'depenses', 'operations', 'recettes'] },
      { view: 'arrets', label: 'Arrêts', synonyms: ['arrets', 'arret maladie', 'arrets maladie'] },
      { view: 'transparence', label: 'Transparence', synonyms: ['transparence', 'solde', 'caisse', 'bilan mutuelle'] }
    ],
    tabs: [],
    actions: ['mutuelle-bureau-validate'],
    modals: []
  }
};

// Éléments communs à toutes les interfaces (section 2 de la cartographie)
export const COMMON_ELEMENTS = {
  navigation: [
    { id: 'drawer', label: 'Menu', synonyms: ['menu', 'tiroir', 'navigation mobile', 'hamburger'] },
    { id: 'settings', label: 'Paramètres', synonyms: ['parametres', 'mon profil', 'compte', 'reglages'] },
    { id: 'backup', label: 'Sauvegarder mes données', synonyms: ['sauvegarde', 'sauvegarder mes donnees', 'backup', 'google drive'] },
    { id: 'logout', label: 'Se déconnecter', synonyms: ['deconnexion', 'deconnecter', 'quitter', 'logout'] },
    { id: 'quick-actions', label: 'Actions rapides', synonyms: ['actions rapides', 'notes', 'eleves', 'bulletins', 'synthese', 'appel'] },
    { id: 'assistant', label: 'Assistant CEB Bagré', synonyms: ['assistant', 'assistant ia', 'agent ia'] }
  ],
  profile_fields: [
    { label: 'Matricule', synonyms: ['matricule'] },
    { label: 'Nom', synonyms: ['nom'] },
    { label: 'Prénom', synonyms: ['prenom'] },
    { label: 'Sexe', synonyms: ['sexe', 'genre'] },
    { label: 'Date de naissance', synonyms: ['date de naissance'] },
    { label: "Niveau d'étude", synonyms: ['niveau d etude'] },
    { label: 'Emploi', synonyms: ['emploi', 'fonction'] },
    { label: 'Date de prise de service', synonyms: ['date de prise de service'] },
    { label: 'Lieu de travail', synonyms: ['lieu de travail'] },
    { label: 'École', synonyms: ['ecole'] },
    { label: 'Classe tenue', synonyms: ['classe tenue'] },
    { label: 'Division A/B/C', synonyms: ['division', 'division a', 'division b', 'division c'] },
    { label: 'Écoles encadrées', synonyms: ['ecoles encadrees'] },
    { label: 'Structure', synonyms: ['structure'] },
    { label: 'WhatsApp', synonyms: ['whatsapp'] },
    { label: 'Signature', synonyms: ['signature', 'encre bleue'] },
    { label: 'Cachet', synonyms: ['cachet', 'tampon'] }
  ],
  login: [
    { label: 'Connexion', synonyms: ['connexion', 'se connecter', 'login'] },
    { label: 'Inscription', synonyms: ['inscription', 'creer un compte', 'register'] },
    { label: 'Mot de passe oublié', synonyms: ['mot de passe oublie', 'recuperer mot de passe'] }
  ]
};

// ---------------------------------------------------------------------------
// 4. Index derives
// ---------------------------------------------------------------------------
export const PROFILE_KEYS = Object.keys(INTERFACES);

/** Toutes les entrees de navigation/onglets, avec profil et source. */
export const SCREENS = [];
for (const [profileKey, iface] of Object.entries(INTERFACES)) {
  for (const nav of iface.navigation) {
    SCREENS.push({
      profile: profileKey,
      role: iface.role,
      view: iface.view,
      screen: nav.view,
      label: nav.label,
      synonyms: nav.synonyms || [],
      source: 'navigation'
    });
  }
}
for (const profileKey of ['super_admin', 'responsable_examens']) {
  const iface = INTERFACES[profileKey];
  for (const tab of iface.tabs) {
    if (SCREENS.some(s => s.profile === profileKey && s.screen === tab.id && s.source === 'navigation')) continue;
    SCREENS.push({
      profile: profileKey,
      role: iface.role,
      view: iface.view,
      screen: tab.id,
      label: tab.label,
      synonyms: tab.synonyms || [],
      source: 'tab'
    });
  }
}
for (const profileKey of PROFILE_KEYS) {
  const iface = INTERFACES[profileKey];
  for (const modal of iface.modals || []) {
    SCREENS.push({
      profile: profileKey,
      role: iface.role,
      view: iface.view,
      screen: modal.id,
      label: modal.label,
      synonyms: modal.synonyms || [],
      source: 'modal'
    });
  }
}

/** Termes metier normalises (sigles + synonymes) pour la detection. */
export const CONCEPT_TERMS = CONCEPTS.flatMap(c => [c.term, ...(c.synonyms || [])]);

export function normalizeRoleKey(role) {
  return String(role || '').trim().toLowerCase().replace(/-/g, '_');
}

/** Vocabulaire complet d'un profil : ecrans, actions, concepts, elements communs. */
export function getProfileVocabulary(role) {
  const key = normalizeRoleKey(role);
  const iface = INTERFACES[key] || INTERFACES.titulaire;
  const own = SCREENS.filter(s => s.profile === key);
  return {
    role: key,
    title: iface.title,
    view: iface.view,
    screens: own,
    navigation: iface.navigation,
    tabs: iface.tabs || [],
    actions: iface.actions || [],
    modals: iface.modals || [],
    concepts: CONCEPTS,
    common: COMMON_ELEMENTS
  };
}

/** Tous les ecrans visibles par un profil (les siens + module mutuelle partage). */
export function getScreensForRole(role) {
  const key = normalizeRoleKey(role);
  const own = SCREENS.filter(s => s.profile === key);
  const shared = SCREENS.filter(s => s.profile === 'mutuelle');
  const seen = new Set();
  return own.concat(shared).filter(s => {
    const k = s.view + '|' + s.screen + '|' + normalizeText(s.label);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/**
 * Retrouve un ecran par texte (exact, inclusion, phonetique, Levenshtein).
 * Priorite au profil connecte, puis au module mutuelle partage.
 */
export function findScreen(query, role) {
  const q = normalizeText(query);
  if (!q) return { screen: null, score: 0 };
  const pool = role ? getScreensForRole(role) : SCREENS;
  const textOf = (s) => [s.label, ...(s.synonyms || [])].join(' ');
  let best = null;
  let bestScore = 0;
  for (const s of pool) {
    let score = 0;
    const label = normalizeText(s.label.replace(/^[^\p{L}\p{N}]+/u, ''));
    if (label === q) score = Math.max(score, 110);
    for (const syn of s.synonyms || []) {
      const n = normalizeText(syn);
      if (n === q) score = Math.max(score, 105);
      else if (n.length >= 4 && (q.includes(n) || n.includes(q))) score = Math.max(score, 80 - Math.min(10, Math.abs(n.length - q.length)));
    }
    score = Math.max(score, matchScore(q, textOf(s)));
    if (score > bestScore) { bestScore = score; best = s; }
  }
  if (!best || bestScore < 45) return { screen: null, score: bestScore };
  return { screen: best, score: bestScore };
}

/** Vrai si le texte cite un ecran/onglet/verbe d'ouverture connu. */
export function hasScreenKeyword(text) {
  const c = normalizeText(text);
  if (!c) return false;
  if (/\b(synoptique|mutuelle|registre|appel|bulletin|bulletins|synthese|proposition|examen|examens|matiere|matieres|eleve|eleves|agent|agents|personnel|directeur|directeurs|effectif|effectifs|esh|edf|candidat|candidats|cep|sport|cartes?|classe|classes|ecole|ecoles|notes?|saisie|annee|cloture|report|comptes?|utilisateurs?|code|parametres?|statistiques?|graphiques?|comparaisons?|dashboard|tableau|fiche|presence|bureau|arrets?|cotisations?|dons?|depenses?|module)\b/i.test(c)) return true;
  return Boolean(findScreen(c)?.screen);
}

/** Vrai si le texte designe une action connue (verbe). */
export function findActionVerb(text) {
  const c = normalizeText(text);
  for (const [key, entry] of Object.entries(ACTION_VERBS)) {
    if ((entry.synonyms || []).some(v => c.includes(normalizeText(v)))) {
      return { action: key, canonical: entry.canonical };
    }
  }
  return null;
}

/** Comptage de couverture (tests et diagnostic). */
export function vocabularyStats() {
  const perProfile = {};
  for (const key of PROFILE_KEYS) {
    const iface = INTERFACES[key];
    perProfile[key] = {
      navigation: (iface.navigation || []).length,
      tabs: (iface.tabs || []).length,
      actions: (iface.actions || []).length,
      modals: (iface.modals || []).length
    };
  }
  return {
    profiles: PROFILE_KEYS.length,
    screens: SCREENS.length,
    concepts: CONCEPTS.length,
    verbs: Object.keys(ACTION_VERBS).length,
    perProfile
  };
}

export { bestPhoneticMatch, matchScore };

/** Table de routage par rôle : chaque bouton/onglet réel avec synonymes. */
export const ROLE_ROUTES = {};
for (const key of PROFILE_KEYS) {
  const iface = INTERFACES[key];
  ROLE_ROUTES[key] = [];
  for (const nav of iface.navigation || []) {
    ROLE_ROUTES[key].push({
      id: nav.view,
      label: nav.label,
      synonyms: (nav.synonyms || []),
      source: 'navigation',
    });
  }
  for (const tab of iface.tabs || []) {
    ROLE_ROUTES[key].push({
      id: tab.id,
      label: tab.label,
      synonyms: tab.synonyms || [],
      source: 'tab',
    });
  }
  for (const modal of iface.modals || []) {
    ROLE_ROUTES[key].push({
      id: modal.id,
      label: modal.label,
      synonyms: modal.synonyms || [],
      source: 'modal',
    });
  }
}

// ---------------------------------------------------------------------------
// IDs canoniques (ACT_* / OBJ_*) — cf. canonicalIds.js
// ---------------------------------------------------------------------------
export { ACTION_IDS, OBJECT_IDS, CANONICAL_MATRIX, resolveActionId, resolveObjectId, resolveCombination, resolveCanonicalIds, detectRankMode } from './canonicalIds.js';
