# Cartographie exhaustive des interfaces — Plateforme CEB Bagré

Date de la cartographie : 26 décembre 2026.  
Projet : `educ-ceb-bagre` (Vite + Vue/React, Supabase).  
Rôle : document de référence pour les Lots 6 à 9 de l'agent IA.  
Aucune modification de code n'a été effectuée pour cette mission.

## 1. Sources examinées

Fichiers principaux :

- `src/main.js` : routage des vues selon le rôle, état global, settings, sauvegarde.
- `src/utils/navigation.js` : tiroir de navigation, modales, historique.
- `src/utils/permissions.js` : rôles d'écriture et verrouillage d'année.
- `src/views/*.js` : interfaces par rôle.
- `src/views/mutuelle.js` : module mutuelle partagé.
- `src/utils/*.js` : modules métier (notes, bulletins, registre, PAI, examens blancs, synthèses, fin d'année, statistiques, cartes scolaires).
- `supabase/migrations` et `supabase_setup.sql` : structures et RLS (non appliqués ici).

Rôles authentifiés et vues routées (`src/main.js`, `routeToDashboard`) :

- `titulaire` → `src/views/titulaire.js`
- `directeur` → `src/views/directeur.js`
- `encadreur` → `src/views/encadreur.js`
- `chef_ceb` → `src/views/chef-ceb.js`
- `chef_personnel` → `src/views/chef-personnel.js`
- `statisticien` → `src/views/statisticien.js`
- `responsable_examens` → `src/views/responsable-examens.js`
- `super_admin` → `src/views/admin-principal.js` (alias `src/views/admin.js`)
- `agent_bureau_ceb` → `src/views/agent-bureau-ceb.js` (27 lignes, vue légère / tableau de bord générique possible)
- rôle inconnu → `src/views/dashboard.js`

L'assistant IA est monté sur toutes les vues authentifiées non login/register (`syncAssistant`).

## 2. Éléments communs à toutes les interfaces

### 2.1 Authentification et session

- Login : `src/views/login.js` (`renderLogin`, `setupLogin`).
- Inscription : `src/views/register.js` (`renderRegister`, `setupRegister`).
- Mot de passe oublié : `src/views/login.js` (`renderForgotPassword`).
- Déconnexion : `window.logout()` présent sur chaque interface.
- Compte désactivé / en attente : blocage dans `src/main.js` (`blockDeactivatedSession`, `est_actif`).
- Mode démonstration : stockage local (`demoGetAccounts`), rôle forcé `titulaire`.

### 2.2 Navigation commune

- Tiroir mobile : `.app-drawer-overlay` géré par `src/utils/navigation.js`.
- Touche retour mobile : fermeture modales/tiroir puis retour à la section d'accueil.
- Escape : ferme tiroir, aperçu, modale.
- Paramètres : bouton global `mountSettingsButton()` dans `src/main.js`.
- Sauvegarde : `openBackupModal()` (Excel .xlsx + Google Drive).
- Présence : `touchPresence`, `derniere_activite`.

### 2.3 Paramètres utilisateur (`openSettings`, `src/main.js`)

Champs : matricule, nom, prénom, sexe, date de naissance, niveau d'étude, emploi, fonction (lecture seule), date de prise de service, lieu de travail, école (pour rôles scolaires), classe tenue, division A/B/C, écoles encadrées (encadreur), structure (rôles district), WhatsApp, signature (encre bleue), cachet (directeur/chef CEB), arrière-plan, confort d'affichage, thème.  
Super admin : année scolaire, gestion des comptes utilisateurs.  
Désactivation de compte (affectation hors province) : bouton `🚪 Affecté hors de la province — Désactiver mon compte`.

### 2.4 Assistant IA

- Monté par `mountAssistant` (`src/assistant/AssistantCebBagre.js`) dans `syncAssistant`.
- Accès aux outils scolaires selon rôle et année verrouillée.
- Audit persistant prévu par migration `014_assistant_audit_log.sql` (non appliquée).

## 3. Interface Titulaire

Fichier : `src/views/titulaire.js`.  
Rôle authentifié : `titulaire`. Peut aussi être utilisé par un directeur en mode classe (`switchToClasseMode`).

### 3.1 Tableau de bord / shell

- En-tête : titre de page dynamique, sous-titre, badge année/trimestre, indication mobile.
- Actions globales en-tête : `📄 Exporter en PDF`, `📤 Partager le PDF`.
- Actions rapides mobiles : Notes, Élèves, Bulletins, Synthèse, Appel (`mountQuickActions`).
- Si directeur en mode classe : bouton `🏫 Retour Direction`.

### 3.2 Navigation (16 entrées)

1. `🏠 Ma classe`
2. `👥 Élèves`
3. `📅 Registre d'appel`
4. `📚 Matières`
5. `✍️ Cahier de notes`
6. `📄 Bulletins trimestriels`
7. `📘 Bulletins annuels`
8. `📋 Fiche Synthèse`
9. `📊 Synoptique de la classe`
10. `📊 Synoptique de l'école`
11. `📊 Moyenne annuelle`
12. `🎓 Proposition fin d'année`
13. `📝 Évaluer une classe`
14. `📝 Noter un examen blanc`
15. `🤝 Mutuelle CEB`
16. `📊 Exports`

### 3.3 Boutons et actions (data-action)

`add-student`, `annual-bulletins-pdf`, `cancel-redoubler`, `choose-class`, `cloture-mois`, `create-class`, `csv-annual-bulletins`, `csv-annuel`, `csv-closed-months`, `csv-prop`, `csv-reg`, `csv-synth`, `delete-matiere`, `delete-student`, `dictate-notes`, `edit-matiere`, `edit-student`, `eval-bulletins-preview`, `eval-cahier-excel`, `eval-cahier-preview`, `eval-cahier-ranked`, `eval-save-notes`, `exam-refresh`, `exam-remove-subject`, `exam-save-notes`, `exam-sport-csv`, `exam-sport-print`, `exam-sport-save`, `exam-synthese-pdf`, `exam-synthese-preview`, `exam-synthese-xlsx`, `exam-tab`, `export-grades`, `export-notes-xlsx`, `export-pdf`, `export-students`, `fin-annee-stats-excel`, `fin-annee-stats-preview`, `fin-annee-tab`, `go-matieres`, `grade-progress-chip`, `move-matiere-down`, `move-matiere-up`, `pa-toggle`, `pdf-annuel`, `pdf-appel`, `pdf-closed-months`, `pdf-prop`, `pdf-reg`, `preview-annual-bulletins`, `preview-annuel`, `preview-closed-months`, `preview-notes`, `preview-notes-ranked`, `preview-prop`, `preview-reg`, `preview-synth`, `reg-mode`, `save-all-notes`, `save-pai`, `save-student-next`, `save-synthese`, `select-day`, `share-pdf`, `student-card-next`, `student-card-prev`, `synth-pdf`, `synth-word`, `toggle-drawer`, `toggle-redoubler`, `validate-day`, `validate-redoubler`, `visa-jour-directeur`, `visa-jour-encadreur`.

### 3.4 Formulaires et données

- Élèves : ajout/modification/suppression, photo, sexe, date de naissance, statut Nouveau/Redoublant, handicap/EDF, notes sportives.
- Matières : nom, coefficient, ordre, ajout/suppression.
- Notes : saisie par matière/trimestre, brouillon, sauvegarde tout, dictée vocale (`dictate-notes`), progression (`grade-progress-chip`).
- PAI : saisie et sauvegarde (`save-pai`, `pa-toggle`).
- Registre : sélection de jour, validation, visa directeur/encadreur, export PDF/CSV.
- Synthèse : sauvegarde (`save-synthese`), aperçu/export PDF/Word.
- Proposition fin d'année : décisions Passe/Redouble/Abandon/Transféré/Décédé, CCEB, flags, statistiques, export.
- Examens blancs : création/suppression matière, saisie notes, sport, export PDF/Excel.
- Bulletins : trimestriels et annuels, aperçu PDF, CSV.
- Mutuelle : accès via `mountMutuelleView`.

### 3.5 Modules et permissions

- Écriture : créer/modifier/supprimer élèves, matières, notes, PAI, proposition, examens blancs.
- Lecture : bulletins, synthèses, registre.
- Validation : visa directeur/encadreur sur registre et jour.
- Export : PDF, Excel/CSV, Word selon module.
- Périmètre : classe tenue + école; données d'autres classes en lecture selon accès (évaluation d'une classe).
- Année verrouillée : écriture bloquée par `canWrite`.

### 3.6 Relations

- Prépare proposition de fin d'année pour sa classe.
- Envoie registre/appel et visas.
- Directeur consulte et valide.
- Encadreur consulte propositions de l'école.
- Statisticien lit données ESH/EDF.
- Responsable examens lit examens blancs (lecture globale).

## 4. Interface Directeur

Fichier : `src/views/directeur.js`.  
Rôle : `directeur`. Peut basculer en mode classe (`switchToClasseMode`) si `class_id` présent.

### 4.1 Tableau de bord / shell

- Titre dynamique, sous-titre, badge année/trimestre.
- Actions globales : export PDF/partage selon page.
- Mode classe : bouton retour direction.

### 4.2 Navigation (18 entrées)

1. `🏫 Mon école`
2. `📚 Toutes les classes`
3. `👥 Effectifs centralisés`
4. `📋 Fiche Synthèse`
5. `📊 Synoptique de la classe`
6. `📊 Synoptique de l'école`
7. `📅 Registre d'appel`
8. `🎓 Proposition de fin d'année`
9. `🗓️ Année scolaire & Report`
10. `📝 Créer un examen blanc`
11. `👥 Présence des agents`
12. `📝 Évaluer une classe`
13. `📄 Bulletins`
14. `🤝 Mutuelle CEB`
15. `📊 Exports` (selon code, présent dans top-actions)
16. `📊 Bilan Examens Blancs CEB` (selon code, présent dans encadreur/chef; à vérifier directeur)
17. `📊 Synthèse Examens Blancs`
18. `🪪 Cartes` non exposé (admin seulement)

Navigation exacte confirmée : 15 boutons listés aux lignes 124-137 + `evaluer`, `bulletins`, `mutuelle`. Il y a aussi onglet `dir-exam-tab`.

### 4.3 Boutons et actions (data-action)

`add-student`, `agent-daily-pdf`, `agent-monthly-excel`, `agent-monthly-pdf`, `agent-monthly-preview`, `agent-monthly-print`, `agent-monthly-save`, `agent-monthly-submit`, `agent-save-daily`, `agent-set-presence`, `dir-add-student`, `dir-eval-bulletins`, `dir-eval-cahier`, `dir-eval-cahier-excel`, `dir-eval-cahier-ranked`, `dir-eval-save`, `dir-exam-create`, `dir-exam-export-pdf`, `dir-exam-export-xlsx`, `dir-exam-preview`, `dir-exam-remove-subject`, `dir-exam-save-notes`, `dir-exam-sport-csv`, `dir-exam-sport-preview`, `dir-exam-sport-print`, `dir-exam-tab`, `dir-reg-csv`, `dir-reg-pdf`, `dir-reg-preview`, `dir-reg-summary-csv`, `dir-reg-summary-pdf`, `dir-reg-summary-preview`, `dir-release-teacher`, `dir-toggle-account`, `export-csv`, `export-pdf`, `grade-progress-chip`, `preview-current`, `school-term-excel`, `school-term-preview`, `school-term-print`, `share-pdf`, `visa-directeur`.

### 4.4 Formulaires et données

- École : création/modification de classes, affectation titulaire.
- Élèves : ajout/modification/suppression (école entière).
- Registre : sélection classe/jour, validation, visa, export.
- Examens blancs : création, saisie notes, sport, export.
- Agents : présence quotidienne et mensuelle, soumission, validation.
- Proposition fin d'année : consultation/validation des propositions des titulaires.
- Année scolaire : report automatique, verrouillage (admin only, mais consultation).
- Évaluation d'une classe : cahier de notes, bulletins, synthèses.
- Mutuelle : accès.

### 4.5 Modules et permissions

- Écriture : gestion classes/élèves, notes, examens, agents, proposition (validation).
- Validation : visa directeur sur registre, validation proposition.
- Supervision : présence agents, toutes classes de l'école.
- Export : PDF/Excel/CSV/Word.
- Périmètre : école (`school_id`/`ecole_id`), classes de l'école.
- Année verrouillée : écriture bloquée.

### 4.6 Relations

- Reçoit propositions des titulaires de son école.
- Valide et transmet au chef CEB/encadreur.
- Peut déléguer/évaluer une classe.
- Consulte agents de l'école.
- Accès mutuelle selon droits.

## 5. Interface Encadreur

Fichier : `src/views/encadreur.js`.  
Rôle : `encadreur`. Périmètre : écoles encadrées (`ecoles_encadrees` / `followed_schools`).

### 5.1 Navigation (12 entrées)

1. `🏫 Mes écoles`
2. `📅 Registre d'appel`
3. `🎓 Examens Blancs`
4. `📊 Bilan Examens Blancs CEB`
5. `📋 Fiche Synthèse`
6. `📊 Synoptique de la classe`
7. `📊 Synoptique de l'école`
8. `📊 Synthèse CEB`
9. `🎓 Proposition de fin d'année`
10. `📊 Synthèse Examens Blancs`
11. `🤝 Mutuelle CEB`
12. (selon code) `📊 Fiche Synthèse` déjà; pas de `Exports` global mais exports par module.

### 5.2 Boutons et actions

`enc-exam-export-pdf`, `enc-exam-export-xlsx`, `enc-exam-preview`, `enc-reg-csv`, `enc-reg-pdf`, `enc-reg-preview`, `enc-reg-summary-csv`, `enc-reg-summary-pdf`, `enc-reg-summary-preview`, `enc-school-synth-pdf`, `enc-school-synth-word`, `export-pdf`, `export-synthese`, `fiche-excel`, `fs-synth-pdf`, `fs-synth-word`, `preview-quarterly-synth`, `visa-encadreur`.

### 5.3 Formulaires et données

- Écoles encadrées : sélection école/classe.
- Registre : consultation, visa encadreur, export.
- Examens blancs : saisie/consultation selon affectation, export.
- Synthèse : fiche synthèse, synoptique classe/école, synthèse CEB, export PDF/Word/Excel.
- Proposition fin d'année : consultation des propositions des écoles affectées, visa.
- Mutuelle : accès.

### 5.4 Permissions

- Consultation : registres, examens, synthèses, propositions des écoles affectées.
- Validation : visa encadreur.
- Export : PDF/Excel/CSV/Word.
- Écriture : limitée aux visas et validations; pas de saisie de notes.
- Périmètre : écoles encadrées uniquement.
- Année verrouillée : écriture bloquée.

### 5.5 Relations

- Consulte propositions des directeurs/titulaires des écoles affectées.
- Valide et transmet au chef CEB.
- Supervise registres et examens.

## 6. Interface Chef de la CEB (Chef SEP)

Fichier : `src/views/chef-ceb.js`.  
Rôle : `chef_ceb`. Périmètre : toutes les écoles de la CEB.

### 6.1 Navigation (11 entrées)

1. `📋 Fiche Synthèse`
2. `📝 Examens Blancs`
3. `📊 Bilan Examens Blancs CEB`
4. `📊 Synoptique de l'école`
5. `📊 Synthèse CEB`
6. `📅 Registre d'appel journalier & Fiche d'arrêt mensuel`
7. `👥 Liste de tous les agents de la CEB`
8. `🏫 Liste des Directeurs et Contacts`
9. `🎓 Proposition de fin d'année`
10. `🤝 Mutuelle CEB`
11. `🤝 Bureau de la Mutuelle CEB`

### 6.2 Boutons et actions

`agents-excel`, `agents-print`, `chef-exam-export-pdf`, `chef-exam-export-xlsx`, `chef-exam-preview`, `directors-excel`, `directors-print`, `fiche-excel`, `fiche-print`, `fiche-share-pdf`, `fin-annee-excel`, `fin-annee-preview`, `fin-annee-print`, `mutuelle-bureau-validate`, `register-excel`, `register-mode`, `register-print`.

### 6.3 Formulaires et données

- Fiche synthèse : filtres école/classe/trimestre, export PDF/Excel/partage.
- Examens blancs : consultation, export PDF/Excel, aperçu.
- Synoptique école/CEB : consultation, export.
- Registre : consultation, export.
- Agents : liste, impression/export.
- Directeurs : liste, impression/export.
- Proposition fin d'année : consultation/validation globale, export.
- Mutuelle : accès utilisateur + bureau (validation `mutuelle-bureau-validate`).

### 6.4 Permissions

- Consultation : toutes les écoles de la CEB.
- Validation : proposition fin d'année, bureau mutuelle.
- Export : PDF/Excel.
- Écriture : limitée aux validations et paramètres personnels.
- Périmètre : toutes les écoles de la CEB.

### 6.5 Relations

- Supervise directeurs, encadreurs, titulaires.
- Consulte propositions de fin d'année de toutes les écoles.
- Accès bureau mutuelle pour validation.

## 7. Interface Chef du Personnel

Fichier : `src/views/chef-personnel.js`.  
Rôle : `chef_personnel`. Périmètre : CEB de Bagré.

### 7.1 Navigation (3 entrées)

1. `👥 Personnel de la CEB`
2. `📊 Bilans mensuels des agents (par école)`
3. `🤝 Mutuelle CEB`

### 7.2 Boutons et actions

`agent-report-excel`, `agent-report-preview`, `agent-report-print`, `export-pdf`, `export-personnel`, `preview-current`, `print-personnel`.

### 7.3 Formulaires et données

- Annuaire personnel : vues complète, par niveau, emploi, âge, classe; filtres; export PDF/Excel/CSV.
- Bilans mensuels agents : sélection mois/école, aperçu, export PDF/Excel, impression.
- Mutuelle : accès.

### 7.4 Permissions

- Consultation : annuaire et bilans.
- Export : PDF/Excel/CSV/impression.
- Écriture : aucune sur données scolaires (lecture seule).
- Périmètre : CEB de Bagré (tous agents).

### 7.5 Relations

- Consulte données agents saisies par directeurs.
- Exporte pour administration.

## 8. Interface Statisticien

Fichier : `src/views/statisticien.js`.  
Rôle : `statisticien`. Périmètre : CEB de Bagré, toutes écoles.

### 8.1 Navigation (2 entrées)

1. `📊 ESH / EDF`
2. `🤝 Mutuelle CEB`

### 8.2 Boutons et actions

`export-pdf`, `export-stats`, `preview-stats`, `print-stats`, `toggle-nominative`.

### 8.3 Formulaires et données

- Filtres : école, niveau de classe, catégorie (ESH/EDF/tous).
- Affichage nominatif activable/désactivable.
- Export PDF/Excel/impression.

### 8.4 Permissions

- Consultation : élèves vulnérables (ESH/EDF).
- Export : PDF/Excel/impression.
- Écriture : aucune.
- Périmètre : toutes les écoles de la CEB.

### 8.5 Relations

- Lit données élèves saisies par titulaires/directeurs.
- Exporte pour statistiques CEB.

## 9. Interface Responsable des Examens

Fichier : `src/views/responsable-examens.js`.  
Rôle : `responsable_examens`. Périmètre : CEB de Bagré (candidats CEP CM2).

### 9.1 Navigation (2 onglets)

1. `🎓 Candidats CEP`
2. `🏃 Épreuve de Sport (EPS) — CM1 / CM2`

### 9.2 Boutons et actions

`re-export-csv`, `re-export-pdf`, `re-export-word`, `re-print`, `re-sport-csv`, `re-sport-print`, `re-tab`.

### 9.3 Formulaires et données

- Filtres : école, option CEP.
- KPI candidats.
- Tableau officiel candidats.
- Export PDF/Excel/Word/impression.
- Sport EPS : sélection classe CM1/CM2, export/impression.

### 9.4 Permissions

- Consultation : candidats CEP et résultats sportifs.
- Export : PDF/Excel/Word/impression.
- Écriture : aucune (lecture seule).
- Périmètre : toutes les écoles de la CEB.

### 9.5 Relations

- Lit données examens blancs et élèves CM2.
- Exporte pour examens officiels.

## 10. Interface Administrateur Principal

Fichier : `src/views/admin-principal.js` (alias `src/views/admin.js`).  
Rôle : `super_admin`. Accès via `/admin` ou paramètre.

### 10.1 Tableau de bord

KPI : année scolaire active, nombre d'écoles, comptes utilisateurs (détail par rôle), classes, total élèves.

### 10.2 Navigation (7 onglets)

1. `📅 Année Scolaire & Clôture`
2. `👥 Comptes & Utilisateurs`
3. `🏫 Écoles de la CEB`
4. `📈 Suivi des notes saisies`
5. `🔐 Code de la CEB`
6. `🪪 Cartes d'Identité Scolaires (CM2)`
7. `⚙️ Paramètres de la plateforme`

### 10.3 Boutons et actions

`admin-return`, `delete-school`, `delete-user`, `edit-school`, `release-class`, `reset-mdp`, `save-user`, `toggle-access`.  
Plus boutons dans le HTML : `schoolYearSave`, `rolloverRunBtn`, `closureOpenBtn`, `accountsRefreshBtn`, `notesRefreshBtn`, `notesPdfBtn`, `notesXlsxBtn`, `schoolSaveBtn`, `schoolResetBtn`, `saveRegCodeBtn`, `cartesRefreshBtn`, `cartesPdfBtn`, `saveThemeBtn`, `closureConfirmBtn`, `closureCancelBtn`, `closureModalX`.  
Onglets : `data-admin-tab`.

### 10.4 Formulaires et données

- Année scolaire : sélection/activation, verrouillage/déverrouillage par année, report automatique des élèves, clôture avec confirmation `CLOTURER`.
- Comptes : recherche, filtres rôle/école, édition rôle/emploi/école/écoles encadrées, activation/désactivation, libération de classe, réinitialisation mot de passe, suppression (comptes de test vides).
- Écoles : création/modification/suppression (sauf écoles officielles), directeur, téléphone.
- Suivi des notes : filtres année/trimestre/niveau, tableau par école, export PDF/Excel.
- Code CEB : code d'accès inscription.
- Cartes CM2 : sélection école, prévisualisation, export PDF (8 par page A4).
- Paramètres plateforme : arrière-plan, thème.

### 10.5 Permissions

- Écriture : toutes les opérations administratives.
- Validation : activation/désactivation comptes, clôture année.
- Supervision : KPI, suivi notes, présence.
- Périmètre : global CEB de Bagré.

### 10.6 Relations

- Gère tous les comptes et écoles.
- Contrôle l'année scolaire et le verrouillage.
- Accès aux cartes CM2 réservé.

## 11. Module Mutuelle (partagé)

Fichier : `src/views/mutuelle.js`.  
Accès : titulaire, directeur, encadreur, chef CEB, chef personnel, statisticien, responsable examens (selon navigation).  
Fonctions : cotisations, dons, arrêts, transparence.  
Bureau mutuelle : validation par chef CEB (`mutuelle-bureau-validate`).  
Permissions : consultation globale; validation réservée au bureau.

## 12. Tableau récapitulatif transversal des modules

| Module | Titulaire | Directeur | Encadreur | Chef CEB | Chef Personnel | Statisticien | Resp. Examens | Admin Principal |
|---|---|---|---|---|---|---|---|---|
| Ma classe / élèves | Écriture | Écriture (école) | Lecture | Lecture | Lecture | Lecture | Lecture | Supervision |
| Matières | Écriture | Écriture | Lecture | Lecture | Lecture | Lecture | Lecture | Supervision |
| Cahier de notes | Écriture | Écriture/validation | Lecture | Lecture | Lecture | Lecture | Lecture | Suivi |
| Bulletins trimestriels/annuels | Génération | Génération/validation | Lecture | Lecture | Lecture | Lecture | Lecture | Supervision |
| Registre d'appel | Saisie/visa | Validation | Visa encadreur | Consultation | Lecture | Lecture | Lecture | Supervision |
| Fiche synthèse | Écriture/export | Écriture/export | Consultation/export | Consultation/export | Lecture | Lecture | Lecture | Supervision |
| Synoptique classe/école/CEB | Consultation/export | Consultation/export | Consultation/export | Consultation/export | Lecture | Lecture | Lecture | Supervision |
| Proposition fin d'année | Préparation | Validation | Consultation/visa | Validation globale | Lecture | Lecture | Lecture | Supervision |
| Examens blancs | Saisie | Création/saisie | Consultation/saisie selon affectation | Consultation/export | Lecture | Lecture | Consultation/export | Supervision |
| Mutuelle | Consultation | Consultation | Consultation | Bureau/validation | Consultation | Consultation | Consultation | Supervision |
| Agents / présence | Lecture | Saisie/validation | Consultation | Consultation/export | Bilans/export | Lecture | Lecture | Supervision |
| Statistiques ESH/EDF | Lecture | Lecture | Lecture | Lecture | Lecture | Écriture/export | Lecture | Supervision |
| Candidats CEP | Lecture | Lecture | Lecture | Lecture | Lecture | Lecture | Consultation/export | Supervision |
| Cartes scolaires CM2 | Non | Non | Non | Non | Non | Non | Non | Export PDF |
| Année scolaire/clôture | Non | Consultation | Non | Non | Non | Non | Non | Écriture |
| Comptes/écoles | Non | Non | Non | Non | Non | Non | Non | Écriture |

## 13. Légende de statut

- Fonctionnalité opérationnelle : implémentée et routée.
- Partiellement opérationnelle : dépend d'une colonne/table optionnelle ou d'un cache.
- Bouton présent mais action non implémentée : à vérifier au cas par cas; la liste data-action ci-dessus correspond à des handlers dans setup.
- Inaccessible selon permissions : bloqué par rôle, année verrouillée ou périmètre.
- Non vérifié : non testé dans cette mission (aucune exécution UI).

## 14. Fichiers backend et services associés (extraits)

- `src/utils/notes.js`, `cahier-notes.js`, `bulletin.js`, `synthese.js`, `tableau-synoptique.js`.
- `src/utils/registre.js`, `attendance.js`, `pai.js`.
- `src/utils/fin-annee.js`, `rollover.js`.
- `src/utils/examens-blancs.js`, `examens-blancs-sport.js`.
- `src/utils/stats.js`, `effectifs.js`.
- `src/utils/agents.js`, `teachers.js`, `profileLite.js`.
- `src/utils/mutuelle.js` (via `src/views/mutuelle.js`).
- `src/utils/carte-scolaire.js`, `export.js`, `preview.js`, `signature.js`, `stamp.js`.
- `src/utils/school-year.js`, `schools.js`, `students.js`, `matieres.js`.
- `src/utils/permissions.js`, `account-status.js`.
- `src/assistant/*` : agent IA et outils.

## 15. Remarques pour les Lots 6 à 9

- L'agent IA doit respecter les mêmes périmètres que l'interface (école, classe, écoles encadrées).
- Les écritures doivent être bloquées si l'année est verrouillée.
- Les modules mutuelle et examens blancs sont sensibles et doivent rester soumis aux permissions.
- La proposition de fin d'année suit un circuit : titulaire → directeur → encadreur → chef CEB.
- Les exports sont nombreux; l'agent peut proposer des synthèses mais ne doit pas inventer de données.
- Les cartes scolaires CM2 sont réservées à l'administrateur principal.