/**
 * Agent — Chef d'orchestre central (ReAct : Raisonnement → Action → Vérification).
 * Décompose une demande complexe en étapes séquentielles, gère les relances
 * courtes grâce à la mémoire conversationnelle et propose des suggestions.
 */

const ACTION_START = /^(mets|met|mettre|note|notes|noter|notons|saisis|saisir|enregistre|enregistrer|ouvre|ouvrir|affiche|afficher|montre|montrer|presente|présente|balance|va|aller|consulte|consulter|regarde|selectionne|sélectionne|choisis|choisir|exporte|exporter|telecharge|télécharge|imprime|imprimer|partage|partager|envoie|envoyer|donne|donner|dis|dire|verifie|vérifie|calcule|calculer|fais|faire|redouble|redoubler|valide|valider|cloture|clôture|cloturer|ajoute|ajouter|supprime|supprimer|modifie|modifier|passe|passer|active|activer|declenche|déclenche|appuie|appuyer|lance|lancer|amene|amène|edite|édite|lis|lire)\b/i;

const TERM_WORDS = {
  '1': 1, '1er': 1, '1ere': 1, '1ère': 1, '1re': 1, 'premier': 1, 'premiere': 1, 'première': 1, 't1': 1,
  '2': 2, '2e': 2, '2eme': 2, '2ème': 2, 'deuxieme': 2, 'deuxième': 2, 't2': 2,
  '3': 3, '3e': 3, '3eme': 3, '3ème': 3, 'troisieme': 3, 'troisième': 3, 't3': 3
};

function splitChainSegment(segment) {
  const text = String(segment || '').trim();
  if (!text) return [];
  const parts = text.split(/\s+et\s+/i);
  if (parts.length <= 1) return [text];
  const out = [parts[0].trim()];
  let carry = '';
  for (let i = 1; i < parts.length; i += 1) {
    const piece = parts[i].trim();
    if (!carry && ACTION_START.test(piece)) {
      out.push(piece);
    } else {
      carry = carry ? `${carry} et ${piece}` : piece;
    }
  }
  if (carry) out[out.length - 1] = `${out[out.length - 1]} et ${carry}`;
  return out.filter(Boolean);
}

/**
 * Découpe une demande complexe en étapes ordonnées.
 * Retourne [raw] si la demande est simple.
 */
export function planSteps(raw) {
  const text = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!text) return [];
  const coarse = text
    .split(/\s*[;]\s*|\s+(?:puis|ensuite|et puis|et ensuite|apres cela|après cela|et apres|et après)\s+/i)
    .flatMap(part => part.split(/\s*,\s*/))
    .map(p => p.trim())
    .filter(Boolean);
  const steps = coarse.flatMap(splitChainSegment).map(s => s.replace(/^[-–•]\s*/, '').trim()).filter(Boolean);
  // Chaîne valide uniquement si au moins deux étapes contiennent une action
  const withActions = steps.filter(s => ACTION_START.test(s) || /\b(moyenne|taux|absents|notes|bilan|liste|combien|qui)\b/i.test(s));
  if (steps.length < 2 || withActions.length < 2) return [text];
  return steps;
}

export function parseFollowUpTerm(raw) {
  const text = String(raw || '').trim().toLowerCase()
    .replace(/[?!.]+$/g, '').replace(/\s+/g, ' ');
  const m = text.match(/^(?:et\s+)?(?:au|pour|en|a|à)?\s*(1er|1ere|1ère|1re|2e|2eme|2ème|3e|3eme|3ème|premier|premiere|première|deuxieme|deuxième|troisieme|troisième|t1|t2|t3)?\s*(trimestre)?\s*$/i);
  if (m && (m[1] || m[2])) {
    const key = (m[1] || '').toLowerCase();
    return TERM_WORDS[key] || null;
  }
  return null;
}

/** Détecte une relance courte et la réécrit avec le contexte mémorisé. */
export function expandFollowUp(raw, context = {}) {
  const text = String(raw || '').trim();
  if (!text) return null;
  const lower = text.toLowerCase().replace(/[?!.]+$/g, '').trim();

  // Relance trimestre : « Et au 2e trimestre ? »
  const term = parseFollowUpTerm(text);
  if (term) {
    const tLabel = term === 1 ? '1er' : `${term}e`;
    if (context.lastIntent === 'taux') return { text: `taux de réussite au ${tLabel} trimestre`, term };
    if (context.lastIntent === 'cahier') return { text: `cahier classé au ${tLabel} trimestre`, term };
    if (context.lastIntent === 'notes') return { text: `cahier de notes au ${tLabel} trimestre`, term };
    if (context.lastIntent === 'moyennes') {
      if (context.studentName) return { text: `moyenne de ${context.studentName} au ${tLabel} trimestre`, term };
      return { text: `moyenne de la classe au ${tLabel} trimestre`, term };
    }
    if (context.studentName) return { text: `moyenne de ${context.studentName} au ${tLabel} trimestre`, term };
    return { text: `moyenne de la classe au ${tLabel} trimestre`, term };
  }

  // Relance genre : « Et pour les filles ? »
  if (/^(?:et\s+)?(?:pour\s+)?les\s+filles\b/i.test(lower)) return { followUp: 'gender', gender: 'F' };
  if (/^(?:et\s+)?(?:pour\s+)?les\s+gar[cç]ons\b/i.test(lower)) return { followUp: 'gender', gender: 'M' };

  // Relance export : « Exporte ça en PDF », « Partage ça sur WhatsApp »
  if (/^(?:exporte|exporter|telecharge|télécharge|sors|imprime|partage|envoie)\b.*\b(ca|ça|cela|ce document|le document|le pdf)\b/i.test(lower)
    || /^(?:exporte|export|partage|imprime)\s+(?:en\s+)?(?:pdf|whatsapp)$/i.test(lower)
    || /^(?:pdf|whatsapp)$/i.test(lower)) {
    const doc = context.lastDocument || 'notes';
    const wantsShare = /partage|whatsapp|envoie/i.test(lower);
    const format = /whatsapp/i.test(lower) ? 'whatsapp' : 'pdf';
    return { text: wantsShare ? `partager ${doc} en ${format}` : `exporter ${doc} en ${format}`, exportHint: doc };
  }

  return null;
}

/** Suggestions proactives (2 à 3 puces logiques selon le contexte). */
export function proactiveSuggestions(context = {}, reply = {}) {
  const intent = context.lastIntent || '';
  const doc = context.lastDocument || '';
  const term = context.term || 1;
  const tLabel = term === 1 ? '1er' : `${term}e`;
  const out = [];
  if (intent === 'notes' || doc === 'notes') {
    out.push(`Cahier classé du ${tLabel} trimestre`);
    out.push('Moyenne de la classe');
    out.push(`Aperçu du cahier de notes T${term}`);
  } else if (intent === 'absences' || doc === 'registre') {
    out.push('Absents du jour');
    out.push('Valider l’appel du jour');
    out.push('Clôturer le mois');
  } else if (intent === 'proposition' || doc === 'proposition') {
    out.push('Aperçu fin d’année');
    out.push('Fais redoubler le numéro 6');
    out.push('Tableau statistique fin d’année');
  } else if (intent === 'moyennes') {
    out.push(`Et au ${term === 1 ? '2e' : '1er'} trimestre ?`);
    out.push('Taux de réussite garçons filles');
    out.push('Cahier classé du 1er au dernier');
  } else if (intent === 'taux') {
    out.push('Moyenne de la classe');
    out.push('Et pour les filles ?');
    out.push('Cahier classé du 1er au dernier');
  } else if (intent === 'mutuelle') {
    out.push('Qui n’a pas payé ?');
    out.push('Les mariages salués');
    out.push('Ouvrir l’espace Mutuelle');
  } else if (intent === 'export') {
    out.push('Partager le PDF sur WhatsApp');
    out.push('Ouvrir le cahier de notes');
  } else if (doc === 'bulletins' || doc === 'synthese' || doc === 'annuel') {
    out.push(`Cahier classé du ${tLabel} trimestre`);
    out.push('Moyenne de la classe');
    out.push('Exporter en PDF');
  }
  // Complète avec des suggestions générales utiles
  const fallback = ['Effectifs garçons filles', 'Cahier classé du 1er au dernier', 'Absents du jour', 'Aide-moi à noter'];
  for (const item of fallback) {
    if (out.length >= 3) break;
    if (!out.includes(item)) out.push(item);
  }
  return out.slice(0, 3);
}

/**
 * Boucle ReAct : chaque étape est exécutée puis vérifiée avant la suivante.
 * @param {string[]} steps
 * @param {(step: string, index: number) => Promise<object>} runStep
 * @param {{ check?: (result: object) => boolean }} options
 */
export async function runChain(steps, runStep, options = {}) {
  const list = Array.isArray(steps) ? steps : [];
  const log = [];
  let lastReply = null;
  for (let i = 0; i < list.length; i += 1) {
    const step = list[i];
    let reply = null;
    let error = null;
    try {
      reply = await runStep(step, i);
    } catch (err) {
      error = err;
    }
    // Vérification (ReAct) : l'étape a-t-elle produit une réponse exploitable ?
    const ok = !error && !!reply && (!!reply.html || !!(reply.cards && reply.cards.length) || !!(reply.buttons && reply.buttons.length));
    log.push({ step, index: i, ok, error: error ? (error.message || String(error)) : '' });
    if (reply) lastReply = reply;
    if (error) {
      break;
    }
    // Une carte de confirmation ouvre une action à valider : on s'arrête là.
    if (reply && reply.cards && reply.cards.length) break;
    if (reply && reply.stopChain) break;
  }
  return { log, lastReply };
}

export function createOrchestrator({ runStep } = {}) {
  return {
    plan: planSteps,
    async run(raw, options = {}) {
      const steps = planSteps(raw);
      if (steps.length < 2) return null;
      const result = await runChain(steps, async (step, index) => {
        if (typeof runStep !== 'function') return null;
        return await runStep(step, { chain: true, index, original: raw, ...options });
      });
      if (!result.lastReply) return null;
      const okCount = result.log.filter(l => l.ok).length;
      const intro = `<p style="margin:0 0 6px;color:#475569;font-size:12px">🧭 <strong>Enchaînement en ${steps.length} étapes</strong> — ${okCount}/${steps.length} étape(s) réalisée(s).</p>`;
      const detail = result.log.map((l, i) => `<li style="margin:2px 0">${l.ok ? '✅' : '⚠️'} Étape ${i + 1} : « ${String(l.step).replace(/</g, '&lt;')} »${l.error ? ` — ${String(l.error).replace(/</g, '&lt;')}` : ''}</li>`).join('');
      const reply = { ...result.lastReply };
      reply.html = `${intro}<ul style="margin:4px 0 8px 18px;padding:0;font-size:12px;color:#475569">${detail}</ul>${reply.html || ''}`;
      reply.chainLog = result.log;
      return reply;
    },
    expandFollowUp,
    suggestions: proactiveSuggestions
  };
}
