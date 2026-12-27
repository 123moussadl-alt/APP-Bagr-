/**
 * Adaptateur de profil exhaustif de l'Assistant CEB Bagre.
 *
 * Source : CARTOGRAPHIE_INTERFACES_CEB_BAGRE.md (sections 2 a 12)
 * et libelles/actions reels de src/views/*.js.
 *
 * Une seule source par profil : modules, onglets, boutons, modales,
 * formulaires, exports, perimetre de donnees et exemples de demandes.
 * Aucune dependance reseau ni DOM.
 */

import { INTERFACES, getScreensForRole, normalizeRoleKey } from './vocabulaireCeb.js';

const ROLE_LABELS = {
  titulaire: 'Titulaire de classe',
  directeur: 'Directeur d\'école',
  encadreur: 'Encadreur',
  chef_ceb: 'Chef de la CEB',
  chef_personnel: 'Chef du personnel',
  statisticien: 'Statisticien',
  responsable_examens: 'Responsable des examens',
  super_admin: 'Administrateur principal',
  agent_bureau_ceb: 'Agent de bureau CEB',
  mutuelle: 'Mutuelle CEB'
};

// ---------------------------------------------------------------------------
// 1. Details metier par profil (onglets, formulaires, exports, actions reelles)
// ---------------------------------------------------------------------------
const PROFILE_DETAILS = {
  titulaire: {
    tabs: ['Par matière', 'Tableau général', 'Saisie par élève', 'Évaluer une classe', 'Examen blanc', "Fin d'année"],
    forms: [
      'Fiche élève (ajout/modification : nom, prénom, sexe, date de naissance, statut Nouveau/Redoublant, handicap/EDI, photo)',
      'Matière (nom, coefficient, barème, ordre, déplacement haut/bas)',
      'Cahier de notes (saisie par matière ou par élève, dictée vocale, niveau, T1/T2/T3, sauvegarde de tout)',
      'PAI (paramètres annuels individuels : saisie, sauvegarde, bascule pa-toggle)',
      "Registre d'appel (jour, matin/soir/journée, validation, visa directeur/encadreur, clôture mensuelle)",
      'Fiche Synthèse (saisie et sauvegarde)',
      "Proposition fin d'année (Passe/Redouble/Abandon/Transféré/Décédé, CCEB, statistiques)",
      'Examen blanc (matières, saisie des notes, sport, synthèse)',
      "Bulletins trimestriels et annuels (aperçu, PDF, CSV)",
      'Mutuelle CEB (cotisations, dons, dépenses, arrêts, transparence)'
    ],
    exports: ['PDF (bulletins, registre, synthèse, proposition, examen blanc)', 'Excel/CSV (notes, élèves, synthèse, registre, fin d\'année, mois clôturés)', 'Word (fiche synthèse)', 'Partage WhatsApp du PDF'],
    features: [
      { module: 'Ma classe', items: ['Tableau de bord de la classe tenue', 'Choix de classe (choose-class)', 'Création de classe (create-class)'] },
      { module: 'Élèves', items: ['Ajout, modification, suppression, fiche élève, photo, sexe, statut Nouveau/Redoublant, EDI/EDF, notes sportives', 'Export de la liste des élèves'] },
      { module: 'Matières', items: ['Ajout, modification, suppression, ordre et coefficient'] },
      { module: 'Cahier de notes', items: ['Saisie écran et dictée vocale (dictate-notes)', 'Progression de saisie (grade-progress-chip)', 'Aperçu et export Excel'] },
      { module: 'PAI', items: ['Paramètres annuels individuels (save-pai, pa-toggle)'] },
      { module: 'Registre d\'appel', items: ['Appel du jour (matin/soir/journée)', 'Validation et visa directeur/encadreur', 'Clôture du mois et exports PDF/CSV'] },
      { module: 'Bulletins', items: ['Bulletins trimestriels et annuels', 'Aperçu PDF/CSV'] },
      { module: 'Fiche Synthèse', items: ['Feuille 1 — Liste nominative', 'Feuille 2 — Tableau Statistique', 'Synthèse officielle + PAI, export PDF/Word/Excel'] },
      { module: 'Synoptique', items: ['Synoptique de la classe', "Synoptique de l'école", 'Moyenne annuelle'] },
      { module: "Proposition fin d'année", items: ['Décisions du conseil (passe, redouble, abandon, transféré, décédé, admis)', 'Statistiques et exports PDF/Excel'] },
      { module: 'Évaluer une classe', items: ['Cahier de notes et bulletins d\'une autre classe (aperçu, classement, sauvegarde)'] },
      { module: 'Examen blanc', items: ['Noter un examen blanc', 'Épreuve de Sport (EPS) : saisie, export CSV, impression', 'Synthèse examen (aperçu, PDF, Excel)'] },
      { module: 'Mutuelle CEB', items: ['Cotisations, dons et dépenses, arrêts, transparence'] },
      { module: 'Exports', items: ['Exports globaux PDF/Excel/CSV/Word', 'Partage du PDF (WhatsApp)'] }
    ],
    scope: {
      type: 'class',
      label: 'Classe tenue et son école',
      global: false,
      schoolField: true,
      classField: true,
      followedSchools: false,
      description: 'Écrit sur sa classe ; consulte sa fiche synthèse, ses bulletins et les données de son école.'
    },
    suggestions: [
      "Combien d'élèves dans ma classe ?",
      "Qui est le premier de ma classe au T1 ?",
      "Bilan de ma classe au T1",
      "Affiche ma fiche synthèse",
      "Affiche les absents",
      "Mets le 1er élève absent ce matin",
      "Faire redoubler un élève",
      "Clôturer le mois"
    ],
    help: 'Gérez votre classe : élèves, matières, cahier de notes, PAI, registre d\'appel, bulletins, fiche synthèse, synoptique, proposition de fin d\'année, évaluation d\'une classe, examen blanc et mutuelle.'
  },

  directeur: {
    tabs: ['Examen blanc', 'Épreuve de Sport (EPS)', 'Registre', 'Présence des agents (FICHE A / FICHE B)'],
    forms: [
      'École et classes (création/modification, affectation du titulaire)',
      'Fiche élève de l\'école (ajout/modification/suppression)',
      'Registre d\'appel (classe/jour, validation, visa directeur)',
      'Créer un examen blanc (matières, notes, sport)',
      'Présence des agents : pointage quotidien (FICHE A), mesures et bilan mensuel (FICHE B), soumission',
      "Proposition de fin d'année (validation des propositions des titulaires)",
      'Année scolaire & Report (consultation du report, verrouillage)',
      'Évaluer une classe (cahier de notes, bulletins)',
      'Mutuelle CEB',
      'Paramètres : signature et cachet'
    ],
    exports: ['PDF (registre, synthèse, examens blancs, agents, bulletins)', 'Excel/CSV (registre, synthèse école, agents, examens)', 'Word', 'Partage WhatsApp du PDF'],
    features: [
      { module: 'Mon école', items: ['Vue école et indicateurs', 'Gestion des classes et du titulaire (choose-class, create-class)', 'Libération d\'un enseignant (dir-release-teacher)'] },
      { module: 'Toutes les classes', items: ['Liste et consultation des classes de l\'école'] },
      { module: 'Effectifs centralisés', items: ['Effectifs de toutes les classes de l\'école'] },
      { module: 'Fiche Synthèse', items: ['Consultation/écriture et exports (school-term-preview, school-term-excel, school-term-print)'] },
      { module: 'Synoptique', items: ['Synoptique de la classe', "Synoptique de l'école"] },
      { module: "Registre d'appel", items: ['Validation et visa directeur (visa-directeur)', 'Résumé mensuel (dir-reg-summary-*) et exports'] },
      { module: "Proposition de fin d'année", items: ['Consultation et validation des propositions des titulaires'] },
      { module: 'Année scolaire & Report', items: ['Consultation du report automatique et du verrouillage de l\'année'] },
      { module: 'Examens blancs', items: ['Créer un examen blanc (dir-exam-create)', 'Saisie des notes et épreuve de sport (fiche A/fiche B)', 'Aperçu et exports PDF/Excel/CSV'] },
      { module: 'Présence des agents', items: ['FICHE A journalière (agent-save-daily, agent-daily-pdf)', 'FICHE B mensuelle (agent-set-presence, agent-monthly-save, agent-monthly-submit)', 'Aperçu, impression et exports PDF/Excel'] },
      { module: 'Évaluer une classe', items: ['Cahier de notes et bulletins (dir-eval-cahier, dir-eval-bulletins, dir-eval-save)'] },
      { module: 'Bulletins', items: ['Bulletins trimestriels et annuels de l\'école'] },
      { module: 'Mutuelle CEB', items: ['Cotisations, dons et dépenses, arrêts, transparence'] },
      { module: 'Comptes liés à l\'école', items: ['Activation/désactivation d\'un compte enseignant (dir-toggle-account)'] }
    ],
    scope: {
      type: 'school',
      label: 'École et toutes ses classes',
      global: false,
      schoolField: true,
      classField: false,
      followedSchools: false,
      description: 'Supervise les classes, les élèves, les agents et les propositions de son école.'
    },
    suggestions: [
      "effectifs de mon école",
      'affiche toutes les classes',
      "présence des agents aujourd'hui",
      "affiche le registre d'appel",
      'crée un examen blanc',
      "affiche la proposition de fin d'année",
      'affiche la fiche synthèse'
    ],
    help: 'Supervisez votre école : classes et effectifs, registre d\'appel et visa directeur, examens blancs, présence et bilans mensuels des agents (FICHE A/B), proposition de fin d\'année, année scolaire et report, évaluation des classes, bulletins, mutuelle.'
  },

  encadreur: {
    tabs: ['Registre', 'Examens blancs', 'Fiche Synthèse', 'Synoptique', 'Synthèse CEB'],
    forms: [
      'Choix de l\'école encadrée et de la classe',
      'Registre d\'appel : consultation et visa encadreur (visa-encadreur)',
      'Examens blancs : consultation et exports',
      'Fiche Synthèse : filtres école/classe/trimestre',
      'Proposition de fin d\'année : consultation des écoles encadrées',
      'Mutuelle CEB'
    ],
    exports: ['PDF (registre, fiche synthèse, synthèse école, examens blancs)', 'Excel (fiche synthèse, synthèse école, examens)', 'Word (synthèse école, fiche synthèse)', 'CSV registre'],
    features: [
      { module: 'Mes écoles', items: ['Écoles encadrées (ecoles_encadrees / followed_schools)', 'Vue d\'ensemble des écoles suivies'] },
      { module: "Registre d'appel", items: ['Consultation, visa encadreur (visa-encadreur), résumé mensuel et exports'] },
      { module: 'Examens Blancs', items: ['Consultation et exports PDF/Excel des examens blancs'] },
      { module: 'Bilan Examens Blancs CEB', items: ['Bilan consolidé des examens blancs'] },
      { module: 'Fiche Synthèse', items: ['Fiche synthèse trimestrielle (export PDF/Excel/Word, partage)'] },
      { module: 'Synoptique', items: ['Synoptique de la classe', "Synoptique de l'école"] },
      { module: 'Synthèse CEB', items: ['Synthèse consolidée du secteur encadré'] },
      { module: "Proposition de fin d'année", items: ['Consultation et visa des propositions des écoles encadrées'] },
      { module: 'Synthèse Examens Blancs', items: ['Synthèse des examens blancs, aperçu et exports'] },
      { module: 'Mutuelle CEB', items: ['Cotisations, dons et dépenses, arrêts, transparence'] }
    ],
    scope: {
      type: 'followed_schools',
      label: 'Écoles encadrées',
      global: false,
      schoolField: true,
      classField: false,
      followedSchools: true,
      description: 'Consulte et vise les écoles encadrées ; pas de saisie de notes.'
    },
    suggestions: [
      'affiche mes écoles',
      "affiche le registre d'appel",
      'affiche les examens blancs',
      'bilan examens blancs CEB',
      'affiche la fiche synthèse',
      "synoptique de l'école",
      'affiche la synthèse CEB'
    ],
    help: 'Encadrez vos écoles : registre d\'appel et visa encadreur, examens blancs et leur bilan, fiche synthèse, synoptiques, synthèse CEB, propositions de fin d\'année et mutuelle.'
  },

  chef_ceb: {
    tabs: ['Fiche Synthèse', 'Examens Blancs', 'Bilan Examens Blancs CEB', "Synoptique de l'école", 'Synthèse CEB', 'Registre', 'Agents', 'Directeurs', "Fin d'année", 'Mutuelle', 'Bureau de la Mutuelle'],
    forms: [
      'Fiche Synthèse : filtres école/classe/trimestre, export PDF/Excel/partage',
      'Examens blancs : consultation, aperçu et export PDF/Excel',
      "Registre d'appel journalier & Fiche d'arrêt mensuel : mode et exports",
      'Proposition de fin d\'année : consultation/validation globale',
      'Bureau de la Mutuelle CEB : validation (mutuelle-bureau-validate)',
      'Paramètres : signature et cachet'
    ],
    exports: ['PDF (fiches, registres, agents, directeurs, examens, fin d\'année)', 'Excel (fiches, examens, agents, directeurs, registre, fin d\'année)', 'Partage PDF'],
    features: [
      { module: 'Fiche Synthèse', items: ['Filtres école/classe/trimestre', 'Impression, export Excel et partage PDF'] },
      { module: 'Examens Blancs', items: ['Consultation, aperçu et exports PDF/Excel'] },
      { module: 'Bilan Examens Blancs CEB', items: ['Bilan global des examens blancs de la CEB'] },
      { module: "Synoptique de l'école", items: ['Consultation et exports'] },
      { module: 'Synthèse CEB', items: ['Synthèse consolidée de toutes les écoles'] },
      { module: "Registre d'appel journalier & Fiche d'arrêt mensuel", items: ['Consultation, mode registre et impression/export Excel'] },
      { module: 'Liste de tous les agents de la CEB', items: ['Liste des agents, impression et export Excel'] },
      { module: 'Liste des Directeurs et Contacts', items: ['Annuaire des directeurs et contacts, impression et export Excel'] },
      { module: "Proposition de fin d'année", items: ['Consultation/validation globale, aperçu, impression, export Excel'] },
      { module: 'Mutuelle CEB', items: ['Cotisations, dons et dépenses, arrêts, transparence'] },
      { module: 'Bureau de la Mutuelle CEB', items: ['Validation des opérations du bureau (mutuelle-bureau-validate)'] }
    ],
    scope: {
      type: 'global',
      label: 'Toutes les écoles de la CEB',
      global: true,
      schoolField: false,
      classField: false,
      followedSchools: false,
      description: 'Consultation globale de la CEB ; validation des propositions et du bureau de la mutuelle.'
    },
    suggestions: [
      "nombre d'écoles de la CEB",
      'combien de notes enregistrées',
      'affiche la liste des agents de la CEB',
      'affiche les directeurs et contacts',
      'bilan examens blancs CEB',
      "analyse l'avancement des écoles",
      'affiche la synthèse CEB'
    ],
    help: 'Pilotez la CEB : fiche synthèse, examens blancs et bilan, synoptique, synthèse CEB, registre journalier, listes des agents et des directeurs, proposition de fin d\'année, mutuelle et bureau de la mutuelle.'
  },

  chef_personnel: {
    tabs: ['Annuaire du personnel', 'Bilans mensuels des agents'],
    forms: [
      'Annuaire du personnel : vues complète, par niveau, emploi, âge, classe',
      'Bilans mensuels des agents : sélection mois/école, aperçu, export PDF/Excel, impression',
      'Mutuelle CEB'
    ],
    exports: ['PDF (annuaire, bilans mensuels)', 'Excel (annuaire, bilans mensuels)', 'CSV annuaire', 'Impression'],
    features: [
      { module: 'Personnel de la CEB', items: ['Annuaire complet (matricule, identité, emploi, fonction, école, classe, WhatsApp)', 'Filtres par niveau, emploi, âge et classe', 'Exports PDF/Excel/CSV et impression'] },
      { module: 'Bilans mensuels des agents (par école)', items: ['Sélection mois et école', 'Aperçu, export PDF/Excel et impression'] },
      { module: 'Mutuelle CEB', items: ['Cotisations, dons et dépenses, arrêts, transparence'] }
    ],
    scope: {
      type: 'global',
      label: 'Personnel de la CEB de Bagré',
      global: true,
      schoolField: false,
      classField: false,
      followedSchools: false,
      description: 'Consultation et export de l\'annuaire et des bilans mensuels des agents ; aucune écriture sur les données scolaires.'
    },
    suggestions: [
      'affiche le personnel de la CEB',
      'bilans mensuels des agents par école',
      'combien d agents à la CEB',
      'exporte le personnel en Excel',
      'imprime le bilan mensuel des agents',
      'affiche la mutuelle CEB'
    ],
    help: 'Gérez le personnel : annuaire complet de la CEB, filtres par niveau/emploi/âge/classe, bilans mensuels des agents par école, exports PDF/Excel/CSV et mutuelle.'
  },

  statisticien: {
    tabs: ['ESH / EDF', 'Affichage nominatif'],
    forms: [
      'Filtres : école, niveau de classe, catégorie (ESH/EDF/tous)',
      'Affichage nominatif activable/désactivable (toggle-nominative)',
      'Mutuelle CEB'
    ],
    exports: ['PDF statistiques', 'Excel statistiques (export-stats)', 'Impression'],
    features: [
      { module: 'ESH / EDF', items: ['Élèves en situation de handicap (ESH) et élèves déplacés forcés (EDF)', 'Filtres école, niveau et catégorie', 'Affichage nominatif activable', 'Aperçu, export PDF/Excel et impression'] },
      { module: 'Mutuelle CEB', items: ['Cotisations, dons et dépenses, arrêts, transparence'] }
    ],
    scope: {
      type: 'global',
      label: 'Toutes les écoles de la CEB (statistiques ESH/EDF)',
      global: true,
      schoolField: false,
      classField: false,
      followedSchools: false,
      description: 'Lecture seule des données ESH/EDF, exports statistiques.'
    },
    suggestions: [
      'affiche les statistiques ESH / EDF',
      'combien d élèves ESH',
      'combien d élèves EDF',
      'active l affichage nominatif',
      'exporte les statistiques en Excel',
      'imprime les statistiques'
    ],
    help: 'Analysez les élèves vulnérables : statistiques ESH/EDF, filtres par école, niveau et catégorie, affichage nominatif, exports PDF/Excel et impression.'
  },

  responsable_examens: {
    tabs: ['Candidats CEP', 'Épreuve de Sport (EPS) — CM1 / CM2'],
    forms: [
      'Filtres : école, option CEP',
      'KPI candidats CEP et tableau officiel',
      'Épreuve de Sport (EPS) : sélection classe CM1/CM2',
      'Mutuelle CEB (si activée)'
    ],
    exports: ['PDF (candidats CEP, EPS)', 'Excel/CSV (candidats, sport)', 'Word (candidats CEP)', 'Impression'],
    features: [
      { module: 'Candidats CEP', items: ['Filtres école et option CEP', 'KPI candidats et tableau officiel', 'Exports PDF/Excel/Word et impression'] },
      { module: 'Épreuve de Sport (EPS) — CM1 / CM2', items: ['Sélection classe CM1/CM2', 'Données sportives (fiches A/B), export CSV et impression'] }
    ],
    scope: {
      type: 'global',
      label: 'Toutes les écoles de la CEB (candidats CEP et EPS)',
      global: true,
      schoolField: false,
      classField: false,
      followedSchools: false,
      description: 'Lecture seule des candidats CEP et des résultats sportifs, exports officiels.'
    },
    suggestions: [
      'affiche les candidats CEP',
      'combien de candidats CEP',
      "affiche l'épreuve de sport EPS",
      'exporte les candidats en PDF',
      'exporte les candidats en Word',
      'imprime la liste des candidats'
    ],
    help: 'Préparez les examens officiels : candidats CEP par école et option, KPI et tableau officiel, épreuve de sport EPS CM1/CM2, exports PDF/Excel/Word/CSV et impression.'
  },

  super_admin: {
    tabs: ['Année Scolaire & Clôture', 'Comptes & Utilisateurs', 'Écoles de la CEB', 'Suivi des notes saisies', 'Code de la CEB', "Cartes d'Identité Scolaires (CM2)", 'Paramètres de la plateforme'],
    forms: [
      'Année scolaire : sélection/activation, verrouillage/déverrouillage, report automatique, clôture avec confirmation CLOTURER',
      'Comptes : recherche, filtres rôle/école, édition rôle/emploi/école/écoles encadrées, activation/désactivation, assistant IA, libération de classe, réinitialisation mot de passe, suppression',
      'Écoles : création/modification/suppression (sauf écoles officielles), directeur, téléphone, assistant IA école',
      'Suivi des notes : filtres année/trimestre/niveau, tableau par école, export PDF/Excel',
      'Code de la CEB (code d\'accès inscription)',
      'Cartes d\'Identité Scolaires CM2 : sélection école, aperçu, export PDF 8 par page A4',
      'Paramètres de la plateforme : arrière-plan, thème'
    ],
    exports: ['PDF (suivi des notes, cartes scolaires)', 'Excel (suivi des notes)', 'Rapports KPI'],
    features: [
      { module: 'Tableau de bord', items: ['KPI année active, écoles, comptes par rôle, classes, total élèves'] },
      { module: 'Année Scolaire & Clôture', items: ['Activation et verrouillage des années (schoolYearSave, rolloverRunBtn)', 'Report automatique des élèves', 'Clôture de l\'année avec modale de confirmation'] },
      { module: 'Comptes & Utilisateurs', items: ['Création/modification/suppression (save-user, delete-user)', 'Activation/désactivation (toggle-access)', 'Réinitialisation du mot de passe (reset-mdp)', 'Libération d\'une classe (release-class)', 'Activation/masquage de l\'Assistant IA par compte (toggle-assistant)'] },
      { module: 'Écoles de la CEB', items: ['Création/modification/suppression (edit-school, delete-school, schoolSaveBtn)', 'Activation/masquage de l\'Assistant IA par école (toggle-school-assistant)'] },
      { module: 'Suivi des notes saisies', items: ['Monitoring des notes par école, trimestre et niveau', 'Exports PDF/Excel et actualisation'] },
      { module: 'Code de la CEB', items: ['Paramétrage du code d\'accès inscription'] },
      { module: "Cartes d'Identité Scolaires (CM2)", items: ['Sélection école, aperçu et export PDF (8 cartes par page A4)'] },
      { module: 'Paramètres de la plateforme', items: ['Arrière-plan et thème'] }
    ],
    scope: {
      type: 'global',
      label: 'Plateforme CEB de Bagré (toutes écoles et tous comptes)',
      global: true,
      schoolField: false,
      classField: false,
      followedSchools: false,
      description: 'Administration complète : comptes, écoles, année scolaire, suivi des notes, cartes CM2 et assistant IA.'
    },
    suggestions: [
      "nombre d'écoles de la CEB",
      'combien de notes enregistrées',
      'donne les noms des utilisateurs',
      "utilisateurs de l'école Zongo",
      "analyse l'avancement des écoles",
      "active l'assistant pour KABORE Aminata",
      "désactive l'assistant pour l'école Zongo",
      'ouvre les cartes CM2'
    ],
    help: 'Administrez la plateforme : année scolaire et clôture, comptes et utilisateurs, écoles de la CEB, suivi des notes saisies, code CEB, cartes CM2, paramètres et activation de l\'Assistant IA par compte ou par école.'
  },

  agent_bureau_ceb: {
    tabs: [],
    forms: ['Mon profil (nom, identifiant, fonction, structure)'],
    exports: [],
    features: [
      { module: 'Mon profil', items: ['Espace personnel de l\'agent de bureau', 'Nom, identifiant, fonction, structure CEB de Bagré'] },
      { module: 'Paramètres', items: ['Paramètres du compte (openSettings)'] }
    ],
    scope: {
      type: 'self',
      label: 'Espace personnel',
      global: false,
      schoolField: false,
      classField: false,
      followedSchools: false,
      description: 'Consultation de son profil et des paramètres personnels.'
    },
    suggestions: [
      'affiche mon profil',
      'mon contexte',
      'ouvre les paramètres',
      'qui suis je'
    ],
    help: 'Votre espace agent de bureau CEB : profil, identifiant, fonction, structure et paramètres du compte.'
  },

  mutuelle: {
    tabs: ['Cotisations', 'Dons et dépenses', 'Arrêts', 'Transparence'],
    forms: ['Cotisation (agent, montant, année scolaire)', 'Opération (don ou dépense)', 'Arrêt maladie'],
    exports: [],
    features: [
      { module: 'Cotisations', items: ['Liste et paiement des cotisations'] },
      { module: 'Dons et dépenses', items: ['Enregistrement des dons et dépenses'] },
      { module: 'Arrêts', items: ['Arrêts maladie et événements (mariage, baptême, décès, maladie)'] },
      { module: 'Transparence', items: ['Solde de la caisse et bilan de la mutuelle'] },
      { module: 'Bureau de la Mutuelle', items: ['Validation des opérations par le bureau (chef CEB)'] }
    ],
    scope: {
      type: 'global',
      label: 'Mutuelle CEB (partagée)',
      global: true,
      schoolField: false,
      classField: false,
      followedSchools: false,
      description: 'Module partagé : consultation pour tous, validation réservée au bureau.'
    },
    suggestions: [
      'affiche le solde de la mutuelle',
      'liste des cotisations',
      'affiche les opérations de la mutuelle',
      'ajoute une cotisation pour KABORE Aminata',
      'enregistre un don à la mutuelle'
    ],
    help: 'Module Mutuelle CEB : cotisations, dons et dépenses, arrêts, transparence et validation par le bureau.'
  }
};

// ---------------------------------------------------------------------------
// 2. Construction des profils (navigation/actions/modales depuis le vocabulaire)
// ---------------------------------------------------------------------------
function extraActionsFor(role) {
  if (role === 'super_admin') return ['toggle-school-assistant'];
  return [];
}

function buildProfile(role) {
  const key = normalizeRoleKey(role);
  const iface = INTERFACES[key] || INTERFACES.titulaire;
  const detail = PROFILE_DETAILS[key] || PROFILE_DETAILS.titulaire;
  const actions = Array.from(new Set([...(iface.actions || []), ...extraActionsFor(key)]));
  const modals = (iface.modals || []).map(m => m.label);
  const navigation = (iface.navigation || []).map(n => n.label);
  return {
    role: key,
    title: iface.title,
    view: iface.view,
    label: ROLE_LABELS[key] || iface.title,
    navigation,
    screens: getScreensForRole(key),
    tabs: detail.tabs || [],
    actions,
    modals,
    forms: detail.forms || [],
    exports: detail.exports || [],
    features: detail.features || [],
    scope: detail.scope,
    suggestions: detail.suggestions || [],
    help: detail.help || ''
  };
}

export const ROLE_PROFILES = {};
for (const key of Object.keys(PROFILE_DETAILS)) {
  ROLE_PROFILES[key] = buildProfile(key);
}

export const ROLE_PROFILE_KEYS = Object.keys(ROLE_PROFILES);

export function normalizeProfileRole(role) {
  const key = normalizeRoleKey(role);
  if (ROLE_PROFILES[key]) return key;
  if (key === 'admin' || key === 'administrateur' || key === 'admin_principal') return 'super_admin';
  if (key === 'chef') return 'chef_ceb';
  if (key === 'responsable_examens_cep' || key === 'examens') return 'responsable_examens';
  return 'titulaire';
}

/** Profil complet (modules, actions, perimetre, suggestions) du role connecte. */
export function getRoleProfile(role) {
  return ROLE_PROFILES[normalizeProfileRole(role)];
}

/** Perimetre de donnees du profil. */
export function getRoleScope(role) {
  return getRoleProfile(role).scope;
}

/** Suggestions et exemples reels du profil uniquement. */
export function getRoleSuggestions(role, limit) {
  const list = getRoleProfile(role).suggestions.slice();
  return limit && limit > 0 ? list.slice(0, limit) : list;
}

/** Toutes les fonctionnalites (modules + items) du profil. */
export function getRoleFeatures(role) {
  return getRoleProfile(role).features;
}

/** Vrai si la fonctionnalite est reelle pour ce profil (recherche souple). */
export function roleHasFeature(role, text) {
  const q = String(text || '').trim().toLowerCase();
  if (!q) return false;
  const p = getRoleProfile(role);
  const hay = [
    ...p.navigation,
    ...p.tabs,
    ...p.actions,
    ...p.forms,
    ...p.exports,
    ...p.features.flatMap(f => [f.module, ...f.items])
  ].join(' ').toLowerCase();
  return hay.includes(q);
}

/** Message d'aide complet adapte au role (aucun exemple d'un autre profil). */
export function getRoleHelp(role) {
  const p = getRoleProfile(role);
  const lines = [];
  lines.push(`${p.label} — ${p.title}.`);
  lines.push(`Perimetre : ${p.scope.label}.`);
  if (p.features.length) {
    lines.push('Modules disponibles : ' + p.features.map(f => f.module).join(', ') + '.');
  }
  if (p.suggestions.length) {
    lines.push('Exemples de demandes : ' + p.suggestions.map(s => `"${s}"`).join(' ; ') + '.');
  }
  lines.push('Astuce : "aide" pour revoir cette liste, "mes permissions" pour le detail.');
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// 3. Guide interactif « Que puis-je demander ? » par role
// ---------------------------------------------------------------------------
const GUIDE_CATEGORIES = [
  { id: 'consultation', label: 'Consultation' },
  { id: 'action', label: 'Saisie / Action' },
  { id: 'export', label: 'Exports' },
  { id: 'administration', label: 'Administration' }
];

const ROLE_GUIDES = {
  titulaire: {
    consultation: ["combien d'élèves dans ma classe", 'bilan de ma classe au T1', 'qui est le major de la classe T1', 'affiche les absents', 'consulte le PAI du T1', 'affiche les notes manquantes'],
    action: ['mets 8 en lecture à [Nom] T1', 'mets le premier élève absent ce matin', 'marque [Nom], [Nom 2] et [Nom 3] absents ce matin', 'mets 8 en maths à [Nom], [Nom 2] et [Nom 3]', "ajoute l'élève [Nom] [Prénom]"],
    export: ['exporte en PDF', 'télécharge en Excel', 'envoie sur WhatsApp', 'exporte la fiche synthèse en Word'],
    administration: ['mes permissions', 'mon contexte', 'ouvre les paramètres', 'aide']
  },
  directeur: {
    consultation: ['effectifs de mon école', 'affiche toutes les classes', "présence des agents aujourd'hui", "affiche le registre d'appel", "affiche la proposition de fin d'année", 'affiche la fiche synthèse'],
    action: ['crée un examen blanc', "ouvre l'onglet examen blanc", 'affiche la présence des agents', 'pointe les absents du jour'],
    export: ['exporte en PDF', 'télécharge en Excel', 'exporte le registre en PDF', 'envoie sur WhatsApp', 'exporte la synthèse école en Word'],
    administration: ['mes permissions', 'mon contexte', 'ouvre les paramètres', 'aide']
  },
  encadreur: {
    consultation: ['affiche mes écoles', "affiche le registre d'appel", 'affiche les examens blancs', 'bilan examens blancs CEB', 'affiche la fiche synthèse', "synoptique de l'école", 'affiche la synthèse CEB'],
    action: ["ouvre le registre d'appel", 'ouvre les examens blancs', "affiche les propositions de fin d'année"],
    export: ['exporte en PDF', 'exporte la fiche synthèse en Excel', 'exporte la synthèse école en Word', 'envoie sur WhatsApp'],
    administration: ['mes permissions', 'mon contexte', 'ouvre les paramètres', 'aide']
  },
  chef_ceb: {
    consultation: ["nombre d'écoles de la CEB", 'combien de notes enregistrées', 'affiche la liste des agents de la CEB', 'affiche les directeurs et contacts', 'bilan examens blancs CEB', "analyse l'avancement des écoles", 'affiche la synthèse CEB'],
    action: ['ouvre le bureau de la mutuelle CEB', 'consulte la proposition de fin d\'année', 'valide le bureau de la mutuelle'],
    export: ['exporte la fiche synthèse en Excel', 'exporte les agents en Excel', 'exporte le registre en PDF', "exporte la fin d'année en Excel"],
    administration: ['mes permissions', 'mon contexte', 'ouvre les paramètres', 'aide']
  },
  chef_personnel: {
    consultation: ['affiche le personnel de la CEB', 'bilans mensuels des agents par école', "combien d'agents à la CEB", 'affiche la mutuelle CEB'],
    action: ['ouvre la mutuelle CEB', 'consulte les bilans mensuels des agents'],
    export: ['exporte le personnel en Excel', 'exporte le personnel en PDF', 'imprime le bilan mensuel des agents', 'envoie sur WhatsApp'],
    administration: ['mes permissions', 'mon contexte', 'ouvre les paramètres', 'aide']
  },
  statisticien: {
    consultation: ['affiche les statistiques ESH / EDF', "combien d'élèves ESH", "combien d'élèves EDF", 'statistiques par école'],
    action: ["active l'affichage nominatif", "désactive l'affichage nominatif"],
    export: ['exporte les statistiques en PDF', 'télécharge les statistiques en Excel', 'imprime les statistiques'],
    administration: ['mes permissions', 'mon contexte', 'ouvre les paramètres', 'aide']
  },
  responsable_examens: {
    consultation: ['affiche les candidats CEP', 'combien de candidats CEP', "affiche l'épreuve de sport EPS CM1 / CM2"],
    action: ['ouvre les candidats CEP', "ouvre l'épreuve de sport EPS", 'filtre les candidats par école'],
    export: ['exporte les candidats en PDF', 'exporte les candidats en Word', 'télécharge les candidats en Excel', 'imprime la liste des candidats', 'envoie sur WhatsApp'],
    administration: ['mes permissions', 'mon contexte', 'ouvre les paramètres', 'aide']
  },
  super_admin: {
    consultation: ['total des élèves', 'combien de classes actives', "nombre d'utilisateurs", "nombre d'écoles", 'combien de notes enregistrées', "le nombre d'utilisateurs par école", "les noms des utilisateurs par école", "analyse l'avancement des écoles", 'liste les comptes en attente'],
    action: ["active l'assistant pour un utilisateur", "désactive l'assistant pour une école", "active l'assistant pour [Nom]", "désactive l'assistant pour l'école [École]", "donne l'accès à [Nom]", "vérifie si [Nom] a accès et donne-lui l'accès", "vérifie qui n'a pas encore accès"],
    export: ['exporte le suivi des notes en PDF', 'télécharge le suivi des notes en Excel', 'exporte les cartes CM2 en PDF', 'envoie sur WhatsApp'],
    administration: ['ouvre les comptes & utilisateurs', 'ouvre les écoles de la CEB', "ouvre l'année scolaire et clôture", 'ouvre le suivi des notes saisies', 'ouvre les cartes CM2', 'mes permissions', 'aide']
  },
  agent_bureau_ceb: {
    consultation: ['affiche mon profil', 'mon contexte'],
    action: ['affiche mon espace personnel'],
    export: ['envoie sur WhatsApp'],
    administration: ['mes permissions', 'ouvre les paramètres', 'aide']
  },
  mutuelle: {
    consultation: ['affiche le solde de la mutuelle', 'liste des cotisations', 'affiche les opérations de la mutuelle'],
    action: ['ajoute une cotisation pour [Nom]', 'enregistre un don à la mutuelle', 'enregistre une dépense de la mutuelle'],
    export: ['envoie sur WhatsApp'],
    administration: ['mes permissions', 'mon contexte', 'aide']
  }
};

export const GUIDE_CATEGORY_LABELS = GUIDE_CATEGORIES.map(c => c.label);

/** Guide interactif du role : categories Consultation, Saisie/Action, Exports, Administration. */
export function getRoleGuide(role) {
  const key = normalizeProfileRole(role);
  const guide = ROLE_GUIDES[key] || ROLE_GUIDES.titulaire;
  return GUIDE_CATEGORIES.map(cat => ({
    id: cat.id,
    label: cat.label,
    items: (guide[cat.id] || []).slice()
  }));
}

/** Toutes les questions/commandes du guide, ou seulement une categorie. */
export function getRoleGuideItems(role, categoryId) {
  const guide = getRoleGuide(role);
  const cats = categoryId ? guide.filter(c => c.id === categoryId) : guide;
  return cats.flatMap(c => c.items);
}

/** Comptage de couverture (tests et diagnostic). */
export function roleProfilesStats() {
  const perRole = {};
  for (const key of ROLE_PROFILE_KEYS) {
    const p = ROLE_PROFILES[key];
    perRole[key] = {
      navigation: p.navigation.length,
      tabs: p.tabs.length,
      actions: p.actions.length,
      modals: p.modals.length,
      forms: p.forms.length,
      exports: p.exports.length,
      features: p.features.length,
      suggestions: p.suggestions.length
    };
  }
  return { roles: ROLE_PROFILE_KEYS.length, perRole };
}
