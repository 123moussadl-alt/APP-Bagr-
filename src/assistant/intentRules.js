import { normalizeText } from './text.js';
import { expandSynonyms as expandRef, missingFeatureMessage, resolveFollowupTerm, isContextFollowup } from './referential.js';
import { findScreen, hasScreenKeyword } from './vocabulaireCeb.js';

/**
 * Règles d'intention (priorité décroissante).
 * Chaque règle : { tool, priority, test(c), build(clause, c, memory, helpers) }.
 * Les tests sont des expressions régulières souples, pas des exemples figés.
 */

const OPEN_VERB_RE = /^(affiche|ouvre|montre|va sur|va a|accede a|acceder a|clique sur|ouvre moi|affiche moi|montre moi)\b/;
const MODULE_SCREEN_RE = /\b(fiche|feuille synthese|synthese|registre|appel du jour|appel journalier|cahier|bulletin|synoptique|moyennes annuelles|moyenne annuelle|proposition|examen blanc|examens blancs|mutuelle|matieres|statistiques|agents|eleves|tableau|dashboard|emploi du temps)\b/;

export const INTENT_RULES = [
  // Ouverture reelle d'un ecran/module : prioritaire sur les consultations textuelles.
  { tool: 'naviguer', priority: 99.5, test: (c) => OPEN_VERB_RE.test(c) && (MODULE_SCREEN_RE.test(c) || hasScreenKeyword(c)) },
  // Activation / masquage de l'assistant par commande Admin (super_admin).
  { tool: 'gerer_acces_assistant', priority: 97.9, test: (c) => /assistant/.test(c) && /(active|activer|desactive|desactiver|masque|masquer|cache|cacher|affiche|afficher|bloque|bloquer|reactive|reactiver|autorise|autoriser|retire|retirer|enleve|enlever|rends visible|rendre visible)/.test(c) && !/permission|module|comment|est ce que|est il|est elle|statut|quel est/.test(c) },
  // Verification / activation des comptes en attente (super_admin) : est_actif = false -> true.
  { tool: 'gerer_acces_compte', priority: 97.8, test: (c) => ((/(compte|comptes|acces|permission)/.test(c) && /(en attente|pas encore|n a pas|n ont pas|sans acces|sans permission)/.test(c) && !/assistant|module|mon role|mon profil|mes permissions|mon acces/.test(c)) || (/(donne|donner|accorde|accorder|active|activer|valide|valider)/.test(c) && /(compte|comptes|acces|permission)/.test(c) && !/assistant/.test(c)) || (/(verifie|verifier)/.test(c) && /(compte|comptes)/.test(c) && !/assistant/.test(c))) },
  // Aide et exemples adaptes au profil connecte.
  { tool: 'aide_profil', priority: 97.6, test: (c) => /^(aide|aidez|aider|help)$/.test(c) || /(peux|puis|sais|pouvez|savez)\s*(tu|je|vous)\s*faire/.test(c) || /(montre|affiche|donne)[a-z ]*(ce que tu peux faire|tes actions|tes exemples|ton aide|tes fonctionnalites)/.test(c) || /^(comment ca marche|comment utiliser l assistant|mode d emploi|actions disponibles|besoin d aide|je ne sais pas quoi faire)$/.test(c) },
  // Decision de conseil de fin d annee (ecriture sensible, confirmation)
  { tool: 'decision_fin_annee', priority: 98.5, test: (c) => (/^(mets|met|enregistre|enregistrer|decide|decider|marque|marquer|donne|donner|passe|redouble|abandon|transfere|decede|admis)\b/.test(c) && /(passe|redouble|abandon|transfere|decede|admis)/.test(c)) || /(decision|conseil).*(passe|redouble|abandon|transfere|decede|admis)|(passe|redouble|abandon|transfere|decede|admis).*(decision|conseil)/.test(c) },
  { tool: 'preparer_ecriture', priority: 101, test: (c) => /prepar|prepare/.test(c) && /ecriture|modification|suppression|insertion/.test(c) },
  // Consultation des absences (lecture, pas de pointage)
  { tool: 'consulter_absences', priority: 83, test: (c) => (/absent|absence|manque|manquant|pas present|presents|repondu a l appel/.test(c)) && !/mets|mettre|pointe|pointer|marqu|marque/.test(c) },
  // Consultation PAI (lecture)
  { tool: 'consulter_pai', priority: 82, test: (c) => (/pai|parametres annuels individuels/.test(c)) && !/saisir|enregistr|creer/.test(c) },
  // Consultation des notes (lecture)
  { tool: 'consulter_notes', priority: 81, test: (c) => /note/.test(c) && /affiche|montre|donne|liste|voir|consult/.test(c) && !/mets|mettre|saisir/.test(c) && !/(effectif|combien)/.test(c) },
  // Tableau synoptique -> navigation
  { tool: 'naviguer', priority: 76, test: (c) => /synoptique/.test(c) },
  { tool: 'decouvrir_schema', priority: 99, test: (c) => /schema|tables|colonnes|structure|decouvrir/.test(c) },
  { tool: 'decrire_table', priority: 98, test: (c) => /decrire/.test(c) && /table/.test(c) },
  { tool: 'rechercher_croise', priority: 97, test: (c) => /croise|joindre|relation/.test(c) },
  { tool: 'scanner_interface', priority: 100, test: (c) => /scan|inspecter/.test(c) && /interface|onglet|bouton/.test(c) },
  { tool: 'permissions', priority: 96, test: (c) => /permission|droit|acces|module/.test(c) && /mon|mes|profil|role/.test(c) },
  { tool: 'verifier_permission', priority: 95, test: (c) => /verif/.test(c) && /permission|acces|droit/.test(c) },
  { tool: 'perimetre_donnees', priority: 94, test: (c) => /perimetre|scope|donnees accessibles/.test(c) },
  { tool: 'info_contexte', priority: 95, test: (c) => /contexte|qui suis je|mon role|mon ecole/.test(c) },
  { tool: 'mutuelle_solde', priority: 90, test: (c) => /mutuelle|cotisation|solde/.test(c) },
  { tool: 'mutuelle_ajouter_cotisation', priority: 93, test: (c) => /cotisation/.test(c) && /enregistr|ajout|payer|prepar/.test(c) },
  { tool: 'mutuelle_ajouter_operation', priority: 93, test: (c) => /mutuelle/.test(c) && /operation|don|depense/.test(c) && /enregistr|ajout|prepar/.test(c) },
  { tool: 'examens_blancs_saisir_note', priority: 92, test: (c) => /examen blanc/.test(c) && /note|saisir|corriger/.test(c) },
  { tool: 'mutuelle_cotisations', priority: 89, test: (c) => /mutuelle/.test(c) && /cotisation|liste/.test(c) },
  // Avancement de la saisie des notes par ecole (ecoles sans note, en cours, actives).
  { tool: 'analyser_avancement_ecoles', priority: 93.3, test: (c) => /(avancement|saisie des notes|ecoles? (qui|sans|n ont pas|n a pas)|ecoles? les plus actives|activite des ecoles|suivi des notes|monitoring des notes|n ont pas de notes|sans aucune note)/.test(c) && /(ecole|ecoles|note|notes)/.test(c) },
  { tool: 'analyser_classe', priority: 92, test: (c) => /bilan|analyse/.test(c) && /classe/.test(c) },
  { tool: 'analyser_ecole', priority: 92, test: (c) => /bilan|analyse/.test(c) && /ecole/.test(c) },
  { tool: 'synthese_ceb', priority: 93, test: (c) => /bilan general|bilan ceb|synthese/.test(c) },
  { tool: 'detecter_anomalies', priority: 91, test: (c) => /anomalie/.test(c) },
  { tool: 'recommandations', priority: 90, test: (c) => /recommandation|actions? a envisager/.test(c) },
  { tool: 'comparer_trimestres', priority: 90, test: (c) => /compar/.test(c) && /trimestre/.test(c) },
  { tool: 'comparer_ecoles', priority: 90, test: (c) => /compar/.test(c) && /ecole/.test(c) },
  { tool: 'tendances_eleves', priority: 90, test: (c) => /progression|regression|tendance/.test(c) },
  { tool: 'mutuelle_operations', priority: 89, test: (c) => /mutuelle/.test(c) && /operation|don|depense/.test(c) },
  { tool: 'examens_blancs', priority: 87, test: (c) => /examen blanc/.test(c) && /liste|quels|quelles/.test(c) },
  { tool: 'classement', priority: 88, test: (c) => /major|premier de la classe|classement|rang|meilleur/.test(c) },
  { tool: 'moyenne_classe', priority: 86, test: (c) => /moyenne/.test(c) },
  { tool: 'metriques_classe', priority: 85, test: (c) => /bilan|analyse|resultat|performance|difficulte|en echec|faible/i.test(c) },
  { tool: 'notes_manquantes', priority: 84, test: (c) => /pas de note|sans note|non note/i.test(c) },
  // Repartition des utilisateurs par ecole : selection interactive (cartes cliquables).
  { tool: 'utilisateurs_par_ecole', priority: 79.55, test: (c) => /(utilisateur|utilisateurs|compte|comptes|profil|profils|enseignant|enseignants|personnel|agents?)/.test(c) && /(ecole|ecoles)/.test(c) && /(par ecole|repartition|chaque ecole|toutes les ecoles|par etablissement)/.test(c) },
  // Questions de comptage / liste : chaque entite va vers sa vraie table.
  // Utilisateurs / enseignants d'une ecole nommee : filtrages par school_id.
  { tool: 'compter_donnees', priority: 79.46, test: (c) => /(utilisateur|utilisateurs|compte|comptes|enseignant|enseignants|profs?|professeurs?|personnel|agents?|titulaires?|directeurs?)/.test(c) && /(ecole|ecoles)/.test(c) && /(de l ecole|de l? ?ecole|dans l ecole|de cette ecole|liste|quels|quelles|qui sont|donne|affiche|montre|qui travaille)/.test(c) },
  // Presences enregistrees (stats globales).
  { tool: 'compter_donnees', priority: 79.45, test: (c) => /(presence|presences|appel|appels)/.test(c) && /(combien|nombre|total|effectif)/.test(c) && !/(eleve|eleves|garcon|fille|classe)/.test(c) },
  // Les eleves ne sont comptes que si la demande parle d eleves/garcons/filles/classe.
  { tool: 'compter_donnees', priority: 79.5, test: (c) => /(ecole|ecoles)/.test(c) && /(combien|nombre|total|effectif|liste|quelles|quels|donne|affiche|montre|presente|peux tu me donner|peux me donner|est ce que tu peux)/.test(c) && !/(eleve|eleves|garcon|garcons|fille|filles)/.test(c) },
  { tool: 'compter_donnees', priority: 79.4, test: (c) => /\bnotes?\b/.test(c) && /(combien|nombre|total|effectif|presente|peux tu me donner|peux me donner|est ce que tu peux)/.test(c) },
  { tool: 'compter_donnees', priority: 79.3, test: (c) => /(classe|classes)/.test(c) && /(combien|nombre|total|effectif|presente|peux tu me donner|peux me donner|est ce que tu peux)/.test(c) && !/(eleve|eleves|garcon|garcons|fille|filles)/.test(c) && !/effectif de la classe/.test(c) },
  { tool: 'compter_donnees', priority: 79.2, test: (c) => /(utilisateur|utilisateurs|compte|comptes|profil|profils|directeur|directeurs|titulaire|titulaires|agent|agents|personnel|enseignant|enseignants)/.test(c) && /(combien|nombre|total|effectif|liste|quels|quelles|qui sont|donne|affiche|montre|noms?|presente|peux tu me donner|peux me donner|est ce que tu peux)/.test(c) },
  { tool: 'compter_eleves', priority: 79, test: (c) => /inscrit|inscription/i.test(c) && !/(ecole|ecoles|note|notes|utilisateur)/.test(c) },
  { tool: 'notes_manquantes', priority: 84, test: (c) => /manquante|manquant/.test(c) },
  { tool: 'partager_whatsapp', priority: 82, test: (c) => /whatsapp|wa\.me/.test(c) },
  { tool: 'exporter_document', priority: 80.5, test: (c) => /(excel|xlsx|csv|word|docx|whatsapp)/.test(c) && /(export|telecharg|imprim|sortir|generer|enregistr|donne|veux|sous|envoie|partage)/.test(c) },
  { tool: 'exporter_pdf', priority: 80, test: (c) => /export|pdf|imprim/.test(c) },
  { tool: 'compter_eleves', priority: 78, test: (c) => /(combien|nombre|total|effectif|presente|donne moi|peux tu me donner|peux me donner|est ce que tu peux)/.test(c) && (/(eleve|eleves|garcon|garcons|fille|filles)/.test(c) || /effectif de la classe/.test(c)) },
  { tool: 'compter_eleves', priority: 77, test: (c) => /^et les (fille|filles|garcon|garcons)$/.test(c) },
  // Notes groupees (plusieurs eleves ou plusieurs matieres en une commande).
  { tool: 'saisir_notes_groupees', priority: 84.7, test: (c) => !/examen blanc|pai|absence|absent|retard|supprim|modifi/.test(c) && (/\d/.test(c) && (((/(mets|mettre|saisir|saisis|enregistre|enregistrer|attribue|attribuer|donne|donner|note)\b/.test(c) && /(\ben\b|matiere|note)/.test(c) && /(,|\bet\b|;)/.test(c))) || (/[a-zà-ÿ]{2,}\s*:\s*[a-zà-ÿ][a-zà-ÿ\s-]*\d/.test(c) && /:/.test(c)))) },
  // Pointage groupe de plusieurs absents (matin / soir / journee).
  { tool: 'pointer_absences_groupees', priority: 84.6, test: (c) => /(absent|absente|absents|absentes|absence)/.test(c) && /(marque|marquer|mets|mettre|pointe|pointer|enregistre|enregistrer|declare|declarer)/.test(c) && !/signale|signaler/.test(c) && /(,|\bet\b|;|ainsi que)/.test(c) },
  { tool: 'pointer_absence', priority: 70, test: (c) => /absent|absence|retard|pointer/.test(c) },
  { tool: 'supprimer_eleve', priority: 68, test: (c) => /supprim|efface|delete/.test(c) && !/matiere/.test(c) },
  { tool: 'modifier_eleve', priority: 68, test: (c) => /modifi|change|corrig|mets a jour|renomm/.test(c) && /eleve/.test(c) && !/matiere|note/.test(c) },
  { tool: 'ajouter_matiere', priority: 66, test: (c) => /matiere/.test(c) && /ajout|nouvelle|creer|ajouter/.test(c) },
  { tool: 'supprimer_matiere', priority: 66, test: (c) => /matiere/.test(c) && /supprim/.test(c) },
  { tool: 'modifier_matiere', priority: 64, test: (c) => /matiere/.test(c) && /renomm|modif/.test(c) },
  { tool: 'ajouter_eleve', priority: 62, test: (c) => /ajoute|ajouter|nouveau eleve|nouvel eleve/.test(c) },
  { tool: 'rechercher_eleve', priority: 60, test: (c) => /eleve/.test(c) },
  { tool: 'naviguer', priority: 50, test: (c) => /\b(ouvre|va|affiche|montre|ouvrir|clique|aller|acceder)\b/.test(c) },
  { tool: 'saisir_note', priority: 67, test: (c) => /\d/.test(c) && (/(mets|mettre|saisir|note|donne).*(en|matiere)/.test(c) || /\w+\s+\d+(?:[.,]\d+)?\s+en\s+\w+/.test(c)) }
];

export function buildIntentArgs(tool, clause, c, memory, helpers) {
  const tm = c.match(/t\s?(\d)|trimestre\s?(\d)/);
  const term = tm ? +(tm[1] || tm[2]) : (memory.lastTerm || 1);
  switch (tool) {
    case 'aide_profil':
      return {};
    case 'analyser_avancement_ecoles':
      return { trimestre: term };
    case 'gerer_acces_assistant': {
      const norm = normalizeText(clause);
      const wantsOff = /(desactive|desactiver|masque|masquer|cache|cacher|bloque|bloquer|retire|retirer|enleve|enlever|supprime l assistant)/.test(norm);
      const targetType = /(ecole|ecoles)/.test(norm) ? 'school' : 'profile';
      let cible = '';
      const pour = norm.match(/(?:pour|au profit de|a)\s+(.+)$/);
      if (pour) cible = pour[1];
      else {
        const ecole = norm.match(/ecole\s+(.+)$/);
        if (ecole) cible = ecole[1];
      }
      cible = cible
        .replace(/^(?:l\s+|la\s+|le\s+|les\s+)?/, '')
        .replace(/^(?:ecole|utilisateur|utilisatrice|compte|profil|agent|enseignant|enseignante)\s+(?:de\s+|du\s+|d\s+|la\s+|le\s+)?/, '')
        .replace(/^(?:l\s+|la\s+|le\s+)/, '')
        .replace(/\b(s il te plait|stp|merci)\b/g, '')
        .trim();
      if (!cible) {
        cible = norm
          .replace(/^(?:active|activer|desactive|desactiver|masque|masquer|cache|cacher|affiche|afficher|bloque|bloquer|reactive|reactiver|autorise|autoriser|retire|retirer|enleve|enlever)\s+/, '')
          .replace(/^(?:l\s+)?assistant(?:\s+ia)?\s*/, '')
          .replace(/^(?:de\s+|du\s+|d\s+|a\s+|pour\s+)?/, '')
          .replace(/^(?:l\s+)?ecole\s+/, '')
          .trim();
      }
      return { targetType, cible, enabled: !wantsOff };
    }
    case 'decouvrir_schema':
      return {};
    case 'decrire_table': {
      const m = c.match(/table\s+(\w+)/);
      return { table: m ? m[1] : '' };
    }
    case 'rechercher_croise': {
      const m = c.match(/entre\s+(\w+)\s+et\s+(\w+)/);
      return { tableA: m ? m[1] : '', tableB: m ? m[2] : '' };
    }
    case 'scanner_interface':
      return {};
    case 'permissions':
      return {};
    case 'verifier_permission': {
      const m = c.match(/(?:vue|module|acces)\s+(\w[\w-]*)/);
      return { cible: m ? m[1] : clause };
    }
    case 'perimetre_donnees':
      return {};
    case 'utilisateurs_par_ecole':
      return { liste: /(noms?|liste|quels|quelles|qui sont|nom des)/.test(c) };
    case 'gerer_acces_compte': {
      const norm = normalizeText(clause);
      const listIntent = /(en attente|pas encore|qui n a pas|n ont pas|sans acces|n a pas acces|pas d acces|liste.*compte)/.test(norm) && !/(donne|accorde|active|valide|verifie si|verifie que)/.test(norm);
      let cible = '';
      const patterns = [
        /(?:donne|donner|accorde|accorder|active|activer|valide|valider)\s+(?:l\s+)?acces\s+(?:a|pour|de)\s+(.+)$/,
        /(?:donne|donner|accorde|accorder|active|activer|valide|valider)\s+(?:le\s+|son\s+)?compte\s+(?:de|a|pour)\s+(.+)$/,
        /verifie\s+(?:si|que|pour)\s+(.+?)(?:\s+(?:a|n a pas|possede|dispose)\b.*|\s+et\s+.*)$/,
        /(?:est ce que|es ce que)\s+(.+?)\s+a acces.*$/,
        /^(?:l\s+|la\s+|le\s+|les\s+)?(.+?)\s+(?:a|n a pas)\s+acces$/,
        /(?:l\s+|la\s+|le\s+|les\s+)?(?:compte|utilisateur|utilisatrice)\s+(.+)$/
      ];
      for (const re of patterns) { const m = norm.match(re); if (m) { cible = m[1].trim(); break; } }
      cible = cible.replace(/\b(s il te plait|stp|merci|lui|son compte|l acces)\b/g, '').replace(/^(?:l\s+|la\s+|le\s+|les\s+|utilisateur\s+|utilisatrice\s+|compte\s+|de\s+|du\s+|d\s+)/, '').trim();
      return { cible: listIntent ? '' : cible, action: listIntent ? 'list' : 'activate' };
    }
    case 'pointer_absences_groupees': {
      const norm = normalizeText(clause);
      const demi = /journee/.test(norm) ? 'journee' : (/(soir|apres.midi|midi)/.test(norm) ? (/soir/.test(norm) && !/apres.midi|midi/.test(norm) ? 'soir' : 'apres-midi') : 'matin');
      const txt = String(clause || '')
        .replace(/^(?:marque|marquer|mets|mettre|pointe|pointer|enregistre|enregistrer|declare|declarer)\s+/i, '')
        .replace(/\b(absent|absente|absents|absentes|absence|absences|ce matin|cet après-midi|cet apres-midi|ce soir|le soir|aujourd'hui|aujourd hui|du matin|matin|soir|toute la journée|toute la journee|la journée|la journee|les élèves|les eleves|élèves|eleves|élève|eleve|numéro|numero|numéros|numeros|les|le|la)\b/gi, ' ')
        .replace(/^\s*pour\s+/i, '')
        .replace(/\s+/g, ' ').trim();
      const cibles = txt.split(/\s*(?:,|;|\bet\b|\bainsi que\b)\s*/i).map(s => s.replace(/^[-–\s]+|[-–\s]+$/g, '').trim()).filter(Boolean);
      return { cibles, demi };
    }
    case 'saisir_notes_groupees':
      return { items: parseGroupedNotesArgs(clause, c, term), trimestre: term };
    case 'mutuelle_cotisations':
    case 'mutuelle_operations':
    case 'examens_blancs':
    case 'notes_examens_blancs':
    case 'consulter_absences':
    case 'consulter_notes':
      return {};
    case 'consulter_pai':
      return { trimestre: term };
    case 'mutuelle_ajouter_cotisation': {
      const m = c.match(/cotisation.*pour\s+(.+)/i);
      return { agent: m ? m[1].trim() : '', school: '', montant: 3000 };
    }
    case 'mutuelle_ajouter_operation': {
      return { type: /depense/.test(c) ? 'depense' : 'don', school: '', member: '', montant: 0, note: '', categorie: '' };
    }
    case 'examens_blancs_saisir_note': {
      const noteMatch = c.match(/(\d+(?:[.,]\d+)?)/);
      return { examen: '', eleve: '', matiere: '', note: noteMatch ? parseFloat(noteMatch[1].replace(',', '.')) : 0 };
    }
    case 'analyser_classe':
    case 'analyser_ecole':
    case 'detecter_anomalies':
    case 'recommandations':
    case 'synthese_ceb':
    case 'comparer_ecoles':
      return { trimestre: 1 };
    case 'comparer_trimestres':
    case 'tendances_eleves':
      return { t1: 1, t2: 2 };
    case 'info_contexte':
      return {};
    case 'mutuelle_solde':
      return {};
    case 'classement':
      return { trimestre: term };
    case 'moyenne_classe':
      return { trimestre: term };
    case 'notes_manquantes':
      return { trimestre: term };
    case 'partager_whatsapp':
      return { text: clause };
    case 'exporter_pdf':
      return {};
    case 'compter_donnees': {
      let entity = 'schools';
      if (/\bnotes?\b/.test(c)) entity = 'notes';
      else if (/(classe|classes)/.test(c)) entity = 'classes';
      else if (/(utilisateur|utilisateurs|compte|comptes|profil|profils|directeur|directeurs|titulaire|titulaires|agent|agents|personnel|enseignant|enseignants)/.test(c)) entity = 'profiles';
      else if (/(ecole|ecoles)/.test(c)) entity = 'schools';
      const liste = /(liste|noms?|quels|quelles|qui sont|donne|affiche|montre)/.test(c);
      let ecole = '';
      const em = c.match(/(?:de l ecole|de l? ?ecole|dans l ecole|ecole)\s+(.+)$/);
      if (em) {
        ecole = em[1].replace(/^(?:de\s+|la\s+|le\s+|l\s+)/, '').replace(/\b(s il te plait|stp|merci)\b/g, '').trim();
      }
      return { entity, liste, ecole };
    }
    case 'compter_eleves': {
      let filtre = '';
      if (/fille/.test(c)) filtre = 'filles';
      if (/garcon/.test(c)) filtre = 'garcons';
      if (/edi/.test(c)) filtre = 'EDI';
      return { filtre };
    }
    case 'analyser_classe':
      return { trimestre: term };
    case 'pointer_absence': {
      let q = clause.replace(/absent|absence|retard|pointer|pointe|marque|marquer|mets|mettre|ce matin|cet apres.midi|aujourd'hui|journee|toute la journee/gi, '').trim();
      const demi = /journee/i.test(c) ? 'journee' : (/apres.midi|midi/i.test(c) ? 'apres-midi' : 'matin');
      if (!q && memory.lastStudent) q = memory.lastStudent.full_name || (memory.lastStudent.nom + ' ' + memory.lastStudent.prenom);
      return { eleve: q, demi };
    }
    case 'supprimer_eleve': {
      let q = clause.replace(/supprim[a-z]*|efface[a-z]*|delete/gi, '').trim();
      return { query: q };
    }
    case 'modifier_eleve': {
      const genre = /fille|feminin|\bF\b/i.test(c) ? 'F' : (/garcon|masculin|\bM\b/i.test(c) ? 'M' : undefined);
      let status;
      if (/redoublant|\bR\b/.test(c)) status = 'Redoublant';
      else if (/nouveau|\bN\b/.test(c)) status = 'Nouveau';
      let q = clause.replace(/modifi[a-z]*|change[a-z]*|corrig[a-z]*|renomm[a-z]*|mets a jour|eleve|fille|garcon|feminin|masculin|redoublant|nouveau/gi, '').trim();
      return { eleve: q || clause, genre, status };
    }
    case 'decision_fin_annee': {
      const decMatch = c.match(/\b(passe|redouble|abandon|transfere|decede|admis)\b/);
      const decision = decMatch ? decMatch[1] : '';
      let q = normalizeText(clause).replace(/mets|met|enregistre[a-z]*|decide[a-z]*|marque[a-z]*|donne[a-z]*|decision|conseil|fin d annee|passe|redouble|abandon|transfere|decede|admis|eleve|pour|la|le|les|de/gi, '').replace(/\s+/g, ' ').trim();
      if (!q && memory.lastStudent) q = memory.lastStudent.full_name || (memory.lastStudent.nom + ' ' + memory.lastStudent.prenom);
      return { eleve: q, decision };
    }
    case 'exporter_document': {
      const format = /whatsapp|wa\.me/.test(c) ? 'whatsapp' : (/word|docx/.test(c) ? 'word' : (/csv|excel|xlsx/.test(c) ? 'excel' : 'pdf'));
      return { format };
    }
    case 'ajouter_matiere': {
      let q = clause.replace(/ajout[a-z]*|nouvelle?|creer|matiere|la|le|les|une/gi, '').trim();
      return { nom: q || clause };
    }
    case 'supprimer_matiere': {
      let q = clause.replace(/supprim[a-z]*|matiere|la|le|les|une/gi, '').trim();
      return { matiere: q || clause };
    }
    case 'modifier_matiere':
      return { matiere: clause };
    case 'ajouter_eleve': {
      let q = clause.replace(/ajout[a-z]*|ajouter|nouveau eleve|nouvel eleve|inscri[a-z]*|creer|eleve/gi, '').trim();
      const genre = /fille|feminin/i.test(c) ? 'F' : (/garcon|masculin/i.test(c) ? 'M' : 'M');
      q = q.replace(/\b(fille|garcon|feminin|masculin|m|f)\b/gi, '').replace(/\s+/g, ' ').trim();
      const parts = q.split(/\s+/).filter(Boolean);
      const nom = parts[0] || '';
      const prenom = parts.slice(1).join(' ');
      return { nom, prenom, genre };
    }
    case 'rechercher_eleve': {
      let q = clause.replace(/trouve|recherche|cherche|eleve/gi, '').trim();
      return { query: q };
    }
    case 'naviguer': {
      let cleaned = String(clause || '').replace(OPEN_VERB_RE, '').replace(/^\s*(ma|mon|mes|le|la|les|un|une|l'|l’)\s+/i, '').trim();
      if (!cleaned) cleaned = String(clause || '').trim();
      // Vocabulaire exhaustif des interfaces + phonetique (fonctionne aussi sans DOM).
      const role = (helpers && helpers.role) || '';
      const cleanedNorm = normalizeText(cleaned)
        .replace(/\b(de ma classe|de la classe|de mon ecole|de l ecole|pour ma classe|pour la classe)\b/g, '')
        .replace(/\s+/g, ' ').trim();
      const vocab = findScreen(cleanedNorm || cleaned, role);
      if (vocab.screen && vocab.score >= 45) {
        return { screen: vocab.screen.label, view: vocab.screen.view };
      }
      if (typeof document !== 'undefined') {
        try {
          const items = helpers.scanCurrentInterface();
          const q = normalizeText(cleanedNorm || cleaned);
          const found = items.find(item => {
            const t = normalizeText(item.text);
            if (!t) return false;
            if (t.includes(q) || q.includes(t)) return true;
            const qtoks = q.split(/\s+/).filter(Boolean);
            const ttoks = t.split(/\s+/).filter(Boolean);
            return qtoks.some(qt => ttoks.some(tt => tt.includes(qt) || qt.includes(tt)));
          });
          if (found) return { __click: found.text };
        } catch (_) {}
      }
      const map = { 'registre':'titulaire', 'cahier':'titulaire', 'note':'titulaire', 'bulletin':'titulaire', 'bilan':'titulaire', 'fin':'titulaire', 'examen':'titulaire', 'effectif':'directeur', 'agent':'chef-personnel', 'mutuelle':'chef-ceb', 'admin':'admin-principal', 'statistique':'statisticien', 'fiche':'titulaire', 'synthese':'titulaire', 'proposition':'titulaire' };
      let target = null;
      for (const k in map) if (c.includes(k)) { target = map[k]; break; }
      return { view: target || 'titulaire' };
    }
    case 'saisir_note': {
      // Formulation directe : "mets 8 en lecture a 1er eleve" / "mets 8 en lecture a KABORE"
      const direct = c.match(/(?:mets|mettre|saisir|note|donne)\s+(\d+(?:[.,]\d+)?)\s+en\s+([a-zà-ÿ][a-zà-ÿ\s]*?)\s+(?:a|à|pour)\s+(.+?)(?:\s+t\s?\d|\s+trimestre\s*\d)?\s*$/i);
      if (direct) {
        const noteVal = parseFloat(direct[1].replace(',', '.'));
        const subject = direct[2].trim();
        let student = direct[3].trim();
        if (!student || /^(cet eleve|cette eleve|le meme eleve|la meme eleve|lui|elle)$/i.test(student)) {
          student = (memory && memory.lastStudent) ? (memory.lastStudent.full_name || ((memory.lastStudent.nom || '') + ' ' + (memory.lastStudent.prenom || '')).trim()) : student;
        }
        return { eleve: student, matiere: subject, note: noteVal, trimestre: term };
      }
      const noteMatch = c.match(/(?:mets|mettre|saisir|note|donne)\s+(\d+(?:[.,]\d+)?)\s*(?:a|à|pour)?\s*(.+?)(?:\s+en\s+|\s+matiere\s+)(.+)/i)
        || c.match(/(.+?)\s+(\d+(?:[.,]\d+)?)\s+en\s+(.+)/i);
      if (!noteMatch) return {};
      const noteVal = parseFloat(noteMatch[1].replace(',', '.'));
      let student = noteMatch[2].trim();
      let subject = noteMatch[3].trim().replace(/\s+t\s?\d\b.*$/i, '').replace(/\s+trimestre\s*\d.*$/i, '').trim();
      return { eleve: student, matiere: subject, note: noteVal, trimestre: term };
    }
    default:
      return {};
  }
}

/**
 * Analyse une commande de notes groupees (plusieurs eleves ou plusieurs matieres).
 * Retourne [{ eleve, matiere, note }].
 */
function parseGroupedNotesArgs(clause, c, term) {
  const raw = String(clause || '').trim();
  const items = [];
  const pushItem = (eleve, matiere, note) => {
    const e = String(eleve || '').replace(/\b(s il te plait|stp|merci)\b/gi, '').replace(/^(?:a|pour|l|le|la|les|eleve|élève)\s+/i, '').trim();
    const m = String(matiere || '').replace(/^(?:en|de|d'|d’|matiere|matière)\s+/i, '').replace(/\s+(?:au|a|pour)\s+t\s?\d.*$/i, '').replace(/\s+(?:au|a)\s+trimestre.*$/i, '').trim();
    const n = parseFloat(String(note).replace(',', '.'));
    if (e && m && !isNaN(n)) items.push({ eleve: e, matiere: m, note: n });
  };
  // Forme 1 : note en tete + plusieurs eleves : "mets 8 en maths a KABORE, OUEDRAOGO et SAWADOGO"
  const headNote = raw.match(/^(?:mets|mettre|saisis|saisir|enregistre|enregistrer|attribue|attribuer|donne|donner|note)\s+(\d+(?:[.,]\d+)?)\s+(?:en\s+|de\s+)?([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\s-]*?)\s+(?:a|à|pour|aux?)\s+(.+?)(?:\s+t\s?\d|\s+trimestre\s*\d)?\s*$/i);
  if (headNote) {
    const eleves = headNote[3].split(/\s*(?:,|;|\bet\b|\bainsi que\b)\s*/i).map(s => s.trim()).filter(Boolean);
    eleves.forEach(e => pushItem(e, headNote[2], headNote[1]));
    if (items.length) return items;
  }
  // Forme 2 : segments "eleve : matiere note, matiere note ; eleve2 : ..."
  const segs = raw.split(/\s*;\s*/).filter(Boolean);
  for (const seg of segs) {
    const idx = seg.indexOf(':');
    if (idx > 0) {
      const studentRaw = seg.slice(0, idx).trim();
      const rhs = seg.slice(idx + 1).trim();
      if (studentRaw && /\d/.test(rhs) && !/^\d/.test(studentRaw)) {
        const student = studentRaw.replace(/^(?:pour|a|à)\s+/i, '').replace(/\s+(?:au|a)\s+t\s?\d.*$/i, '').replace(/\s+trimestre\s*\d.*$/i, '').trim();
        let matched = false;
        const pairsRe = /([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\s-]*?)\s*(?:[:=]\s*|\s+)(\d+(?:[.,]\d+)?)(?=\s*(?:,|;|\bet\b|$))/gi;
        let mm;
        while ((mm = pairsRe.exec(rhs)) !== null) { pushItem(student, mm[1], mm[2]); matched = true; }
        if (matched) continue;
      }
    }
    // Forme 3 : "mets a KABORE 8 en maths et 9 en francais"
    const eleveFirst = seg.match(/^(?:mets|mettre|saisis|saisir|enregistre|enregistrer|attribue|attribuer|donne|donner|note)\s+(?:a|à|pour)\s+(.+?)\s+(.+)$/i);
    if (eleveFirst) {
      const names = eleveFirst[1].split(/\s*(?:,|;|\bet\b)\s*/i).map(s => s.trim()).filter(Boolean);
      const rest = eleveFirst[2];
      const pairs = [];
      const pairRe = /(\d+(?:[.,]\d+)?)\s*(?:en|de|:)?\s*([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\s-]*?)(?=\s*(?:,|;|\bet\b|$))/gi;
      let m2;
      while ((m2 = pairRe.exec(rest)) !== null) pairs.push({ note: m2[1], matiere: m2[2].trim() });
      if (pairs.length && names.length) {
        names.forEach(n => pairs.forEach(p => pushItem(n, p.matiere, p.note)));
        if (items.length) return items;
      }
    }
  }
  if (items.length) return items;
  // Forme 4 : "mets 8 en maths, 9 en francais a KABORE" (plusieurs matieres pour un eleve)
  const multiSubj = raw.match(/^(?:mets|mettre|saisis|saisir|enregistre|enregistrer|attribue|attribuer|donne|donner|note)\s+(.+?)\s+(?:a|à|pour)\s+([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\s'-]+?)(?:\s+t\s?\d|\s+trimestre\s*\d)?\s*$/i);
  if (multiSubj) {
    const student = multiSubj[2];
    const rest = multiSubj[1];
    const pairRe = /(\d+(?:[.,]\d+)?)\s*(?:en|de|:)?\s*([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\s-]*?)(?=\s*(?:,|;|\bet\b|$))/gi;
    let m3;
    while ((m3 = pairRe.exec(rest)) !== null) pushItem(student, m3[2], m3[1]);
    if (items.length) return items;
  }
  // Forme 5 : "KABORE maths 8, francais 7" (un eleve, plusieurs matieres)
  const simple = raw.match(/^([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\s'-]+?)\s+(.+)$/);
  if (simple && /\d/.test(simple[2])) {
    const student = simple[1].trim();
    const rhs = simple[2];
    const pairsRe = /([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\s-]*?)\s*[:=]?\s*(\d+(?:[.,]\d+)?)(?=\s*(?:,|;|\bet\b|$))/gi;
    let m4;
    while ((m4 = pairsRe.exec(rhs)) !== null) pushItem(student, m4[1], m4[2]);
    if (items.length) return items;
  }
  return [];
}

function expandSynonyms(c) {
  let s = expandRef(c);
  // conserver les regles historiques en complement
  const reps = [
    [/faire le point|faire un point|point sur/i, 'bilan'],
    [/a la traine|en retard|faibles|faible/i, 'difficulte'],
    [/pas encore evalue|sans note|non note|pas de note/i, 'notes manquantes'],
    [/risquent de ne pas reussir|risque d echec|risque dechec/i, 'difficulte'],
    [/comment se porte/i, 'bilan'],
    [/resultats/i, 'resultat'],
    [/absences?/i, 'absence'],
    [/inscriptions?/i, 'inscrit'],
    [/filles/i, 'fille'],
    [/garcons/i, 'garcon']
  ];
  reps.forEach(([re, rep]) => { s = s.replace(re, rep); });
  // simple typo correction for key words
  const dict = ['bilan','resultat','difficulte','absence','eleve','classe','matiere','note','moyenne','analyse'];
  s = s.split(/(\s+)/).map(tok => {
    if (tok.trim().length < 4) return tok;
    let best = tok; let bestD = 2;
    dict.forEach(w => {
      if (Math.abs(w.length - tok.length) <= 2) {
        let d = 0; const L = Math.max(w.length, tok.length);
        for (let i = 0; i < L; i++) if (w[i] !== tok[i]) d++;
        if (d < bestD) { bestD = d; best = w; }
      }
    });
    return bestD <= 2 ? best : tok;
  }).join('');
  return s;
}

export function detectIntentWithRules(clause, memory, helpers) {
  const raw = normalizeText(clause);
  const c = expandSynonyms(raw);
  if (!c) return null;
  // navigation with DOM click handled in build step returns special marker
  const sorted = INTENT_RULES.slice().sort((a, b) => b.priority - a.priority);
  for (const rule of sorted) {
    try {
      if (!rule.test(c)) continue;
    } catch (_) { continue; }
    const args = buildIntentArgs(rule.tool, clause, c, memory, helpers);
    if (args && args.__click) {
      return { tool: 'cliquer_element_ui', args: { query: args.__click } };
    }
    return { tool: rule.tool, args };
  }
  const missing = missingFeatureMessage(clause);
  if (missing) {
    return { tool: 'signaler_fonctionnalite_absente', args: { texte: clause } };
  }
  return null;
}