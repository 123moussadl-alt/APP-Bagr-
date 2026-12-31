/**
 * Agent — Mini-RAG local : règles métier officielles d'educ-ceb-bagre.
 * 100 % embarqué, aucune requête réseau.
 */

import { normalizeText } from './phoneticNormalizer.js';

const TOPICS = [
  {
    id: 'moyennes',
    keywords: 'moyenne moyennes trimestrielle annuelle calcul rang bulletin resultat note sur 10 sur 20 coefficient bareme',
    title: 'Calcul des moyennes et du rang',
    html: `<strong>📐 Calcul des moyennes</strong>
      <ul style="margin:6px 0 6px 18px;padding:0">
        <li>Chaque note est ramenée sur 10 : <code>(note / barème) × 10</code>, puis multipliée par le coefficient de la matière.</li>
        <li><strong>Moyenne trimestrielle</strong> = somme des (moyennes de matière × coefficient) ÷ somme des coefficients, sur /10.</li>
        <li><strong>Moyenne annuelle</strong> = moyenne des trimestres disponibles (T1, T2, T3). Un trimestre sans note n'est pas compté.</li>
        <li>Le <strong>rang</strong> est calculé sur les moyennes décroissantes ; les ex æquo partagent le même rang et portent la mention « ex ».</li>
        <li>Un élève décédé ou en abandon (statut A) est exclu des moyennes et des rangs.</li>
      </ul>`
  },
  {
    id: 'absences',
    keywords: 'absence absences registre appel matin soir demi journee mercredi valider jour cloture mois mensuel',
    title: 'Registre d’appel et absences',
    html: `<strong>📅 Règles du registre d’appel</strong>
      <ul style="margin:6px 0 6px 18px;padding:0">
        <li>Le registre fonctionne par <strong>demi-journées</strong> : Matin (M) et Soir (S).</li>
        <li><strong>Mercredi : matin uniquement</strong>. Le soir n'est jamais coché le mercredi.</li>
        <li>Les jours ouvrables vont du <strong>lundi au vendredi</strong>.</li>
        <li>Les boutons <code>P / A</code> préparent l'appel ; le bouton <strong>« Valider l'appel du jour »</strong> enregistre les absences du jour et marque le jour comme validé.</li>
        <li>Une absence est stockée dans la table <code>presences</code> avec le statut <code>A</code>, la date, la demi-journée et le mois.</li>
        <li>La <strong>clôture mensuelle</strong> passe le mois en lecture seule ; seuls les mois clôturés alimentent la fiche d'arrêt mensuel et le visa.</li>
      </ul>`
  },
  {
    id: 'notes',
    keywords: 'cahier notes saisie rapide mode eleve matiere rafale photo pdf trimestre term t1 t2 t3 evaluation evaluer',
    title: 'Cahier de notes et saisie rapide',
    html: `<strong>✍️ Cahier de notes</strong>
      <ul style="margin:6px 0 6px 18px;padding:0">
        <li>Trois modes dans l'écran : <strong>Par élève</strong> (matières alignées), <strong>Par matière</strong> (élèves défilants) et <strong>Tableau général</strong>.</li>
        <li>L'agent ajoute la <strong>saisie en rafale</strong> : une suite de notes dans l'ordre des élèves, avec <code>abs</code> ou <code>x</code> pour sauter un élève.</li>
        <li>Les notes se saisissent par <strong>trimestre</strong> (T1, T2, T3). Le trimestre actif est enregistré dans le navigateur.</li>
        <li>Une note ne peut jamais dépasser le barème de la matière.</li>
        <li>Le <strong>Cahier classé</strong> affiche les élèves du 1<sup>er</sup> au dernier avec leurs moyennes.</li>
        <li>Toute saisie passe par une carte de prévisualisation et le bouton <strong>✅ Confirmer</strong> avant l'écriture.</li>
      </ul>`
  },
  {
    id: 'niveaux',
    keywords: 'cp1 cp2 ce1 ce2 cm1 cm2 age date naissance redoublement redoubler proposition fin annee conseil cep cepd scolarite',
    title: 'Règles CP1–CE2 / CM1–CM2 et fin d’année',
    html: `<strong>🎓 Niveaux et fin d’année</strong>
      <ul style="margin:6px 0 6px 18px;padding:0">
        <li><strong>CP1, CP2, CE1, CE2</strong> : l'âge et la date de naissance ne sont pas demandés (pas de calcul d'âge à l'inscription).</li>
        <li><strong>CM1, CM2</strong> : âge et date de naissance sont renseignés ; les CM2 sont candidats au CEP et disposent des cartes scolaires.</li>
        <li>La <strong>proposition de fin d'année</strong> liste les élèves avec T1, T2, T3, moyenne annuelle, rang, âge, scolarité, EDF/Handicap et décision du conseil.</li>
        <li>La décision du conseil est <strong>Passe</strong> ou <strong>Redouble</strong> (ou Admis au CEPD pour les CM2). Le mode <strong>🔁 Redoubler un élève</strong> coche les élèves concernés puis valide la décision.</li>
        <li>Les élèves décédés ou en abandon ne sont pas réinscrits lors du report annuel.</li>
      </ul>`
  },
  {
    id: 'eps',
    keywords: 'eps sport vitesse saut longueur cep bareme sport examen blanc cm1 cm2 paliers age',
    title: 'Barème EPS CEP (vitesse et saut)',
    html: `<strong>🏃 Barème EPS — CEP</strong>
      <ul style="margin:6px 0 6px 18px;padding:0">
        <li>Épreuves : <strong>vitesse</strong> (chrono en secondes, plus petit = meilleur) et <strong>saut en longueur</strong> (mètres, plus grand = meilleur).</li>
        <li>Trois tranches d'âge : <strong>moins de 12 ans</strong>, <strong>12 à 14 ans</strong>, <strong>15 ans et plus</strong>, avec une grille Garçon / Fille par tranche.</li>
        <li>Vitesse : si le temps n'est pas dans la grille, on retient le palier immédiatement plus lent (premier palier ≥ temps).</li>
        <li>Saut : si la distance n'est pas dans la grille, on retient le palier immédiatement inférieur (dernier palier ≤ distance).</li>
        <li>Notes /20 ramenées sur /10 : <code>(vitesse + saut) ÷ 4</code>, puis arrondi au demi-point supérieur : <code>Math.ceil(valeur × 2) / 2</code>.</li>
        <li>L'onglet EPS des examens blancs est réservé aux <strong>CM1 / CM2</strong>.</li>
      </ul>`
  },
  {
    id: 'mutuelle',
    keywords: 'mutuelle cotisation cotisations president tresorier tresorier don dons mariage bapteme deces maladie depense solde caisse operations arret mensuel',
    title: 'Mutuelle CEB',
    html: `<strong>🤝 Fonctionnement de la Mutuelle CEB</strong>
      <ul style="margin:6px 0 6px 18px;padding:0">
        <li>Les <strong>cotisations</strong> sont annuelles (année scolaire active), enregistrées dans <code>mutuelle_cotisations</code>.</li>
        <li>Les <strong>opérations</strong> (<code>mutuelle_operations</code>) regroupent : dons, entrées d'activité, et dépenses saluées (mariage, baptême, décès, maladie / autre).</li>
        <li>Seuls le <strong>Président(e)</strong> et le <strong>Trésorier(ère)</strong> de la mutuelle peuvent enregistrer ou annuler une opération.</li>
        <li><strong>Solde en caisse</strong> = cotisations + dons + entrées − dépenses.</li>
        <li>Le <strong>bilan</strong> et l'<strong>arrêt mensuel</strong> sont consultables par les titulaires et directeurs ; les écritures restent réservées aux responsables de la mutuelle.</li>
      </ul>`
  },
  {
    id: 'roles',
    keywords: 'role titulaire directeur agent assistant educ ia acces permission ecriture verrouillee hors ligne synchronisation',
    title: 'Rôles et sécurité',
    html: `<strong>🔐 Rôles et sécurité</strong>
      <ul style="margin:6px 0 6px 18px;padding:0">
        <li>L'assistant <strong>Éduc'IA</strong> est réservé aux rôles <strong>titulaire</strong> et <strong>directeur</strong> (y compris directeur en mode classe).</li>
        <li>Toute écriture est bloquée si l'année scolaire est verrouillée, si le rôle n'a pas le droit d'écrire ou si l'appareil est <strong>hors ligne</strong>.</li>
        <li>Chaque écriture (note, absence, élève, décision, mutuelle) passe par une <strong>carte de confirmation</strong>.</li>
        <li>La présence des agents est saisie par le directeur ; le directeur ne marque jamais sa propre présence.</li>
        <li>Les données sont lues et écrites uniquement via le client Supabase actif de la CEB et de l'année scolaire en cours.</li>
      </ul>`
  },
  {
    id: 'documents',
    keywords: 'bulletin bulletins synthese synoptique synoptiques carte cartes scolaires cm2 export pdf excel whatsapp partage annuel moyenne annuelle',
    title: 'Documents, exports et partage',
    html: `<strong>📄 Documents et exports</strong>
      <ul style="margin:6px 0 6px 18px;padding:0">
        <li><strong>Bulletins trimestriels</strong> : par trimestre (T1/T2/T3) ; <strong>bulletins annuels</strong> : moyenne des trimestres.</li>
        <li><strong>Fiche Synthèse</strong> : synthèse officielle du trimestre avec PAI ; <strong>Synoptique</strong> : résultats de la classe ou de l'école.</li>
        <li><strong>Cartes scolaires</strong> : réservées aux CM2.</li>
        <li>Exports disponibles : PDF, Excel, impression et <strong>partage WhatsApp / Android</strong>.</li>
      </ul>`
  }
];

export function knowledgeTopics() {
  return TOPICS;
}

/**
 * Répond à une question sur le fonctionnement de la plateforme.
 * Retourne { html, topic } ou null.
 */
export function answerKnowledge(raw) {
  const n = normalizeText(raw || '');
  if (!n) return null;
  const asksHow = /\b(comment|pourquoi|explique|expliquer|regle|regles|fonctionne|fonctionnement|calcul|calcule|bareme|c est quoi|qu est ce que|definition|a quoi sert)\b/.test(n);
  const platformHint = /\b(plateforme|application|logiciel|educ|educia|agent|assistant|systeme|espace|module|mutuelle|registre|notes|cahier|bulletin|bulletin|proposition|eps|cep|cp1|ce2|cm1|cm2|absence|absences|cloture|moyenne|moyennes|role|permission|export|pdf|whatsapp|redoubl|redoublement)\b/.test(n);
  if (!asksHow && !/\b(regles?|bareme|fonctionnement)\b/.test(n)) return null;
  if (!platformHint) return null;
  const tokens = n.split(' ').filter(t => t.length > 2);
  let best = null;
  let bestScore = 0;
  TOPICS.forEach(topic => {
    const kws = topic.keywords.split(' ').filter(Boolean);
    let hits = 0;
    kws.forEach(kw => {
      if (tokens.some(t => t === kw || (kw.length >= 4 && (t.startsWith(kw.slice(0, 4)) && kw.startsWith(t.slice(0, 4))) || t.includes(kw) || kw.includes(t)))) hits += 1;
    });
    // Priorité aux mots-clés présents exactement
    const score = hits / Math.max(4, kws.length * 0.35);
    if (score > bestScore) { bestScore = score; best = topic; }
  });
  if (!best || bestScore < 0.5) return null;
  return { html: `${best.html}<p style="margin:6px 0;color:#64748b;font-size:12px">Règle officielle de la plateforme educ-ceb-bagre.</p>`, topic: best.id };
}
